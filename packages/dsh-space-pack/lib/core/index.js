/**
 * 四个 pack 插件共用的服务端骨架。
 *
 * 边界见 docs/adr/0007：会话目录、会话解析、装配记账、求值链、落盘规则与协议类型放这里；
 * 宿主接线（hooks）、各包的条目 schema、mcp 的连接与闸门留在各自包里。
 */
export { cwdFromAgent, cwdFromObserved } from './cwd.js';
export { resolveSession } from './session.js';
export { createReconciler } from './reconcile.js';
export { releaseOnce } from './dispose.js';
export { createAgentLifecycle, } from './lifecycle.js';
export { createSnapshotCache, filesFingerprint, } from './snapshot-cache.js';
export { toResponse, wrap, readFetchFace, registerRoutes, } from './routes.js';
export { registerSpaceCommand, registerCommandTrees, summarizeNames, } from './bindCommand.js';
export { storePaths, readText, transact, previewText, writableReason, } from './store.js';
export { createResolver, groupIdOf, normalizeCwd, rankOf, resolveBound, RANK_ORDER, } from './policy.js';
export { pendingKeyOf, PENDING_KEY_RULES } from './pendingKeys.js';
export { staleKeysOf } from './stale.js';
export { parseCommands, filesOf, MAX_COMMANDS, } from './ops.js';
export { assertNameFree, assertPackRoom, copyName, findPack, nextGroupId, nextPackId, requireName, setKey, } from './draft.js';
export { isPlainRecord, readJson, parseRoster, packViews, } from './roster.js';
export { effective, } from './effective.js';
