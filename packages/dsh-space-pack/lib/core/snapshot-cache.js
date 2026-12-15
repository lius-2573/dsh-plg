/**
 * 按 cwd + scope 索引的求值缓存。
 *
 * 两份快照（技能、MCP）的记账段逐字同形：一张 `cwdKey|scopeKey` 的 entry 表、一张
 * cwd → 键集合的反查表、一张在飞表、一张世代号表，加上「指纹命中即复用」「同键并发
 * 只算一次」「失效时把在飞的也算作废」。**只有求值本身不同**，所以求值由调用方以
 * `compute` 交进来。
 *
 * 三条性质，两份都靠它们：
 *
 * 1. **`read()` 零 IO**：只用内存，供同步装配路径（名册段是同步求值的）使用。
 * 2. **`refresh()` 单飞**：同键并发请求共用一次计算，不会 N 份重复读盘。
 * 3. **失效分两种**：显式 `invalidate()` 不依赖时间戳；指纹只兜「用户在编辑器里手改」。
 *
 * 世代号是第三份（补全缓存）漏掉的那一条：求值在多个 await 之后才写回，而指纹是失效
 * 之前取的；不作废在飞的那一轮，它会把旧值连同旧指纹写回，之后一直命中。
 */
import { stat } from 'node:fs/promises';
import { normalizeCwd } from './policy.js';
/** 单个文件的指纹。不存在记 `absent`，读不到记 `error`——两者都不该被当成「没变」。 */
async function fileStamp(path) {
    try {
        const info = await stat(path);
        return `${String(info.size)}:${String(Math.round(info.mtimeMs))}`;
    }
    catch (error) {
        if (error.code === 'ENOENT')
            return 'absent';
        return 'error';
    }
}
/**
 * 一组文件的指纹，`size:mtime` 按给定顺序拼接。
 *
 * 只兜「用户手改了文件」——同进程写入由 `invalidate()` 显式打掉，不靠时间戳。
 *
 * 已知盲区：同毫秒内改完且字节数不变时指纹一样。显式失效覆盖同进程写入，所以这个
 * 盲区只在「外部手改 + 恰好同毫秒同字节数」时成立，代价是旧值多活一轮。
 */
export async function filesFingerprint(paths) {
    const stamps = await Promise.all(paths.map((path) => fileStamp(path)));
    return stamps.join('|');
}
function cwdKeyOf(cwd) {
    return normalizeCwd(cwd) ?? '(global)';
}
/**
 * scope 身份：对象用 WeakMap 发号，不做结构比较。
 *
 * 宿主按**对象身份**索引作用域链，两个 preset 的 agent 可能是形状相同但身份不同的
 * 两个对象。按形状比较会把它们当成同一个，代价是清单串台。
 */
const scopeIds = new WeakMap();
let nextScopeId = 1;
function scopeKeyOf(scope) {
    if (scope === undefined || scope === null)
        return '-';
    if (typeof scope === 'object' || typeof scope === 'function') {
        const existing = scopeIds.get(scope);
        if (existing !== undefined)
            return `s${String(existing)}`;
        const assigned = nextScopeId;
        nextScopeId += 1;
        scopeIds.set(scope, assigned);
        return `s${String(assigned)}`;
    }
    return `v:${String(scope)}`;
}
export function createSnapshotCache(deps) {
    const entries = new Map();
    /** cwd 键 → 该目录下所有 scope 的键。用于按目录失效。 */
    const keysByCwd = new Map();
    /** 在飞的计算。同键并发共用一次，不重复读盘。 */
    const inflight = new Map();
    /**
     * 每个键的世代号：`invalidate` 加一。
     *
     * 求值在多个 await 之后才写回 `entries`，指纹是**失效之前**取的。没有世代号时，
     * 一次在飞的刷新会把改动前的旧值连同旧指纹写回缓存，之后所有刷新因为指纹没变而
     * 一直命中它——保存策略后永久不生效，直到文件字节数或 mtime 变化。
     */
    const epochs = new Map();
    let hits = 0;
    let misses = 0;
    let reads = 0;
    let refreshes = 0;
    const bump = (key) => {
        epochs.set(key, (epochs.get(key) ?? 0) + 1);
    };
    const remember = (cwdKey, key) => {
        let keys = keysByCwd.get(cwdKey);
        if (keys === undefined) {
            keys = new Set();
            keysByCwd.set(cwdKey, keys);
        }
        keys.add(key);
    };
    const load = async (cwd, cwdKey, scope, key, force) => {
        const cached = entries.get(key);
        const epoch = epochs.get(key) ?? 0;
        const stamp = await deps.fingerprint(cwd);
        if (!force && cached !== undefined && cached.fingerprint === stamp)
            return cached.value;
        reads += 1;
        const value = await deps.compute(cwd, scope);
        // 计算期间被失效过：这一份是旧策略，不能写回缓存。
        if ((epochs.get(key) ?? 0) === epoch)
            entries.set(key, { value, fingerprint: stamp });
        remember(cwdKey, key);
        return value;
    };
    return {
        read(cwd, scope) {
            const key = `${cwdKeyOf(cwd)}|${scopeKeyOf(scope)}`;
            const entry = entries.get(key);
            if (entry === undefined) {
                misses += 1;
                return null;
            }
            hits += 1;
            return entry.value;
        },
        async refresh(cwd, scope, options = {}) {
            const cwdKey = cwdKeyOf(cwd);
            const key = `${cwdKey}|${scopeKeyOf(scope)}`;
            // 单飞：并发刷新同一格时共用一次计算，避免把一次保存放大成 N 次读盘。
            const running = inflight.get(key);
            if (running !== undefined)
                return await running;
            refreshes += 1;
            const task = load(cwd, cwdKey, scope, key, options.force === true);
            inflight.set(key, task);
            try {
                return await task;
            }
            finally {
                inflight.delete(key);
            }
        },
        invalidate(cwd, scope) {
            if (cwd === undefined) {
                // 全量失效：所有在飞的刷新都作废，且不能再写回缓存。
                for (const key of entries.keys())
                    bump(key);
                for (const key of inflight.keys())
                    bump(key);
                entries.clear();
                keysByCwd.clear();
                return;
            }
            const cwdKey = cwdKeyOf(cwd);
            if (scope !== undefined) {
                // 只清这一格。会话结束只该回收自己那格：按 cwd 全清会连带打掉同目录下其他
                // 会话的视图，它们的 `target()` 随后读不到缓存。
                const key = `${cwdKey}|${scopeKeyOf(scope)}`;
                bump(key);
                entries.delete(key);
                const scoped = keysByCwd.get(cwdKey);
                if (scoped === undefined)
                    return;
                scoped.delete(key);
                if (scoped.size === 0)
                    keysByCwd.delete(cwdKey);
                return;
            }
            // 在飞的刷新还没 `remember`，`keysByCwd` 里查不到它；按前缀扫 `inflight` 补上，
            // 否则「首次刷新途中保存」会让失效落空，旧值照样写回缓存。
            const prefix = cwdKey + '|';
            for (const key of inflight.keys()) {
                if (key.startsWith(prefix))
                    bump(key);
            }
            const keys = keysByCwd.get(cwdKey);
            if (keys === undefined)
                return;
            for (const key of keys) {
                bump(key);
                entries.delete(key);
            }
            keysByCwd.delete(cwdKey);
        },
        stats() {
            return { hits, misses, reads, refreshes, size: entries.size };
        },
    };
}
