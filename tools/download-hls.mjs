#!/usr/bin/env node
/**
 * 把一条 HLS（m3u8）地址下载并合并成一个 .mp4 文件（转封装失败时退回 .ts）。
 *
 * 给「白得资源站」这类采集站 CDN 用：它们的 TLS 握手会随机重置（Node fetch 报 fetch failed），
 * 分片还会伪装成 .jpeg（前面拼几十字节图片头）。这里做三件事：
 *   1. 播放列表 / 分片 / 密钥一律失败重试（指数退避）；
 *   2. 分片并发下载，已下好的分片落盘缓存，可断点续传；
 *   3. 去掉分片前面的伪装图片头，然后用 mux.js 逐片流式转封装成 fMP4，按顺序边转边写盘。
 *
 * 用法（推荐用 Electron 跑，走 Chromium 网络栈，不会被采集站 CDN 反复重置连接）：
 *   desktop\electron\node_modules\electron\dist\electron.exe tools/download-hls.mjs <m3u8 地址> ^
 *     --out G:\ --name "头脑特工队2（普通话）" [--referer URL] [--concurrency 16]
 *
 * 也可以直接 `node tools/download-hls.mjs ...`：纯 Node fetch + 重试，遇到 CDN 重置连接时慢一些。
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { parsePlaylist, stripDisguisedImageHeader } = require('../desktop/electron/src/download.js')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0'
const TRANSIENT = new Set([408, 425, 429, 500, 502, 503, 504])
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function parseArgs(argv) {
  const args = { url: '', out: process.cwd(), name: '', referer: '', concurrency: 8, retries: 8 }
  const rest = []
  for (let i = 0; i < argv.length; i += 1) {
    let item = argv[i]
    let inline = null
    // 支持 --name=xxx（Electron 作为主进程启动时，带值的参数用等号写法更稳）
    if (item.startsWith('--') && item.includes('=')) {
      const eq = item.indexOf('=')
      inline = item.slice(eq + 1)
      item = item.slice(0, eq)
    }
    const take = () => (inline !== null ? inline : argv[++i])
    if (item === '--out') args.out = take()
    else if (item === '--name') args.name = take()
    else if (item === '--referer') args.referer = take()
    else if (item === '--concurrency') args.concurrency = Math.max(1, Number(take()) || 8)
    else if (item === '--retries') args.retries = Math.max(1, Number(take()) || 8)
    else if (item === '--help' || item === '-h') args.help = true
    else if (!item.startsWith('--')) rest.push(item)
  }
  args.url = rest[0] || args.url
  return args
}

const args = parseArgs(process.argv.slice(2))
if (args.help || !args.url) {
  console.log('用法：node tools/download-hls.mjs <m3u8 地址> --out <目录> --name <文件名> [--referer=URL] [--concurrency=8]（也支持 --key=value 写法）')
  process.exit(args.help ? 0 : 1)
}

const headers = {
  accept: '*/*',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.6',
  ...(args.referer ? { referer: args.referer } : {}),
}

// 在 Electron 主进程里跑时，用 net.fetch（Chromium 网络栈）取流：
// 白得资源站的 CDN 会随机重置 Node 的 TLS 连接，但对 Chromium 很稳定。
let electronNet = null
let electronSession = null
let electronApp = null
let readyPromise = Promise.resolve()
if (process.versions.electron) {
  const electron = require('electron')
  electronApp = electron.app
  electronApp.setPath('userData', path.join(os.tmpdir(), 'csp-download-hls'))
  electronApp.commandLine.appendSwitch('disable-gpu')
  readyPromise = electronApp.whenReady().then(() => {
    electronNet = electron.net
    electronSession = electron.session.fromPartition('persist:download-hls')
    electronSession.setUserAgent(UA)
    electronSession.webRequest.onBeforeSendHeaders((details, callback) => {
      try {
        if (args.referer) details.requestHeaders.Referer = args.referer.replace(/[^\x20-\x7e]/g, '')
      } catch {
        /* 忽略 */
      }
      callback({ requestHeaders: details.requestHeaders })
    })
  })
}

function doFetch(url, signal) {
  if (electronNet) {
    // Chromium 的 net 会拦掉手动设置的 Referer，改由 session 的 onBeforeSendHeaders 注入
    return electronNet.fetch(url, { session: electronSession, headers, redirect: 'follow', signal })
  }
  return fetch(url, { headers, redirect: 'follow', signal })
}

function describeError(error) {
  const code = error?.cause?.code || error?.cause?.errno || ''
  const message = String(error?.cause?.message || error?.message || error).slice(0, 100)
  return code ? `${code}: ${message}` : message
}

