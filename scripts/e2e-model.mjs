/** Model-only 验收。子进程只继承可执行路径，使用合成 profile；不启动 GUI、服务器或 LLM。 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.argv[2] !== '--fixture') {
  const base = await realpath(tmpdir())
  const root = await mkdtemp(join(base, 'space-pack-model-'))
  try {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--fixture', root], {
      cwd: root, stdio: 'inherit', env: { HOME: root, USERPROFILE: root, DSH_HOME: join(root, 'dsh'), TMPDIR: root },
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } finally {
    assert.equal(dirname(root), base)
    assert.equal(await realpath(root), root)
    await rm(root, { recursive: true, force: true })
  }
} else {
  const root = resolve(process.argv[3])
  assert.equal(root, process.cwd())
  assert.equal(process.env.HOME, root)
  assert.equal(process.env.DSH_HOME, join(root, 'dsh'))
  const { apply } = await import('../packages/dsh-space-pack/lib/index.js')
  const dir = join(root, 'dsh', 'packs', 'model')
  const packsFile = join(dir, 'packs.json')
  const bindingsFile = join(dir, 'workspaces.json')
  await mkdir(dir, { recursive: true })
  const cwd = join(root, 'shared')
  const route = model => ({ provider: 'synthetic', model })
  const pack = (name, tier) => ({ name, session: route(name), tiers: tier ? {
    [tier]: { name: tier, primary: route('missing'), fallbacks: [{ ...route('child-' + name), reasoningEffort: 'medium' }] },
  } : {} })
  const initial = { version: 1, packs: { default: pack('custom-default'), old: pack('legacy') } }
  const old = { version: 1, bindings: { [cwd + '/']: 'old' }, extra: ['preserve'], extension: { future: true } }
  await writeFile(packsFile, JSON.stringify(initial))
  await writeFile(bindingsFile, JSON.stringify(old))
  const rows = ['a', 'b'].map(id => ({ id, title: id, defaultEnvironmentId: 'env-' + id, sessionIds: [] }))
  const paths = new Map(rows.map(item => [item.defaultEnvironmentId, cwd]))
  const registry = {
    list: () => rows,
    environments: { mainDirectory: id => paths.get(id) },
    resolveBySession: id => rows.find(row => row.sessionIds.includes(id)),
  }
  const routes = new Map(), listeners = new Map(), live = new Map(), disposers = [], warnings = []
  const defaults = [], activations = []
  // 自由点名的唯一许可项与所有固定档位均不相交；预设档位不得查询或更改它。
  const allowed = Object.freeze([Object.freeze(route('free-choice'))])
  let policyQueries = 0
  const policy = Object.freeze({ allowedRoutes() { policyQueries++; return allowed } })
  const services = {
    workspaceRegistry: registry,
    agents: { get: id => live.get(id), list: () => [...live.values()], turnBoundaryOf: session => ({ lastTurn: session.turn, openTurnStartSeq: null }) },
    connection: { fetch: { register(spec) { routes.set(spec.path, spec.fetch); return () => routes.delete(spec.path) } } },
    agentDefaultModel: { currentSelection: () => route('host-default'), saveSelection: async selection => defaults.push(selection) },
    subagentModelSelection: policy,
    commands: { register(spec) { services.command = spec; return () => {} } },
  }
  const ctx = {
    get: key => services[key], inject: (_deps, cb) => cb(), effect: cb => disposers.push(cb()),
    on: (name, cb) => { listeners.set(name, cb); return () => listeners.delete(name) },
    logger: { info() {}, warn: msg => warnings.push(msg) },
  }
  apply(ctx)
  const post = async (op, body = {}, failure) => {
    const endpoint = '/api/' + (op.includes('/') ? op : 'model-pack/' + op)
    const response = await routes.get(endpoint)(new Request('https://test.invalid' + endpoint, { method: 'POST', body: JSON.stringify(body) }))
    assert.equal(response.status, 200)
    const envelope = await response.json()
    assert.equal(envelope.ok, !failure, JSON.stringify(envelope.error))
    if (failure) assert.equal(envelope.error.code, failure)
    return envelope.value
  }
  const bind = (workspaceId, packId) => ({ op: 'bind', workspaceId, packId })
  const save = (...commands) => post('apply', { commands })
  const create = async (id, turn = 0) => {
    const tools = new Map(), sections = new Map(), blocked = new Set()
    let selection = route('host-default')
    const scoped = {
      tools: {
        register(tool) { assert(!tools.has(tool.name)); tools.set(tool.name, tool); return () => tools.delete(tool.name) },
        restrict({ deny }) { assert(tools.has('subagent_tier')); blocked.add(deny[0]); return () => blocked.delete(deny[0]) },
      },
      systemPrompt: { section(spec) { assert(!sections.has(spec.name)); sections.set(spec.name, spec); return () => sections.delete(spec.name) } },
      subagents: {
        resolveMaxDepth: () => 1,
        getProvider: name => name === 'spawn' ? { capabilities: { agentOptions: true } } : undefined,
        async startActivation(spec) { activations.push(spec); return { childId: 'child', name: spec.name } },
      },
      llm: { async resolveCallConfig(sel) { if (sel.model === 'missing') throw new Error('synthetic offline') } },
      agentTeams: { isEnabled: () => true },
    }
    const agent = {
      id, tools, sections, blocked, ctx: { get: key => scoped[key] ?? services[key] },
      session: { header: { id, cwd }, turn },
      model: { select: next => { selection = next }, current: () => selection },
    }
    live.set(id, agent)
    await listeners.get('agent/created')({ agent })
    return agent
  }
  const attach = (agent, index) => {
    for (const row of rows) row.sessionIds = row.sessionIds.filter(id => id !== agent.id)
    const owner = rows[index]
    const value = { sessionIds: [agent.id, ...owner.sessionIds] }
    // 刻意在内存里的 owner 更新之前发通知，模拟真实持久化顺序。
    listeners.get('domain/changed')({ domain: 'workspace', table: 'workspaces', operation: 'put', key: owner.id, value })
    owner.sessionIds = value.sessionIds
  }
  const read = sessionId => post('read', { sessionId })
  const dispatch = async (agent, tier) => {
    const tool = agent.tools.get('subagent_tier')
    assert.equal(tool.parameters.additionalProperties, false)
    assert.deepEqual(tool.parameters.properties.tier.enum, [tier])
    assert(agent.blocked.has('subagent'))
    assert.match(agent.sections.get('model-pack.team').text({}), /write_scopes/)
    const result = await tool.execute({ tier, prompt: 'synthetic', name: 'worker' }, { agent, signal: new AbortController().signal })
    assert.equal(result.name, 'worker', result.message)
    assert.equal(activations.at(-1).provider, 'spawn')
    assert.equal(activations.at(-1).delivery, 'parent')
    assert.equal(activations.at(-1).parent, agent)
    assert.equal(activations.at(-1).agentOptions.provider, 'synthetic')
    assert.equal(activations.at(-1).maxDepth, 1)
    assert.equal(activations.at(-1).agentOptions.reasoningEffort, 'medium')
    return activations.at(-1).agentOptions.model
  }

  const first = await post('read')
  assert.equal(first.workspaces.length, 2)
  assert.equal(first.workspaces.every(row => row.legacyCwd === null), true)
  assert.deepEqual(first.state.packs.packs, initial.packs)
  assert.equal(await readFile(packsFile, 'utf8'), JSON.stringify(initial))
  assert.equal(await readFile(bindingsFile, 'utf8'), JSON.stringify(old))
  await post('apply', { commands: [{ op: 'bind', cwd, packId: 'old' }] }, 'bad-request')
  await post('apply', { commands: [bind('unknown', 'old')] }, 'bad-request')
  await post('apply', { commands: [bind('__proto__', 'old')] }, 'bad-request')
  await post('apply', { commands: [{ op: 'constructor' }] }, 'bad-request')
  await save({ op: 'createPack', name: 'temporary' })
  assert.equal((await save({ op: 'renamePack', packId: 'p1', name: 'renamed' })).state.packs.packs.p1.name, 'renamed')
  await save({ op: 'putPack', packId: 'p1', pack: pack('Alpha', 'tier1') }, { op: 'putPack', packId: 'p2', pack: pack('Beta', 'tier4') })
  const preview = await post('apply', { workspaceId: 'a', commands: [bind('a', 'p1')], dryRun: true })
  assert.equal(preview.resolved.id, 'p1')
  assert.equal(await readFile(bindingsFile, 'utf8'), JSON.stringify(old))
  await save(bind('a', 'p1'))
  assert.equal((await post('read', { workspaceId: 'b' })).resolved.id, 'default')
  await save(bind('b', 'p2'))
  assert.deepEqual(JSON.parse(await readFile(bindingsFile, 'utf8')), { ...old, workspaceBindings: { a: 'p1', b: 'p2' } })
  assert.deepEqual(defaults, [])

  const a = await create('s-a'), b = await create('s-b')
  assert.equal(a.model.current().model, 'custom-default')
  attach(a, 0); attach(b, 1)
  assert.equal(a.model.current().model, 'Alpha')
  assert.equal(b.model.current().model, 'Beta')
  assert.equal((await read(a.id)).resolved.id, 'p1')
  assert.equal((await post('space-pack/state', { sessionId: b.id })).domains[0].packId, 'p2')
  for (const extra of [{ provider: 'synthetic' }, { model: 'free-choice' }, { reasoningEffort: 'low' }, { reasoning_effort: 'low' }, { agentOptions: allowed[0] }, { channel: 'caller' }, { delivery: 'caller' }]) {
    const result = await a.tools.get('subagent_tier').execute({ tier: 'tier1', prompt: 'work', ...extra }, { agent: a })
    assert.equal(result.kind, 'error')
  }
  assert.deepEqual(activations, [])
  assert.equal(await dispatch(a, 'tier1'), 'child-Alpha')
  assert.equal(await dispatch(b, 'tier4'), 'child-Beta')
  assert.equal(policyQueries, 0)
  const manual = await create('s-manual')
  attach(manual, 0)
  manual.model.select(route('manual-selection'))
  b.session.turn = 1
  await save(bind('a', 'p2'), bind('b', 'p1'))
  assert.deepEqual(manual.model.current(), route('manual-selection'))
  assert.equal(await dispatch(manual, 'tier4'), 'child-Beta')
  assert.deepEqual(manual.model.current(), route('manual-selection'))
  assert.equal(a.model.current().model, 'Beta')
  assert.equal(b.model.current().model, 'Beta')
  assert.equal(await dispatch(b, 'tier1'), 'child-Alpha')
  paths.set('env-b', join(root, 'different'))
  attach(a, 1)
  assert.equal((await read(a.id)).workspace.legacyCwd, null)
  assert.equal(a.model.current().model, 'Alpha')
  await post('apply', { sessionId: a.id, commands: [bind('a', 'p2')] }, 'bad-request')
  const command = await services.command.handler({ agent: a, rawInput: 'model default' })
  assert.equal(command.kind, 'success', command.text)
  assert.equal((await read(a.id)).resolved.id, 'default')
  assert.equal((await post('read', { workspaceId: 'a' })).resolved.id, 'p2')
  assert.deepEqual(defaults, [])
  await save({ op: 'deletePack', packId: 'p1' }, { op: 'deletePack', packId: 'p2' })
  assert.deepEqual((await post('read')).state.packs.packs, initial.packs)
  assert.deepEqual(JSON.parse(await readFile(bindingsFile, 'utf8')).bindings, old.bindings)
  assert.equal(a.tools.size, 0)
  assert.equal(b.blocked.size, 0)
  assert.equal(manual.blocked.size, 0)
  assert.equal(policyQueries, 0)
  assert.equal(services.subagentModelSelection, policy)
  assert.deepEqual(services.subagentModelSelection.allowedRoutes(), [route('free-choice')])
  await save({ op: 'packSession', packId: 'default', session: route('new-default') })
  assert.deepEqual(defaults, [route('new-default')])
  for (const dispose of disposers.reverse()) dispose?.()
  assert.equal(routes.size, 0)
  assert(!warnings.some(warning => warning.includes('施加失败')), JSON.stringify(warnings))
  console.log('PASS: model-only isolated handler/command/hooks/delegation round trip')
}
