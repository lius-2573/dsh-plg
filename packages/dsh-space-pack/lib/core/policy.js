/** 内置 pack 的 id。它是求值链的终点。 */
const DEFAULT_PACK_ID = 'default';
/**
 * 工作区键归一：同一目录的不同写法必须落到同一个键。
 *
 * 反斜杠转正斜杠、剥除尾部斜杠、Windows 下转小写；盘符根目录保留尾斜杠。
 * 这份实现是**唯一一份**：绑定表的键（store）、求值缓存的键（snapshot），以及任何
 * 按 cwd 找绑定的调用点都调它。此前三个包各抄一份，注释里写着「必须逐字节一致」——
 * 那正是它该住在这里的理由。
 */
export function normalizeCwd(cwd) {
    if (cwd === null)
        return null;
    const trimmed = cwd.trim();
    if (trimmed === '')
        return null;
    let unified = trimmed.replace(/\\/gu, '/');
    if (process.platform === 'win32')
        unified = unified.toLowerCase();
    if (unified.length > 1) {
        const stripped = unified.replace(/\/+$/u, '');
        if (stripped === '')
            return '/';
        // `C:/` 去掉尾斜杠会变成 `C:`，那不是一个目录。
        return /^[a-z]:$/iu.test(stripped) ? stripped + '/' : stripped;
    }
    return unified;
}
/** 档位的排序序：显式在前，跟随在后，同档内按名字。 */
export const RANK_ORDER = {
    'explicit-on': 0,
    'explicit-off': 1,
    'follow-on': 2,
    'follow-off': 3,
};
/**
 * 算一行的档位。
 *
 * `explicit` 是这一行在**当前 pack** 里的显式记录（`null` 表示跟随）；
 * `isDefault` 表示当前看的正是 `default` 自己（它没有上一层）；
 * `landing` 是跟随时会落到的值，`null` 表示落点未知。
 */
export function rankOf(explicit, isDefault, landing) {
    if (explicit === true)
        return 'explicit-on';
    if (explicit === false)
        return 'explicit-off';
    if (isDefault)
        return 'explicit-on';
    if (landing === null)
        return 'follow-on';
    return landing ? 'follow-on' : 'follow-off';
}
/**
 * 某一项所属的分组 id；未分组、或指向已删除的分组时返回 \`undefined\`。
 *
 * 归属表里的值可能指向一个已经删掉的分组。那时它不能被当成「还归这个组」——否则
 * 一个早已不存在的组还能决定项可不可见。求值、差异比较与显示态都走这一份判定。
 */
export function groupIdOf(groups, name) {
    const groupId = groups.assignments[name];
    if (groupId === undefined || groupId === '')
        return undefined;
    for (const group of groups.groups) {
        if (group.id === groupId)
            return groupId;
    }
    return undefined;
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
export function resolveBound(packs, binding, defaultId) {
    if (binding === null || binding === defaultId)
        return { id: defaultId, pack: null };
    if (!Object.hasOwn(packs, binding))
        return { id: defaultId, pack: null };
    return { id: binding, pack: packs[binding] ?? null };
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
export function createResolver(input) {
    const { pack, defaultPack, groups } = input;
    const packId = pack === null ? DEFAULT_PACK_ID : (input.packId ?? DEFAULT_PACK_ID);
    const groupOf = (name) => groupIdOf(groups, name);
    /**
     * 取 pack 上的一项记录：先判自有键，再取值。
     *
     * 直接索引会把原型链上的同名键当成用户的记录——`items['toString']` 拿到的是函数，
     * 于是「用户设过这一项」成立，值却不是一个布尔。
     */
    const ownOf = (table, key) => Object.hasOwn(table, key) ? table[key] : undefined;
    const decide = (name) => {
        const groupId = groupOf(name);
        if (pack !== null) {
            const own = ownOf(pack.items, name);
            if (own !== undefined)
                return { value: own, packId, via: 'item' };
            if (groupId !== undefined) {
                const byGroup = ownOf(pack.groups, groupId);
                if (byGroup !== undefined)
                    return { value: byGroup, packId, via: 'group' };
            }
        }
        const top = ownOf(defaultPack.items, name);
        if (top !== undefined)
            return { value: top, packId: DEFAULT_PACK_ID, via: 'item' };
        if (groupId !== undefined) {
            const byGroup = ownOf(defaultPack.groups, groupId);
            if (byGroup !== undefined)
                return { value: byGroup, packId: DEFAULT_PACK_ID, via: 'group' };
        }
        return { value: true, packId: DEFAULT_PACK_ID, via: 'builtin' };
    };
    return { isOpen: (name) => decide(name).value, groupOf, decide };
}
