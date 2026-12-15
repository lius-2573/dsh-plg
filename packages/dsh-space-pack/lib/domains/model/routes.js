/**
 * 面板数据路由：`POST /api/model-pack/{read,apply}`。
 *
 * 两个处理函数只依赖注入进来的 `RouteDeps`，不读宿主 ctx、不 import policy 的运行时：
 * 这样它们能在 `node --test` 下用真的 policy 函数加一个临时 home 完整跑通。
 * 注册动作（取 `connection.fetch.register`、生命周期 disposer）留在编排层。
 *
 * 一条硬约束：**HTTP 状态恒为 200**，错误只走信封里的 `code`。
 * 前端只认信封；非 2xx 会让它丢掉 body，面板就只剩一句「请求失败」。
 */
import { parseCommands as parseCommandsTable } from '../../core/index.js';
import { OPS } from './ops.js';
/** 路径。宿主按完整 pathname 匹配，`/api` 前缀不能省。 */
export const ROUTES = {
    read: '/api/model-pack/read',
    apply: '/api/model-pack/apply',
};
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** 日志失败不该拖垮一次响应：宿主 logger 在卸载中途可能已经不可用。 */
function warn(deps, message) {
    try {
        deps.logger.warn(message);
    }
    catch {
        // 吞掉：调用方已经在返回一个错误信封，没有第二条通道可走。
    }
}
function internal(deps, action, error) {
    warn(deps, 'model-pack: ' + action + '失败：' + String(error));
    return { ok: false, error: { code: 'internal', message: action + '失败：' + String(error) } };
}
function badRequest(message) {
    return { ok: false, error: { code: 'bad-request', message } };
}
/**
 * 取入参里的 cwd。
 *
 * 缺省、`null`、空白都表示「不回读任何工作区的绑定」——工作区粒度需要目录，
 * 没有目录就没有那一条绑定。非字符串是坏请求：静默当 null 会让 UI 以为已经绑定，
 * 实际回读的是全局视图。
 *
 * 写入本身不依赖它：`bind` 自带 cwd。
 */
function readCwd(body) {
    const raw = body?.['cwd'];
    if (raw === undefined || raw === null)
        return { ok: true, cwd: null };
    if (typeof raw !== 'string')
        return { ok: false, message: 'cwd 必须是字符串' };
    // 空白串按缺省处理，但路径本身原样保留：目录名尾部的空白不归我们修剪。
    if (raw.trim() === '')
        return { ok: true, cwd: null };
    return { ok: true, cwd: raw };
}
function buildData(deps, cwd, state) {
    const record = isRecord(state) ? state : {};
    const overrides = isRecord(record['prompts']) ? record['prompts'] : { tiers: {} };
    return {
        state,
        resolved: deps.resolve(state, cwd),
        prompts: {
            effective: deps.resolvePrompt(overrides),
            builtin: deps.builtinPrompt(),
            overrides,
        },
        support: deps.support(),
        // JSON 里 undefined 会让键直接消失；统一成 null，前端只需判真假。
        lastError: deps.lastError() ?? null,
    };
}
/**
 * 视图构造函数：`policy` 给出来时按它渲染（试算视图），否则现读一份。
 *
 * 探测结果与上一次失败始终取真实运行时——试算不改变它们，也不该让人以为变了。
 */
async function buildView(deps, cwd, policy) {
    const state = policy === undefined ? await deps.loadState(cwd) : policy;
    return { ok: true, value: buildData(deps, cwd, state) };
}
/** POST /api/model-pack/read：{ cwd? } → 状态 + 求值结果 + 探测 + 上一次失败原因。 */
export async function handleRead(deps, body) {
    try {
        const cwdResult = readCwd(body);
        if (!cwdResult.ok)
            return badRequest(cwdResult.message);
        return await buildView(deps, cwdResult.cwd);
    }
    catch (error) {
        return internal(deps, '读取模型配置', error);
    }
}
/**
 * POST /api/model-pack/apply：{ cwd?, commands, dryRun? } → 同一份视图。
 *
 * 不依赖 sessionId：`bind` 自带 cwd，写入不需要先把会话解析成目录。
 * body 里的 cwd 只决定回读哪一条绑定，缺省就是全局视图。
 *
 * `dryRun: true` 只把命令应用在内存里并返回同样的视图，不写盘、不重新落地。
 * 面板的待保存改动每一步都用它渲染「改了之后会是什么样」。
 */
export async function handleApply(deps, body) {
    try {
        const parsed = parseCommandsTable(body?.['commands'], OPS);
        if (!parsed.ok)
            return badRequest(parsed.message);
        const dryRun = body?.['dryRun'] === true;
        const cwdResult = readCwd(body);
        if (!cwdResult.ok)
            return badRequest(cwdResult.message);
        const cwd = cwdResult.cwd;
        // 两条路径的返回值都是完整状态（含本次命令产生的 warning），不再单独 loadState：
        // 那样会丢掉「默认 pack 不可删除，已忽略」这类说明。
        const state = dryRun
            ? await deps.previewCommands(cwd, parsed.commands)
            : await deps.applyCommands(cwd, parsed.commands);
        // 写盘失败必须回错误信封：客户端不读 warnings，回 ok 等于告诉用户「保存成功」。
        const written = state.written;
        if (!dryRun && written === false) {
            const detail = state.warnings?.join('；') ?? '';
            return {
                ok: false,
                error: { code: 'internal', message: '写入模型配置失败：' + (detail === '' ? '未知原因' : detail) },
            };
        }
        return await buildView(deps, cwd, state);
    }
    catch (error) {
        return internal(deps, '写入模型配置', error);
    }
}
