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
export interface SnapshotStats {
    readonly hits: number;
    readonly misses: number;
    readonly reads: number;
    readonly refreshes: number;
    readonly size: number;
}
export interface SnapshotCacheDeps<V> {
    /**
     * 状态文件的指纹。
     *
     * 各域的文件集合不同（技能三份、MCP 多一份托管定义），所以由调用方提供；
     * 用 `filesFingerprint` 一行拼出来即可。
     */
    fingerprint(cwd: string | null): Promise<string>;
    /**
     * 这一格的值。只在指纹不命中时调。
     *
     * 拿到的是原始 `scope`：技能的清单读取要按 scope 落到该 agent 的层，MCP 不用。
     */
    compute(cwd: string | null, scope: unknown): Promise<V>;
}
export interface SnapshotCache<V> {
    /** 同步读缓存，零 IO。没有这一格时返回 `null`（与「这一格的值就是 null」区分开）。 */
    read(cwd: string | null, scope?: unknown): V | null;
    /** 异步求值。指纹没变就复用；同键并发只算一次。 */
    refresh(cwd: string | null, scope?: unknown, options?: {
        readonly force?: boolean;
    }): Promise<V>;
    /**
     * 失效。
     *
     * 省略 `cwd` 清全部；传 `null` 只清全局那一格；带 `scope` 只清该 scope 那一格。
     * scope 这一维不能省：会话结束只该回收自己那格，按 cwd 全清会连带打掉同目录下
     * 其他会话的视图。
     */
    invalidate(cwd?: string | null, scope?: unknown): void;
    stats(): SnapshotStats;
}
/**
 * 一组文件的指纹，`size:mtime` 按给定顺序拼接。
 *
 * 只兜「用户手改了文件」——同进程写入由 `invalidate()` 显式打掉，不靠时间戳。
 *
 * 已知盲区：同毫秒内改完且字节数不变时指纹一样。显式失效覆盖同进程写入，所以这个
 * 盲区只在「外部手改 + 恰好同毫秒同字节数」时成立，代价是旧值多活一轮。
 */
export declare function filesFingerprint(paths: readonly string[]): Promise<string>;
export declare function createSnapshotCache<V>(deps: SnapshotCacheDeps<V>): SnapshotCache<V>;
