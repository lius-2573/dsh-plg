export function createReconciler(warn) {
    const disposers = new Map();
    /** 每个 key 的串联队列：上一轮没完成时，新一轮排在它后面。 */
    const queues = new Map();
    /** 每个 key 的世代号：释放或新一轮开始都会加一，用来丢弃过期结果。 */
    const epochs = new Map();
    const drop = (key) => {
        const dispose = disposers.get(key);
        if (dispose === undefined)
            return;
        disposers.delete(key);
        try {
            dispose();
        }
        catch (error) {
            warn('释放上一个装配失败（' + key + '）：' + String(error));
        }
    };
    const release = (key) => {
        epochs.set(key, (epochs.get(key) ?? 0) + 1);
        drop(key);
    };
    const apply = (key, build) => {
        const previous = queues.get(key) ?? Promise.resolve(true);
        const epoch = (epochs.get(key) ?? 0) + 1;
        epochs.set(key, epoch);
        const task = previous.then(async () => {
            // 排队期间被 release 或被更新的一次顶掉：这一轮不该落地，也不该动资源。
            if (epochs.get(key) !== epoch)
                return false;
            drop(key);
            let dispose;
            try {
                dispose = build();
            }
            catch (error) {
                warn('装配失败（' + key + '）：' + String(error));
                return false;
            }
            // 落地期间被 release（主体销毁）或又被要求重算：这一份资源不该留下。
            if (epochs.get(key) !== epoch) {
                if (dispose !== null) {
                    try {
                        dispose();
                    }
                    catch {
                        // 已过期，释放失败也无处可去。
                    }
                }
                return false;
            }
            if (dispose !== null)
                disposers.set(key, dispose);
            return true;
        });
        queues.set(key, task);
        return task;
    };
    return { apply, release };
}
