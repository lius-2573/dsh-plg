/**
 * 能力项族的生效视图。
 *
 * 一次求值给出的那份答案（见 GLOSSARY「生效视图」）：行的 12 个字段、覆盖列相对
 * default 的差异、每个分组的排序档位，以及「某一项此刻开不开」的回答。
 *
 * 链起点与覆盖列是两个可分别取值的端点（见 GLOSSARY「求值链」）：
 * - `chain` 决定项开不开。它为 `null` 时只按 default 求值——全局面板就是这种取法。
 * - `bound` 决定行上的原始记录、落点与档位。全局面板仍指向工作区绑定的 pack，
 *   于是「默认值」与「这个工作区把它覆盖成什么」能同屏显示。
 *
 * 边界见 ADR-0007：这里只吃已加载的策略，不读盘、不认识具体域的类型；行的字段集
 * 是技能与插件共有的那 12 个。MCP 的行模型是「行键 + 四字段」，只复用 `rankOf` 与
 * 求值器，不接这条链；模型域的被管理对象是路由，不在此列。
 */
import { type Decision, type GroupRegistryLike, type PackLike, type Rank } from './policy.js';
/** 求值链的一层：`id` 是 pack 名册的键（不是 `Pack.name`），`pack` 是那一层的布尔表。 */
export interface ChainLayer {
    readonly id: string;
    readonly pack: PackLike;
}
export interface EffectiveInput {
    /** 能力项稳定键。顺序即行序；可含重复（宿主允许不同 provider 注册同名项）。 */
    readonly keys: readonly string[];
    /** 链的终点：`packs.json` 里的 `default`。 */
    readonly default: PackLike;
    /** 组定义与归属；指向已删分组的归属按未分组处理。 */
    readonly groups: GroupRegistryLike;
    /** 链的起点；`null` 表示只按 default 求值。 */
    readonly chain: ChainLayer | null;
    /** 覆盖列的来源；未绑定工作区为 `null`。与 `chain` 正交。 */
    readonly bound: PackLike | null;
    /** 当前名册是否完整。不完整时行不带生效值；`isOpen` 仍回答链自己的答案。 */
    readonly complete: boolean;
}
/**
 * 一行的求值结论。
 *
 * `open` 为 `null` 表示这次结论不该被当成生效状态：名册不完整时，说「开」或「关」
 * 都是假话。`decidedBy` / `decidedVia` 仍保留链自己的答案，面板可以当诊断显示。
 */
export interface EffectiveRow {
    readonly name: string;
    readonly groupId: string | null;
    /** 生效值；名册不完整时为 `null`。 */
    readonly open: boolean | null;
    /** 只按 default pack 求值的值。与名册是否完整无关。 */
    readonly openGlobal: boolean;
    /** default pack 里这一项的项级记录；没有键为 `null`（跟随）。 */
    readonly itemGlobal: boolean | null;
    /** 覆盖列里这一项的项级记录；未绑定或没有键为 `null`。 */
    readonly itemWorkspace: boolean | null;
    /** default pack 里这一项所属组的组级记录；没有键为 `null`。 */
    readonly groupGlobal: boolean | null;
    /** 覆盖列里这一项所属组的组级记录；没有键为 `null`。 */
    readonly groupWorkspace: boolean | null;
    /** 跟随时会落到的值：覆盖列的组级记录优先，否则 `openGlobal`。 */
    readonly landing: boolean;
    /** 排序档位。四档的规则见 `rankOf`。 */
    readonly rank: Rank;
    /** 做出决定的 pack id；落到内置缺省时是 `default`。 */
    readonly decidedBy: string;
    readonly decidedVia: Decision['via'];
}
/** 一条差异：覆盖列相对 default 记录过、且取值不同的键。 */
export interface EffectiveDiff {
    readonly key: string;
    readonly isGroup: boolean;
    readonly name: string;
    readonly on: boolean;
}
export interface Effective {
    /** 这份答案是否该被信任。装配路径据此判断能不能落地。 */
    readonly complete: boolean;
    readonly rows: readonly EffectiveRow[];
    /** 覆盖列相对 default 的差异。未绑定 pack 时为空。 */
    readonly diff: readonly EffectiveDiff[];
    /** 每个分组的排序档位，键是组 id。 */
    readonly groupRanks: Readonly<Record<string, Rank>>;
    /** 链对任意名字的答案；不受 `complete` 影响，也不要求名字在 `keys` 里。 */
    isOpen(name: string): boolean;
}
/**
 * 一次求值，一份答案。
 *
 * 求值链只在这里组装一次：装配路径要 `isOpen`，面板要 `rows`，两个读者拿到的
 * 必定是同一份结论。浏览器侧不再重算。
 */
export declare function effective(input: EffectiveInput): Effective;
