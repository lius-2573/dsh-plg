/**
 * 数据结构的解析、校验与序列化（纯函数）：pack 名册、工作区绑定，外加提示词覆盖一份。
 *
 * 这一层只管「一份文件长什么样」：形状不对就降级成缺省值并留一条 warning，
 * 从不抛异常。引用是否成立（绑定的 pack 指向谁）不在这里判定，那是 policy.ts 的求值链；
 * 提示词覆盖与内置的合并也不在这里，那是 prompt.ts 的 resolvePrompt。
 *
 * 术语见 GLOSSARY.md：pack / 档 / 路由 / 首选与备选 / 思考等级跟随。
 */
/** 档 id 固定四个，顺序即难度顺序，落盘与序列化都用这个顺序。 */
export declare const TIER_IDS: readonly ["tier1", "tier2", "tier3", "tier4"];
export type TierId = (typeof TIER_IDS)[number];
/**
 * 档的出厂显示名。
 *
 * 用英文，与内置提示词一致：档名会写进系统提示词（`tier1 Scout — …`），
 * 中英混排会让模型看到两套语言。界面语言不影响它——这是数据，不是 UI 文案。
 */
export declare const TIER_DEFAULT_NAMES: Readonly<Record<TierId, string>>;
/** 内置 pack 的 id。它同时是求值链的终点，也是未绑定工作区的取值来源。 */
export declare const DEFAULT_PACK_ID = "default";
/**
 * 出厂内容，也是 `packs.default` 的缺省值。
 *
 * 它不再是一个不可编辑的旁路：`packs.json` 里的 `default` 可编辑、不可删除、不可改名。
 * 文件里没有 `default` 时补这一份，所以「未配置过」与「default 为空」表现一致。
 */
export declare const DEFAULT_PACK: Pack;
/** pack 条数上限，只为防止文件被写成无界清单。写侧也按它拒绝，见 policy.ts。 */
export declare const MAX_PACKS = 200;
export declare function isTierId(value: unknown): value is TierId;
/**
 * 路由：`{ provider, model, reasoningEffort? }`。
 *
 * 省略 `reasoningEffort` 表示「跟随模型默认」，与写成空串不是一回事：
 * 前者让键不存在，后者是坏输入，解析时降级成前者。
 */
export interface Route {
    readonly provider: string;
    readonly model: string;
    readonly reasoningEffort?: string;
}
/**
 * 一条路由写成宿主 `select()` / `agentOptions` 的入参。
 *
 * 省略 `reasoningEffort` 与写成空串不是一回事：前者让键不存在 = 跟随模型默认（spec §3），
 * 后者是坏输入，这里按前者处理。编排层与会话路由共用这一份，避免两处各写一遍。
 */
export declare function selectionOf(route: Route): Route;
/** 档：显示名 + 首选 + 有序备选。 */
export interface TierConfig {
    readonly name: string;
    readonly primary: Route;
    readonly fallbacks: readonly Route[];
}
/**
 * 一张 pack：可选的会话路由 + 至多四档。缺省的档不暴露给模型。
 *
 * 这就是原来的「方案」。model 领域没有 item 与 group，pack 只含这几项。
 */
export interface Pack {
    readonly name: string;
    readonly session?: Route;
    readonly tiers: Readonly<Partial<Record<TierId, TierConfig>>>;
}
/** `packs.json` 的 pack 名册。`default` 是内置项，永远存在。 */
export interface PackBook {
    readonly packs: Readonly<Record<string, Pack>>;
}
/**
 * 工作区绑定表。保留 v1 的目录映射；新增 ID 映射，显式 default 遮住旧目录值。
 */
export interface Bindings {
    readonly bindings: Readonly<Record<string, string>>;
    readonly workspaceBindings?: Readonly<Record<string, string>>;
}
/**
 * 设置页的三页，顺序固定。
 *
 * model 领域没有可分组对象：页签是「分包 | 工作区 | 提示词」。
 */
export type SettingsTab = 'packs' | 'workspace' | 'prompts';
/**
 * 单机 UI 开关，落在 `packs.json` 的 `ui` 段。
 *
 * `defaultTab` 是「打开设置时默认显示」的那一页，与「当前正在看哪一页」是两件事：
 * 临时切页不写盘，只有设置页顶部那组单选才改这个值。
 */
export interface UiState {
    /** chip 是否出现。缺省开：文件里没写这个键时，用户期待入口在。 */
    showChip: boolean;
    defaultTab: SettingsTab;
}
/**
 * 一档的提示词覆盖。
 *
 * 与 pack 正交：所有 pack 共用同一份覆盖（spec §6.3.1）。字段缺省即跟随内置，
 * 解析时 `''` 与纯空白都当没写——这条在写入侧另有更严的拒绝，见 routes.ts。
 */
