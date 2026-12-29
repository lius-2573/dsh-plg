/**
 * 四域摘要：给 chip 与设置页页头用的那一份。
 *
 * 只读、只汇总「当前工作区此刻绑了哪张 pack、叫什么名字」，不参与求值链，
 * 也不写盘。四域各自读自己的策略文件；一个域读失败只让那一行降级，不连坐。
 */
import { loadState as loadModel, resolve as resolveModel } from './domains/model/policy.js';
/** 当前装配版启用的已挂载域清单。 */
export const MOUNTED_DOMAIN_IDS = ['model'];
async function rowOf(id, cwd, workspaceId) {
    if (id === 'model') {
        const state = await loadModel(cwd, { workspaceId });
        const resolved = resolveModel(state, cwd);
        return { binding: state.binding, packId: resolved.id, packName: resolved.pack.name };
    }
    return { binding: null, packId: 'default', packName: '默认' };
}
/**
 * 汇总已挂载域（当前仅 model 域）。
 */
export async function summarize(cwd, enabled, workspaceId) {
    const rows = [];
    for (const id of MOUNTED_DOMAIN_IDS) {
        const on = enabled(id);
        try {
            rows.push({ id, enabled: on, ...(await rowOf(id, cwd, workspaceId)) });
        }
        catch {
            rows.push({ id, enabled: on, binding: null, packId: 'default', packName: '默认' });
        }
    }
    return rows;
}
