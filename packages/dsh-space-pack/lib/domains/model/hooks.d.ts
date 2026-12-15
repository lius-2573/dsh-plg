/**
 * 编排层：把三个纯模块接到宿主上（spec §6.1）。
 *
 * 这一层只做四件事：读会话身份、按 cwd 求值 pack、按固定顺序落三条副作用、
 * 登记释放器。所有判定都不在这里——档位、描述、段文本、路由由纯模块给。
 *
 * 顺序是硬约束（spec §6.1）：**先注册工具，注册成功才 deny 官方 subagent，再注入段**。
 * 反过来一旦注册失败，模型会两个工具都没有，彻底失去委派能力。
 *
 * 失败一律只 `logger.warn` 并留一条 `lastError`：`agent/created` 是 serial 派发，
 * 监听器抛错会让会话创建失败。
 */
import type { SupportView } from './routes.js';
/** 宿主 ctx 的最小面：订阅、纳管、取服务、记日志。 */
export interface PluginContext {
    on(event: string, listener: (...args: never[]) => unknown): () => void;
    effect(callback: () => unknown): unknown;
    get(name: string): unknown;
    logger: {
        info(message: string): void;
        warn(message: string): void;
    };
}
export interface HooksHandle {
    /** 插件重载后补施加：已有会话不会再收到 `agent/created`。 */
    bootstrap(): Promise<void>;
    /** 按当前域开关重新落地：开着补施加，关着释放已登记的工具与段。 */
    reapply(): Promise<void>;
    /** 切 pack 之后把空白会话的模型位改成新路由；有轮次的会话不动。 */
    refreshBlankSessions(): Promise<void>;
    /** 退订全部事件并释放全部登记项。幂等。 */
    stopAll(): void;
    /** 面板用的两格探测结果。 */
    support(): SupportView;
    /** 最近一次失败原因（含原始错误文本）；成功后不清空，供面板显示。 */
    lastError(): string | undefined;
}
export interface HooksOptions {
    /** 全局层根目录；只给测试用，生产路径走 `dshHomePath`。 */
    readonly home?: string;
    /** 域开关：返回 false 时不接管新建会话，并撤掉已注入的工具与段。 */
    readonly enabled?: () => boolean;
}
/**
 * 装好两个监听器。
 *
 * 只订阅 `agent/created` 与 `agent/disposed`：`agent/created` 是 serial 派发，
 * 必然早于该 agent 的首次装配，不需要 `agent/pre-step` 每步重算。
 */
export declare function installHooks(ctx: PluginContext, options?: HooksOptions): HooksHandle;
