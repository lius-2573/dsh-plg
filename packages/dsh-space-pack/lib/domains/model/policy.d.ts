/**
 * 配置读写与求值链（纯函数）：工作区绑定、pack 名册，外加提示词覆盖文件。
 *
 * 提示词覆盖与 pack 正交（spec §6.3.1）：所有 pack 共用一份，路径同样是注入的 `home`。
 * 合并逻辑不在这里——这里只负责把文件读上来、把命令落到盘上。
 *
 * 求值链严格三段：
 *   工作区绑定的 pack 存在 → 否则 `packs.default` → 否则出厂内置 `DEFAULT_PACK`。
 *
 * 不 import 任何宿主服务、不读宿主事件：这里的输入只有路径与命令，
 * 目的是让这些规则能在 `os.tmpdir()` 下被完整验证，而不依赖 DSH 进程。
 */
import { type Bindings, type Pack, type PackBook, type PromptOverrides, type UiState } from './pack.js';
/**
 * 注入用的根覆盖。
 *
 * `home` 只在测试与显式配置时用；缺省走 `dshHomePath`（`$DSH_HOME` 或 `~/.dsh`）。
 * 工作区没有独立的状态文件，所以不需要别的覆盖点。
 */
export interface PackPathOptions {
    /** DSH home 根目录；缺省按宿主规则解析。 */
    readonly home?: string;
    /** 当前归属。传入时 cwd 仅为调用方已确认唯一、安全的兼容目录。 */
    readonly workspaceId?: string;
}
/** `$DSH_HOME/packs/model/packs.json`：pack 名册与 `ui` 段。 */
export declare function packsPath(options?: PackPathOptions): string;
/** `$DSH_HOME/packs/model/prompts.json`：提示词覆盖（与 pack 正交，全局一份）。 */
export declare function promptsPath(options?: PackPathOptions): string;
/** `$DSH_HOME/packs/model/workspaces.json`：工作区 → pack 的绑定表。 */
export declare function workspacesPath(options?: PackPathOptions): string;
export interface PackState {
    readonly packs: PackBook;
    readonly ui: UiState;
    /** ID 绑定与旧目录绑定。 */
    readonly bindings: Bindings;
    /** 该 cwd 的原始绑定 id；未绑定为 `null`。 */
    readonly binding: string | null;
    /** 生效的 pack id；未绑定或悬空时为 `default`。 */
    readonly packId: string;
    /** 生效的 pack；`packId === 'default'` 时为 `null`（按 default 求值）。 */
    readonly pack: Pack | null;
    /** `packs.default` 来自文件；假表示它是补出来的出厂内容。 */
    readonly defaultFromFile: boolean;
    /** 提示词覆盖；缺省字段跟随内置（spec §6.3.1）。 */
    readonly prompts: PromptOverrides;
    /**
     * 这一批命令是否全部写成了。
     *
     * 只有 `applyCommands` 会给出 `false`（读失败、坏文件、落盘失败）；读路径与试算
     * 恒为 `true`。路由据此决定回成功信封还是错误信封——写盘失败却回 `ok: true`
     * 时，用户看到「保存成功」，重启后配置回退，界面上没有任何线索。
     */
    readonly written?: boolean;
    readonly warnings: readonly string[];
}
export declare function loadState(cwd: string | null, options?: PackPathOptions): Promise<PackState>;
/** 同一次工作区变更只读一份全局文件快照。切换时必须重新求值，不按 cwd 缓存结果。 */
export declare function scopedState(state: Omit<PackState, 'binding' | 'packId' | 'pack'>, cwd: string | null, id?: string): PackState;
/** 取值来自哪一环。面板据此显示「工作区绑定」「默认」还是「未配置」。 */
export type PackSource = 'workspace' | 'default' | 'builtin';
export interface ResolvedPack {
    readonly id: string;
    readonly pack: Pack;
    /** 最终用了哪一环。 */
    readonly source: PackSource;
    /** 工作区绑定指向已删 pack：面板标「绑定失效」。 */
    readonly brokenBinding: boolean;
    readonly warnings: readonly string[];
}
/**
 * 求值链：工作区绑定的 pack → `packs.default` → 出厂内置。
 *
 * `cwd` 只用来把 warning 写成可读的一句话（点明是哪个工作区的绑定失效），
 * 求值本身不需要它——绑定已经随 `loadState(cwd)` 读进 `state` 了。
 *
 * 绑定失效时**不修文件**：绑定表原样留着那个已删的 id，面板据此标红，
 * 重新建出同名 pack 即自动恢复。
 */
