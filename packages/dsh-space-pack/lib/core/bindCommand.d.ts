/**
 * 一条 `/sp`：按域把当前工作区绑到某张 pack。
 *
 * 四域各自的读写入口由 `BindDomain` 注入，core 只做解析、清单、`default` 解绑、
 * 写后复核与结果文本。取舍见 ADR-0025（取代 ADR-0022 的「一域一条命令」）。
 *
 * 刻意不认识各域条目形状（skill 的 items、mcp 的 rows、model 的 session/tiers）：
 * `view` 与 `apply` 由各域实现，core 只按字段用。
 */
/** 四个域的稳定 id，同时是命令的子命令名。 */
export type BindDomainId = 'mcp' | 'skill' | 'model' | 'plugin';
/** 一个候选 pack。 */
export interface BindChoice {
    readonly id: string;
    readonly name: string;
    readonly builtin: boolean;
    /** 相对 `default` 的差异摘要（已按 `SUMMARY_LIMIT` 折叠）；空串表示与默认一致。 */
    readonly summary: string;
}
/** 一次读取给出的绑定视图。各域自己拼，core 只按字段用。 */
export interface BindView {
    readonly workspaceLabel?: string;
    /** 该 cwd 的原始绑定 id；未绑定为 `null`。可能悬空。 */
    readonly binding: string | null;
    /** 生效的 pack id；未绑定或悬空时是 `default`。 */
    readonly packId: string;
    readonly choices: readonly BindChoice[];
}
/** 各域 `apply` 的结论。写失败一律走 `warnings`，不抛。 */
export interface BindOutcome {
    readonly warnings: readonly string[];
}
/** 一个域交给命令面的读写入口。 */
export interface BindDomain {
    readonly id: BindDomainId;
    /** 成功后补一句（model 的「只对新会话生效」）。 */
    readonly note?: string;
    readonly view: (cwd: string, sessionId?: string) => Promise<BindView>;
    /** 写盘 + 各域自己的写后动作。失败不抛，只记 `warnings`。 */
    readonly apply: (cwd: string, packId: string | null, sessionId?: string) => Promise<BindOutcome>;
}
/**
 * 补全树的活句柄。
 *
 * 命令面要能打到补全缓存（写完立刻可见），而树在 `apply` 的同步激活期注册、命令在
 * `commands` 注入之后注册——两者只通过这个句柄相遇。Web / headless 上树注册不上，
 * 句柄为 `null`，命令侧的调用因此天然 no-op（ADR-0031）。
 */
export interface CommandTreesHandle {
    /** 退订事件并注销树。 */
    readonly dispose: () => void;
    /** 把「当前工作区」校准到 cwd：切会话后、或任何一次 `/sp` 执行时调用。 */
    readonly calibrate: (cwd: string, sessionId?: string) => void;
    /** 绑定成功后，把写后回读的视图同步写进缓存。 */
    readonly patch: (cwd: string, id: BindDomainId, view: BindView, sessionId?: string) => void;
}
/** 句柄容器：树先注册、命令后注册，命令拿到的必须是容器而不是当时的快照。 */
export interface CommandTreesSlot {
    current: CommandTreesHandle | null;
}
/** 一条命令的装配规格。 */
export interface SpaceCommandSpec {
    readonly ctx: unknown;
    /** 命令名，小写、不含斜杠：`sp`。 */
    readonly command: string;
    /** 进 `/` 菜单的一行说明。 */
    readonly description: string;
    /** 输入框占位提示：`<域> [pack 名]`。 */
    readonly hint: string;
    readonly domains: readonly BindDomain[];
    /** 域开关。命令常驻，可用性在执行时判（ADR-0025）。 */
    readonly enabled: (id: BindDomainId) => boolean;
    /** 补全树句柄；装配层在树注册后填进这个容器。 */
    readonly trees: CommandTreesSlot;
}
/** 命令结果。形状与 `dsh-commands` 的 `CommandResult` 相同。 */
export interface BindCommandResult {
    readonly kind: 'success' | 'error';
    readonly text: string;
}
/** 把候选名压成一行：`关闭 alpha、beta、gamma 等 5 项`。 */
export declare function summarizeNames(label: string, names: readonly string[], limit?: number): string;
/**
 * 补全里显示的名字：非法字符统一换成 `_`。
 *
 * DST 对子项候选跑 `isArgumentCompletionToken`（`/^[a-z0-9_.:@\/-]+$/iu`），不匹配
 * 的候选被它直接丢掉——`ut0|wc`、`agy+ds`、中文名都会消失。这里把非法字符换成
 * `_` 让名字先出现在候选里，命令解析再按别名兜底匹配回原名（见 `matchChoice`）。
 * 连续多个非法字符折叠成一个 `_`，避免 `a||b` 变成 `a__b` 这种噪音（虽然它合法）。
 */
export declare function completionName(label: string): string;
/**
 * 注册 `/sp`。
 *
 * 宿主没有 `commands` 服务、或注册抛错时返回 `null`：那是「没有命令面」，不是故障，
 * 调用方只 warn（与 `connection` 的处理一致）。
 */
export declare function registerSpaceCommand(spec: SpaceCommandSpec): (() => void) | null;
/**
 * 给 DST 注册 `/` 菜单的子命令树：域 → pack 名。
 *
 * 探测不到 `tuiCommandTrees`（Web、headless、旧版 TUI）时返回 `null`，命令照常可用，
 * 只是没有补全。DST 的 `children` 是同步的，读盘来不及，所以这里维护一份异步缓存；
 * **缓存什么时候更新**是这棵树的核心（ADR-0031）：
 *
 * 1. 绑定成功后命令面调 `patch` 同步写入——用户切完 pack 立刻可见；
 * 2. 切会话后 `tui/session-switched` 校准工作区并重读（`agents.list()` 是注册序，
 *    拿不到前台会话，必须靠这个事件）；
 * 3. 其余情况按 5 秒 TTL 惰性重读，只兜「外部改动」（设置页、手工改文件）。
 *
 * `children` 每个渲染帧都会被调（草稿以 `/` 开头时每次渲染都重算候选），所以它只
 * 读内存：不读盘、不写日志。
 */
export declare function registerCommandTrees(spec: SpaceCommandSpec): CommandTreesHandle | null;
