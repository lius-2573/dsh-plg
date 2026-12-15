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
/** agent 的最小面。各域用更宽的类型（带 raw / session / ctx）实例化。 */
export interface LifecycleAgent {
    readonly id: string;
}
/**
 * 这次施加是被谁触发的。
 *
 * - `created`：`agent/created`，新建或恢复的会话。
 * - `bootstrap`：插件重载后补施加，针对**已存在**的会话。
 * - `reapply`：策略变更后的全表重算。
 *
 * model 域靠它区分「要不要改写会话路由」：新会话可以，已有会话不行（那是用户的选择）。
 */
export type LifecycleOrigin = 'created' | 'bootstrap' | 'reapply';
/** 取 agents 服务的最小面。 */
export interface AgentsFace {
    list?: () => unknown;
}
export interface LifecycleOptions<A extends LifecycleAgent, S> {
    /** 日志前缀，例如 `dsh-skill-pack`。 */
    readonly name: string;
    readonly logger: {
        warn(message: string): void;
    };
    /**
     * 取 agents 服务。
     *
     * 返回 undefined 或没有 `list()` 时 `bootstrap` 只 warn 并返回：调用点已经用
     * `inject(['agents'])` 等到就绪，走到那一步说明服务在册却没有枚举面。
     */
    agents(): AgentsFace | undefined;
    /**
     * 从事件负载里取 agent。
     *
     * 骨架在 `bootstrap` 里会把每个列表元素包成 `{ agent: raw }` 再交进来，所以实现
     * 只需要处理一种形状：负载上的 `agent` 字段。
     */
    agentOf(payload: unknown): A | null;
    /**
     * 为这个 agent 准备状态；返回 `null` 表示这一轮跳过。
     *
     * `has` 查表里是否已有该 agent：
     * - 返回非 `null` 时骨架会先 `dispose` 旧的、再登记新的（skill 的「重复 created
     *   要重建」，因为宿主可能对同一个 id 再发一次）；
     * - 返回 `null` 就是「跳过」（model 的「重复 created 不动」，再施加一次会撞工具
     *   重名，第二次注册失败却把第一次登记的释放器覆盖掉）。
     */
    prepare(agent: A, has: (id: string) => boolean): S | null;
    /** 施加一次。骨架保证调用时表里这一格就是这个 state。 */
    apply(state: S, agent: A, origin: LifecycleOrigin): Promise<void>;
    /** 撤销这个 agent 的资源。必须幂等。 */
    dispose(state: S, agent: A): void | Promise<void>;
}
export interface DomainLifecycle<A extends LifecycleAgent, S> {
    /** 枚举 live Agent，对表里还没有的建状态并施加。失败逐个降级。 */
    bootstrap(): Promise<void>;
    /** 对表里每个 agent 施加一次，并发，单个失败不影响其余。 */
    applyAll(): Promise<void>;
    /** `agent/created` 的入口，由各域自己 `ctx.on` 注册。 */
    created(payload: unknown): Promise<void>;
    /** `agent/disposed` 的入口。 */
    disposed(payload: unknown): void;
    /** 清空两张表并逐个 `dispose`。不碰域自己的订阅与缓存。 */
    releaseAll(): void;
    /**
     * 释放并忘掉一个 agent。
     *
     * 给「域被关掉」用：model 关掉域时要把这一格忘掉，否则重开时 `prepare` 看到
     * 表里已有就跳过，已有会话永远补不回来。
     */
    release(agentId: string): void;
    stateOf(agentId: string): S | undefined;
    /** 这一格对应的 agent；`applyAll` 之外需要按 id 取 agent 时用。 */
    agentOfId(agentId: string): A | undefined;
    /** 表里全部状态，顺序即登记顺序。 */
    values(): Iterable<S>;
}
export declare function createAgentLifecycle<A extends LifecycleAgent, S>(options: LifecycleOptions<A, S>): DomainLifecycle<A, S>;
