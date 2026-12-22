'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { DownloadManager, stripDisguisedImageHeader } = require('../src/download')

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'csp-dl-'))
}

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)))
}

function close(server) {
  return new Promise((resolve) => server.close(() => resolve()))
}

function waitDone(manager, id, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('下载超时')), timeoutMs)
    manager.onState = (state) => {
      if (state.id !== id) return
      if (state.status === 'done' || state.status === 'failed') {
        clearTimeout(timer)
        resolve(state)
      }
    }
  })
}

test('下载：播放列表遇到临时 502 会自动重试，任务正常完成', async () => {
  let playlistHits = 0
  const server = http.createServer((request, response) => {
    if (request.url === '/index.m3u8') {
      playlistHits += 1
      if (playlistHits <= 2) {
        response.writeHead(502, { 'content-type': 'text/plain' })
        response.end('bad gateway')
        return
      }
      response.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
      response.end('#EXTM3U\n#EXTINF:2.0,\nseg0.ts\n#EXTINF:2.0,\nseg1.ts\n#EXT-X-ENDLIST\n')
      return
    }
    if (request.url === '/seg0.ts' || request.url === '/seg1.ts') {
      response.writeHead(200, { 'content-type': 'video/mp2t' })
      response.end(`DATA-${request.url}`)
      return
    }
    response.writeHead(404)
    response.end('nope')
  })
  const port = await listen(server)
  const dir = tempDir()
  const logs = []
  const manager = new DownloadManager({ log: (line) => logs.push(line), dir })
  try {
    const started = manager.start({ url: `http://127.0.0.1:${port}/index.m3u8`, title: '重试测试' })
    assert.equal(started.ok, true)
    const state = await waitDone(manager, started.id)
    assert.equal(state.status, 'done', state.error)
    assert.ok(playlistHits >= 3, `播放列表应被重试，实际请求 ${playlistHits} 次`)
    const body = fs.readFileSync(state.savedPath, 'utf8')
    assert.ok(body.includes('DATA-/seg0.ts') && body.includes('DATA-/seg1.ts'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    await close(server)
  }
})

test('下载：播放列表直连网络错误时回落本地代理，并让代理原样返回播放列表', async () => {
  const proxyCalls = []
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    if (url.pathname === '/proxy') {
      const target = url.searchParams.get('u') || ''
      proxyCalls.push({ target, raw: url.searchParams.get('nr') === '1' })
      if (target.endsWith('/index.m3u8')) {
        // 代理必须原样返回播放列表（不能改写成代理地址），下载器才能自己解析分片
        response.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
        response.end('#EXTM3U\n#EXTINF:2.0,\nseg0.ts\n#EXT-X-ENDLIST\n')
        return
      }
      if (target.endsWith('/seg0.ts')) {
        response.writeHead(200, { 'content-type': 'video/mp2t' })
        response.end('PROXIED-SEGMENT')
        return
      }
    }
    response.writeHead(404)
    response.end('nope')
  })
  const port = await listen(server)
  const dir = tempDir()
  const target = 'http://127.0.0.1:1/index.m3u8' // 必然 ECONNREFUSED，触发代理回落
  const manager = new DownloadManager({
    log: () => {},
    dir,
    proxify: (url, _job, options) => {
      const search = new URLSearchParams({ t: 'x', u: url })
      if (options && options.raw) search.set('nr', '1')
      return `http://127.0.0.1:${port}/proxy?${search.toString()}`
    },
  })
  try {
    const started = manager.start({ url: target, title: '代理回落测试', referer: 'https://b2.example.com/' })
    assert.equal(started.ok, true)
    const state = await waitDone(manager, started.id)
    assert.equal(state.status, 'done', state.error)
    assert.equal(fs.readFileSync(state.savedPath, 'utf8'), 'PROXIED-SEGMENT')
    const playlistCall = proxyCalls.find((item) => item.target === target)
    assert.ok(playlistCall, '播放列表应改走代理')
    assert.equal(playlistCall.raw, true, '播放列表通过代理时应使用 raw 模式')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    await close(server)
  }
})

