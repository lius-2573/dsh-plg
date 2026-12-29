import { asRecord, nonEmpty } from './unknown.js'

/**
 * 会话创建目录，不是工作区身份。0.4 允许同目录多工作区和跨目录挂接；
 * 当前归属以 workspaceRegistry 为准。不能读会随 cd 改变的 workingDirectory。
 */

/** 活动 Agent 的创建目录。 */
export function cwdFromAgent(agent: unknown): string | null {
  const session = asRecord(asRecord(agent)?.['session'])
  return nonEmpty(asRecord(session?.['header'])?.['cwd'])
}

/**
 * `observeSession` 快照的创建目录。
 *
 * 同样以 header 为准。观察体上的 `projections.values.workingDirectory` 是投影值，
 * 与 `cwdFromAgent` 保持同一口径，否则 live 与非 live 两条路径会给出不同结论。
 */
export function cwdFromObserved(observation: unknown): string | null {
  return nonEmpty(asRecord(asRecord(observation)?.['header'])?.['cwd'])
}
