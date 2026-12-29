/**
 * 面板数据路由：`POST /api/model-pack/{read,apply}`。
 *
 * 两个处理函数只依赖注入进来的 `RouteDeps`，不读宿主 ctx、不 import policy 的运行时：
 * 这样它们能在 `node --test` 下用真的 policy 函数加一个临时 home 完整跑通。
 * 注册动作（取 `connection.fetch.register`、生命周期 disposer）留在编排层。
 *
 * 一条硬约束：**HTTP 状态恒为 200**，错误只走信封里的 `code`。
 * 前端只认信封；非 2xx 会让它丢掉 body，面板就只剩一句「请求失败」。
 */
import { parseCommands as parseCommandsTable, resolveSession } from '../../core/index.js';
import { OPS } from './ops.js';
import { normalizeCwd } from './pack.js';
import { validId, workspaceIndex } from './workspace.js';
/** 路径。宿主按完整 pathname 匹配，`/api` 前缀不能省。 */
export const ROUTES = {
    read: '/api/model-pack/read',
    apply: '/api/model-pack/apply',
};
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** 日志失败不该拖垮一次响应：宿主 logger 在卸载中途可能已经不可用。 */
function warn(deps, message) {
    try {
        deps.logger.warn(message);
    }
    catch {
        // 吞掉：调用方已经在返回一个错误信封，没有第二条通道可走。
    }
}
function internal(deps, action, error) {
    warn(deps, 'model-pack: ' + action + '失败：' + String(error));
    return { ok: false, error: { code: 'internal', message: action + '失败：' + String(error) } };
}
function badRequest(message) {
    return { ok: false, error: { code: 'bad-request', message } };
}
/**
 * 取入参里的 cwd。
 *
 * 缺省、`null`、空白都表示「不回读任何工作区的绑定」——工作区粒度需要目录，
 * 没有目录就没有那一条绑定。非字符串是坏请求：静默当 null 会让 UI 以为已经绑定，
 * 实际回读的是全局视图。
 *
 * 写入本身不依赖它：`bind` 自带 cwd。
 */
function readCwd(body) {
    const raw = body?.['cwd'];
    if (raw === undefined || raw === null)
        return { ok: true, cwd: null };
    if (typeof raw !== 'string')
        return { ok: false, message: 'cwd 必须是字符串' };
    // 空白串按缺省处理，但路径本身原样保留：目录名尾部的空白不归我们修剪。
    if (raw.trim() === '')
        return { ok: true, cwd: null };
    return { ok: true, cwd: raw };
}
function buildData(deps, cwd, state) {
    const record = isRecord(state) ? state : {};
    const overrides = isRecord(record['prompts']) ? record['prompts'] : { tiers: {} };
    return {
        state,
        resolved: deps.resolve(state, cwd),
        prompts: {
            effective: deps.resolvePrompt(overrides),
            builtin: deps.builtinPrompt(),
            overrides,
        },
        support: deps.support(),
        // JSON 里 undefined 会让键直接消失；统一成 null，前端只需判真假。
        lastError: deps.lastError() ?? null,
    };
}
/**
 * ID 绑定、会话弹层、旧客户端使用同一份工作区快照。先检查整批，再试算/落盘。
 * 显式 sessionId 不能用另一会话或前端猜测的目录替代；防止弹层打开后移动会话误写。
 */
async function request(deps, body, commands) {
    const cwdResult = readCwd(body);
    if (!cwdResult.ok)
        return badRequest(cwdResult.message);
    const sessionId = body?.['sessionId'];
    const workspaceId = body?.['workspaceId'];
    if (sessionId !== undefined && !validId(sessionId))
        return badRequest('sessionId 必须是有效 ID');
    if (workspaceId !== undefined && !validId(workspaceId))
        return badRequest('workspaceId 必须是有效 ID');
    let cwd = cwdResult.cwd;
    if (sessionId !== undefined && deps.context) {
        const ctx = deps.context;
        const session = await resolveSession({ get: key => ctx.get(key), logger: deps.logger, label: 'model-pack' }, sessionId);
        if (!session)
            return { ok: false, error: { code: 'unknown-session', message: '未知会话：' + sessionId } };
        cwd = session.cwd;
    }
    const index = workspaceIndex(deps.context);
    const target = (id, path) => {
        if (id === undefined)
            return index.byDirectory(path);
        const row = index.byId(id);
        if (!row || (path !== null && normalizeCwd(path) !== normalizeCwd(row.cwd)))
            return undefined;
        return row;
    };
    const scope = sessionId !== undefined ? index.bySession(sessionId, cwd) : target(workspaceId, cwd);
    if (!scope || (workspaceId !== undefined && scope.workspaceId !== workspaceId))
        return badRequest('工作区已变更，请刷新后重试');
    const checked = [];
    for (const command of commands ?? []) {
        if (command.op !== 'bind') {
            checked.push(command);
            continue;
        }
        const row = target(command.workspaceId, command.cwd ?? null);
        if (!row || (!row.workspaceId && !row.legacyCwd))
            return badRequest('工作区不存在或目录不唯一，请按工作区 ID 绑定');
        if (sessionId !== undefined && (scope.workspaceId !== row.workspaceId || (!row.workspaceId && scope.legacyCwd !== row.legacyCwd))) {
            return badRequest('会话已不属于这个工作区，请重新打开面板');
        }
        checked.push(row.workspaceId ? { op: 'bind', workspaceId: row.workspaceId, packId: command.packId } : command);
    }
    const dryRun = body?.['dryRun'] === true;
    const state = commands === undefined ? await deps.loadState(scope.legacyCwd, scope.workspaceId)
        : dryRun ? await deps.previewCommands(scope.legacyCwd, checked, scope.workspaceId)
            : await deps.applyCommands(scope.legacyCwd, checked, scope.workspaceId);
    if (!dryRun && state.written === false) {
        const detail = state.warnings?.join('；') ?? '';
        return { ok: false, error: { code: 'internal', message: '写入模型配置失败：' + (detail || '未知原因') } };
    }
    return { ok: true, value: { ...buildData(deps, scope.cwd, state), workspace: scope,
            ...(sessionId === undefined && index.rows ? { workspaces: index.rows } : {}) } };
}
/** POST /api/model-pack/read：{ cwd? } → 状态 + 求值结果 + 探测 + 上一次失败原因。 */
export async function handleRead(deps, body) {
    try {
        return await request(deps, body);
    }
    catch (error) {
        return internal(deps, '读取模型配置', error);
    }
}
/**
 * POST /api/model-pack/apply：{ cwd?, commands, dryRun? } → 同一份视图。
 *
 * 设置页的 bind 自带 workspaceId；会话弹层额外提交 sessionId 做归属复核。
 *
 * `dryRun: true` 只把命令应用在内存里并返回同样的视图，不写盘、不重新落地。
 * 面板的待保存改动每一步都用它渲染「改了之后会是什么样」。
 */
export async function handleApply(deps, body) {
    try {
        const parsed = parseCommandsTable(body?.['commands'], OPS);
        if (!parsed.ok)
            return badRequest(parsed.message);
        return await request(deps, body, parsed.commands);
    }
    catch (error) {
        return internal(deps, '写入模型配置', error);
    }
}
