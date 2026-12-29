/**
 * 编排层：把三个纯模块接到宿主上（spec §6.1）。
 *
 * 这一层只做四件事：读会话身份、按工作区归属求值 pack、按固定顺序落三条副作用、
 * 登记释放器。所有判定都不在这里——档位、描述、段文本、路由由纯模块给。
 *
 * 顺序是硬约束（spec §6.1）：**先注册工具，注册成功才 deny 官方 subagent，再注入段**。
 * 反过来一旦注册失败，模型会两个工具都没有，彻底失去委派能力。
 *
 * 失败一律只 `logger.warn` 并留一条 `lastError`：`agent/created` 是 serial 派发，
 * 监听器抛错会让会话创建失败。
 */
import { createAgentLifecycle, cwdFromAgent } from '../../core/index.js';
import { loadState, resolve, scopedState } from './policy.js';
import { normalizeCwd, selectionOf } from './pack.js';
import { workspaceIndex } from './workspace.js';
import { delegationSection, resolvePrompt, TEAM_SECTION_NAME, TEAM_SECTION_ORDER, TEAM_SECTION_TEXT, } from './prompt.js';
import { describeTiers, probeSupport, registerTierTool } from './tools.js';
/**
 * 被屏蔽的官方工具名。
 *
 * 只有 `subagent_tier` 注册成功才 deny 它：留着官方工具，模型至少还能委派。
 */
const SUBAGENT_TOOL = 'subagent';
/**
 * 「这个会话已经开过轮次」的标记事件。
 *
 * `turn/start` 是每轮必写的第一条，宿主自己的 blank 投影就用它；
 * `request/header` 在真正发出模型请求时写。任一出现就不再是空白会话。
 * 取并集是为了盖住"消息发了、请求没出去"的那种会话。
 */
const CONTENT_MARKERS = ['turn/start', 'request/header'];
/**
 * 委派段的顺序值。
 *
 * 官方 `TOOL_SUBAGENT` 是 2800（那段「Start independent delegations using subagent_fork」），
 * 取 2850 让本段紧跟在它之后：既不与内置值冲突，又能在模型读到官方推荐后立刻被纠正。
 */
const DELEGATION_SECTION_ORDER = 2850;
function releaseEffects(state) {
    for (const dispose of state.disposers.splice(0)) {
        try {
            dispose();
        }
        catch { /* 其它资源仍须释放。 */ }
    }
}
function asRecord(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return null;
    return value;
}
function asAgentLike(value) {
    const record = asRecord(value);
    if (record === null)
        return null;
    const session = asRecord(record['session']);
    if (session === null)
        return null;
    const id = record['id'];
    if (typeof id !== 'string' || id === '')
        return null;
    const ctx = record['ctx'];
    const model = asRecord(record['model']);
    return {
        id,
        ctx: typeof ctx === 'object' && ctx !== null && typeof ctx.get === 'function'
            ? ctx
            : undefined,
        session: session,
        model: model === null ? undefined : model,
        raw: value,
    };
}
/** 会话的创建目录。空串按缺失处理：没有目录就没有工作区层。 */
function cwdOf(agent) {
    return cwdFromAgent(agent);
}
/* ------------------------------------------------------------------ *
 * 安装
 * ------------------------------------------------------------------ */
/**
 * 装好两个监听器。
 *
 * 新会话先 created 再 attach；同时监听工作区落盘事件，不在每步模型调用时扫盘。
 */
