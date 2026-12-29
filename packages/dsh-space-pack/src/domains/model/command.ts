/**
 * 模型域的 `/sp model` 入口。
 *
 * 骨架在 `src/core` 的 `registerSpaceCommand`。本域的 pack 只有会话路由与
 * 至多四档，摘要按「会话路由 / 档位数」说。
 *
 * 绑定只更新委派与空白会话的模型，不改进程默认或已有轮次的会话模型。
 */

import { summarizeNames, type BindChoice, type BindDomain, type BindView } from '../../core/index.js'
import { DEFAULT_PACK, DEFAULT_PACK_ID, type Pack } from './pack.js'
import { applyCommands, loadState, type PackPathOptions } from './policy.js'
import { workspaceIndex } from './workspace.js'

/** 命令面需要的最小 ctx。 */
export interface CommandContext {
  get(name: string): unknown
  inject(names: readonly string[], callback: () => void): unknown
  effect(callback: () => () => void): unknown
  logger: { warn(message: string): void }
}

/** 一张 pack 相对 default 改了多少：会话路由与档位分开数。 */
function summaryOf(pack: Pack, base: Pack): string {
  const parts: string[] = []
  const route = pack.session
  const baseRoute = base.session
  const routeSame =
    (route === undefined && baseRoute === undefined) ||
    (route !== undefined &&
      baseRoute !== undefined &&
      route.provider === baseRoute.provider &&
      route.model === baseRoute.model &&
      (route.reasoningEffort ?? '') === (baseRoute.reasoningEffort ?? ''))
  if (!routeSame && route !== undefined) parts.push(`会话路由 ${route.provider}/${route.model}`)
  const tiers: string[] = []
  for (const [id, tier] of Object.entries(pack.tiers)) {
    if (base.tiers[id as keyof typeof base.tiers] !== undefined) continue
    tiers.push((tier as { name?: string } | undefined)?.name ?? id)
  }
  const tierText = summarizeNames('档位', tiers)
  if (tierText !== '') parts.push(tierText)
  return parts.join(' · ')
}

async function viewOf(cwd: string | null, options: PackPathOptions): Promise<BindView> {
  const state = await loadState(cwd, options)
  const base = state.packs.packs[DEFAULT_PACK_ID] ?? DEFAULT_PACK
  const choices: BindChoice[] = []
  for (const id of Object.keys(state.packs.packs).sort()) {
    const pack = state.packs.packs[id]
    if (pack === undefined) continue
    const builtin = id === DEFAULT_PACK_ID
    choices.push({
      id,
      name: builtin ? DEFAULT_PACK.name : pack.name,
      builtin,
      summary: builtin ? '' : summaryOf(pack, base),
    })
  }
  return { binding: state.binding, packId: state.packId, choices }
}

/**
 * 交给命令面：读视图 + 写绑定。
 *
 * `options` 透传给 policy 的路径解析：生产不传（走 `$DSH_HOME`），测试用它把根目录
 * 钉在临时目录上，不必改全局环境变量——这个包的其它用例在同进程里断言 `DSH_HOME`。
 */
export function bindDomain(
  context: CommandContext,
  reapply: () => Promise<void>,
  options: PackPathOptions = {},
): BindDomain {
  const scopeOf = (cwd: string, sessionId?: string) => {
    const index = workspaceIndex(context)
    return sessionId ? index.bySession(sessionId, cwd) : index.byDirectory(cwd)
  }
  return {
    id: 'model',
    note: '主模型对空白和新会话生效，已有轮次的会话只更新委派档位。',
    view: async (cwd, sessionId) => {
      const scope = scopeOf(cwd, sessionId)
      const view = await viewOf(scope.legacyCwd, { ...options, workspaceId: scope.workspaceId })
      return scope.workspaceId ? { ...view, workspaceLabel: [scope.title, scope.cwd, scope.workspaceId].filter(Boolean).join(' · ') } : view
    },
    apply: async (cwd, packId, sessionId) => {
      const scope = scopeOf(cwd, sessionId)
      if (!scope.workspaceId && !scope.legacyCwd) throw new Error('工作区不明，拒绝按目录猜测')
      const state = await applyCommands(scope.legacyCwd, [{ op: 'bind', cwd, workspaceId: scope.workspaceId, packId }], options)
      if (!state.written) throw new Error(state.warnings.join('；'))
      // 回读前更新 live 视图，避免下一次委派仍拿到旧枚举。
      await reapply().catch((thrown: unknown) => {
        context.logger.warn(`model-pack: 命令绑定后重新落地失败（策略已写入）：${String(thrown)}`)
      })
      return { warnings: state.warnings }
    },
  }
}
