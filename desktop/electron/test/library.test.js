'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isVideo, isPathInside, findSubtitle, listLibrary, readSubtitleText, deleteMediaFile } = require('../src/library')
const { parsePlaylistUrl, formatDuration } = require('../src/music')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'csp-lib-'))
}

test('片库：只认视频扩展名', () => {
  assert.equal(isVideo('a.mp4'), true)
  assert.equal(isVideo('a.MKV'), true)
  assert.equal(isVideo('a.txt'), false)
  assert.equal(isVideo('a.mp4.part'), false)
})

test('片库：路径必须在根目录里', () => {
  const root = path.resolve('C:/media')
  assert.equal(isPathInside(path.join(root, 'a', 'b.mp4'), root), true)
  assert.equal(isPathInside(path.resolve('C:/other/b.mp4'), root), false)
  assert.equal(isPathInside(root, root), false)
})

test('片库：扫目录、找同名字幕', () => {
  const dir = tempDir()
  fs.mkdirSync(path.join(dir, '剧集'), { recursive: true })
  const video = path.join(dir, '剧集', '第1集.mp4')
  fs.writeFileSync(video, 'demo')
  fs.writeFileSync(path.join(dir, '剧集', '第1集.srt'), '1\n00:00:00,000 --> 00:00:01,000\n你好\n')
  fs.mkdirSync(path.join(dir, '音乐'), { recursive: true })
  fs.writeFileSync(path.join(dir, '音乐', '歌.mp3'), 'demo')

  const result = listLibrary([dir])
  assert.equal(result.ok, true)
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0].name, '第1集')
  assert.equal(result.items[0].subtitle.path, path.join(dir, '剧集', '第1集.srt'))

  const found = findSubtitle(video)
  assert.ok(found)
  assert.equal(found.kind, 'srt')
  assert.ok(readSubtitleText(found.path).includes('你好'))
  fs.rmSync(dir, { recursive: true, force: true })
})

test('片库：删除只允许在根目录内，字幕一起删', () => {
  const dir = tempDir()
  const video = path.join(dir, '第1集.mp4')
  const sub = path.join(dir, '第1集.srt')
  fs.writeFileSync(video, 'demo')
  fs.writeFileSync(sub, 'demo')
  const outside = path.join(os.tmpdir(), `csp-outside-${process.pid}.txt`)
  fs.writeFileSync(outside, 'x')

  assert.throws(() => deleteMediaFile(outside, [dir]))
  const result = deleteMediaFile(video, [dir])
  assert.equal(result.ok, true)
  assert.equal(fs.existsSync(sub), false)
  fs.rmSync(outside, { force: true })
  fs.rmSync(dir, { recursive: true, force: true })
})

test('音乐：识别网易云 / QQ 歌单链接', () => {
  assert.deepEqual(parsePlaylistUrl('https://music.163.com/#/playlist?id=24381616'), { platform: 'netease', id: '24381616' })
  assert.deepEqual(parsePlaylistUrl('https://music.163.com/playlist/123456'), { platform: 'netease', id: '123456' })
  assert.deepEqual(parsePlaylistUrl('https://y.qq.com/n/ryqq/playlist/7654321'), { platform: 'qq', id: '7654321' })
  assert.equal(parsePlaylistUrl('https://y.qq.com/n/ryqq/songDetail/abc'), null)
  assert.equal(formatDuration(125), '2:05')
})
