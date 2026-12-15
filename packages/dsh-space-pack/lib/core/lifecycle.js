/**
 * per-agent 生命周期的骨架。
 *
 * 四个域的 `hooks.ts` 各写一遍同一段编排：一张 per-agent 表（外加「哪一格属于哪个
 * agent」）、两个事件入口、「枚举活 agent 补施加」、「全表重算」、「全释放」。落地
 * 内容（注册遮蔽副本、限制工具、选会话路由、注册名册段）一个字节都不共享，所以它们
 * 仍留在各域的 `apply` 里。
 *
 * ## 它保证什么
 *
 * 三件容易漏掉、漏了就静默坏的事：
 *
 * 1. **事件监听器不抛**。`agent/created` 是 serial 派发，监听器抛错会让会话创建失败
 *    （仓库红线）。
 * 2. **单个 agent 失败不影响其余**。补施加与重算都逐个体降级。
 * 3. **异步落地期间 agent 被销毁时，不再往旧 state 上挂资源**。`apply` 里 await 过
 *    读盘之后 agent 可能已经没了；骨架在登记后把「表里这一格还是不是我」的问法交给
 *    域（`stateOf`），域据此放弃。
 *
 * ## 它不保证什么
 *
 * - **域关闭的语义**：留在各域的 `apply` 里。model 关掉域时删表项（「关掉等于忘掉」），
 *   skill 只释放并清零计划键（「重开接着用」），两者都成立。
 * - **计划去重**：留在各域的 `apply` 里。三域的计划键规则不同（JSON 数组、join、
 *   三元组），且去重要与「上一轮有没有成功」耦合。
 * - **`reapply` 的语义**：只提供 `bootstrap` 与 `applyAll` 两个原语，各域自己组合。
 *   model 的 `reapply` 故意只补新增（已有会话的模型是用户的选择），skill 的要先等
 *   在飞的那一轮收尾——这两种都不是骨架该猜的。
 *
 * 边界见 docs/adr/0007 与 docs/adr/0035。
 */
/** 是不是一个 Promise。宿主返回的 disposer 可能是同步函数，也可能返回 Promise。 */
function isThenable(value) {
    return typeof value === 'object' && value !== null && 'catch' in value;
}
export function createAgentLifecycle(options) {
    const { name, logger } = options;
    /** 状态表。 */
    const states = new Map();
    /**
     * 状态属于哪个 agent。
     *
     * 单独一张表，而不是要求 state 里带 agent：model 的 state 只有一串 disposer，
     * 没有 agent，它的 `reapply` 因此只能重新枚举 live Agent 才拿得到 agent。
     * 骨架记住这一层，四个域就都不必在自己身上再存一份。
     */
    const owners = new Map();
    const stateOf = (agentId) => states.get(agentId);
    const agentOfId = (agentId) => owners.get(agentId);
    const values = () => states.values();
    /**
     * 给一个 agent 建状态并施加一次。
     *
     * 先 `prepare`（域在这里决定重建还是跳过），再释放旧的，最后登记并施加。顺序不能
     * 反：`prepare` 的 `has` 要看的是**这一轮开始前**的表，释放提前会让两个域都变成
     * 「总是重建」。
     */
    const land = async (agent, origin) => {
        const state = options.prepare(agent, (id) => states.has(id));
        if (state === null)
            return;
        const previous = states.get(agent.id);
        if (previous !== undefined) {
            // `prepare` 决定重建：先把上一轮的资源撤掉，否则注册表里会留下没人能释放的第二份。
            states.delete(agent.id);
            owners.delete(agent.id);
            try {
                await options.dispose(previous, agent);
            }
            catch (error) {
                logger.warn(`${name}: 释放上一轮资源失败（agent=${agent.id}）：${String(error)}`);
            }
        }
        states.set(agent.id, state);
        owners.set(agent.id, agent);
        await options.apply(state, agent, origin);
    };
    const bootstrap = async () => {
        let list = [];
        try {
            const agents = options.agents();
            if (agents === undefined || typeof agents.list !== 'function') {
                logger.warn(`${name}: agents 服务没有 list()，已有会话不会被补施加`);
                return;
            }
            const raw = agents.list.call(agents);
            list = Array.isArray(raw) ? raw : [];
        }
        catch (error) {
            logger.warn(`${name}: 补施加时枚举 live Agent 失败：${String(error)}`);
            return;
        }
        for (const raw of list) {
            // 列表元素是 agent 本体，事件负载是 `{ agent }`：包一层让域只实现一种形状。
            const agent = options.agentOf({ agent: raw });
            if (agent === null)
                continue;
            try {
                await land(agent, 'bootstrap');
            }
            catch (error) {
                logger.warn(`${name}: 补施加失败（agent=${agent.id}）：${String(error)}`);
            }
        }
    };
    const applyAll = async () => {
        const entries = [...owners.entries()];
        await Promise.all(entries.map(async ([id, agent]) => {
            const state = states.get(id);
            // 表可能在这一轮里被 disposed 清掉；拿不到就跳过。
            if (state === undefined)
                return;
            try {
                await options.apply(state, agent, 'reapply');
            }
            catch (error) {
                logger.warn(`${name}: 重算失败（agent=${id}）：${String(error)}`);
            }
        }));
    };
    const created = async (payload) => {
        // 这个事件的监听器会决定会话能否创建成功，所以整条路径吞掉降级。
        let agent = null;
        try {
            agent = options.agentOf(payload);
            if (agent === null) {
                logger.warn(`${name}: agent/created 负载形状不符，跳过`);
                return;
            }
            await land(agent, 'created');
        }
        catch (error) {
            logger.warn(`${name}: agent/created 落地失败（agent=${agent?.id ?? '?'}）：${String(error)}`);
        }
    };
    const release = (agentId) => {
        const state = states.get(agentId);
        const agent = owners.get(agentId);
        if (state === undefined || agent === undefined)
            return;
        // 先删表再释放：释放期间若有事件进来，看到的是空表，不会二次释放同一格。
        states.delete(agentId);
        owners.delete(agentId);
        try {
            const result = options.dispose(state, agent);
            if (isThenable(result)) {
                void result.catch((error) => {
                    logger.warn(`${name}: 释放失败（agent=${agentId}）：${String(error)}`);
                });
            }
        }
        catch (error) {
            logger.warn(`${name}: 释放失败（agent=${agentId}）：${String(error)}`);
        }
    };
    const disposed = (payload) => {
        let agent = null;
        try {
            agent = options.agentOf(payload);
        }
        catch {
            return;
        }
        if (agent === null)
            return;
        release(agent.id);
    };
    const releaseAll = () => {
        for (const id of [...owners.keys()])
            release(id);
    };
    return { bootstrap, applyAll, created, disposed, releaseAll, release, stateOf, agentOfId, values };
}