async function fetchBuffer(url, { retries = args.retries, timeoutMs = 120000, label = '' } = {}) {
  let lastError = null
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await doFetch(url, controller.signal)
      if (response.ok) {
        return { buffer: Buffer.from(await response.arrayBuffer()), finalUrl: response.url || url }
      }
      if (!TRANSIENT.has(response.status) || attempt >= retries) {
        throw new Error(`${label || '请求'}失败：HTTP ${response.status}`)
      }
      try {
        await response.body?.cancel()
      } catch {
        /* 忽略 */
      }
      lastError = new Error(`HTTP ${response.status}`)
    } catch (error) {
      // 我们自己抛的 HTTP 错误（403 / 404 等）不重试
      if (/失败：HTTP \d{3}$/.test(String(error?.message || ''))) throw error
      lastError = error
      if (attempt >= retries) break
    } finally {
      clearTimeout(timer)
    }
    const delay = Math.min(2000, 200 + attempt * 250)
    if (attempt >= 1) console.error(`  ↻ ${label} 第 ${attempt + 1} 次重试（${describeError(lastError)}）`)
    await sleep(delay)
  }
  throw new Error(`${label || '请求'}失败（已重试 ${retries} 次）：${describeError(lastError)}`)
}

function sequenceIv(sequence) {
  const buffer = Buffer.alloc(16)
  let value = BigInt(Math.max(0, sequence))
  for (let index = 15; index >= 0; index -= 1) {
    buffer[index] = Number(value & 0xffn)
    value >>= 8n
  }
  return buffer
}

function ivFromHex(raw) {
  const hex = String(raw || '').replace(/^0x/i, '')
  if (!/^[0-9a-f]+$/i.test(hex) || !hex.length) return null
  const buffer = Buffer.from(hex.padStart(32, '0').slice(-32), 'hex')
  return buffer.length === 16 ? buffer : null
}

async function resolvePlaylist() {
  console.error(`读取播放列表：${args.url}`)
  let { buffer, finalUrl } = await fetchBuffer(args.url, { label: '播放列表' })
  let playlist = parsePlaylist(buffer.toString('utf8'), finalUrl)
  if (playlist.isMaster) {
    const best = [...playlist.variants].sort((a, b) => b.bandwidth - a.bandwidth)[0]
    if (!best?.uri) throw new Error('主播放列表里没有可用清晰度')
    console.error(`主播放列表，选最高码率 ${Math.round(best.bandwidth / 1000)} kbps：${best.uri.slice(0, 120)}`)
    const child = await fetchBuffer(best.uri, { label: '清晰度播放列表' })
    playlist = parsePlaylist(child.buffer.toString('utf8'), best.uri)
  }
  if (playlist.encryptedUnsupported) throw new Error(`不支持的加密方式：${playlist.encryptedUnsupported}`)
  if (!playlist.segments.length) throw new Error('播放列表里没有分片')
  return playlist
}