export interface PromptTierOverride {
    readonly label?: string;
    readonly text?: string;
}
/** 提示词覆盖文件内容。`delegation` 缺省即用内置编排段。 */
export interface PromptOverrides {
    readonly delegation?: string;
    readonly tiers: Readonly<Partial<Record<TierId, PromptTierOverride>>>;
}
/** `resetPrompts` 认的键：编排段一个，档四个。 */
export declare const PROMPT_KEYS: readonly ["delegation", "tier1", "tier2", "tier3", "tier4"];
export type PromptKey = (typeof PROMPT_KEYS)[number];
export declare function isPromptKey(value: unknown): value is PromptKey;
/** 解析结果：坏输入降级后的值，加上说明降级原因的可读文本。 */
export interface ParseResult<T> {
    readonly value: T;
    readonly warnings: readonly string[];
}
export declare const EMPTY_PACKS: PackBook;
export declare const EMPTY_BINDINGS: Bindings;
export declare const EMPTY_UI: UiState;
export declare const EMPTY_PROMPTS: PromptOverrides;
export declare function parseRoute(raw: unknown, label: string, warnings: string[]): Route | undefined;
/**
 * 解析一档。
 *
 * 供两处使用：读文件时按 pack 解析，以及 `packTier` 命令校验调用方给的档。
 * 返回 `undefined` 表示这一档不可用（没有首选路由）。
 */
export declare function parseTier(raw: unknown, tierId: TierId, packId: string, warnings: string[]): TierConfig | undefined;
/**
 * 解析一张 pack。
 *
 * 供两处使用：读文件时按 id 解析，以及写入命令校验调用方给的 pack。
 * 返回 `null` 表示「这一份整体不可用」（不是对象），局部坏只降级不整体丢弃。
 */
export declare function parsePack(raw: unknown, id: string, warnings: string[]): Pack | null;
/** `packs.json` 的解析结果：pack 名册与 `ui` 段同住一个文件。 */
export interface ParsedPacks {
    readonly book: PackBook;
    readonly ui: UiState;
    /** 文件里确实写了 `packs.default`。假表示 `default` 是补出来的出厂内容。 */
    readonly defaultFromFile: boolean;
}
/**
 * 解析 `packs.json`。
 *
 * `default` 缺席时补出厂内容：它是求值链的终点，不能不存在。补的行为留一条 warning，
 * 因为正常写入路径永远会写出 `default`，缺席意味着文件被外部改坏。
 */
export declare function parsePacks(text: string | undefined, path?: string): ParseResult<ParsedPacks>;
/**
 * 工作区键归一：同一目录的不同写法必须落到同一个键。
 *
 * 反斜杠转正斜杠、剥除尾部斜杠、Windows 下转小写；盘符根目录保留尾斜杠。
 * 这份实现是**唯一一份**：绑定表的键（policy 的读写）、旧工作区层的兼容读，以及任何按
 * cwd 找绑定的调用点都调它。复制一份必然分叉，表现是「绑定了却不生效」。
 * 四个 pack 包（skill / plugin / mcp / model）必须逐字节一致。
 */
export declare function normalizeCwd(cwd: string | null): string | null;
/**
 * 解析 `workspaces.json`。绑定键在读取时归一，缺失即空表。
 *
 * 不识别的字段不参与求值；修改时保留原文数据。归一化冲突不能靠排序决定赢家。
 */
export declare function parseBindings(text: string | undefined, path?: string): ParseResult<Bindings>;
/** 解析提示词覆盖文件。全部字段可选，缺省即跟随内置。 */
export declare function parsePromptOverrides(text: string | undefined, path?: string): ParseResult<PromptOverrides>;
/**
 * 序列化 `packs.json`。
 *
 * pack 按 id 排序、档按 TIER_IDS 排序、两空格缩进、结尾换行：同一份配置必须序列化成
 * 同一串字节，否则每次保存都产生一次无意义的差异。`ui` 段总是写全，`default` 总是在。
 */
export declare function serializePacks(book: PackBook, ui: UiState, previous?: {
    text: string;
    book: PackBook;
}): string;
/** 写回不相干的旧字段；目录按原键拼写保存，ID 与路径分表，互不迁移。 */
export declare function serializeBindings(bindings: Bindings, original?: Record<string, unknown>): string;
/**
 * 序列化提示词覆盖文件。
 *
 * 与 pack 文件同一口径：固定键序、两空格缩进、结尾换行，空覆盖不落无意义的空对象。
 * 「恢复内置」的落盘表现是删键，因此这里跳过空串与空档。
 */
export declare function serializePromptOverrides(overrides: PromptOverrides): string;
/** 取名册里的 default。解析保证它存在，这里只是给类型收窄一个出口。 */
export declare function defaultPackOf(book: PackBook): Pack;
