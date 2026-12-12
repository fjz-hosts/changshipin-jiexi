'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isPathInside, pruneEmptyDirs, removeFileInRoot } = require('../src/downloadfiles')
const { SyncManager } = require('../src/sync')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'csp-dl-'))
}

test('下载目录：只删根目录里的文件，删完清掉空的剧名文件夹', () => {
  const root = tempDir()
  const dir = path.join(root, '剧名')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, '第1集.mp4')
  fs.writeFileSync(file, 'demo')

  const result = removeFileInRoot(file, root)
  assert.equal(result.removed, true)
  assert.equal(fs.existsSync(file), false)
  assert.equal(fs.existsSync(dir), false)
  assert.equal(fs.existsSync(root), true)
  fs.rmSync(root, { recursive: true, force: true })
})

test('下载目录：目录里还有别的文件时不删目录', () => {
  const root = tempDir()
  const dir = path.join(root, '剧名')
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, '第1集.mp4')
  fs.writeFileSync(file, 'demo')
  fs.writeFileSync(path.join(dir, 'other.txt'), 'keep')

  const result = removeFileInRoot(file, root)
  assert.equal(result.removed, true)
  assert.equal(fs.existsSync(dir), true)
  fs.rmSync(root, { recursive: true, force: true })
})

test('下载目录：拒绝删除根目录外的文件', () => {
  const root = tempDir()
  const outside = path.join(os.tmpdir(), `csp-out-${process.pid}.txt`)
  fs.writeFileSync(outside, 'x')
  const result = removeFileInRoot(outside, root)
  assert.equal(result.removed, false)
  assert.ok(result.error)
  assert.equal(fs.existsSync(outside), true)
  assert.equal(isPathInside(outside, root), false)
  pruneEmptyDirs(path.dirname(outside), root)
  fs.rmSync(outside, { force: true })
  fs.rmSync(root, { recursive: true, force: true })
})

test('同步：拉到远端后合并，并把本地状态推回去', async () => {
  const calls = []
  const merged = []
  const store = {
    exportData: () => ({
      history: [{ url: 'https://v.qq.com/x/cover/a.html', title: '测试', at: Date.now() }],
      shortHistory: [],
      musicHistory: [],
      musicFavorites: [],
      follows: [],
      lineMemory: {},
      player: { rate: 1 },
    }),
    mergeRemote: (data) => merged.push(data),
    markSynced: () => calls.push('synced'),
    get: () => 0,
  }
  const account = {
    token: 'token',
    request: async (pathname, options = {}) => {
      calls.push(`${options.method || 'GET'} ${pathname}`)
      if (!options.method || options.method === 'GET') return { data: { v: 1, history: [] } }
      return { ok: true }
    },
  }
  const sync = new SyncManager({ account, store, log: () => {} })
  const result = await sync.syncNow({ silent: true })
  assert.equal(result.ok, true)
  assert.equal(merged.length, 1)
  assert.ok(calls.includes('GET /api/sync'))
  assert.ok(calls.includes('PUT /api/sync'))
  assert.ok(calls.includes('synced'))
  assert.equal(sync.state().enabled, true)
  sync.dispose()
})

test('同步：未登录时直接返回 offline，不发请求', async () => {
  const account = { token: '', request: async () => assert.fail('不该发请求') }
  const sync = new SyncManager({ account, store: {}, log: () => {} })
  const result = await sync.syncNow()
  assert.equal(result.ok, false)
  assert.equal(result.reason, 'offline')
})
