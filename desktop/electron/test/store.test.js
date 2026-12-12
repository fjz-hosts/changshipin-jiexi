'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Store } = require('../src/store')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'csp-store-'))
}

test('历史：同一部剧的多集合并成一条，seriesKey 一致', () => {
  const dir = tempDir()
  const store = new Store(dir)
  store.addHistory({ url: 'https://v.qq.com/x/cover/abc/one.html', title: '测试剧 第1集', episode: '第1集', lineId: 'qq' })
  const list = store.addHistory({ url: 'https://v.qq.com/x/cover/abc/two.html', title: '测试剧 第2集', episode: '第2集' })
  assert.equal(list.length, 1)
  assert.ok(list[0].seriesKey)
  assert.equal(list[0].episode, '第2集')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('追剧：去重、上限 100、补丁更新', () => {
  const dir = tempDir()
  const store = new Store(dir)
  const first = store.addFollow({ url: 'https://v.qq.com/x/cover/abc.html', title: '测试剧' })
  assert.equal(first.ok, true)
  const again = store.addFollow({ url: 'https://v.qq.com/x/cover/abc.html', title: '测试剧' })
  assert.equal(again.duplicate, true)
  assert.equal(store.listFollows().length, 1)
  const id = store.listFollows()[0].id
  const list = store.updateFollow(id, { lastCount: 12, newCount: 2 })
  assert.equal(list[0].lastCount, 12)
  assert.equal(list[0].newCount, 2)
  for (let i = 0; i < 120; i += 1) store.addFollow({ url: `https://v.qq.com/x/cover/p${i}.html`, title: `剧${i}` })
  assert.ok(store.listFollows().length <= 100)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('播放器偏好与线路记忆：重启后还在，越界值被夹紧', () => {
  const dir = tempDir()
  const store = new Store(dir)
  store.savePlayerPrefs({ rate: 1.5, volume: 0.4, muted: true })
  store.rememberLine('t:qq:测试剧', 'line-2')
  store.flush()
  const reloaded = new Store(dir)
  const prefs = reloaded.playerPrefs()
  assert.equal(prefs.rate, 1.5)
  assert.equal(prefs.volume, 0.4)
  assert.equal(prefs.muted, true)
  assert.equal(reloaded.lineMemory()['t:qq:测试剧'].lineId, 'line-2')
  reloaded.savePlayerPrefs({ rate: 99 })
  assert.ok(reloaded.playerPrefs().rate <= 2)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('下载任务：重启后未完成的任务标记为已中断，完成后可移除', () => {
  const dir = tempDir()
  const store = new Store(dir)
  store.saveDownloadTask({ id: 't1', title: '测试', status: 'running', percent: 30 })
  store.saveDownloadTask({ id: 't2', title: '完成', status: 'done', percent: 100 })
  const tasks = store.listDownloadTasks()
  assert.equal(tasks.length, 2)
  assert.equal(tasks.find((item) => item.id === 't1').percent, 30)
  store.flush()
  const reloaded = new Store(dir)
  const interrupted = reloaded.listDownloadTasks().find((item) => item.id === 't1')
  assert.equal(interrupted.status, 'interrupted')
  reloaded.removeDownloadTask('t1')
  assert.equal(reloaded.listDownloadTasks().length, 1)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('配置导出：导出结果不含登录 cookie', () => {
  const dir = tempDir()
  const store = new Store(dir)
  store.saveMusicCookies({ netease: 'MUSIC_U=secret' })
  store.addHistory({ url: 'https://v.qq.com/x/cover/abc.html', title: '测试剧 第1集' })
  const data = store.exportData()
  assert.ok(Array.isArray(data.history))
  assert.equal(data.musicCookies, undefined)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('跨设备合并：按时间取新，旧的本地记录被远端覆盖', () => {
  const dir = tempDir()
  const store = new Store(dir)
  store.addHistory({ url: 'https://v.qq.com/x/cover/abc.html', title: '测试剧 第1集', progress: 10 })
  const local = store.snapshot().history[0]
  const remote = {
    history: [{ ...local, progress: 600, at: local.at + 60_000 }],
  }
  const result = store.mergeRemote(remote)
  assert.equal(result.ok, true)
  const merged = store.snapshot().history
  assert.equal(merged.length, 1)
  assert.equal(merged[0].progress, 600)
  fs.rmSync(dir, { recursive: true, force: true })
})
