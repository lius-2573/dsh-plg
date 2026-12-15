/**
 * 域开关的进程内视图。
 *
 * 装配是同步的，磁盘是异步的：`apply` 那一刻同步读一次，之后由设置路由写入并
 * `refresh()`。所有"这个域开不开"的判断都问它，不各自去读盘——否则一次点击可能
 * 让四个域在不同时刻看到不同的开关值。
 */
import { readSettingsSync, writeDomains } from './settings.js';
export function createGate(options = {}) {
    let current = readSettingsSync(options);
    return {
        enabled(id) {
            return current.settings.domains[id];
        },
        settings() {
            return current.settings;
        },
        warnings() {
            return current.warnings;
        },
        refresh() {
            current = readSettingsSync(options);
            return current.settings;
        },
        async set(patch) {
            const result = await writeDomains(patch, options);
            current = { settings: result.settings, warnings: result.warnings };
            return result;
        },
    };
}
