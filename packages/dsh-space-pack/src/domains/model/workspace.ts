import { normalizeCwd } from './pack.js'

/** cwd 用于显示；只有 legacyCwd 才能读取旧绑定。两者不能互换。 */
export interface WorkspaceScope {
  readonly workspaceId?: string
  readonly cwd: string | null
  readonly legacyCwd: string | null
  readonly title?: string
}

interface Workspace {
  id: string
  title?: string
  path?: string
  defaultEnvironmentId?: string
  sessionIds?: readonly string[]
}

interface Registry {
  list(): Workspace[]
  resolveBySession?(id: string): Workspace | undefined
  environments?: { mainDirectory(id: string): string }
}

export interface RegistryContext { get(name: string): unknown }

const unbound: WorkspaceScope = { cwd: null, legacyCwd: null }

/** 每次决策只取一次内存快照。不用 resolveByPath：0.4 返回首个命中，不能证明唯一。 */
export function workspaceIndex(context?: RegistryContext) {
  let registry: Registry | undefined
  let items: Workspace[] = []
  let legacy = false
  let complete = true
  const rows = new Map<string, WorkspaceScope>()
  const counts = new Map<string, number>()
  try {
    registry = context?.get('workspaceRegistry') as Registry | undefined
    // 无注册表的老宿主仍可直接读写目录。服务存在但未就绪、坏快照均不可猜测。
    legacy = registry === undefined
    items = registry?.list() ?? []
    for (const item of items) {
      if (!validId(item.id) || rows.has(item.id)) throw new Error('invalid workspace id')
      let path: string | undefined
      try {
        path = item.defaultEnvironmentId === undefined ? item.path
          : registry?.environments?.mainDirectory(item.defaultEnvironmentId)
      } catch { /* 主目录读不到也应保留 ID 绑定。 */ }
      const cwd = typeof path === 'string' && path.trim() !== '' ? path : null
      const key = normalizeCwd(cwd)
      if (key === null) complete = false
      else counts.set(key, (counts.get(key) ?? 0) + 1)
      rows.set(item.id, { workspaceId: item.id, title: item.title, cwd, legacyCwd: null })
    }
    if (complete) {
      for (const [id, row] of rows) {
        const key = normalizeCwd(row.cwd)
        if (key !== null && counts.get(key) === 1) rows.set(id, { ...row, legacyCwd: key })
      }
    }
  } catch {
    legacy = false
    items = []
    rows.clear()
  }

  const byDirectory = (cwd: string | null): WorkspaceScope => {
    const key = normalizeCwd(cwd)
    if (key === null) return unbound
    if (legacy) return { cwd, legacyCwd: key }
    return [...rows.values()].find(row => row.legacyCwd === key) ?? unbound
  }
  const bySession = (sessionId: string, cwd: string | null): WorkspaceScope => {
    if (legacy) return byDirectory(cwd)
    let row: WorkspaceScope | undefined
    try {
      if (typeof registry?.resolveBySession === 'function') {
        // 0.4：未挂接不是“属于目录里的第一个工作区”，即使当前只有一个也不能猜。
        const owner = registry.resolveBySession(sessionId)
        if (owner) row = rows.get(owner.id)
      } else {
        const owners = items.filter(item => item.sessionIds?.includes(sessionId))
        if (owners.length === 0) return byDirectory(cwd) // 0.3：创建先于 attach，目录须唯一。
        if (owners.length === 1) row = rows.get(owners[0]!.id)
      }
    } catch { return unbound }
    if (!row) return unbound
    // 移入的会话不继承原目录或目标目录的遗留值；只有显式的目标 ID 可命中。
    return normalizeCwd(cwd) === row.legacyCwd ? row : { ...row, legacyCwd: null }
  }
  return { bySession, byDirectory, byId: (id: string) => rows.get(id), rows: legacy ? undefined : [...rows.values()] }
}

export function validId(id: unknown): id is string {
  return typeof id === 'string' && id.trim() !== '' && id === id.trim() && !Object.hasOwn(Object.prototype, id)
}
