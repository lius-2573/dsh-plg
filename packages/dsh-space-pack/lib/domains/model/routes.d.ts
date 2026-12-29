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
import type { PackCommand } from './policy.js';
import { type RegistryContext } from './workspace.js';
/** 错误码与信封同其余三个包，定义在 `src/core`（见 ADR-0007）。 */
export type { Envelope, ErrorCode };
import type { Envelope, ErrorCode } from '../../core/index.js';
/**
 * 能力探测结果（spec §6.4）。
 *
 * `subagents` 为假时面板整块置灰；`restrict` 为假时仍注册工具但保留官方
 * `subagent`，面板标红提示「官方工具未被屏蔽，模型可能绕过档位」。
 * `reason` 是给人看的原始原因，没有缺失时不存在。
 */
export interface SupportView {
    readonly subagents: boolean;
    readonly restrict: boolean;
    readonly reason?: string;
}
/**
 * 路由需要的全部副作用。
 *
 * 全部注入，且形状刻意比 policy 的签名宽（`unknown`）：路由只搬数据，不解释它。
 * `resolve` 与 `support` 是同步的——它们只读内存里的状态与探测结果。
 */
export interface RouteDeps {
    context?: RegistryContext;
    loadState(cwd: string | null, workspaceId?: string): Promise<unknown>;
    applyCommands(cwd: string | null, commands: readonly PackCommand[], workspaceId?: string): Promise<unknown>;
    /**
     * 试算：把命令应用在内存里，返回同一份视图但不落盘、也不触发重新落地。
     * 面板的待保存改动每一步都用它渲染「改了之后会是什么样」。
     */
    previewCommands(cwd: string | null, commands: readonly PackCommand[], workspaceId?: string): Promise<unknown>;
    resolve(state: unknown, cwd: string | null): unknown;
    /**
     * 逐键合并提示词覆盖与内置，返回生效值。
     *
     * 读文件由 loadState 一并完成；这里只做合并，路由不必知道文件在哪。
     */
    resolvePrompt(overrides: unknown): unknown;
    /** 内置提示词。面板拿它与生效值比对，标出哪些键是用户覆盖。 */
    builtinPrompt(): unknown;
    support(): SupportView;
    lastError(): string | undefined;
    logger: {
        warn(message: string): void;
    };
}
/** 路径。宿主按完整 pathname 匹配，`/api` 前缀不能省。 */
export declare const ROUTES: {
    read: string;
    apply: string;
};
/** POST /api/model-pack/read：{ cwd? } → 状态 + 求值结果 + 探测 + 上一次失败原因。 */
export declare function handleRead(deps: RouteDeps, body: Record<string, unknown> | null): Promise<Envelope>;
/**
 * POST /api/model-pack/apply：{ cwd?, commands, dryRun? } → 同一份视图。
 *
 * 设置页的 bind 自带 workspaceId；会话弹层额外提交 sessionId 做归属复核。
 *
 * `dryRun: true` 只把命令应用在内存里并返回同样的视图，不写盘、不重新落地。
 * 面板的待保存改动每一步都用它渲染「改了之后会是什么样」。
 */
export declare function handleApply(deps: RouteDeps, body: Record<string, unknown> | null): Promise<Envelope>;
