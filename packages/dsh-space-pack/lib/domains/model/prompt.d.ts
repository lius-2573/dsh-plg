/**
 * 委派系统提示词段（spec §6.3 / §6.3.1）。
 *
 * 段名固定 `model-pack.delegation`，只在 `subagent_tier` 注册成功后由编排层注入；
 * 注入条件与顺序见 spec §6.1（先注册成功，再 deny 官方工具，最后注入本段）。
 *
 * 这段做四件事：判断要不要派、按难度选档、要求检查点与自足交付、压过官方那段
 * 「Start independent delegations with subagent_fork」的残留推荐——独立任务一律走
 * `subagent_tier`，`subagent_fork` 只留给需要本对话上下文的任务。
 *
 * 判据、检查点、交付契约放在这里而不是用户 AGENTS.md：它们随工具是否存在而变化，
 * 且只需父会话看到——子代理自己会读 AGENTS.md，读到「要不要继续嵌套委派」反而有害。
 *
 * 两条硬约束（spec §6.3.1）：
 * 1. 段内容只能来自配置与内置常量，**不拼 pack 名、模型名、cwd 这类随会话变化的值**——
 *    否则前缀每次会话都不一样，KV cache 复用就没了。
 * 2. 段内不出现任何 provider / model 名。用户覆盖同样受此约束，校验在写入侧。
 *
 * 内置文本与用户覆盖的关系：逐键合并，用户有则用用户，无则用内置；空串等于缺省。
 */
import { type PromptOverrides, type TierId } from './pack.js';
import type { ResolvedPack } from './policy.js';
/** 段名。编排层按这个名字写入系统提示词。 */
export declare const DELEGATION_SECTION_NAME = "model-pack.delegation";
/**
 * 团队纠偏段的段名。
 *
 * 官方 `team:policy`（order 600）在团队开启时告诉模型「用 `subagent` 派成员」，
 * 而本插件注册 `subagent_tier` 成功后会 deny 官方 `subagent`。两段并存时模型会
 * 去找一个不存在的工具，所以这里补一段把措辞对齐到实际可用的工具。
 */
export declare const TEAM_SECTION_NAME = "model-pack.team";
/**
 * 团队纠偏段的顺序值。
 *
 * 官方 `TEAM_POLICY` 是 600，本段取 700：紧跟其后，让模型读完官方那段立刻看到纠正。
 * 委派段在 2850，两段不重叠。
 */
export declare const TEAM_SECTION_ORDER = 700;
/**
 * 团队纠偏段的文本。
 *
 * 只在团队开启且 `subagent_tier` 注册成功时非空——关闭时返回空串，不占 token。
 * 与编排段同一条硬约束：不含任何 provider / model 名，也不拼随会话变化的值。
 */
export declare const TEAM_SECTION_TEXT: string;
/** 团队纠偏段的 token 上限。比委派段短：它只补判据，不重复官方 `team:policy` 的流程。 */
export declare const TEAM_SECTION_MAX_TOKENS = 260;
/** 段文本的 token 上限（spec §6.3：段 ≤500，实测占用见 spec 预算表）。 */
export declare const DELEGATION_MAX_TOKENS = 500;
/** 一段待注入的系统提示词。 */
export interface DelegationSection {
    name: string;
    text: string;
}
/** 一档的判定线索：显示名 + 一句话判据。 */
export interface PromptTierText {
    readonly label: string;
    readonly text: string;
}
/** 一类提示词文本：编排段 + 四档线索。解析后的形状，字段齐全。 */
export interface PromptText {
    readonly delegation: string;
    readonly tiers: Readonly<Record<TierId, PromptTierText>>;
}
/**
 * 内置提示词。用户覆盖缺省时逐键回落到这里。
 *
 * 档名与 `TIER_DEFAULT_NAMES` 同源：面板上的出厂名与提示词里的档名不能是两套。
 * 正文用英文（与宿主其余内置提示词一致），档名保留中文——它是面板上的显示名。
 */
export declare const BUILTIN_PROMPT: PromptText;
/**
 * 保守 token 估算：CJK 与全角标点每字符计 1 token，其余每 4 字符计 1 token。
 *
 * 不引入分词器，只求「不会低估」。段文本里中文占多数，这个估算比真实值偏大，
 * 因此断言它不超限就足够安全。
 */
export declare function estimateTokens(text: string): number;
/**
 * 逐键合并用户覆盖与内置，返回生效值。
 *
 * 纯数据、不读 IO：读文件是 policy 的事，这一层只做合并，便于在任何地方复算。
 * 同一份覆盖必须永远得到同一份文本——这是前缀复用的前提。
 */
export declare function resolvePrompt(overrides?: PromptOverrides | null): PromptText;
/**
 * 该 pack 有至少一个可用档位时返回段文本，否则 `null`。
 *
 * 没有可用档就别注入：那时 `subagent_tier` 不会注册，段里提到的工具名会指向一个
 * 不存在的工具——比不注入更糟。
 *
 * `prompt` 是 `resolvePrompt` 的结果；缺省按内置算，调用点不必先合并一遍。
 * 只列 `resolved.pack.tiers` 里**真的配了**的档，与工具描述的可选档保持一致。
 */
export declare function delegationSection(resolved: ResolvedPack | null | undefined, prompt?: PromptText | null): DelegationSection | null;
