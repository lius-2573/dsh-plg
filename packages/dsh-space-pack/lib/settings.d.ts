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
export declare const DOMAIN_IDS: readonly ["model", "skill", "mcp", "plugin"];
export type DomainId = (typeof DOMAIN_IDS)[number];
/** 文件形状的版本。将来加跨域字段时用它区分。 */
export declare const SETTINGS_VERSION = 1;
export interface SpaceSettings {
    readonly version: number;
    readonly domains: Readonly<Record<DomainId, boolean>>;
}
/** 缺省全开：装了包就该按今天的四域行为工作，域开关是减法。 */
export declare const DEFAULT_DOMAINS: Readonly<Record<DomainId, boolean>>;
export interface SettingsOptions {
    /** 全局层根目录；只给测试用，生产路径走 `dshHomePath`。 */
    readonly home?: string;
}
/** `$DSH_HOME/packs/space/settings.json`。 */
export declare function settingsPath(options?: SettingsOptions): string;
/**
 * 解析 settings.json。
 *
 * 只认四个已知域；其余键忽略而不是报错——未来的域不该让旧版本读不了文件。
 * 坏 JSON 与顶层不是对象都退回全开并给出一条 warning：调用方决定要不要显示。
 */
export declare function parseSettings(text: string): {
    settings: SpaceSettings;
    warnings: string[];
};
/** 读设置。文件缺席不是错误，是「全开」。 */
export declare function readSettings(options?: SettingsOptions): Promise<{
    settings: SpaceSettings;
    warnings: string[];
}>;
/** 序列化：域键排序，只写已知域，带 version。 */
export declare function serializeSettings(settings: SpaceSettings): string;
/**
 * 写部分域开关。
 *
 * 只接受四个已知域，未知键忽略；写入是整体替换（不深合并），与 pack 策略文件的约定一致。
 * 读失败（含坏 JSON）时**拒写**：否则一次面板点击会把用户手写的内容抹掉。
 */
export declare function writeDomains(patch: Partial<Record<DomainId, boolean>>, options?: SettingsOptions): Promise<{
    settings: SpaceSettings;
    warnings: string[];
}>;
/**
 * 同步读设置。
 *
 * 为什么要有这一份：插件 `apply` 是同步的，域开关必须在装配那一刻就能回答
 * 「这个域开不开」。一个有界的小 JSON 同步读可以接受，异步读则会把整个入口
 * 变成 async 并改变宿主看到的装配顺序。
 */
export declare function readSettingsSync(options?: SettingsOptions): {
    settings: SpaceSettings;
    warnings: string[];
};