async function main() {
  const playlist = await resolvePlaylist()
  const total = playlist.segments.length
  console.error(`共 ${total} 个分片${playlist.key ? '（AES-128 加密）' : ''}${playlist.map ? '（fMP4）' : ''}`)

  const outDir = path.resolve(args.out)
  // Windows 上对盘符根目录（G:\）调 mkdirSync(..., {recursive:true}) 会报 EPERM，已存在就别建
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true })
  const baseName = String(args.name || 'video').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').trim() || 'video'
  const cacheDir = path.join(outDir, `.hls-${baseName}.partial`)
  fs.mkdirSync(cacheDir, { recursive: true })
  const segPath = (index) => path.join(cacheDir, `${String(index).padStart(5, '0')}.bin`)

  let keyBuffer = null
  if (playlist.key) {
    const key = await fetchBuffer(playlist.key.uri, { label: '解密密钥' })
    if (key.buffer.length !== 16) throw new Error('解密密钥长度异常')
    keyBuffer = key.buffer
  }
  let mapBuffer = null
  if (playlist.map) {
    mapBuffer = (await fetchBuffer(playlist.map, { label: '初始化分片' })).buffer
  }

  const cached = []
  for (let i = 0; i < total; i += 1) {
    try {
      cached.push(fs.statSync(segPath(i)).size > 0 ? i : -1)
    } catch {
      cached.push(-1)
    }
  }
  let done = cached.filter((i) => i >= 0).length
  let next = 0
  const startedAt = Date.now()
  let bytes = 0
  for (const i of cached) {
    if (i >= 0) bytes += fs.statSync(segPath(i)).size
  }
  if (done) console.error(`断点续传：已有 ${done}/${total} 个分片`)

  const worker = async () => {
    while (true) {
      const index = next
      next += 1
      if (index >= total) return
      if (cached[index] >= 0) continue
      const { buffer } = await fetchBuffer(playlist.segments[index], {
        label: `分片 ${index + 1}/${total}`,
        timeoutMs: 60000,
      })
      let data = buffer
      if (keyBuffer) {
        const iv = ivFromHex(playlist.key?.iv) || sequenceIv(playlist.mediaSequence + index)
        const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuffer, iv)
        data = Buffer.concat([decipher.update(data), decipher.final()])
      }
      data = stripDisguisedImageHeader(data)
      const temp = `${segPath(index)}.tmp`
      fs.writeFileSync(temp, data)
      fs.renameSync(temp, segPath(index))
      bytes += data.length
      done += 1
    }
  }

  const progress = setInterval(() => {
    const elapsed = Math.max(1, (Date.now() - startedAt) / 1000)
    const speed = bytes / elapsed
    const percent = ((done / total) * 100).toFixed(1)
    console.log(
      `进度 ${percent}%（${done}/${total}） 已下载 ${(bytes / 1048576).toFixed(1)} MB  ${(speed / 1048576).toFixed(2)} MB/s  已用 ${Math.round(elapsed)}s`,
    )
  }, 5000)

  try {
    // 并发 worker：任何一个分片彻底失败就停止调度，已下好的分片保留可续传
    let failure = null
    const workers = Array.from({ length: Math.min(args.concurrency, total) }, () =>
      worker().catch((error) => {
        failure = failure || error
        next = total
      }),
    )
    await Promise.all(workers)
    if (failure) throw failure
  } finally {
    clearInterval(progress)
  }

  // 合并：先写 .part，完成后再原子改名。TS 分片逐片 push + flush 流式转封装成 fMP4（init 段只写一次）
  const mp4Path = path.join(outDir, `${baseName}.mp4`)
  const partPath = `${mp4Path}.part`
  let tsFallback = null
  console.error(`合并 ${total} 个分片 → ${mp4Path}`)
  if (playlist.map) {
    // fMP4 分片本身就是 MP4，按顺序拼起来即可
    const fd = fs.openSync(partPath, 'w')
    try {
      fs.writeSync(fd, mapBuffer)
      for (let i = 0; i < total; i += 1) fs.writeSync(fd, fs.readFileSync(segPath(i)))
    } finally {
      fs.closeSync(fd)
    }
  } else {
    const muxjs = require('../desktop/electron/node_modules/mux.js')
    const fd = fs.openSync(partPath, 'w')
    let written = 0
    let inits = 0
    let events = 0
    let failed = null
    try {
      const transmuxer = new muxjs.mp4.Transmuxer()
      transmuxer.on('data', (segment) => {
        events += 1
        if (segment.initSegment && segment.initSegment.byteLength) {
          inits += 1
          if (inits === 1) {
            const init = Buffer.from(segment.initSegment)
            fs.writeSync(fd, init)
            written += init.length
          }
        }
        if (segment.data && segment.data.byteLength) {
          const data = Buffer.from(segment.data)
          fs.writeSync(fd, data)
          written += data.length
        }
      })
      for (let i = 0; i < total; i += 1) {
        const buffer = stripDisguisedImageHeader(fs.readFileSync(segPath(i)))
        transmuxer.push(new Uint8Array(buffer))
        transmuxer.flush()
      }
    } catch (error) {
      failed = error
    } finally {
      fs.closeSync(fd)
    }
    if (failed || !events || !written) {
      console.error(`TS 转 MP4 失败${failed ? `（${failed.message}）` : ''}，退回 .ts`)
      try {
        fs.rmSync(partPath, { force: true })
      } catch {
        /* 忽略 */
      }
      tsFallback = path.join(outDir, `${baseName}.ts`)
      const tsPart = `${tsFallback}.part`
      const tfd = fs.openSync(tsPart, 'w')
      try {
        for (let i = 0; i < total; i += 1) fs.writeSync(tfd, stripDisguisedImageHeader(fs.readFileSync(segPath(i))))
      } finally {
        fs.closeSync(tfd)
      }
      fs.renameSync(tsPart, tsFallback)
    }
  }
  const outputPath = tsFallback || mp4Path
  if (!tsFallback) fs.renameSync(partPath, mp4Path)
  const stat = fs.statSync(outputPath)
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
  console.log(`已完成：${outputPath}（${(stat.size / 1048576).toFixed(1)} MB，${total} 个分片，耗时 ${elapsed}s）`)
  // 合并已经成功，清缓存失败（Windows 上偶尔文件句柄没放完报 ENOTEMPTY）只提示，不算下载失败
  try {
    fs.rmSync(cacheDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 250 })
  } catch (error) {
    console.error(`提示：缓存目录没有删干净，可手动删除 ${cacheDir}（${error?.message || error}）`)
  }
}

const exit = (code) => {
  if (electronApp) electronApp.exit(code)
  else process.exit(code)
}

readyPromise
  .then(main)
  .then(() => exit(0))
  .catch((error) => {
    console.error(`下载失败：${error?.message || error}`)
    exit(1)
  })