/**
 * 名册文件的读侧骨架。
 *
 * 三个包各有一份逐行的 `parsePacks`：读 JSON、判顶层、按 id 排序、超上限截断、空 id
 * 跳过、`default` 缺席时补一个空 pack 并留 warning。这一段与「条目长什么样」无关，
 * 因此收在这里；条目解析与 `ui` 段形状由调用方以回调注入（见 ADR-0016）。
 */
/** 顶层是不是普通对象。数组与 `null` 都不算。 */
export function isPlainRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/**
 * 读一份 JSON。
 *
 * 空文本、坏 JSON、顶层非对象一律降到 `null` 并记一条 warning。读侧把坏文件降级成
 * 空名册，写侧才不会拿一个「看起来空」的策略覆盖用户已有的决定——写侧的拒写在
 * `store.ts` 的 `writableReason`，两边必须成对看。
 */
export function readJson(text, warnings) {
    if (text === undefined || text.trim() === '')
        return null;
    let raw;
    try {
        raw = JSON.parse(text);
    }
    catch (error) {
        warnings.push(`文件不是合法 JSON，已按空策略处理：${String(error)}`);
        return null;
    }
    if (!isPlainRecord(raw)) {
        warnings.push('文件顶层不是对象，已按空策略处理');
        return null;
    }
    return raw;
}
/**
 * 解析 `packs.json`。
 *
 * 顺序：读 JSON → 解析 `ui` 段 → 逐 id 排序解析条目 → 上限截断 → 空 id 跳过 →
 * `default` 缺席时补一个空 pack 并留 warning。
 *
 * 键一律用 `Object.defineProperty` 写：`packs['__proto__'] = value` 改的是原型，
 * 键被静默丢弃且没有 warning。三份副本原先只有一份守了这条，因此判定不再分散。
 */
export function parseRoster(text, deps, config) {
    const warnings = [];
    const raw = readJson(text, warnings);
    const ui = deps.parseUi(raw?.['ui'], warnings);
    const packs = {};
    if (raw !== null) {
        const rawPacks = raw['packs'];
        if (rawPacks !== undefined) {
            if (!isPlainRecord(rawPacks)) {
                warnings.push('packs 不是对象，已忽略');
            }
            else {
                const ids = Object.keys(rawPacks).sort();
                if (ids.length > config.maxNames) {
                    warnings.push(`packs 超过 ${config.maxNames} 个，已只保留前 ${config.maxNames} 个`);
                    ids.length = config.maxNames;
                }
                for (const id of ids) {
                    if (id === '') {
                        warnings.push('packs 里有空 id 的条目，已忽略');
                        continue;
                    }
                    const parsed = deps.parsePack(id, rawPacks[id], warnings);
                    // 内置 pack 的显示名固定：文件里可能是旧名，读侧一并归一。
                    Object.defineProperty(packs, id, {
                        value: id === config.defaultPackId ? { ...parsed, name: config.defaultPackName } : parsed,
                        enumerable: true,
                        writable: true,
                        configurable: true,
                    });
                }
            }
        }
    }
    if (packs[config.defaultPackId] === undefined) {
        if (raw !== null)
            warnings.push('packs 缺少 default，已补一个空 pack');
        Object.defineProperty(packs, config.defaultPackId, {
            value: config.emptyPack,
            enumerable: true,
            writable: true,
            configurable: true,
        });
    }
    return { value: { book: { packs }, ui }, warnings };
}
/**
 * 全部 pack，`default` 排第一，其余按名字（`localeCompare(…, 'zh')`）排序。
 *
 * `default` 不参与名字序：它是求值链终点，不是一张普通 pack，混进名字序里用户找
 * 「基线」得先扫一遍列表。重名按 id 兜底——`parsePack` 在 name 缺失时用 id 代替，
 * 手改文件可能造出重名，没有兜底就不是全序。
 */
export function packViews(packs, config, nameOf) {
    const displayName = (id, row) => id === config.defaultPackId ? config.defaultPackName : nameOf(row);
    const compare = (a, b) => {
        if (a === b)
            return 0;
        if (a === config.defaultPackId)
            return -1;
        if (b === config.defaultPackId)
            return 1;
        const left = packs[a];
        const right = packs[b];
        const byName = (left === undefined ? a : displayName(a, left)).localeCompare(right === undefined ? b : displayName(b, right), 'zh');
        return byName !== 0 ? byName : a < b ? -1 : 1;
    };
    const out = [];
    for (const id of Object.keys(packs).sort(compare)) {
        const row = packs[id];
        if (row === undefined)
            continue;
        out.push({ id, name: displayName(id, row), row, builtin: id === config.defaultPackId });
    }
    return out;
}
