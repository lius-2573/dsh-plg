import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { workspaceIndex } from '../../../lib/domains/model/workspace.js'
import { applyCommands, loadState, scopedState } from '../../../lib/domains/model/policy.js'

const ctx = registry => ({ get: name => name === 'workspaceRegistry' ? registry : undefined })
const registry = (rows, paths) => ({
  list: () => rows, resolveBySession: id => rows.find(row => row.sessionIds.includes(id)),
  environments: { mainDirectory: id => paths[id] },
})

test('0.3 的 path + sessionIds 兼容，包括创建先于 attach；无注册表保留目录模式', () => {
  const rows = [{ id: 'A', path: '/one', sessionIds: ['s1'] }]
  const index = workspaceIndex(ctx({ list: () => rows }))
  assert.equal(index.bySession('s1', '/one/').legacyCwd, '/one')
  assert.equal(index.bySession('new', '/one').workspaceId, 'A')
  assert.equal(index.bySession('other', '/two').legacyCwd, null)
  assert.equal(workspaceIndex(ctx()).bySession('s1', '/one').legacyCwd, '/one')
  assert.equal(workspaceIndex({ get() { throw new Error('unavailable') } }).byDirectory('/one').legacyCwd, null)
})

test('0.4 同路径不同 ID：未挂接、无 ID、失效 ID 与显式 default 都不继承旁边的绑定', async () => {
  const rows = ['A', 'B'].map(id => ({ id, sessionIds: ['s' + id], defaultEnvironmentId: id }))
  const index = workspaceIndex(ctx(registry(rows, { A: '/one/', B: '/one' })))
  const home = await mkdtemp(join(tmpdir(), 'model-id-'))
  await applyCommands(null, [
    { op: 'createPack', name: 'first' }, { op: 'createPack', name: 'second' },
    { op: 'bind', cwd: '/one', packId: 'p2' }, { op: 'bind', workspaceId: 'A', packId: 'p1' },
  ], { home })
  const state = await loadState(null, { home })
  const selected = (id, source = state) => {
    const scope = index.bySession(id, '/one')
    return scopedState(source, scope.legacyCwd, scope.workspaceId).packId
  }
  assert.equal(selected('sA'), 'p1')
  assert.equal(selected('sB'), 'default')
  assert.equal(selected('pending'), 'default')
  assert.equal(index.byDirectory('/one').legacyCwd, null)
  for (const packId of ['p2', 'ghost', null]) {
    const updated = await applyCommands('/one', [{ op: 'bind', workspaceId: 'B', packId }], { home, workspaceId: 'B' })
    assert.equal(selected('sA', updated), 'p1')
    assert.equal(selected('sB', updated), packId === 'p2' ? 'p2' : 'default')
    assert.equal(updated.packId, selected('sB', updated))
    assert.equal(updated.bindings.bindings['/one'], 'p2')
  }
})

test('0.4 移入不同目录：归属随 ID，不拿创建目录或目标目录的旧键；主目录变更后重新判断', () => {
  const rows = [{ id: 'A', sessionIds: ['s'], defaultEnvironmentId: 'main' }]
  const paths = { main: '/new' }
  const context = ctx(registry(rows, paths))
  const moved = workspaceIndex(context).bySession('s', '/old')
  assert.equal(moved.workspaceId, 'A')
  assert.equal(moved.cwd, '/new')
  assert.equal(moved.legacyCwd, null)
  assert.equal(workspaceIndex(context).bySession('pending', '/new').legacyCwd, null)
  paths.main = '/old'
  assert.equal(workspaceIndex(context).bySession('s', '/old').legacyCwd, '/old')
  rows.push({ id: 'B', sessionIds: [], defaultEnvironmentId: 'missing' })
  assert.equal(workspaceIndex(context).bySession('s', '/old').legacyCwd, null)
})

test('ID 修改不重写冲突目录或扩展；切换 UI 不覆盖原自定义默认配置', async () => {
  const home = await mkdtemp(join(tmpdir(), 'model-preserve-'))
  const dir = join(home, 'packs', 'model')
  await mkdir(dir, { recursive: true })
  const original = { version: 1, bindings: { '/one': 'p1', '/one/': 'p2' }, extra: ['kept'] }
  const custom = { name: 'custom', session: { provider: 'sample', model: 'm', extension: true }, tiers: {}, metadata: 'keep' }
  const path = join(dir, 'workspaces.json')
  const packs = join(dir, 'packs.json')
  await writeFile(path, JSON.stringify(original))
  await writeFile(packs, JSON.stringify({ version: 1, packs: { default: custom } }))
  assert.equal((await loadState('/one', { home })).binding, null)
  const refused = await applyCommands(null, [{ op: 'bind', cwd: '/one', packId: null }], { home })
  assert.equal(refused.written, false)
  await applyCommands(null, [{ op: 'bind', workspaceId: 'a', packId: null }, { op: 'defaultTab', value: 'workspace' }], { home })
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { ...original, workspaceBindings: { a: 'default' } })
  assert.deepEqual(JSON.parse(await readFile(packs, 'utf8')).packs.default, custom)
  await writeFile(path, JSON.stringify({ workspaceBindings: ['invalid'] }))
  const invalid = await applyCommands(null, [{ op: 'bind', workspaceId: 'a', packId: 'p2' }], { home })
  assert.equal(invalid.written, false)
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { workspaceBindings: ['invalid'] })
})
