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
import { createResolver, groupIdOf, rankOf, } from './policy.js';
/** pack 里的项级显式值；没有键返回 `null`（跟随）。用 hasOwn 防原型链。 */
function itemValueOf(pack, name) {
    if (pack === null || !Object.hasOwn(pack.items, name))
        return null;
    return pack.items[name] ?? null;
}
/** pack 里的组级显式值；没有键或没有组返回 `null`（跟随）。 */
function groupValueOf(pack, groupId) {
    if (pack === null || groupId === null || !Object.hasOwn(pack.groups, groupId))
        return null;
    return pack.groups[groupId] ?? null;
}
/**
 * 每个分组的排序档位。
 *
 * 与行的 `rank` 用同一条规则：显式记录优先，否则看跟随时落到哪。`default` 自己
 * 没有上一层，它的「未记录」就等于开。档位只反映覆盖列，不随链起点变。
 */
function groupRanksOf(input) {
    const out = {};
    for (const group of input.groups.groups) {
        const own = groupValueOf(input.bound, group.id);
        const landing = groupValueOf(input.default, group.id) ?? true;
        out[group.id] = rankOf(own, input.bound === null, landing);
    }
    return out;
}
/**
 * 覆盖列相对 default 的差异。
 *
 * 只列「记录过、且与 default 取值不同」的键。没有键是「不表态」，与 default 同值的
 * 记录不改变任何结果——两者都不算「差在哪」。组已从注册表删掉时没有名字可显示：
 * 那是悬空引用，不是差异。
 */
function diffOf(input) {
    const { bound, default: defaultPack, groups, keys } = input;
    if (bound === null)
        return [];
    const out = [];
    for (const group of groups.groups) {
        const own = groupValueOf(bound, group.id);
        if (own === null)
            continue;
        if (own === (groupValueOf(defaultPack, group.id) ?? true))
            continue;
        out.push({ key: 'group:' + group.id, isGroup: true, name: group.name, on: own });
    }
    for (const name of keys) {
        const own = itemValueOf(bound, name);
        if (own === null)
            continue;
        // 归属按「仍在注册表里」过滤：指向已删分组的项按未分组比较。
        const base = itemValueOf(defaultPack, name) ?? groupValueOf(defaultPack, groupIdOf(groups, name) ?? null);
        if (own === (base ?? true))
            continue;
        out.push({ key: 'item:' + name, isGroup: false, name, on: own });
    }
    return out;
}
/**
 * 一次求值，一份答案。
 *
 * 求值链只在这里组装一次：装配路径要 `isOpen`，面板要 `rows`，两个读者拿到的
 * 必定是同一份结论。浏览器侧不再重算。
 */
export function effective(input) {
    const { keys, groups, chain, bound, complete } = input;
    const resolver = createResolver({
        pack: chain === null ? null : chain.pack,
        packId: chain === null ? undefined : chain.id,
        defaultPack: input.default,
        groups,
    });
    const globalResolver = createResolver({ pack: null, defaultPack: input.default, groups });
    const rows = [];
    for (const name of keys) {
        const decision = resolver.decide(name);
        const groupId = groupIdOf(groups, name) ?? null;
        const itemWorkspace = itemValueOf(bound, name);
        const groupWorkspace = groupValueOf(bound, groupId);
        const globalDecision = globalResolver.decide(name);
        const landing = groupWorkspace ?? globalDecision.value;
        rows.push({
            name,
            groupId,
            open: complete ? decision.value : null,
            openGlobal: globalDecision.value,
            itemGlobal: itemValueOf(input.default, name),
            itemWorkspace,
            groupGlobal: groupValueOf(input.default, groupId),
            groupWorkspace,
            landing,
            rank: rankOf(itemWorkspace, bound === null, landing),
            decidedBy: decision.packId,
            decidedVia: decision.via,
        });
    }
    return {
        complete,
        rows,
        diff: diffOf(input),
        groupRanks: groupRanksOf(input),
        isOpen: (name) => resolver.isOpen(name),
    };
}