export declare function resolve(state: PackState, cwd?: string | null): ResolvedPack;
/**
 * 写入意图。都是**绝对状态**（「让这个键等于这个值」），因此幂等且彼此可交换；
 * 同一键的多条命令后写者赢，这与用户连点两次下拉框的预期一致。
 *
 * `null` 表示删键（= 回到上一层），不是写 null。
 *
 * 与其余三个 pack 包同形的是前四条名册命令与 `bind`；
 * `putPack` / `packSession` / `packTier` 是本包特有的内容编辑命令
 * （pack 本身就是内容，没有 item/group 那种逐项开关）。
 *
 * `duplicatePack` 必须是一条命令而不是「客户端先 createPack 再 putPack」：新 id 由
 * 服务端生成，客户端拼不出要写进 `putPack.packId` 的那个值。一条命令也保证副本
 * 要么完整存在、要么完全不存在。
 */
export type PackCommand = {
    readonly op: 'putPack';
    readonly packId: string;
    readonly pack: unknown;
} | {
    readonly op: 'packSession';
    readonly packId: string;
    readonly session: unknown | null;
} | {
    readonly op: 'packTier';
    readonly packId: string;
    readonly tierId: string;
    readonly tier: unknown | null;
} | {
    readonly op: 'createPack';
    readonly name: string;
} | {
    readonly op: 'duplicatePack';
    readonly packId: string;
    readonly name?: string;
} | {
    readonly op: 'renamePack';
    readonly packId: string;
    readonly name: string;
} | {
    readonly op: 'deletePack';
    readonly packId: string;
} | {
    readonly op: 'bind';
    readonly cwd?: string;
    readonly workspaceId?: string;
    readonly packId: string | null;
} | {
    readonly op: 'showChip';
    readonly value: boolean;
} | {
    readonly op: 'defaultTab';
    readonly value: UiState['defaultTab'];
} | {
    readonly op: 'putPrompts';
    readonly delegation?: string | null;
    readonly tiers?: Readonly<Record<string, PromptTierPatch | null>>;
} | {
    readonly op: 'resetPrompts';
    readonly keys?: readonly string[] | null;
};
/** 一档提示词的三态补丁：字符串写入，`null` 删该字段，键不存在则不动。 */
export interface PromptTierPatch {
    readonly label?: string | null;
    readonly text?: string | null;
}
/**
 * 应用一批意图并返回写入后的完整状态。
 *
 * 不比对任何版本：命令是绝对状态，幂等、可交换，写同一键即后点者赢。
 * 三个文件各自一把锁，固定顺序（pack → 提示词 → 绑定）避免交叉等待；
 * 一个命令命中两个文件时顺序写，不引入跨文件事务。
 *
 * `cwd` 只决定回读时算哪一条绑定与哪一份响应；`bind` 自带目录，
 * 所以写入本身不依赖它。
 */
export declare function applyCommands(cwd: string | null, commands: readonly PackCommand[], options?: PackPathOptions): Promise<PackState>;
/**
 * 试算：把一批命令应用在内存里，返回**不落盘**的视图。
 *
 * 面板的待保存改动靠它渲染「改了会是什么样」。应用规则与 `applyCommands` 完全共用
 * `applyToPacks` / `applyToPrompts` / `applyToBindings`，所以试算结果与真写结果不会
 * 有第二条求值路径——面板因此不必在浏览器里复制一份求值链。
 *
 * 与真写一致：某个文件的命令非法时只跳过那份文件并记 warning，不整批失败。
 */
export declare function previewCommands(cwd: string | null, commands: readonly PackCommand[], options?: PackPathOptions): Promise<PackState>;
