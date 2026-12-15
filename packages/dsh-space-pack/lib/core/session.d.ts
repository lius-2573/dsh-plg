/**
 * 路由层需要的最小 ctx 面。
 *
 * `label` 是包名，只用于日志前缀：core 不知道自己在为哪个插件服务，而「哪个插件在
 * 泄漏」是诊断时第一个要回答的问题。它由各包的 `index.ts` 从 `export const name`
 * 传入，不在调用点重复写——第五个包忘了传会编译报错，而不是静默记错前缀。
 */
export interface RouteContext {
    get(name: string): unknown;
    logger: {
        warn(message: string): void;
    };
    readonly label: string;
}
/**
 * 一次会话解析的结论。
 *
 * 可辨识联合：`live: true` 时 `agent` 一定在，`live: false` 时一定不在。
 * 调用方不需要再记「非 live 时 agent 是 undefined」这条隐式约定——类型系统挡住误用。
 */
export type SessionResolution = {
    readonly live: true;
    readonly cwd: string;
    readonly agent: unknown;
} | {
    readonly live: false;
    readonly cwd: string;
};
/**
 * 把 `sessionId` 解析成工作目录与它的 live Agent。
 *
 * `agent` 必须是 `agents.get()` 返回的**对象本体**：`dsh-scope` 按对象身份查
 * 作用域链，形状相同的替身查不到 agent 层，清单会静默退化成 global 层。
 *
 * 先问 live Agent，再退回 `sessionQuery` 的只读观察（后者没有 scope，只能给出 cwd）。
 * 两条路径都失败时返回 `null`，由调用方决定报错还是降级。
 */
export declare function resolveSession(ctx: RouteContext, sessionId: string): Promise<SessionResolution | null>;
