import { asRecord } from './unknown.js';
import { cwdFromAgent, cwdFromObserved } from './cwd.js';
/**
 * 把 `sessionId` 解析成工作目录与它的 live Agent。
 *
 * `agent` 必须是 `agents.get()` 返回的**对象本体**：`dsh-scope` 按对象身份查
 * 作用域链，形状相同的替身查不到 agent 层，清单会静默退化成 global 层。
 *
 * 先问 live Agent，再退回 `sessionQuery` 的只读观察（后者没有 scope，只能给出 cwd）。
 * 两条路径都失败时返回 `null`，由调用方决定报错还是降级。
 */
export async function resolveSession(ctx, sessionId) {
    const agents = asRecord(ctx.get('agents'));
    const get = agents?.['get'];
    if (typeof get === 'function') {
        try {
            const agent = get.call(agents, sessionId);
            const cwd = cwdFromAgent(agent);
            if (cwd !== null)
                return { live: true, cwd, agent };
        }
        catch {
            // Agent 侧失败不致命，继续问 sessionQuery。
        }
    }
    const query = asRecord(ctx.get('sessionQuery'));
    const observe = query?.['observeSession'];
    if (typeof observe === 'function') {
        let observation;
        try {
            // 不带 `projectionMode: 'none'`：观察体还要给调用方读别的投影，省一次准备。
            observation = await observe.call(query, sessionId);
            const cwd = cwdFromObserved(observation);
            if (cwd !== null)
                return { live: false, cwd };
        }
        catch {
            // 未知会话在这里 reject；交给调用方报错。
        }
        finally {
            releaseObservation(ctx, observation, sessionId);
        }
    }
    return null;
}
/**
 * 释放观察体。
 *
 * 宿主为每次观察保留订阅，漏一次就是一条长期泄漏；它只暴露 `Symbol.dispose`，
 * 没有 `.dispose()`。
 *
 * 刻意不导出：调用方拿不到，也就不可能漏。将来真有别处需要 `observeSession`，
 * 那时再开 seam——一个 adapter 意味着假想 seam。
 */
function releaseObservation(ctx, observation, sessionId) {
    const record = asRecord(observation);
    if (record === null)
        return;
    try {
        const dispose = record[Symbol.dispose];
        if (typeof dispose === 'function')
            dispose.call(observation);
    }
    catch (error) {
        ctx.logger.warn(`${ctx.label}: 释放会话观察失败（sessionId=${sessionId}）：${String(error)}`);
    }
}