export function installHooks(ctx, options = {}) {
    const pathOptions = options.home === undefined ? {} : { home: options.home };
    /** 域开关：缺省视为启用。 */
    const isEnabled = options.enabled ?? (() => true);
    /** 降级提示只打一次：这些分支每次建会话都会走到，逐次刷日志没有信息量。 */
    const warned = new Set();
    /** 宿主是否支持过 `tools.restrict`。一旦确认支持就不再回退。 */
    let restrictFound = false;
    /** 最近一次按 agent 作用域做的能力探测：`support()` 在根作用域拿不到 subagents，只能沿用它的结论。 */
    let lastProbe;
    let lastErrorText;
    const warnOnce = (key, message) => {
        if (warned.has(key))
            return;
        warned.add(key);
        ctx.logger.warn('model-pack: ' + message);
    };
    const recordFailure = (agentId, error) => {
        lastErrorText = 'agent=' + agentId + ' 施加失败：' + String(error);
        ctx.logger.warn('model-pack: ' + lastErrorText);
    };
    /** 根 ctx 上的服务。取不到或取值抛错都按「没有」处理。 */
    const serviceOf = (name) => {
        try {
            return asRecord(ctx.get(name)) ?? undefined;
        }
        catch {
            return undefined;
        }
    };
    /** agent 作用域的服务。`restrict()` 与 `section()` 都必须用作用域实例。 */
    const scopedService = (agent, name) => {
        if (agent.ctx === undefined)
            return undefined;
        try {
            return asRecord(agent.ctx.get(name)) ?? undefined;
        }
        catch {
            return undefined;
        }
    };
    /**
     * 该 agent 所在的子智能体树是否开了团队模式。
     *
     * 团队开关挂在 root session 的 projection 上（`agentTeams.isEnabled`），不是工作区维度，
     * 所以只能按 agent 现问，不能按 pack 求值。取不到服务或调用抛错一律当「没开」：
     * 团队段只是纠偏，缺了不影响委派本身。
     */
    const teamEnabled = (agent) => {
        // `agentTeams` 是根级服务（TeamService.inject 里没有 scope 限定），不像 `subagents`
        // 那样挂在 delegation 组上。先问 agent 作用域，取不到再回退根 ctx——两处都试，
        // 免得宿主哪天把它挪进 preset 作用域时静默失效。
        const teams = scopedService(agent, 'agentTeams') ?? serviceOf('agentTeams');
        const isEnabled = teams?.['isEnabled'];
        if (typeof isEnabled !== 'function')
            return false;
        try {
            return isEnabled.call(teams, agent.raw) === true;
        }
        catch {
            return false;
        }
    };
    /**
     * 三种依赖在这里现组，每次重新取、不缓存——宿主 HMR 换服务后旧引用会指向死对象。
     *
     * `subagents` **必须从 agent 作用域取**：它由 delegation 组挂载，属于 preset/agent
     * 作用域，根 ctx 上根本没有。用根 ctx 取只会永远拿到 undefined，表现为
     * 「子代理插件明明装了，档位工具却从不注册、编排段从不注入」。
     */
    const tierDeps = (agent) => ({
        resolveFor: async () => {
            const loaded = await loadState(null, pathOptions);
            const scope = workspaceIndex(ctx).bySession(agent.session.header?.id ?? agent.id, cwdOf(agent));
            return resolve(scopedState(loaded, scope.legacyCwd, scope.workspaceId), scope.cwd);
        },
        llm: (scopedService(agent, 'llm') ?? serviceOf('llm')),
        subagents: scopedService(agent, 'subagents'),
        logger: { warn: (message) => ctx.logger.warn('model-pack: ' + message) },
    });
    /* ---------------------------------------------------------------- *
     * 会话路由（spec §6.1 第 1 步）
     * ---------------------------------------------------------------- */
    /**
     * 会话是否还是空白会话：没开过任何一轮，也没发过请求。
     *
     * 不能用 `model/selection` 当判据：宿主在**创建会话时**就写了一条初始选择
     * （实测序列 `session → permission/preset → sandbox/mode → approval/policy →
     * model/selection → agent/inbox/spliced → turn/start`），值就是当时的默认模型。
     * 把它当成「用户已经选过」，pack 对每个新建会话都不生效——正是最难看出来的那类 bug。
     *
     * 读不到事件接口时按「不是空白」处理：宁可少改一个会话，也不误改用户正在用的。
     * 兜底还有 select 自身的幂等短路（同一路由不会重复记录）。
     */
    const isBlank = (agent) => {
        const session = agent.session;
        const agents = serviceOf('agents');
        if (typeof agents?.['turnBoundaryOf'] === 'function') {
            try {
                const boundary = agents['turnBoundaryOf'].call(agents, session);
                return boundary?.openTurnStartSeq === null && boundary.lastTurn === 0;
            }
            catch {
                return false;
            }
        }
        const marks = (event) => {
            const type = asRecord(event)?.['type'];
            return typeof type === 'string' && CONTENT_MARKERS.includes(type);
        };
        if (typeof session.seq === 'number' && session.seq > 128)
            return false;
        if (typeof session.snapshotEvents === 'function') {
            let events;
            try {
                events = session.snapshotEvents();
            }
            catch (error) {
                warnOnce('session-read', '读取会话事件失败，本轮不改模型：' + String(error));
                return false;
            }
            if (Array.isArray(events))
                return !events.some(marks);
        }
        const at = session.eventAt;
        const length = session.seq;
        if (typeof at === 'function' && typeof length === 'number') {
            for (let seq = 0; seq < length; seq += 1) {
                try {
                    if (marks(at.call(session, seq)))
                        return false;
                }
                catch {
                    return false;
                }
            }
            return true;
        }
        return false;
    };
    /** 按 pack 的会话路由给 agent 换模型。返回是否真的施加过。 */
    const applySessionRoute = (agent, resolved, state) => {
        const route = resolved.pack.session ?? (state?.applied ? state.original : undefined);
        if (route === undefined)
            return false;
        // 有内容的会话不归插件管：模型选择已经写在它自己的日志里。
        if (!isBlank(agent))
            return false;
        const select = agent.model?.select;
        if (typeof select !== 'function') {
            warnOnce('no-select', '宿主的 agent.model.select 不可用，会话路由未注入');
            return false;
        }
        try {
            const current = agent.model?.current?.();
            // 用户已在官方选择器改过模型时不替他恢复旧值。
            if (state?.applied && current && (current.provider !== state.applied.provider ||
                current.model !== state.applied.model || current.reasoningEffort !== state.applied.reasoningEffort))
                return false;
            if (state && !state.applied)
                state.original = current;
            select.call(agent.model, selectionOf(route));
            if (state)
                state.applied = resolved.pack.session;
            return true;
        }
        catch (error) {
            // 失败要落到面板上：用户以为改成功了、模型却没变，是这类问题里最难查的一种。
            lastErrorText = 'agent=' + agent.id + ' 会话路由施加失败：' + String(error);
            ctx.logger.warn('model-pack: ' + lastErrorText);
            return false;
        }
    };
    /* ---------------------------------------------------------------- *
     * 档位与段（spec §6.1 第 2、3 步）
     * ---------------------------------------------------------------- */
    /**
     * 注册 `subagent_tier`、deny 官方 `subagent`、注入委派段。
     *
     * 三者的依赖方向是单向的：没有可用档位就什么都不做；注册返回 null（能力不足、
     * 重名、取不到 tools）就既不 deny 也不注入——段里提到的工具必须真的存在。
     */
    const applyTierAndSection = (agent, resolved, prompt, state) => {
        // 这几条失败路径都把原因写进 lastErrorText：面板上能直接看到「为什么没注入」，
        // 而不是只看到工具凭空消失。排障时最贵的一步永远是「不知道哪一步没走通」。
        // 没有可用档位是正常状态，不是施加失败：不写 lastError，否则面板会一直挂着
        // 一条假故障（lastError 成功后也不清空），真故障就混在里面看不出来了。
        if (describeTiers(resolved) === null)
            return;
        const deps = tierDeps(agent);
        const support = probeSupport(deps);
        // 面板的 support() 在根作用域上取不到 subagents，只能沿用它。
        lastProbe = support;
        if (!support.subagents || !support.agentOptions) {
            lastErrorText = '档位工具未注册：' + (support.reason ?? '宿主不支持按档位指定模型');
            return;
        }
        const disposeTool = registerTierTool(agent.raw, deps, support, resolved);
        if (disposeTool === null) {
            lastErrorText = '档位工具未注册：能力探测通过，但注册被宿主拒绝（详见日志）';
            return;
        }
        state.disposers.push(disposeTool);
        const tools = scopedService(agent, 'tools');
        const restrict = tools?.['restrict'];
        if (typeof restrict === 'function') {
            restrictFound = true;
            try {
                const disposeRestrict = restrict.call(tools, {
                    deny: [SUBAGENT_TOOL],
                });
                if (typeof disposeRestrict === 'function')
                    state.disposers.push(disposeRestrict);
            }
            catch (error) {
                // 官方工具名可能不在该 agent 的清单里（宿主对整批校验，一个未知名会让全部失败）。
                // 这里不重试也不回滚已注册的工具：功能少了屏蔽，比少了委派好。
                warnOnce('restrict', '屏蔽官方 subagent 失败，模型可能绕过档位：' + String(error));
            }
        }
        else {
            warnOnce('no-restrict', '宿主没有 tools.restrict()，subagent_tier 已注册但官方 subagent 未被屏蔽');
        }
        const section = delegationSection(resolved, prompt);
        if (section === null)
            return;
        const promptService = scopedService(agent, 'systemPrompt');
        const addSection = promptService?.['section'];
        if (typeof addSection !== 'function') {
            warnOnce('no-prompt', '宿主没有 systemPrompt.section()，委派段未注入');
            return;
        }
        try {
            const disposeSection = addSection.call(promptService, {
                name: section.name,
                order: DELEGATION_SECTION_ORDER,
                text: section.text,
            });
            if (typeof disposeSection === 'function')
                state.disposers.push(disposeSection);
        }
        catch (error) {
            warnOnce('section', '注入委派段失败：' + String(error));
        }
        // 团队纠偏段：官方 team:policy（order 600）让模型用 subagent 派成员，而上面刚 deny 了它。
        // 只在团队真的开启时非空；关闭时返回空串，宿主 renderPrompt 会把空段丢掉，不占 token。
        try {
            const disposeTeam = addSection.call(promptService, {
                name: TEAM_SECTION_NAME,
                order: TEAM_SECTION_ORDER,
                text: () => (teamEnabled(agent) ? TEAM_SECTION_TEXT : ''),
            });
            if (typeof disposeTeam === 'function')
                state.disposers.push(disposeTeam);
        }
        catch (error) {
            warnOnce('team-section', '注入团队纠偏段失败：' + String(error));
        }
    };
    /* ---------------------------------------------------------------- *
     * 施加
     * ---------------------------------------------------------------- */
    // 一个 profile 三份文件。最近读到的快照供 attach 同步使用，不把会话归属缓存在目录上。
    let latest;
    const land = (agent, state, loaded, scope, rewrite) => {
        const resolved = resolve(scopedState(loaded, scope.legacyCwd, scope.workspaceId), scope.cwd);
        state.scopeKey = JSON.stringify([scope.workspaceId, scope.legacyCwd]);
        const sessionKey = JSON.stringify(resolved.pack.session ?? null);
        if (rewrite && state.sessionKey !== sessionKey)
            applySessionRoute(agent, resolved, state);
        state.sessionKey = sessionKey;
        // 描述、枚举、段文本、deny 必须一起切换；无可用档时恢复官方 subagent。
        const tierKey = JSON.stringify([resolved.pack.tiers, loaded.prompts]);
        if (tierKey === state.tierKey)
            return;
        releaseEffects(state);
        applyTierAndSection(agent, resolved, resolvePrompt(loaded.prompts), state);
        state.tierKey = tierKey;
    };
    const applyOne = async (agent, state, options) => {
        // 域被关掉：撤掉该 agent 上已注入的工具与段，并忘掉这份记账；
        // 重开时由 reapply 走 bootstrap 重新施加。会话里已写过的模型路由不回滚——
        // 那是用户/会话历史的一部分，不是本域还活着的副作用。
        //
        // 必须连表项一起忘掉：留着的话重开时 `prepare` 看到「已有」就跳过，已有会话
        // 永远补不回来。
        if (!isEnabled()) {
            lifecycle.release(agent.id);
            return;
        }
        const cwd = cwdOf(agent);
        const loaded = await loadState(null, pathOptions);
        // 读盘期间该 agent 可能已被销毁（`disposed` 先删了表项）。此时再注册工具或注入段，
        // disposer 会挂到一个已删除的 state 上，永不释放。校验身份，不等就放弃。
        if (lifecycle.stateOf(agent.id) !== state)
            return;
        const scope = workspaceIndex(ctx).bySession(agent.session.header?.id ?? agent.id, cwd);
        if (cwd === null && !scope.workspaceId) {
            warnOnce('no-cwd', 'agent 缺少 cwd，按空 pack 运行');
            return;
        }
        latest = loaded;
        land(agent, state, loaded, scope, options.rewriteSelection);
    };
    /**
     * per-agent 生命周期。编排在 `src/core/lifecycle.ts`，这里只交本域的落地与撤销。
     *
     * 三条纪律留在这里：
     * - 重复 `created` 直接跳过（再施加一次会撞工具重名，第二次注册失败、disposers 为空，
     *   却把第一次登记的释放器覆盖掉）；
     * - 子智能体不碰；
     * - 只有新建的会话改写路由，补施加与重算都不碰（已有会话的模型是用户的选择）。
     */
    const lifecycle = createAgentLifecycle({
        name: 'model-pack',
        logger: ctx.logger,
        agents: () => serviceOf('agents'),
        agentOf: (payload) => {
            const record = asRecord(payload);
            if (record === null) {
                warnOnce('payload', 'agent/created 负载形状不符，跳过');
                return null;
            }
            const agent = asAgentLike(record['agent']);
            if (agent === null)
                warnOnce('payload', 'agent/created 负载缺少 agent，跳过');
            return agent;
        },
        prepare: (agent, has) => {
            // 插件重载时 bootstrap 可能已经为同一 agent 建过 state：再施加一次会撞工具重名。
            if (has(agent.id))
                return null;
            // 子智能体的路由由父级在创建前捕获，这里插手会与 dsh-subagent 打架。
            if (agent.session.header?.origin === 'subagent')
                return null;
            return { id: agent.id, disposers: [] };
        },
        apply: async (state, agent, origin) => {
            try {
                // 创建与恢复一视同仁地重挂工具与段；只有**新建**的会话改写路由。
                await applyOne(agent, state, { rewriteSelection: origin === 'created' });
            }
            catch (error) {
                // 事件监听器抛错会让会话创建失败（宿主红线），所以在域内就吞掉，并把原因
                // 留给面板（`lastError`）。
                recordFailure(agent.id, error);
            }
        },
        dispose: releaseEffects,
    });
    /* ---------------------------------------------------------------- *
     * 生命周期
     * ---------------------------------------------------------------- */
    const offs = [];
    let scheduled;
    const workspaceChanged = (payload) => {
        const change = asRecord(payload);
        if (change?.['domain'] !== 'workspace' || !latest || !isEnabled())
            return;
        // domain/changed 在 entity.record 替换前就可能发出。attach 用已落盘的名单同步纠正，
        // 下一轮事件循环再统一处理 detach、删除、增删同目录工作区及环境主目录变化。
        if (!scheduled)
            scheduled = setImmediate(() => {
                scheduled = undefined;
                if (!latest || !isEnabled())
                    return;
                const index = workspaceIndex(ctx);
                for (const state of lifecycle.values()) {
                    const agent = lifecycle.agentOfId(state.id);
                    if (!agent)
                        continue;
                    const scope = index.bySession(agent.session.header?.id ?? agent.id, cwdOf(agent));
                    if (state.scopeKey === JSON.stringify([scope.workspaceId, scope.legacyCwd]))
                        continue;
                    try {
                        land(agent, state, latest, scope, true);
                    }
                    catch (error) {
                        recordFailure(state.id, error);
                    }
                }
            });
        const ids = asRecord(change['value'])?.['sessionIds'];
        if (change['table'] !== 'workspaces' || !Array.isArray(ids) || typeof change['key'] !== 'string')
            return;
        const row = workspaceIndex(ctx).byId(change['key']);
        if (!row)
            return;
        const members = new Set(ids);
        for (const state of lifecycle.values()) {
            const agent = lifecycle.agentOfId(state.id);
            if (!agent || !members.has(agent.session.header?.id ?? agent.id))
                continue;
            const scope = normalizeCwd(cwdOf(agent)) === row.legacyCwd ? row : { ...row, legacyCwd: null };
            if (state.scopeKey === JSON.stringify([scope.workspaceId, scope.legacyCwd]))
                continue;
            try {
                land(agent, state, latest, scope, true);
            }
            catch (error) {
                recordFailure(state.id, error);
            }
        }
    };
    // 事件名必须带斜杠，与宿主 emit 的字符串逐字一致；写成点号不会报错，也永远不会被调用。
    try {
        offs.push(ctx.on('agent/created', lifecycle.created));
        offs.push(ctx.on('agent/disposed', lifecycle.disposed));
        offs.push(ctx.on('domain/changed', workspaceChanged));
    }
    catch (error) {
        ctx.logger.warn('model-pack: 订阅会话事件失败，pack 绑定不会在新建会话时生效：' + String(error));
    }
    const stopAll = () => {
        if (scheduled)
            clearImmediate(scheduled);
        latest = undefined;
        for (const off of offs.splice(0)) {
            try {
                off();
            }
            catch {
                // 退订失败不影响后续释放。
            }
        }
        lifecycle.releaseAll();
    };
    /**
     * 用户改了 pack：把所有空白会话的模型位改成新求值出来的路由。
     *
     * 已开过轮次的会话只更新委派工具与段；不重写主模型。
     */
    const refreshBlankSessions = async () => {
        let list = [];
        try {
            const agents = serviceOf('agents');
            const raw = typeof agents?.['list'] === 'function' ? agents['list'].call(agents) : [];
            list = Array.isArray(raw) ? raw : [];
        }
        catch {
            return;
        }
        const loaded = await loadState(null, pathOptions);
        if (!isEnabled())
            return;
        latest = loaded;
        const index = workspaceIndex(ctx);
        for (const entry of list) {
            let agent = null;
            try {
                agent = asAgentLike(entry);
                if (agent === null)
                    continue;
                if (agent.session.header?.origin === 'subagent')
                    continue;
                const cwd = cwdOf(agent);
                const scope = index.bySession(agent.session.header?.id ?? agent.id, cwd);
                if (cwd === null && !scope.workspaceId)
                    continue;
                const state = lifecycle.stateOf(agent.id);
                if (state)
                    land(agent, state, loaded, scope, true);
                else
                    applySessionRoute(agent, resolve(scopedState(loaded, scope.legacyCwd, scope.workspaceId), scope.cwd));
            }
            catch (error) {
                lastErrorText = 'agent=' + (agent?.id ?? '?') + ' 切 pack 后重施加失败：' + String(error);
                ctx.logger.warn('model-pack: ' + lastErrorText);
            }
        }
    };
    const support = () => {
        let restrict = restrictFound;
        if (!restrict) {
            const root = serviceOf('tools');
            restrict = typeof root?.['restrict'] === 'function';
        }
        // support() 在根作用域上，拿不到 subagents；沿用最近一次按 agent 作用域做的探测。
        //
        // 没有历史探测时按「可用」放行，而不是「不可用」：面板拿这一格决定是否禁用
        // 档位编辑，判成 false 会让用户「没开会话就配不了 pack」。真正的可用性在
        // agent/created 时按会话判断，那时才是唯一有意义的时点。
        const probe = lastProbe ?? { subagents: true, agentOptions: true };
        return {
            // 第一格是「档位委派能不能工作」：服务在但 provider 不支持 agentOptions 时同样不可用。
            subagents: probe.subagents && probe.agentOptions,
            restrict,
            ...(probe.reason === undefined ? {} : { reason: probe.reason }),
        };
    };
    return {
        // 插件重载后补一次施加：已有会话不会再收到 `agent/created`，不补的话它们会一直没有
        // `subagent_tier` 与委派段。编排在 core 的 `lifecycle`。
        bootstrap: () => lifecycle.bootstrap(),
        /** 按当前开关重新落地：开着就补施加，关着就把已登记的全部释放。 */
        async reapply() {
            if (isEnabled()) {
                // 只补新增：已有会话的模型是用户的选择，插件无权改写。
                await lifecycle.bootstrap();
                return;
            }
            lifecycle.releaseAll();
        },
        refreshBlankSessions,
        stopAll,
        support,
        lastError: () => lastErrorText,
    };
}
