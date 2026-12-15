import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { summarize } from '../lib/summary.js'

test('仅汇总已挂载的 model 域', async () => {
  const home = await mkdtemp(join(tmpdir(), 'space-summary-'))
  process.env['DSH_HOME'] = home
  const cwd = join(home, 'no-such-workspace')
  const rows = await summarize(cwd, (id) => id === 'model')

  assert.deepEqual(
    rows.map((row) => row.id),
    ['model'],
  )
  assert.deepEqual(
    rows.map((row) => row.enabled),
    [true],
  )
  for (const row of rows) {
    assert.equal(row.binding, null)
    assert.equal(row.packId, 'default')
    assert.equal(row.packName, '默认')
  }
})

test('域关闭时 enabled=false 原样透传', async () => {
  const home = await mkdtemp(join(tmpdir(), 'space-summary-off-'))
  process.env['DSH_HOME'] = home
  const rows = await summarize(join(home, 'ws'), () => false)
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.id, 'model')
  assert.equal(rows[0]?.enabled, false)
})
