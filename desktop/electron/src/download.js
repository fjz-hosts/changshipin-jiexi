'use strict'

/**
 * 本地下载（离线观看）。
 *
 * 只处理内置播放器能拿到的原生流：
 *  - HLS（m3u8）：拉取播放列表 → 分片逐个下载 → AES-128 解密 → TS 分片用 mux.js 流式转封装成 .mp4
 *  - mp4：直接流式落盘
 * 分片下载和转封装都不需要 ffmpeg：TS 分片逐片 push 给 mux.js 转成 fMP4 边转边写盘，整部电影也不占内存；
 * 万一转封装失败（比如不支持的编码）会自动退回 .ts，至少文件能播。
 * 有 DRM（Widevine / SAMPLE-AES）的流会在开始阶段明确报错，不浪费流量。
 */

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0'

const MAX_PLAYLIST_BYTES = 6 * 1024 * 1024
const STATE_THROTTLE = 350
// 采集站 CDN 没有稳定的长连接：偶尔直接回 5xx / 限流，重试一两次通常就恢复
const TRANSIENT_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])
const RETRY_DELAYS = [0, 350, 800, 1400]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function describeFetchError(error) {
  const raw = String(error?.message || error)
  const cause = error?.cause
  const code = cause?.code || cause?.errno || ''
  const detail = cause?.message ? `: ${String(cause.message).slice(0, 80)}` : ''
  return `${raw.slice(0, 60)}${code ? ` (${code})` : ''}${detail}`.slice(0, 180)
}

function isNetworkError(error) {
  const text = `${String(error?.message || error)} ${String(error?.cause?.code || '')} ${String(error?.cause?.message || '')}`
  return /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|EPIPE|socket hang up|Client network socket|network/i.test(
    text,
  )
}

// 给界面 / 下载队列一个看得懂的原因，而不是干巴巴的 "fetch failed"
function friendlyDownloadError(error) {
  const raw = String(error?.message || error)
  if (!isNetworkError(error)) return raw.slice(0, 200)
  const code = error?.cause?.code || ''
  if (/ECONNRESET|Client network socket/i.test(`${code} ${error?.cause?.message || ''}`)) {
    return '网络连接被对方重置（ECONNRESET），已自动重试仍失败；请稍后重试或重新解析后再下载'
  }
  if (/ETIMEDOUT|timeout/i.test(`${raw} ${code}`)) return '网络请求超时，请检查网络后重试'
  return `网络请求失败${code ? `（${code}）` : ''}，已自动重试仍失败；请稍后重试`
}

// 白得等采集站会把 TS 分片伪装成 .jpeg：每个分片前面拼几十字节 JFIF/PNG 图片头，
// 后面才是完整的 188 字节 TS 包。直接拼接会每 2 秒混进一段图片头，播放器容易卡顿 / 花屏，
// 所以落盘前识别并去掉伪装头；不是伪装分片就原样返回。
function stripDisguisedImageHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 400) return buffer
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  const isPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
  if (!isJpeg && !isPng) return buffer
  const limit = Math.min(1024, buffer.length - 376)
  for (let offset = 4; offset <= limit; offset += 1) {
    if (buffer[offset] !== 0x47) continue
    if (buffer[offset + 188] !== 0x47 || buffer[offset + 376] !== 0x47) continue
    if ((buffer.length - offset) % 188 !== 0) continue
    return buffer.subarray(offset)
  }
  return buffer
}

function sanitizeFileName(raw, fallback = '视频') {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 80)
  return cleaned || fallback
}

const MEDIA_EXT_RE = /\.(?:mp4|ts|m4v|flv|webm|mkv)$/i

