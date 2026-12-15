/**
 * 本包的命令定义。
 *
 * 骨架（`op` / `files` / `parse` 的调用约定）在 `src/core`；
 * 这里只把三个草稿类型绑到本包的形状上。
 *
 * 与另外三个 manager 的差别：model 的 `applyTo*` 是「一次遍历处理整批」，而
 * `OpSpec.apply*` 是「一条命令一次」。表里只放 `parse` 与 `files`——批处理语义
 * 留在 `policy.ts` 的自由函数里，不强行套进单条命令的接口。
 */
import type { OpSpec, OpTable } from '../../core/index.js';
import type { PackCommand } from './policy.js';
import type { PromptTierOverride, TierId, UiState } from './pack.js';
/** 写 `packs.json`（含 ui 段）时的草稿。 */
export interface PacksDraft {
    packs: Record<string, unknown>;
    ui: UiState;
}
/** 写 `prompts.json` 时的草稿。 */
export interface PromptsDraft {
    delegation: string | undefined;
    tiers: Partial<Record<TierId, PromptTierOverride>>;
}
/** 写 `workspaces.json` 时的草稿；`changed` 决定要不要真建文件。 */
export interface BindingsDraft {
    bindings: Record<string, string>;
    changed: boolean;
}
export type ModelOpSpec = OpSpec<PackCommand, PacksDraft, PromptsDraft, BindingsDraft>;
/** op → 定义。加一个 op 只改这里与 `pack.ts` 的 union。 */
export declare const OPS: OpTable<PackCommand, PacksDraft, PromptsDraft, BindingsDraft>;
