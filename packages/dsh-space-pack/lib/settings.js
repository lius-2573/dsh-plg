/**
 * 域开关的落盘。
 *
 * 位置 `$DSH_HOME/packs/space/settings.json`：跨域状态，不属于任何一域的名册。
 * 作用域是全局（整个 DSH 安装），不按 profile、不按工作区——「插件是否启用」
 * 是机器级概念，按工作区会让同一进程里两个目录行为不同。
 *
 * 读失败（没有文件、坏 JSON）一律退回全开：关闭域是用户显式动作，
 * 不能让一次磁盘故障悄悄关掉四个域。坏 JSON 不被覆盖写，与各域策略文件的纪律一致。
 */
import { readFileSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { dshHomePath } from '@deepseek-ai/dsh-home-paths';
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
export const DOMAIN_IDS = ['model', 'skill', 'mcp', 'plugin'];
/** 文件形状的版本。将来加跨域字段时用它区分。 */
export const SETTINGS_VERSION = 1;
/** 缺省全开：装了包就该按今天的四域行为工作，域开关是减法。 */
export const DEFAULT_DOMAINS = {
    model: true,
    skill: true,
    mcp: true,
    plugin: true,
};
/** `$DSH_HOME/packs/space/settings.json`。 */
export function settingsPath(options = {}) {
    const home = options.home;
    if (home === undefined || home.trim() === '')
        return dshHomePath('packs', 'space', 'settings.json');
    return join(home, 'packs', 'space', 'settings.json');
}
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/**
 * 解析 settings.json。
 *
 * 只认四个已知域；其余键忽略而不是报错——未来的域不该让旧版本读不了文件。
 * 坏 JSON 与顶层不是对象都退回全开并给出一条 warning：调用方决定要不要显示。
 */
export function parseSettings(text) {
    const fallback = { version: SETTINGS_VERSION, domains: { ...DEFAULT_DOMAINS } };
    let parsed;
    try {
        parsed = JSON.parse(text);
    }
    catch {
        return { settings: fallback, warnings: ['settings.json 不是合法 JSON，本次按全开处理'] };
    }
    if (!isRecord(parsed)) {
        return { settings: fallback, warnings: ['settings.json 顶层不是对象，本次按全开处理'] };
    }
    const raw = parsed['domains'];
    const domains = { ...DEFAULT_DOMAINS };
    if (isRecord(raw)) {
        for (const id of DOMAIN_IDS) {
            const value = raw[id];
            if (typeof value === 'boolean')
                domains[id] = value;
        }
    }
    const version = typeof parsed['version'] === 'number' ? parsed['version'] : SETTINGS_VERSION;
    return { settings: { version, domains }, warnings: [] };
}
/** 读设置。文件缺席不是错误，是「全开」。 */
export async function readSettings(options = {}) {
    const file = settingsPath(options);
    let text;
    try {
        text = await readFile(file, 'utf8');
    }
    catch (error) {
        const code = error.code;
        if (code === 'ENOENT') {
            return { settings: { version: SETTINGS_VERSION, domains: { ...DEFAULT_DOMAINS } }, warnings: [] };
        }
        return {
            settings: { version: SETTINGS_VERSION, domains: { ...DEFAULT_DOMAINS } },
            warnings: ['settings.json 读取失败，本次按全开处理：' + String(error)],
        };
    }
    return parseSettings(text);
}
/** 序列化：域键排序，只写已知域，带 version。 */
export function serializeSettings(settings) {
    const domains = {};
    for (const id of DOMAIN_IDS)
        domains[id] = settings.domains[id];
    return JSON.stringify({ version: SETTINGS_VERSION, domains }, null, 2) + '\n';
}
/**
 * 写部分域开关。
 *
 * 只接受四个已知域，未知键忽略；写入是整体替换（不深合并），与 pack 策略文件的约定一致。
 * 读失败（含坏 JSON）时**拒写**：否则一次面板点击会把用户手写的内容抹掉。
 */
export async function writeDomains(patch, options = {}) {
    const current = await readSettings(options);
    const warnings = [...current.warnings];
    if (warnings.length > 0)
        return { settings: current.settings, warnings };
    const domains = { ...current.settings.domains };
    let changed = false;
    for (const id of DOMAIN_IDS) {
        const value = patch[id];
        if (typeof value === 'boolean' && domains[id] !== value) {
            domains[id] = value;
            changed = true;
        }
    }
    if (!changed)
        return { settings: current.settings, warnings };
    const next = { version: SETTINGS_VERSION, domains };
    const file = settingsPath(options);
    await mkdir(dirname(file), { recursive: true });
    await writeFileAtomic(file, serializeSettings(next), { mode: 0o600, dirMode: 0o700 });
    return { settings: next, warnings };
}
/**
 * 同步读设置。
 *
 * 为什么要有这一份：插件 `apply` 是同步的，域开关必须在装配那一刻就能回答
 * 「这个域开不开」。一个有界的小 JSON 同步读可以接受，异步读则会把整个入口
 * 变成 async 并改变宿主看到的装配顺序。
 */
export function readSettingsSync(options = {}) {
    const fallback = { version: SETTINGS_VERSION, domains: { ...DEFAULT_DOMAINS } };
    try {
        return parseSettings(readFileSync(settingsPath(options), 'utf8'));
    }
    catch (error) {
        const code = error.code;
        if (code === 'ENOENT')
            return { settings: fallback, warnings: [] };
        return { settings: fallback, warnings: ['settings.json 读取失败，本次按全开处理：' + String(error)] };
    }
}