function uniquePath(dir, base, ext) {
  let candidate = path.join(dir, `${base}${ext}`)
  let index = 1
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${index})${ext}`)
    index += 1
  }
  return candidate
}

// 之前下过同名文件就不再重复下载，避免点两次出现「标题 (1).mp4」
function findDownloadedFile(dir, base) {
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch {
    return ''
  }
  for (const name of names) {
    const match = name.match(MEDIA_EXT_RE)
    if (!match) continue
    const stem = name.slice(0, name.length - match[0].length)
    const suffix = stem.slice(base.length)
    const isSame = stem === base || (stem.startsWith(base) && /^ \(\d+\)$/.test(suffix))
    if (isSame) return path.join(dir, name)
  }
  return ''
}

function parseAttributes(text) {
  const out = {}
  const regex = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g
  let match
  while ((match = regex.exec(text)) !== null) {
    out[match[1]] = match[2].replace(/^"|"$/g, '')
  }
  return out
}

function parsePlaylist(text, baseUrl) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const result = {
    isMaster: lines.some((line) => line.startsWith('#EXT-X-STREAM-INF')),
    variants: [],
    segments: [],
    map: '',
    key: null,
    mediaSequence: 0,
    encryptedUnsupported: '',
  }
  let pendingVariant = null
  for (const line of lines) {
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      const attrs = parseAttributes(line.slice(line.indexOf(':') + 1))
      pendingVariant = { bandwidth: Number(attrs.BANDWIDTH) || 0, uri: '' }
      continue
    }
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      result.mediaSequence = Number(line.split(':')[1]) || 0
      continue
    }
    if (line.startsWith('#EXT-X-KEY')) {
      const attrs = parseAttributes(line.slice(line.indexOf(':') + 1))
      const method = String(attrs.METHOD || 'NONE').toUpperCase()
      if (method !== 'NONE' && method !== 'AES-128') {
        result.encryptedUnsupported = method
      } else if (method === 'AES-128' && attrs.URI) {
        result.key = {
          uri: new URL(attrs.URI, baseUrl).href,
          iv: attrs.IV || '',
        }
      }
      continue
    }
    if (line.startsWith('#EXT-X-MAP')) {
      const attrs = parseAttributes(line.slice(line.indexOf(':') + 1))
      if (attrs.URI) result.map = new URL(attrs.URI, baseUrl).href
      continue
    }
    if (line.startsWith('#')) continue
    const absolute = new URL(line, baseUrl).href
    if (pendingVariant) {
      pendingVariant.uri = absolute
      result.variants.push(pendingVariant)
      pendingVariant = null
    } else {
      result.segments.push(absolute)
    }
  }
  return result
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

async function readText(response) {
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length > MAX_PLAYLIST_BYTES) throw new Error('播放列表过大')
  return buffer.toString('utf8')
}

class DownloadManager {
  constructor({ log, dir, onState, onTask, proxify }) {
    this.log = log
    this.dir = dir
    this.onState = onState || (() => {})
    this.onTask = typeof onTask === 'function' ? onTask : null
    this.proxify = typeof proxify === 'function' ? proxify : null
    this.jobs = new Map()
    this.counter = 0
    this.lastSavedPath = ''
  }

  get folder() {
    return this.dir
  }

  snapshot(id) {
    const job = this.jobs.get(id)
    return job ? { ...job.state } : null
  }

  _taskOf(job) {
    return {
      id: job.state.id,
      title: job.state.title,
      platform: job.platform || '',
      lineName: job.lineName || '',
      url: job.target,
      referer: job.referer || '',
      dir: job.dir,
      baseName: job.baseName,
      kind: job.state.kind,
      status: job.state.status,
      percent: job.state.percent,
      bytes: job.state.bytes,
      totalBytes: job.state.totalBytes,
      error: job.state.error,
      savedPath: job.state.savedPath,
      at: Date.now(),
    }
  }

  _persist(job, force = false) {
    if (!this.onTask) return
    const now = Date.now()
    if (!force && now - (job.lastTaskAt || 0) < 5000) return
    job.lastTaskAt = now
    try {
      this.onTask(this._taskOf(job))
    } catch {
      /* 持久化失败不影响下载 */
    }
  }

  emit(job, patch = {}) {
    Object.assign(job.state, patch)
    job.state.updatedAt = Date.now()
    if (job.state.status !== 'running') {
      this._persist(job, true)
    }
    if (job.state.status === 'running') {
      const now = Date.now()
      if (now - (job.lastEmit || 0) < STATE_THROTTLE) return
      job.lastEmit = now
      this._persist(job)
    }
    this.onState({ ...job.state })
    this.log(`[下载] ${job.state.status} ${job.state.percent}% ${job.state.title} ${job.state.error || ''}`)
  }

  // 断点续传用：已经下好的分片放在 .partial/<id> 里，重启后还能接着下
  _cacheDir(job) {
    return path.join(job.dir, '.partial', job.id)
  }

  _segPath(job, index) {
    return path.join(this._cacheDir(job), `${String(index).padStart(5, '0')}.bin`)
  }

  _loadCache(job, meta) {
    if (!meta) return false
    try {
      const file = path.join(this._cacheDir(job), 'job.json')
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (saved.target !== job.target) return false
      if (Number(saved.segments) !== Number(meta.segments)) return false
      if (Boolean(saved.isFmp4) !== Boolean(meta.isFmp4)) return false
      // 续传时 Cookie 不会进配置文件，只留在分片目录里
      if (saved.cookie && !job.headers.cookie) {
        job.headers.cookie = saved.cookie
        job.cookie = saved.cookie
      }
      return true
    } catch {
      return false
    }
  }

  _saveCacheMeta(job, meta) {
    try {
      fs.mkdirSync(this._cacheDir(job), { recursive: true })
      fs.writeFileSync(
        path.join(this._cacheDir(job), 'job.json'),
        JSON.stringify({ ...meta, target: job.target, referer: job.referer, cookie: job.cookie || '', at: Date.now() }),
        'utf8',
      )
    } catch (error) {
      this.log(`[下载] 写入续传信息失败：${error?.message || error}`)
    }
  }

  _clearCache(job) {
    try {
      fs.rmSync(this._cacheDir(job), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch {
      /* 忽略 */
    }
  }

  _cachedSize(job, index) {
    try {
      return fs.statSync(this._segPath(job, index)).size
    } catch {
      return 0
    }
  }

  start({ url, referer = '', cookie = '', title = '', platform = '', lineName = '', subdir = '', extraHeaders = null, id: forcedId = '', mp4 = false, dash = null, resume = false, targetDir = '', baseName: forcedBaseName = '' }) {
    const dashTarget =
      dash &&
      typeof dash === 'object' &&
      /^https?:\/\//i.test(String(dash.videoUrl || '')) &&
      /^https?:\/\//i.test(String(dash.audioUrl || ''))
        ? { videoUrl: String(dash.videoUrl), audioUrl: String(dash.audioUrl) }
        : null
    const target = String(url || '') || (dashTarget ? dashTarget.videoUrl : '')
    if (!/^https?:\/\//i.test(target)) return { ok: false, error: '当前画面没有可下载的流地址' }
    const id = String(forcedId || '') || `dl-${Date.now()}-${++this.counter}`
    const headers = {
      'user-agent': UA,
      referer: referer || target,
      accept: '*/*',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.6',
      ...(cookie ? { cookie } : {}),
      ...(extraHeaders && typeof extraHeaders === 'object' ? extraHeaders : {}),
    }
    const folder = targetDir
      ? String(targetDir)
      : subdir
        ? path.join(this.dir, sanitizeFileName(subdir, '短视频'))
        : this.dir
    const baseName = forcedBaseName
      ? String(forcedBaseName)
      : sanitizeFileName(
          `${platform ? `${platform} ` : ''}${title || '视频'}${lineName ? ` ${lineName}` : ''}`,
          '视频',
        )
    const existing = findDownloadedFile(folder, baseName)
    if (existing) {
      this.log(`[下载] 已存在，跳过：${existing}`)
      return { ok: false, exists: true, savedPath: existing, title: title || baseName }
    }
    const job = {
      id,
      controller: new AbortController(),
      cancelled: false,
      lastEmit: 0,
      lastTaskAt: 0,
      headers,
      target,
      baseName,
      dir: folder,
      referer: referer || target,
      cookie,
      mp4: Boolean(mp4),
      platform,
      lineName,
      resume: Boolean(resume),
      dash: dashTarget,
      state: {
        id,
        status: 'running',
        title: title || baseName,
        percent: 0,
        bytes: 0,
        totalBytes: 0,
        segments: 0,
        totalSegments: 0,
        speed: 0,
        savedPath: '',
        dir: folder,
        error: '',
        kind: '',
        resumable: true,
      },
    }
    this.jobs.set(id, job)
    this.emit(job)
    this._run(job).catch((error) => this.log(`[下载] 未捕获失败：${error?.stack || error}`))
    return { ok: true, id }
  }

  async _run(job) {
    try {
      // Windows 上对盘符根目录（如 G:\）调 mkdirSync(..., {recursive:true}) 会报 EPERM，已存在就别建
      if (!fs.existsSync(job.dir)) fs.mkdirSync(job.dir, { recursive: true })
      if (job.dash) {
        await this._downloadDash(job, job.baseName)
      } else {
        const looksHls = /\.m3u8([?#]|$)/i.test(job.target) || /\/m3u8\//i.test(job.target)
        // HLS 统一输出 .mp4：TS 分片流式转封装，fMP4 分片直接拼接；转不了再退回 .ts
        if (looksHls) await this._downloadHlsMp4(job, job.baseName)
        else await this._downloadFile(job, job.baseName)
      }
      if (!job.cancelled) {
        job.state.status = 'done'
        this.emit(job)
      }
    } catch (error) {
      const cancelled = job.cancelled
      if (job.partPath) {
        try {
          fs.rmSync(job.partPath, { force: true })
        } catch {
          /* 忽略 */
        }
      }
      job.state.status = cancelled ? 'cancelled' : 'failed'
      job.state.error = cancelled ? '' : friendlyDownloadError(error)
      this.emit(job)
      if (!cancelled) this.log(`[下载] 失败：${error?.stack || error}`)
    } finally {
      job.controller = null
      const finished = [...this.jobs.values()].filter((item) => item.state.status !== 'running')
      if (finished.length > 20) {
        for (const item of finished.slice(0, finished.length - 20)) this.jobs.delete(item.id)
      }
    }
  }

  // 重启后继续上次没下完的任务：分片缓存还在 .partial/<id> 里
  resume(task = {}) {
    if (!task || !task.id || !task.url) return { ok: false, error: '任务信息不完整' }
    return this.start({
      id: String(task.id),
      url: String(task.url),
      referer: String(task.referer || ''),
      title: String(task.title || ''),
      platform: String(task.platform || ''),
      lineName: String(task.lineName || ''),
      targetDir: String(task.dir || ''),
      baseName: String(task.baseName || ''),
      resume: true,
    })
  }

  cancel(id) {
    const job = this.jobs.get(id)
    if (!job || job.state.status !== 'running') return false
    job.cancelled = true
    try {
      job.controller?.abort()
    } catch {
      /* 忽略 */
    }
    job.state.status = 'cancelled'
    this.emit(job)
    return true
  }

  cancelAll() {
    for (const id of this.jobs.keys()) this.cancel(id)
  }

  _fetchOnce(job, url, timeoutMs = 30000, viaProxy = false, headers = job.headers, proxyOptions = null) {
    const target = viaProxy && this.proxify ? this.proxify(url, job, proxyOptions) : url
    const timeout = AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : null
    const signal =
      job.controller?.signal && timeout && AbortSignal.any
        ? AbortSignal.any([job.controller.signal, timeout])
        : job.controller?.signal || timeout || undefined
    return fetch(target, {
      headers,
      redirect: 'follow',
      signal,
    })
  }

  // 采集站 CDN 经常在 TLS 握手阶段直接重置连接（Node 的 fetch 报 "fetch failed" / ECONNRESET），
  // 偶尔还会回 502 / 503 / 504。这类错误重试一两次通常就能通，不能一次失败就让整个下载任务挂掉。
  // 手动取消（AbortError）不重试，HTTP 403 / 410 这类明确结果也原样交给调用方处理。
  async _fetch(job, url, timeoutMs = 30000, viaProxy = false, headers = job.headers, proxyOptions = null, attempts = RETRY_DELAYS.length) {
    let lastError = null
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (job.cancelled) throw new Error('已取消')
      const delay = RETRY_DELAYS[Math.min(attempt + 1, RETRY_DELAYS.length - 1)]
      let retryReason = ''
      try {
        const response = await this._fetchOnce(job, url, timeoutMs, viaProxy, headers, proxyOptions)
        if (!TRANSIENT_HTTP_STATUS.has(response.status) || attempt === attempts - 1) return response
        retryReason = `HTTP ${response.status}`
        try {
          await response.body?.cancel()
        } catch {
          /* 忽略 */
        }
      } catch (error) {
        lastError = error
        if (job.cancelled || error?.name === 'AbortError') throw error
        if (attempt === attempts - 1) throw error
        retryReason = describeFetchError(error)
      }
      this.log(`[下载] 请求失败（${retryReason}），${delay}ms 后重试 ${attempt + 1}/${attempts - 1}`)
      await sleep(delay)
    }
    throw lastError
  }

  // 抖音等平台把整份登录 Cookie 塞进请求头时，CDN 会返回 431（Request Header Fields Too Large）。
  // 直链本身是签名地址，去掉 Cookie / 自定义头再直连一次通常就能下。
  async _fetchWithFallback(job, url, timeoutMs = 30000, viaProxy = false, headers = job.headers) {
    let response = await this._fetch(job, url, timeoutMs, viaProxy, headers)
    if (response.status !== 431 && response.status !== 400) return response
    try {
      await response.body?.cancel()
    } catch {
      /* 忽略 */
    }
    const minimal = {
      'user-agent': UA,
      referer: job.referer || url,
      accept: '*/*',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.6',
    }
    this.log(`[下载] HTTP ${response.status}（请求头过大），去掉 Cookie 后重试`)
    response = await this._fetch(job, url, timeoutMs, false, minimal)
    return response
  }

  async _downloadFile(job, baseName) {
    const ext = /\.mp4([?#]|$)/i.test(job.target) || job.mp4 ? '.mp4' : '.ts'
    const filePath = uniquePath(job.dir, baseName, ext)
    const partPath = `${filePath}.part`
    job.partPath = partPath
    // 已经下了一半的 .part 用 Range 续传；服务器不支持（返回 200）就从头覆盖
    let startBytes = 0
    try {
      startBytes = fs.statSync(partPath).size
    } catch {
      startBytes = 0
    }
    const headers = startBytes ? { ...job.headers, range: `bytes=${startBytes}-` } : job.headers
    const response = await this._fetchWithFallback(job, job.target, 30000, true, headers)
    if (response.status === 416 && startBytes) {
      // 本地已经和远端一样长，说明其实下完了
      fs.renameSync(partPath, filePath)
      job.state.savedPath = filePath
      job.state.percent = 100
      this.lastSavedPath = filePath
      this.emit(job)
      return
    }
    if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`)
    const partial = response.status === 206 && startBytes > 0
    if (!partial) startBytes = 0
    const total = (Number(response.headers.get('content-length')) || 0) + startBytes
    const stream = fs.createWriteStream(partPath, { flags: partial ? 'a' : 'w' })
    let bytes = startBytes
    const started = Date.now()
    try {
      for await (const chunk of response.body) {
        if (job.cancelled) break
        bytes += chunk.length
        await new Promise((resolve, reject) => {
          stream.write(chunk, (error) => (error ? reject(error) : resolve()))
        })
        const speed = (bytes - startBytes) / Math.max(0.3, (Date.now() - started) / 1000)
        this.emit(job, {
          percent: total ? Math.min(99, Math.round((bytes / total) * 100)) : 0,
          bytes,
          totalBytes: total,
          speed,
          kind: ext === '.mp4' ? 'mp4' : 'flv/ts',
        })
      }
    } finally {
      await new Promise((resolve) => stream.end(resolve))
    }
    if (job.cancelled) {
      fs.rmSync(partPath, { force: true })
      return
    }
    fs.renameSync(partPath, filePath)
    job.state.savedPath = filePath
    job.state.percent = 100
    this.lastSavedPath = filePath
    this.emit(job)
  }

  // 短视频要求「下载成 mp4」：HLS 的 TS 分片先收集到内存，再用 mux.js 转成 fMP4。
  // B 站 DASH：视频流和音频流是分开的两路，分别下载到内存后用纯 JS 合并成一个 mp4（不依赖 ffmpeg）
  async _fetchBuffer(job, url, from, to, kind) {
    const response = await this._fetch(job, url, 180000)
    if (!response.ok) throw new Error(`${kind}请求失败：HTTP ${response.status}`)
    const total = Number(response.headers.get('content-length')) || 0
    const chunks = []
    let bytes = 0
    for await (const chunk of response.body) {
      if (job.cancelled) throw new Error('已取消')
      chunks.push(chunk)
      bytes += chunk.length
      if (total) {
        this.emit(job, {
          percent: Math.min(to, Math.round(from + (to - from) * (bytes / total))),
          bytes,
          totalBytes: total,
          kind: 'dash',
        })
      }
    }
    this.emit(job, { percent: to, bytes, totalBytes: bytes, kind: 'dash' })
    return Buffer.concat(chunks)
  }

  async _downloadDash(job, baseName) {
    const video = await this._fetchBuffer(job, job.dash.videoUrl, 0, 45, '视频流')
    const audio = await this._fetchBuffer(job, job.dash.audioUrl, 45, 70, '音频流')
    this.emit(job, { percent: 72, kind: 'dash' })
    const { mergeDash } = require('./dashmerge')
    const output = await mergeDash(video, audio, (ratio) => {
      this.emit(job, { percent: 72 + Math.round(ratio * 26), kind: 'dash' })
    })
    if (job.cancelled) return
    const filePath = uniquePath(job.dir, baseName, '.mp4')
    const partPath = `${filePath}.part`
    job.partPath = partPath
    fs.writeFileSync(partPath, output)
    fs.renameSync(partPath, filePath)
    job.state.savedPath = filePath
    job.state.percent = 100
    this.lastSavedPath = filePath
    this.emit(job)
  }

  // 播放列表的两种取法：先直连（Node fetch，支持重试），彻底连不上再走本地代理（Chromium 网络栈）。
  // 采集站 CDN 经常重置 Node 的 TLS 握手，但播放走代理一直正常，下载没理由因此失败。
  async _loadPlaylist(job, url, label) {
    try {
      const response = await this._fetch(job, url, 150000)
      if (!response.ok) throw new Error(`${label}请求失败：HTTP ${response.status}`)
      return { text: await readText(response), baseUrl: response.url || url }
    } catch (error) {
      if (!this.proxify || job.cancelled || !isNetworkError(error)) throw error
      this.log(`[下载] ${label}直连失败（${describeFetchError(error)}），改走本地代理重试`)
      // raw: true → 让代理原样返回播放列表，不要改写成代理地址（分片由下载器自己取）
      const response = await this._fetch(job, url, 150000, true, job.headers, { raw: true })
      if (!response.ok) throw new Error(`${label}请求失败：HTTP ${response.status}`)
      return { text: await readText(response), baseUrl: url }
    }
  }

  // 解析主播放列表，拿到可直接下载的分片列表
  async _openPlaylist(job) {
    const top = await this._loadPlaylist(job, job.target, '播放列表')
    let playlist = parsePlaylist(top.text, top.baseUrl)
    if (playlist.isMaster) {
      const best = [...playlist.variants].sort((left, right) => right.bandwidth - left.bandwidth)[0]
      if (!best?.uri) throw new Error('播放列表里没有可用的清晰度')
      const child = await this._loadPlaylist(job, best.uri, '清晰度播放列表')
      playlist = parsePlaylist(child.text, child.baseUrl)
    }
    if (playlist.encryptedUnsupported) {
      throw new Error(`该视频使用 ${playlist.encryptedUnsupported} 加密（DRM），暂不支持下载`)
    }
    if (!playlist.segments.length) throw new Error('播放列表里没有分片')
    const isFmp4 = Boolean(playlist.map) || /\.m4s([?#]|$)/i.test(playlist.segments[0])
    return { playlist, isFmp4 }
  }

  // 分片逐个落到 .partial/<任务 id>/，已经存在的直接跳过：
  // 断网、程序退出、手动取消之后重新下载，都能从断点继续。
  async _cacheSegments(job, playlist, isFmp4) {
    const total = playlist.segments.length
    const meta = { segments: total, isFmp4 }
    if (!this._loadCache(job, meta)) this._clearCache(job)
    this._saveCacheMeta(job, meta)
    fs.mkdirSync(this._cacheDir(job), { recursive: true })
    let bytes = 0
    const started = Date.now()
    const mapPath = path.join(this._cacheDir(job), 'map.bin')
    if (playlist.map && !fs.existsSync(mapPath)) {
      const mapResponse = await this._fetch(job, playlist.map, 30000, true)
      if (mapResponse.ok) fs.writeFileSync(mapPath, Buffer.from(await mapResponse.arrayBuffer()))
    }
    if (fs.existsSync(mapPath)) bytes += fs.statSync(mapPath).size
    let keyBuffer = null
    if (playlist.key) {
      const keyResponse = await this._fetch(job, playlist.key.uri, 30000, true)
      if (!keyResponse.ok) throw new Error('解密密钥获取失败')
      keyBuffer = Buffer.from(await keyResponse.arrayBuffer())
      if (keyBuffer.length !== 16) throw new Error('解密密钥长度异常')
    }
    let resumed = 0
    for (let index = 0; index < total; index += 1) {
      if (job.cancelled) return { total, bytes, isFmp4, cancelled: true }
      const segmentPath = this._segPath(job, index)
      const cached = this._cachedSize(job, index)
      if (cached > 0) {
        bytes += cached
        resumed += 1
      } else {
        const response = await this._fetchWithFallback(job, playlist.segments[index], 30000, true)
        if (response.status === 403 || response.status === 410) {
          throw new Error('下载链接已过期：请重新解析视频后再下载（已下完的分片会保留）')
        }
        if (!response.ok) throw new Error(`分片 ${index + 1} 下载失败：HTTP ${response.status}`)
        let buffer = Buffer.from(await response.arrayBuffer())
        if (keyBuffer) {
          const iv = ivFromHex(playlist.key?.iv) || sequenceIv(playlist.mediaSequence + index)
          const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuffer, iv)
          buffer = Buffer.concat([decipher.update(buffer), decipher.final()])
        }
        buffer = stripDisguisedImageHeader(buffer)
        fs.writeFileSync(segmentPath, buffer)
        bytes += buffer.length
      }
      const speed = bytes / Math.max(0.3, (Date.now() - started) / 1000)
      this.emit(job, {
        percent: Math.min(99, Math.round(((index + 1) / total) * 100)),
        bytes,
        segments: index + 1,
        totalSegments: total,
        speed,
        kind: isFmp4 ? 'HLS/fMP4' : 'HLS/TS',
      })
    }
    if (resumed) this.log(`[下载] 断点续传：跳过已下好的 ${resumed}/${total} 个分片`)
    return { total, bytes, isFmp4, cancelled: false }
  }

  // 分片缓存按顺序拼成一个文件（fMP4 分片需要带上 map.bin；旧缓存里可能还带伪装图片头，顺手清一次）
  _concatSegments(job, total, filePath, withMap) {
    const fd = fs.openSync(filePath, 'w')
    try {
      const mapPath = path.join(this._cacheDir(job), 'map.bin')
      if (withMap && fs.existsSync(mapPath)) fs.writeSync(fd, fs.readFileSync(mapPath))
      for (let index = 0; index < total; index += 1) {
        if (job.cancelled) break
        const segmentPath = this._segPath(job, index)
        if (fs.existsSync(segmentPath)) fs.writeSync(fd, stripDisguisedImageHeader(fs.readFileSync(segmentPath)))
      }
    } finally {
      fs.closeSync(fd)
    }
  }

  // TS → fMP4 流式转封装（mux.js，不依赖 ffmpeg）：逐分片 push + flush，边转边写盘。
  // 每个分片 flush 都会带一次相同的 initSegment（moov），只写第一次；整部电影也不会被读进内存。
  _transmuxToFile(job, total, filePath) {
    const fd = fs.openSync(filePath, 'w')
    let bytes = 0
    let events = 0
    let inits = 0
    try {
      const muxjs = require('mux.js')
      const transmuxer = new muxjs.mp4.Transmuxer()
      transmuxer.on('data', (segment) => {
        events += 1
        if (segment.initSegment && segment.initSegment.byteLength) {
          inits += 1
          if (inits === 1) {
            const init = Buffer.from(segment.initSegment)
            fs.writeSync(fd, init)
            bytes += init.length
          }
        }
        if (segment.data && segment.data.byteLength) {
          const data = Buffer.from(segment.data)
          fs.writeSync(fd, data)
          bytes += data.length
        }
      })
      for (let index = 0; index < total; index += 1) {
        if (job.cancelled) return { bytes, events, cancelled: true }
        const segmentPath = this._segPath(job, index)
        if (!fs.existsSync(segmentPath)) continue
        const buffer = stripDisguisedImageHeader(fs.readFileSync(segmentPath))
        if (!buffer.length) continue
        transmuxer.push(new Uint8Array(buffer))
        transmuxer.flush()
      }
      return { bytes, events, cancelled: false }
    } catch (error) {
      this.log(`[下载] TS 转 MP4 失败：${error?.message || error}`)
      return { bytes, events, error }
    } finally {
      fs.closeSync(fd)
    }
  }

  // HLS 统一落地成 .mp4：
  //  - TS 分片：mux.js 流式转封装成 fMP4（逐片转、边转边写，整部电影也不占内存）
  //  - fMP4 分片（EXT-X-MAP / .m4s）：本身就是 MP4 分片，按顺序拼起来即可
  //  - 转封装失败（如不支持的编码）时退回 .ts，至少文件能播
  async _downloadHlsMp4(job, baseName) {
    const { playlist, isFmp4 } = await this._openPlaylist(job)
    const result = await this._cacheSegments(job, playlist, isFmp4)
    if (result.cancelled || job.cancelled) return

    const mp4Path = uniquePath(job.dir, baseName, '.mp4')
    const partPath = `${mp4Path}.part`
    job.partPath = partPath
    if (!isFmp4) this.emit(job, { percent: 99, kind: '转封装 MP4' })

    let converted = false
    if (isFmp4) {
      this._concatSegments(job, result.total, partPath, true)
      converted = !job.cancelled && fs.existsSync(partPath) && fs.statSync(partPath).size > 0
    } else {
      const output = this._transmuxToFile(job, result.total, partPath)
      if (output.cancelled) {
        try {
          fs.rmSync(partPath, { force: true })
        } catch {
          /* 忽略 */
        }
        return
      }
      converted = !output.error && output.events > 0 && output.bytes > 0
    }

    if (!converted) {
      try {
        fs.rmSync(partPath, { force: true })
      } catch {
        /* 忽略 */
      }
      const fallback = uniquePath(job.dir, baseName, '.ts')
      const fallbackPart = `${fallback}.part`
      job.partPath = fallbackPart
      this._concatSegments(job, result.total, fallbackPart, isFmp4)
      if (job.cancelled) {
        try {
          fs.rmSync(fallbackPart, { force: true })
        } catch {
          /* 忽略 */
        }
        return
      }
      fs.renameSync(fallbackPart, fallback)
      job.partPath = ''
      job.state.savedPath = fallback
      job.state.percent = 100
      job.state.kind = 'HLS/TS'
      this.lastSavedPath = fallback
      this._clearCache(job)
      this.emit(job)
      return
    }

    fs.renameSync(partPath, mp4Path)
    job.partPath = ''
    job.state.savedPath = mp4Path
    job.state.percent = 100
    job.state.kind = 'mp4'
    this.lastSavedPath = mp4Path
    this._clearCache(job)
    this.emit(job)
  }
}

module.exports = { DownloadManager, sanitizeFileName, parsePlaylist, stripDisguisedImageHeader }
