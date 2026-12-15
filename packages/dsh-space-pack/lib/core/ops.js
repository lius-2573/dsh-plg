/**
 * 命令协议的骨架。
 *
 * 一个 op 原先在四处各声明一次：`types.ts` 的 union、`routes.ts` 的校验分支、
 * `store.ts` 的应用分支、`client.js` 的队列键。加一个 op 要同步四个文件，漏一处就是
 * 「解析得过、落不了盘」或者「落得了盘、队列不去重」。
 *
 * 这里只收**跨包相同的协议事实**：op 名、落点文件、条数上限、解析骨架。`parse` 与
 * `apply*` 是各包的领域逻辑（skill 的 `packItem` 改 `items`，mcp 的 `packRow` 改
 * `rows`），由各包提供 adapter。
 */
/**
 * 一批命令的条数上限。
 *
 * `applyToPacks` 对每条命令复制一次整张 items 表，N 条命令是 O(N²)：实测 2 万条
 * 要跑 70 秒并阻塞宿主主线程（所有会话的流式输出一起停摆）。正常 UI 操作最多几百条。
 */
export const MAX_COMMANDS = 1000;
function asRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value
        : null;
}
/**
 * 校验入站意图。宁可拒绝整批，也不要半懂地写一半。
 *
 * 分派与校验都来自 `table`：校验器里不再有第二个开关，加 op 时也不会出现「表里加了、
 * 开关里忘了」这种半通状态。
 */
export function parseCommands(raw, table) {
    if (!Array.isArray(raw))
        return { ok: false, message: 'commands 必须是数组' };
    if (raw.length === 0)
        return { ok: false, message: 'commands 不能为空' };
    if (raw.length > MAX_COMMANDS) {
        return { ok: false, message: `commands 一次最多 ${String(MAX_COMMANDS)} 条，收到 ${String(raw.length)} 条` };
    }
    const commands = [];
    for (const [index, entry] of raw.entries()) {
        const record = asRecord(entry);
        if (record === null)
            return { ok: false, message: `commands[${String(index)}] 不是对象` };
        const op = record['op'];
        if (typeof op !== 'string')
            return { ok: false, message: `commands[${String(index)}] op 不是已知操作` };
        // 必须用 hasOwn：`table['toString']` 拿到的是 Object.prototype.toString，
        // 不是 undefined，会让 spec.parse 抛 TypeError 并被报成 internal。
        const spec = Object.hasOwn(table, op)
            ? table[op]
            : undefined;
        if (spec === undefined)
            return { ok: false, message: `commands[${String(index)}] op 不是已知操作` };
        const parsed = spec.parse(record);
        if (typeof parsed === 'string')
            return { ok: false, message: `commands[${String(index)}] ${parsed}` };
        commands.push(parsed);
    }
    return { ok: true, commands };
}
/** 这批命令会碰到哪些文件。事务边界由此决定。 */
export function filesOf(commands, table) {
    const files = new Set();
    for (const command of commands) {
        // 命令已经过 parseCommands 校验，这里只防原型链键。
        const spec = Object.hasOwn(table, command.op)
            ? table[command.op]
            : undefined;
        if (spec === undefined)
            continue;
        for (const file of spec.files)
            files.add(file);
    }
    return files;
}