test('下载：HLS 的 TS 分片流式转封装成 .mp4（init 段只写一次，按分片顺序写数据）', async () => {
  const server = http.createServer((request, response) => {
    if (request.url === '/index.m3u8') {
      response.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
      response.end('#EXTM3U\n#EXTINF:2.0,\nseg0.ts\n#EXTINF:2.0,\nseg1.ts\n#EXT-X-ENDLIST\n')
      return
    }
    if (request.url === '/seg0.ts' || request.url === '/seg1.ts') {
      response.writeHead(200, { 'content-type': 'video/mp2t' })
      response.end(request.url === '/seg0.ts' ? Buffer.alloc(188, 0x47) : Buffer.alloc(376, 0x47))
      return
    }
    response.writeHead(404)
    response.end('nope')
  })
  const port = await listen(server)
  const dir = tempDir()
  const muxPath = require.resolve('mux.js')
  const originalMux = require.cache[muxPath]
  const pushed = []
  class FakeTransmuxer extends EventEmitter {
    push(buffer) {
      pushed.push(Buffer.from(buffer))
    }
    flush() {
      const last = pushed[pushed.length - 1]
      // 真实 mux.js 每个分片 flush 都会带一份相同的 initSegment + 该片的数据
      this.emit('data', {
        initSegment: new Uint8Array(Buffer.from('INIT')),
        data: new Uint8Array(Buffer.concat([Buffer.from('SEG:'), Buffer.from(String(last.length))])),
      })
    }
  }
  require.cache[muxPath] = { id: muxPath, filename: muxPath, loaded: true, exports: { mp4: { Transmuxer: FakeTransmuxer } } }
  const manager = new DownloadManager({ log: () => {}, dir })
  try {
    const started = manager.start({ url: `http://127.0.0.1:${port}/index.m3u8`, title: '转封装测试' })
    assert.equal(started.ok, true)
    const state = await waitDone(manager, started.id)
    assert.equal(state.status, 'done', state.error)
    assert.ok(state.savedPath.endsWith('.mp4'), state.savedPath)
    assert.equal(state.kind, 'mp4')
    assert.deepEqual(pushed.map((buf) => buf.length), [188, 376])
    assert.equal(fs.readFileSync(state.savedPath, 'utf8'), 'INITSEG:188SEG:376')
  } finally {
    if (originalMux) require.cache[muxPath] = originalMux
    else delete require.cache[muxPath]
    fs.rmSync(dir, { recursive: true, force: true })
    await close(server)
  }
})

test('下载：fMP4 分片（EXT-X-MAP + .m4s）直接拼成 .mp4', async () => {
  const server = http.createServer((request, response) => {
    if (request.url === '/index.m3u8') {
      response.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
      response.end('#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2.0,\nseg0.m4s\n#EXTINF:2.0,\nseg1.m4s\n#EXT-X-ENDLIST\n')
      return
    }
    if (request.url === '/init.mp4' || request.url === '/seg0.m4s' || request.url === '/seg1.m4s') {
      response.writeHead(200, { 'content-type': 'video/mp4' })
      response.end(`BOX-${request.url}`)
      return
    }
    response.writeHead(404)
    response.end('nope')
  })
  const port = await listen(server)
  const dir = tempDir()
  const manager = new DownloadManager({ log: () => {}, dir })
  try {
    const started = manager.start({ url: `http://127.0.0.1:${port}/index.m3u8`, title: 'fMP4 拼接' })
    assert.equal(started.ok, true)
    const state = await waitDone(manager, started.id)
    assert.equal(state.status, 'done', state.error)
    assert.ok(state.savedPath.endsWith('.mp4'), state.savedPath)
    assert.equal(fs.readFileSync(state.savedPath, 'utf8'), 'BOX-/init.mp4BOX-/seg0.m4sBOX-/seg1.m4s')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    await close(server)
  }
})

test('下载：白得式「JPEG 头 + TS 分片」会去掉伪装头再落盘', async () => {
  const ts = Buffer.alloc(188 * 3)
  for (let offset = 0; offset < ts.length; offset += 188) ts[offset] = 0x47
  const disguised = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(71).fill(0)]), ts])
  assert.equal(disguised.length, 75 + ts.length)
  const cleaned = stripDisguisedImageHeader(disguised)
  assert.equal(cleaned.length, ts.length)
  assert.equal(cleaned[0], 0x47)
  // 普通 TS 分片原样返回
  assert.equal(stripDisguisedImageHeader(ts), ts)

  const server = http.createServer((request, response) => {
    if (request.url === '/index.m3u8') {
      response.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
      response.end('#EXTM3U\n#EXTINF:2.0,\nindex0.jpeg\n#EXTINF:2.0,\nindex1.jpeg\n#EXT-X-ENDLIST\n')
      return
    }
    if (request.url === '/index0.jpeg' || request.url === '/index1.jpeg') {
      response.writeHead(200, { 'content-type': 'image/jpeg' })
      response.end(disguised)
      return
    }
    response.writeHead(404)
    response.end('nope')
  })
  const port = await listen(server)
  const dir = tempDir()
  const manager = new DownloadManager({ log: () => {}, dir })
  try {
    const started = manager.start({ url: `http://127.0.0.1:${port}/index.m3u8`, title: '伪装分片' })
    assert.equal(started.ok, true)
    const state = await waitDone(manager, started.id)
    assert.equal(state.status, 'done', state.error)
    assert.ok(state.savedPath.endsWith('.ts'), state.savedPath)
    const output = fs.readFileSync(state.savedPath)
    assert.equal(output.length, ts.length * 2)
    assert.equal(output[0], 0x47)
    assert.equal(output[ts.length], 0x47)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    await close(server)
  }
})

test('下载：网络错误给用户看得懂的提示，而不是 fetch failed', async () => {
  const dir = tempDir()
  const manager = new DownloadManager({ log: () => {}, dir })
  try {
    const started = manager.start({ url: 'http://127.0.0.1:1/index.m3u8', title: '错误提示' })
    assert.equal(started.ok, true)
    const state = await waitDone(manager, started.id)
    assert.equal(state.status, 'failed')
    assert.ok(!/^fetch failed$/i.test(state.error), state.error)
    assert.match(state.error, /网络/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})