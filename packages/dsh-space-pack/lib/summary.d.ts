/**
 * 四域摘要：给 chip 与设置页页头用的那一份。
 *
 * 只读、只汇总「当前工作区此刻绑了哪张 pack、叫什么名字」，不参与求值链，
 * 也不写盘。四域各自读自己的策略文件；一个域读失败只让那一行降级，不连坐。
 */
import type { DomainId } from './settings.js';
/** 当前装配版启用的已挂载域清单。 */
export declare const MOUNTED_DOMAIN_IDS: readonly ["model"];
export interface DomainSummary {
    readonly id: DomainId;
    /** 该域此刻是否启用（来自域开关，不是 pack 内容）。 */
    readonly enabled: boolean;
    /** 工作区绑定表的原始值；未绑定为 null，可能指向已删除的 pack。 */
    readonly binding: string | null;
    /** 求值后的生效 pack id。 */
    readonly packId: string;
    /** 求值后的生效 pack 名。 */
    readonly packName: string;
}
/**
 * 汇总已挂载域（当前仅 model 域）。
 */
export declare function summarize(cwd: string | null, enabled: (id: DomainId) => boolean, workspaceId?: string): Promise<DomainSummary[]>;
