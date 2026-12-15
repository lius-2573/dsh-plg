/**
 * 工作区键归一：同一目录的不同写法必须落到同一个键。
 *
 * 反斜杠转正斜杠、剥除尾部斜杠、Windows 下转小写；盘符根目录保留尾斜杠。
 * 这份实现是**唯一一份**：绑定表的键（store）、求值缓存的键（snapshot），以及任何
 * 按 cwd 找绑定的调用点都调它。此前三个包各抄一份，注释里写着「必须逐字节一致」——
 * 那正是它该住在这里的理由。
 */
export declare function normalizeCwd(cwd: string | null): string | null;
/**
 * 一行的排序档位。
 *
 * 四档：显式开、显式关、跟随且落到开、跟随且落到关。两种跟随在界面上长得一样，
 * 但一个等于开、一个等于关，混在同一档里用户没法按状态扫读。
 *
 * `default` 没有上一层，它的「未记录」就等于开，所以直接归 `explicit-on`——否则
 * 同一屏会出现「排在跟随档、按钮却亮在开上」的错位。
 *
 * 落点未知（清单没扫全）按跟随档排：档位只是视觉分段，不拿它表达不确定性。
 */
export type Rank = 'explicit-on' | 'explicit-off' | 'follow-on' | 'follow-off';
/** 档位的排序序：显式在前，跟随在后，同档内按名字。 */
export declare const RANK_ORDER: Readonly<Record<Rank, number>>;
/**
 * 算一行的档位。
 *
 * `explicit` 是这一行在**当前 pack** 里的显式记录（`null` 表示跟随）；
 * `isDefault` 表示当前看的正是 `default` 自己（它没有上一层）；
 * `landing` 是跟随时会落到的值，`null` 表示落点未知。
 */
export declare function rankOf(explicit: boolean | null, isDefault: boolean, landing: boolean | null): Rank;
/** 一次求值的结论：值、做出决定的 pack，以及落在 pack 的哪一级。 */
export interface Decision {
    readonly value: boolean;
    /** 做出决定的 pack id；取内置缺省时是 `default`。 */
    readonly packId: string;
    /** `builtin` 表示两层都没有记录，取缺省值 `true`。 */
    readonly via: 'item' | 'group' | 'builtin';
}
/** 求值链需要的最小 pack 形状：项级开关表 + 组级开关表。 */
export interface PackLike {
    readonly items: Readonly<Record<string, boolean>>;
    readonly groups: Readonly<Record<string, boolean>>;
}
/** 组定义与归属；指向不存在分组的残留归属不参与求值。 */
export interface GroupRegistryLike {
    readonly groups: readonly {
        readonly id: string;
        readonly name: string;
    }[];
    readonly assignments: Readonly<Record<string, string>>;
}
/**
 * 某一项所属的分组 id；未分组、或指向已删除的分组时返回 \`undefined\`。
 *
 * 归属表里的值可能指向一个已经删掉的分组。那时它不能被当成「还归这个组」——否则
 * 一个早已不存在的组还能决定项可不可见。求值、差异比较与显示态都走这一份判定。
 */
export declare function groupIdOf(groups: GroupRegistryLike, name: string): string | undefined;
/** 一次绑定解析的结论：生效的 pack id，加它本身（落到 `default` 时为 `null`）。 */
export interface BoundPack<P> {
    readonly id: string;
    readonly pack: P | null;
}
/**
 * 把「工作区绑定的 pack id」解析成生效的那一张。
 *
 * 三种情况都回落 `default`：没有绑定、绑的就是 `default`、绑的 id 在名册里找不到。
 * 第三条必须用 `hasOwn` 判——绑定值是用户手写的任意字符串，`packs['toString']`
 * 拿到的是 `Object.prototype.toString` 而不是 `undefined`，于是悬空绑定被当成有效
 * pack，`pack` 变成一个函数，求值时抛 TypeError 并被吞成一条 warn。方向是
 * fail-open：该工作区关掉的能力项全部重新生效，用户看不见任何提示。
 *
 * 这份判定原先在三个域的 store 里各写一遍，model 域漏了 `hasOwn` 那一步。收在这里
 * 之后「绑定 → 生效 pack」只有一个答案，测试也只需要守一处。
 */
export declare function resolveBound<P>(packs: Readonly<Record<string, P>>, binding: string | null, defaultId: string): BoundPack<P>;
/** 求值上下文：工作区绑定的 pack、default pack 与组归属。 */
export interface ResolverInput {
    readonly pack: PackLike | null;
    /** `pack` 的 id；`pack` 为 `null` 时忽略。 */
    readonly packId?: string;
    /** 求值链的终点：`packs.json` 里的 `default`。 */
    readonly defaultPack: PackLike;
    /**
     * 组定义与归属。只有仍存在于 `groups` 里的 id 才参与组级求值：指向已删分组的
     * 残留归属若照旧去 `pack.groups` 取值，一个早已不存在的组还能决定项可不可见。
     */
    readonly groups: GroupRegistryLike;
}
export interface Resolver {
    /** 某一项此刻是否开着。 */
    isOpen(name: string): boolean;
    /** 某一项的分组 id，未分组时 `undefined`。 */
    groupOf(name: string): string | undefined;
    /** 某一项的决定来源；都没有记录时返回内置缺省。 */
    decide(name: string): Decision;
}
/**
 * 建一个求值器，链序是：
 *
 * ```
 * pack.items[项] ?? pack.groups[组] ?? default.items[项] ?? default.groups[组] ?? true
 * ```
 *
 * 用 `!== undefined` 而不是 `||`：`false` 是「明令关」，必须原样保留。
 * 绑定悬空时调用方传 `pack: null`，求值自然退回 `default`。
 */
export declare function createResolver(input: ResolverInput): Resolver;
