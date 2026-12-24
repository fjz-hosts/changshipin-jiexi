'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { DEFAULT_LINES } = require('./lines')
const { PLATFORMS, detectPlatformByUrl } = require('./platforms')

const MAX_HISTORY = 40
const MAX_SHORT_HISTORY = 120
const MAX_MUSIC_HISTORY = 120
const MAX_MUSIC_FAVORITES = 300
// 短视频 / 音乐下载记录：重启后还要能看到，才能点开文件夹或删除（删记录时文件一起删）
const MAX_SHORT_DOWNLOADS = 200
const MAX_MUSIC_DOWNLOADS = 200
const CONFIG_VERSION = 1

// 音乐平台登录态只用于主进程请求官方接口，不暴露给渲染进程。
const MUSIC_COOKIE_KEYS = {
  netease: ['MUSIC_U'],
  qq: ['qm_keyst', 'qqmusic_key', 'p_skey'],
  kugou: ['userid', 'KugouID', 'token'],
  kuwo: ['userid', 'token'],
  qishui: ['sessionid'],
}

// 「第 12 集 / 第12期 / EP12 / S01E02」：历史记录按「一部剧一条」合并，
// 剧名去掉集数后就是这部剧的名字。
const EPISODE_TEXT_RE = /(第\s*[0-9一二三四五六七八九十百千零两]+\s*[集期话回]|EP?\s*\d{1,4}|S\d{1,2}\s*E\d{1,3})/i

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function cleanText(value, max = 300) {
  return String(value == null ? '' : value).replace(/[\r\n\t]/g, ' ').trim().slice(0, max)
}

function episodeText(raw) {
  const match = String(raw || '').match(EPISODE_TEXT_RE)
  return match ? match[0].replace(/\s+/g, '') : ''
}

// 「今天是太阳雨 第5集」→「今天是太阳雨」
function seriesBaseTitle(raw) {
  const text = cleanText(raw, 150)
  if (!text) return ''
  const match = text.match(EPISODE_TEXT_RE)
  if (match && match.index > 0) {
    return text.slice(0, match.index).replace(/[\s\-_|·:：]+$/, '').trim()
  }
  return text.replace(/[\s\-_|]+$/, '').trim()
}

function normalizePlatformKey(value, url) {
  const raw = cleanText(value, 20)
  if (raw) {
    const byKey = PLATFORMS.find((item) => item.key === raw)
    if (byKey) return byKey.key
    const byName = PLATFORMS.find((item) => item.name === raw)
    if (byName) return byName.key
  }
  return detectPlatformByUrl(url)?.key || ''
}

function historySeriesKey(item) {
  const base = seriesBaseTitle(item.title)
  if (!base) return `url::${String(item.url || '')}`
  return `${normalizePlatformKey(item.platform, item.url)}::${base.toLowerCase()}`
}

function normalizeLine(raw, index) {
  if (!raw || typeof raw !== 'object') return null
  const kind = ['page', 'api', 'mgtv', 'direct', 'native', 'cms'].includes(raw.kind) ? raw.kind : 'page'
  const url = cleanText(raw.url, 600)
  if (!url) return null
  const id = cleanText(raw.id, 80) || `line-${Date.now()}-${index}`
  return {
    id,
    name: cleanText(raw.name, 40) || `线路 ${index + 1}`,
    kind,
    url,
    enabled: raw.enabled !== false,
    builtin: Boolean(raw.builtin),
    note: cleanText(raw.note, 120),
    platform: cleanText(raw.platform, 20),
    createdAt: Number(raw.createdAt) || Date.now(),
  }
}

function normalizeHealth(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [id, value] of Object.entries(raw).slice(0, 300)) {
    if (!id || !value || typeof value !== 'object') continue
    out[String(id).slice(0, 80)] = {
      ok: Boolean(value.ok),
      ms: Math.max(0, Number(value.ms) || 0),
      note: cleanText(value.note, 120),
      at: Number(value.at) || Date.now(),
    }
  }
  return out
}

// 观看历史：同一部剧只保留一条，记录「最近看到第几集 + 这一集的进度」。
// 旧版本是一集一条，升级时在这里合并掉（按时间排序，较新的记录覆盖集数与进度）。
function normalizeHistory(raw) {
  if (!Array.isArray(raw)) return []
  const items = raw
    .filter((item) => item && typeof item === 'object' && /^https?:\/\//i.test(String(item.url || '')))
    .map((item) => {
      const title = cleanText(item.title, 150)
      return {
        url: String(item.url),
        platform: normalizePlatformKey(item.platform, item.url),
        lineId: cleanText(item.lineId, 80),
        lineName: cleanText(item.lineName, 40),
        title: seriesBaseTitle(title) || title,
        episode: cleanText(item.episode, 30) || episodeText(title),
        cover: cleanText(item.cover, 1200),
        progress: Math.max(0, Number(item.progress) || 0),
        duration: Math.max(0, Number(item.duration) || 0),
        at: Number(item.at) || Date.now(),
      }
    })
    .sort((left, right) => left.at - right.at)

  const merged = new Map()
  for (const item of items) {
    const key = historySeriesKey(item)
    const previous = merged.get(key)
    if (!previous) {
      merged.set(key, item)
      continue
    }
    // 较新的记录代表「最近一次观看」，只保留它的链接、集数和进度
    merged.set(key, {
      ...previous,
      url: item.url,
      platform: item.platform || previous.platform,
      lineId: item.lineId || previous.lineId,
      lineName: item.lineName || previous.lineName,
      title: item.title || previous.title,
      episode: item.episode || previous.episode,
      cover: item.cover || previous.cover,
      progress: item.progress,
      duration: item.duration,
      at: item.at,
    })
  }
  return [...merged.values()]
    .sort((left, right) => right.at - left.at)
    .slice(0, MAX_HISTORY)
    .map((item) => ({ ...item, seriesKey: historySeriesKey(item) }))
}

// 短视频历史：和长视频分开存，只记「解析过哪条视频」，点一下可以重新解析。
function normalizeShortHistory(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const url = cleanText(item.url, 2000)
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue
    seen.add(url)
    out.push({
      url,
      platform: cleanText(item.platform, 20),
      platformName: cleanText(item.platformName, 30),
      title: cleanText(item.title, 150),
      author: cleanText(item.author, 80),
      cover: cleanText(item.cover, 1000),
      duration: Math.max(0, Number(item.duration) || 0),
      at: Number(item.at) || Date.now(),
    })
  }
  return out.sort((left, right) => right.at - left.at).slice(0, MAX_SHORT_HISTORY)
}

function normalizeMusicItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const platform = cleanText(raw.platform, 20)
  const id = cleanText(raw.id, 120)
  const title = cleanText(raw.title, 150)
  if (!platform || !id || !title) return null
  return {
    key: `${platform}:${id}`,
    platform,
    platformName: cleanText(raw.platformName, 30),
    id,
    url: cleanText(raw.url, 2000),
    title,
    artist: cleanText(raw.artist, 120),
    album: cleanText(raw.album, 120),
    cover: cleanText(raw.cover, 1000),
    duration: Math.max(0, Number(raw.duration) || 0),
    vip: Boolean(raw.vip),
    at: Number(raw.at) || Date.now(),
  }
}

function normalizeMusicList(raw, max) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    const normalized = normalizeMusicItem(item)
    if (!normalized || seen.has(normalized.key)) continue
    seen.add(normalized.key)
    out.push(normalized)
  }
  return out.sort((left, right) => right.at - left.at).slice(0, max)
}

// ---------------------------------------------------------------------------
// 下载记录（短视频队列 / 音乐下载记录）
//
// 以前这两份记录只放在渲染进程内存里，退出重进就没了；现在落到 config.json，
// 每条记录带 savedPath，删除记录时主进程会把对应文件一起删掉。
// ---------------------------------------------------------------------------
const DOWNLOAD_STATUSES = new Set(['queued', 'running', 'done', 'failed', 'cancelled', 'interrupted'])

function normalizeDownloadStatus(raw, fallback = 'failed') {
  const value = cleanText(raw, 20)
  return DOWNLOAD_STATUSES.has(value) ? value : fallback
}

function normalizeDownloadRecord(raw, kind = 'short') {
  if (!raw || typeof raw !== 'object') return null
  const id = cleanText(raw.id, 80)
  if (!id) return null
  const item = {
    id,
    title: cleanText(raw.title, 150) || (kind === 'music' ? '歌曲' : '视频'),
    platform: cleanText(raw.platform, 40),
    format: cleanText(raw.format, 12),
    status: normalizeDownloadStatus(raw.status),
    percent: Math.max(0, Math.min(100, Number(raw.percent) || 0)),
    savedPath: cleanText(raw.savedPath, 1000),
    error: cleanText(raw.error, 200),
    existed: Boolean(raw.existed),
    // 画质补齐自己写出来的成片：不在下载目录里也允许删（路径是我们定的，不是外部来源）
    own: Boolean(raw.own),
    at: Number(raw.at) || Date.now(),
  }
  if (kind === 'music') {
    item.platformName = cleanText(raw.platformName, 30)
    item.quality = cleanText(raw.quality, 12)
    item.lyricPath = cleanText(raw.lyricPath, 1000)
  }
  return item
}

function normalizeDownloadList(raw, kind, max = MAX_SHORT_DOWNLOADS) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    const normalized = normalizeDownloadRecord(item, kind)
    if (!normalized || seen.has(normalized.id)) continue
    seen.add(normalized.id)
    out.push(normalized)
  }
  return out.slice(0, max)
}

// ---------------------------------------------------------------------------
// v1.6：播放器偏好 / 线路记忆 / 追剧订阅 / 本地片库进度 / 长视频下载任务
// ---------------------------------------------------------------------------
const MAX_LINE_MEMORY = 300
const MAX_LOCAL_PROGRESS = 300

function normalizePlayerPrefs(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const rate = Number(source.rate)
  const volume = Number(source.volume)
  return {
    // 0.5× ~ 2×，非法值回到 1×
    rate: Number.isFinite(rate) && rate >= 0.5 && rate <= 2 ? Math.round(rate * 100) / 100 : 1,
    volume: Number.isFinite(volume) && volume >= 0 && volume <= 1 ? Math.round(volume * 100) / 100 : 1,
    muted: Boolean(source.muted),
    quality: cleanText(source.quality, 40),
  }
}

// 每部剧上次解析成功的线路：下次直接从这条线路开始，少试错 5~15 秒
function normalizeLineMemory(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const entries = []
  for (const [key, value] of Object.entries(source)) {
    const lineId = cleanText(value?.lineId, 80)
    const at = Number(value?.at) || 0
    if (!key || !lineId) continue
    entries.push([cleanText(key, 220), { lineId, at }])
  }
  entries.sort((left, right) => right[1].at - left[1].at)
  return Object.fromEntries(entries.slice(0, MAX_LINE_MEMORY))
}

function normalizeFollow(raw) {
  if (!raw || typeof raw !== 'object') return null
  const url = cleanText(raw.url, 2000)
  if (!/^https?:\/\//i.test(url)) return null
  const title = cleanText(raw.title, 150)
  const id = cleanText(raw.id, 200) || url
  return {
    id,
    url,
    platform: cleanText(raw.platform, 40),
    title: title || '未命名剧集',
    cover: cleanText(raw.cover, 1200),
    seriesKey: cleanText(raw.seriesKey, 200),
    lastCount: Math.max(0, Number(raw.lastCount) || 0),
    lastEpisode: cleanText(raw.lastEpisode, 30),
    lastCheckAt: Number(raw.lastCheckAt) || 0,
    newCount: Math.max(0, Number(raw.newCount) || 0),
    at: Number(raw.at) || Date.now(),
  }
}

function normalizeFollows(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    const normalized = normalizeFollow(item)
    if (!normalized || seen.has(normalized.id)) continue
    seen.add(normalized.id)
    out.push(normalized)
  }
  return out.slice(0, 100)
}

function normalizeLocalProgress(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const entries = []
  for (const [file, value] of Object.entries(source)) {
    const t = Math.max(0, Number(value?.t) || 0)
    if (!file || !t) continue
    entries.push([cleanText(file, 1200), { t, duration: Math.max(0, Number(value?.duration) || 0), at: Number(value?.at) || 0 }])
  }
  entries.sort((left, right) => right[1].at - left[1].at)
  return Object.fromEntries(entries.slice(0, MAX_LOCAL_PROGRESS))
}

function normalizeDownloadTask(raw) {
  if (!raw || typeof raw !== 'object') return null
  const id = cleanText(raw.id, 80)
  if (!id) return null
  return {
    id,
    title: cleanText(raw.title, 150) || '视频',
    platform: cleanText(raw.platform, 40),
    lineName: cleanText(raw.lineName, 40),
    url: cleanText(raw.url, 3000),
    referer: cleanText(raw.referer, 3000),
    dir: cleanText(raw.dir, 1200),
    baseName: cleanText(raw.baseName, 200),
    kind: cleanText(raw.kind, 20),
    status: normalizeDownloadStatus(raw.status, 'interrupted'),
    percent: Math.max(0, Math.min(100, Number(raw.percent) || 0)),
    bytes: Math.max(0, Number(raw.bytes) || 0),
    totalBytes: Math.max(0, Number(raw.totalBytes) || 0),
    error: cleanText(raw.error, 200),
    savedPath: cleanText(raw.savedPath, 1200),
    at: Number(raw.at) || Date.now(),
  }
}

function normalizeDownloadTasks(raw) {
  if (!Array.isArray(raw)) return []
  const seen = new Set()
  const out = []
  for (const item of raw) {
    const normalized = normalizeDownloadTask(item)
    if (!normalized || seen.has(normalized.id)) continue
    seen.add(normalized.id)
    out.push(normalized)
  }
  return out.slice(0, 60)
}

// 上次没下完的任务在重启后已经没有了下载进程，标记成「已中断」而不是一直显示「下载中」
function markDownloadsInterrupted(list) {
  return list.map((item) =>
    item.status === 'queued' || item.status === 'running'
      ? { ...item, status: 'interrupted', error: item.error || '程序重启后已中断' }
      : item,
  )
}

function normalizeMusicCookies(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const key of Object.keys(MUSIC_COOKIE_KEYS)) {
    const value = cleanText(raw[key], 20000)
    if (value) out[key] = value
  }
  return out
}

function musicLoginFromCookies(cookies) {
  const status = {}
  for (const [key, loginNames] of Object.entries(MUSIC_COOKIE_KEYS)) {
    const cookie = String(cookies[key] || '')
    status[key] = Boolean(cookie && loginNames.some((name) => new RegExp(`(?:^|;\\s*)${name}=`).test(cookie)))
  }
  return status
}

class Store {
  constructor(userDataDir) {
    this.dir = userDataDir
    this.file = path.join(userDataDir, 'config.json')
    this.data = this._load()
  }

  _defaults() {
    return {
      version: CONFIG_VERSION,
      nativeParseVersion: 3,
      lines: DEFAULT_LINES.map((line, index) => normalizeLine(line, index)),
      defaultLineId: DEFAULT_LINES[0]?.id || '',
      history: [],
      shortHistory: [],
      shortDownloads: [],
      musicHistory: [],
      musicFavorites: [],
      musicDownloads: [],
      musicCookies: {},
      lineHealth: {},
      autoLineTest: true,
      autoUpdate: true,
      autoFallback: true,
      closeToTray: false,
      lastUrl: '',
      player: normalizePlayerPrefs(null),
      lineMemory: {},
      follows: [],
      localProgress: {},
      downloadTasks: [],
      library: { roots: [], recent: [] },
      // 上次启动时弹过更新日志的版本号（每次升级后第一次进入会弹一次，只弹一次）
      lastSeenVersion: '',
      syncAt: 0,
    }
  }

  _load() {
    const defaults = this._defaults()
    try {
      const raw = fs.readFileSync(this.file, 'utf8')
      const data = JSON.parse(raw)
      const lines = Array.isArray(data.lines) ? data.lines.map(normalizeLine).filter(Boolean) : []
      const migrateNative = (Number(data.nativeParseVersion) || 0) < 2
      // v3：一次性关闭已确认不可用的内置线路（爱奇艺 / 优酷原生解析、域名失效的极速解析、
      // 经常连接超时的 PlayerJY）。旧配置里它们可能被误点启用，留在换线链里只会多出错误。
      const migrateBrokenLines = (Number(data.nativeParseVersion) || 0) < 3
      for (const line of lines) {
        if (migrateBrokenLines && line.builtin) {
          if (['builtin-iqiyi-native', 'builtin-youku-native', 'builtin-2s0', 'builtin-playerjy'].includes(line.id)) {
            line.enabled = false
          }
        }
        if (line.id === 'builtin-mgtv-native') {
          line.kind = 'mgtv'
          line.url = 'mgtv://auto'
          line.platform = 'mgtv'
        }
        // v1.2.12：原生取流实验改名为「原生解析」。腾讯视频按 yt-dlp 流程接好，
        // 但只作为第三方线路失败后的备用，不再抢 789 的首位；爱奇艺 / 优酷的
        // yt-dlp 解析器目前失效，保持关闭。
        // 只迁移一次：之后用户手动调整启用状态，不会被下一次启动覆盖。
        if (migrateNative && line.kind === 'native') {
          line.url = 'native://auto'
          if (line.id === 'builtin-qq-native') {
            line.name = '腾讯视频 原生解析'
            line.platform = 'qq'
            line.note = '备用线路：第三方线路都失败后才尝试。腾讯视频官方接口（按 yt-dlp 流程），电影 / 电视剧 / 动漫通用；免费内容 720P，付费电影通常只给试听'
            line.enabled = true
          } else if (line.id === 'builtin-iqiyi-native') {
            line.name = '爱奇艺 原生解析'
            line.platform = 'iqiyi'
            line.note = 'yt-dlp 当前无法解析新版爱奇艺页面（播放地址由 cmd5x 签名接口下发，旧接口已失效），暂不启用；失败会自动用第三方线路'
            line.enabled = false
          } else if (line.id === 'builtin-youku-native') {
            line.name = '优酷 原生解析'
            line.platform = 'youku'
            line.note = 'yt-dlp 的 ups.youku.com 接口对匿名设备返回 -6004（限制播放），暂不启用；失败会自动用第三方线路'
            line.enabled = false
          }
        }
      }
      // 升级时把新版本新增的内置线路补进旧配置（例如芒果TV 原生解析），
      // 用户自己删掉/改过的线路保持原样。
      const present = new Set(lines.map((line) => line.id))
      for (const builtin of defaults.lines) {
        if (builtin.builtin && !present.has(builtin.id)) {
          lines.push({ ...builtin })
          present.add(builtin.id)
        }
      }
      const merged = {
        ...defaults,
        ...data,
        version: CONFIG_VERSION,
        nativeParseVersion: 3,
        lines: lines.length ? lines : defaults.lines,
        history: normalizeHistory(data.history),
        shortHistory: normalizeShortHistory(data.shortHistory),
        shortDownloads: markDownloadsInterrupted(normalizeDownloadList(data.shortDownloads, 'short', MAX_SHORT_DOWNLOADS)),
        musicHistory: normalizeMusicList(data.musicHistory, MAX_MUSIC_HISTORY),
        musicFavorites: normalizeMusicList(data.musicFavorites, MAX_MUSIC_FAVORITES),
        musicDownloads: markDownloadsInterrupted(normalizeDownloadList(data.musicDownloads, 'music', MAX_MUSIC_DOWNLOADS)),
        musicCookies: normalizeMusicCookies(data.musicCookies),
        lineHealth: normalizeHealth(data.lineHealth),
        autoLineTest: data.autoLineTest !== false,
        autoUpdate: data.autoUpdate !== false,
        autoFallback: data.autoFallback !== false,
        closeToTray: data.closeToTray === true,
        lastUrl: typeof data.lastUrl === 'string' ? data.lastUrl : '',
        lastSeenVersion: typeof data.lastSeenVersion === 'string' ? cleanText(data.lastSeenVersion, 20) : '',
        player: normalizePlayerPrefs(data.player),
        lineMemory: normalizeLineMemory(data.lineMemory),
        follows: normalizeFollows(data.follows),
        localProgress: normalizeLocalProgress(data.localProgress),
        downloadTasks: normalizeDownloadTasks(data.downloadTasks).map((task) =>
          task.status === 'running' || task.status === 'queued'
            ? { ...task, status: 'interrupted', error: task.error || '程序重启后已中断，可继续下载' }
            : task,
        ),
        library: {
          roots: Array.isArray(data.library?.roots)
            ? data.library.roots.map((root) => cleanText(root, 1200)).filter(Boolean).slice(0, 20)
            : [],
          recent: Array.isArray(data.library?.recent)
            ? data.library.recent.map((file) => cleanText(file, 1200)).filter(Boolean).slice(0, 50)
            : [],
        },
        syncAt: Number(data.syncAt) || 0,
      }
      if (!merged.lines.some((line) => line.id === merged.defaultLineId)) {
        merged.defaultLineId = merged.lines[0]?.id || ''
      }
      return merged
    } catch {
      return defaults
    }
  }

  // 播放进度、音量这类高频写入合并成一次落盘，避免每 8 秒同步重写整个 config.json
  _writeSoon() {
    if (this._writeTimer) return
    this._writeTimer = setTimeout(() => {
      this._writeTimer = null
      this._write()
    }, 150)
    this._writeTimer.unref?.()
  }

  flush() {
    if (this._writeTimer) {
      clearTimeout(this._writeTimer)
      this._writeTimer = null
    }
    this._write()
  }

  _write() {
    if (this._writeTimer) {
      clearTimeout(this._writeTimer)
      this._writeTimer = null
    }
    try {
      fs.mkdirSync(this.dir, { recursive: true })
      const tmp = `${this.file}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
      fs.renameSync(tmp, this.file)
    } catch (error) {
      // 配置写不进去不应该让程序崩掉
      console.error('[store] 保存配置失败', error)
    }
  }

  snapshot() {
    const copy = clone(this.data)
    // 登录 Cookie 只留在主进程；渲染进程只看登录状态。
    delete copy.musicCookies
    copy.musicLogin = musicLoginFromCookies(this.data.musicCookies)
    return copy
  }

  get(key) {
    return this.data[key]
  }

  setLines(lines, defaultLineId) {
    const normalized = (Array.isArray(lines) ? lines : []).map(normalizeLine).filter(Boolean).slice(0, 200)
    if (!normalized.length) throw new Error('至少需要保留一条解析线路')
    this.data.lines = normalized
    this.data.defaultLineId = normalized.some((line) => line.id === defaultLineId)
      ? defaultLineId
      : normalized[0].id
    this._write()
    return this.snapshot()
  }

  saveSettings(patch = {}) {
    if (typeof patch.autoUpdate === 'boolean') this.data.autoUpdate = patch.autoUpdate
    if (typeof patch.autoFallback === 'boolean') this.data.autoFallback = patch.autoFallback
    if (typeof patch.closeToTray === 'boolean') this.data.closeToTray = patch.closeToTray
    if (typeof patch.autoLineTest === 'boolean') this.data.autoLineTest = patch.autoLineTest
    if (patch.lineHealth && typeof patch.lineHealth === 'object') {
      this.data.lineHealth = normalizeHealth(patch.lineHealth)
    }
    if (typeof patch.lastUrl === 'string') this.data.lastUrl = cleanText(patch.lastUrl, 2000)
    if (typeof patch.lastSeenVersion === 'string') this.data.lastSeenVersion = cleanText(patch.lastSeenVersion, 20)
    this._write()
    return this.snapshot()
  }

  addHistory(entry) {
    const url = cleanText(entry?.url, 2000)
    if (!/^https?:\/\//i.test(url)) return this.snapshot().history
    const rawTitle = cleanText(entry.title, 150)
    const episode = cleanText(entry.episode, 30) || episodeText(rawTitle)
    const title = seriesBaseTitle(rawTitle) || rawTitle
    const item = {
      url,
      platform: normalizePlatformKey(entry.platform, url),
      lineId: cleanText(entry.lineId, 80),
      lineName: cleanText(entry.lineName, 40),
      title,
      episode,
      cover: cleanText(entry.cover, 1200),
      progress: Math.max(0, Number(entry.progress) || 0),
      duration: Math.max(0, Number(entry.duration) || 0),
      at: Date.now(),
    }
    item.seriesKey = historySeriesKey(item)

    // 同一部剧的旧记录（包括旧版本按集分开存的）都要合并成一条
    const previous =
      this.data.history.find((old) => old.seriesKey === item.seriesKey) ||
      this.data.history.find((old) => old.url === url) ||
      null
    if (previous) {
      const hadTitle = Boolean(item.title)
      if (!item.title) item.title = previous.title
      if (!item.episode) item.episode = previous.episode
      if (!item.cover) item.cover = previous.cover
      if (!item.platform) item.platform = previous.platform
      if (!item.lineId) item.lineId = previous.lineId
      if (!item.lineName) item.lineName = previous.lineName
      // 没有标题时沿用旧记录的身份，避免下次又拆成两条
      if (!hadTitle && previous.seriesKey) item.seriesKey = previous.seriesKey
      if (previous.url === url) {
        // 重新解析同一集：别把已经记下的进度清零
        if (!Number(entry.progress)) item.progress = previous.progress
        if (!Number(entry.duration)) item.duration = previous.duration
      }
    }

    this.data.history = [item, ...this.data.history.filter((old) => old !== previous)].slice(0, MAX_HISTORY)
    this.data.lastUrl = url
    this._write()
    return this.snapshot().history
  }

  updateHistory(entry = {}) {
    const url = cleanText(entry.url, 2000)
    const seriesKey = cleanText(entry.seriesKey, 200)
    let item = url ? this.data.history.find((old) => old.url === url) : null
    if (!item && seriesKey) item = this.data.history.find((old) => old.seriesKey === seriesKey)
    if (!item) return this.snapshot().history
    const rawTitle = cleanText(entry.title, 150)
    if (rawTitle) {
      item.title = seriesBaseTitle(rawTitle) || rawTitle
      item.seriesKey = historySeriesKey(item)
    }
    const episode = cleanText(entry.episode, 30)
    if (episode) item.episode = episode
    const cover = cleanText(entry.cover, 1200)
    if (cover) item.cover = cover
    if (Number.isFinite(Number(entry.progress))) item.progress = Math.max(0, Number(entry.progress))
    if (Number.isFinite(Number(entry.duration))) item.duration = Math.max(0, Number(entry.duration))
    this._writeSoon()
    return this.snapshot().history
  }

  removeHistory(rawUrl) {
    const url = cleanText(rawUrl, 2000)
    this.data.history = this.data.history.filter((item) => item.url !== url)
    this._write()
    return this.snapshot().history
  }

  clearHistory() {
    this.data.history = []
    this._write()
    return this.data.history
  }

  // -------------------------------------------------------------------------
  // 短视频历史（与长视频观看历史完全独立）
  // -------------------------------------------------------------------------
  addShortHistory(entry = {}) {
    const url = cleanText(entry.url, 2000)
    if (!/^https?:\/\//i.test(url)) return this.snapshot().shortHistory
    const item = {
      url,
      platform: cleanText(entry.platform, 20),
      platformName: cleanText(entry.platformName, 30),
      title: cleanText(entry.title, 150),
      author: cleanText(entry.author, 80),
      cover: cleanText(entry.cover, 1000),
      duration: Math.max(0, Number(entry.duration) || 0),
      at: Date.now(),
    }
    const previous = this.data.shortHistory.find((old) => old.url === url)
    if (previous) {
      if (!item.title) item.title = previous.title
      if (!item.cover) item.cover = previous.cover
      if (!item.author) item.author = previous.author
      if (!item.platformName) item.platformName = previous.platformName
    }
    this.data.shortHistory = [item, ...this.data.shortHistory.filter((old) => old.url !== url)].slice(0, MAX_SHORT_HISTORY)
    this._write()
    return this.snapshot().shortHistory
  }

  removeShortHistory(rawUrl) {
    const url = cleanText(rawUrl, 2000)
    this.data.shortHistory = this.data.shortHistory.filter((item) => item.url !== url)
    this._write()
    return this.snapshot().shortHistory
  }

  clearShortHistory() {
    this.data.shortHistory = []
    this._write()
    return []
  }

  // -------------------------------------------------------------------------
  // 短视频下载记录（队列）：新增记录追加在末尾，和界面里的队列顺序一致
  // -------------------------------------------------------------------------
  saveShortDownload(entry = {}) {
    const item = normalizeDownloadRecord(entry, 'short')
    if (!item) return this.snapshot().shortDownloads
    const list = Array.isArray(this.data.shortDownloads) ? this.data.shortDownloads : []
    const index = list.findIndex((old) => old.id === item.id)
    if (index >= 0) list[index] = { ...list[index], ...item }
    else list.push(item)
    if (list.length > MAX_SHORT_DOWNLOADS) list.splice(0, list.length - MAX_SHORT_DOWNLOADS)
    this.data.shortDownloads = list
    this._write()
    return this.snapshot().shortDownloads
  }

  removeShortDownload(id) {
    const target = cleanText(id, 80)
    this.data.shortDownloads = (this.data.shortDownloads || []).filter((item) => item.id !== target)
    this._write()
    return this.snapshot().shortDownloads
  }

  setShortDownloads(list) {
    this.data.shortDownloads = normalizeDownloadList(list, 'short', MAX_SHORT_DOWNLOADS)
    this._write()
    return this.snapshot().shortDownloads
  }

  // -------------------------------------------------------------------------
  // 音乐下载记录：新增记录放最前面，和「下载记录」列表顺序一致
  // -------------------------------------------------------------------------
  saveMusicDownload(entry = {}) {
    const item = normalizeDownloadRecord(entry, 'music')
    if (!item) return this.snapshot().musicDownloads
    const list = Array.isArray(this.data.musicDownloads) ? this.data.musicDownloads : []
    const index = list.findIndex((old) => old.id === item.id)
    if (index >= 0) list[index] = { ...list[index], ...item }
    else list.unshift(item)
    if (list.length > MAX_MUSIC_DOWNLOADS) list.length = MAX_MUSIC_DOWNLOADS
    this.data.musicDownloads = list
    this._write()
    return this.snapshot().musicDownloads
  }

  removeMusicDownload(id) {
    const target = cleanText(id, 80)
    this.data.musicDownloads = (this.data.musicDownloads || []).filter((item) => item.id !== target)
    this._write()
    return this.snapshot().musicDownloads
  }

  setMusicDownloads(list) {
    this.data.musicDownloads = normalizeDownloadList(list, 'music', MAX_MUSIC_DOWNLOADS)
    this._write()
    return this.snapshot().musicDownloads
  }

  // -------------------------------------------------------------------------
  // 音乐：播放记录 / 收藏 / 平台登录 Cookie
  // -------------------------------------------------------------------------
  addMusicHistory(entry = {}) {
    const item = normalizeMusicItem({ ...entry, at: Date.now() })
    if (!item) return this.snapshot().musicHistory
    this.data.musicHistory = [item, ...this.data.musicHistory.filter((old) => old.key !== item.key)].slice(0, MAX_MUSIC_HISTORY)
    this._write()
    return this.snapshot().musicHistory
  }

  removeMusicHistory(key) {
    const target = cleanText(key, 200)
    this.data.musicHistory = this.data.musicHistory.filter((item) => item.key !== target)
    this._write()
    return this.snapshot().musicHistory
  }

  clearMusicHistory() {
    this.data.musicHistory = []
    this._write()
    return []
  }

  addMusicFavorite(entry = {}) {
    const item = normalizeMusicItem({ ...entry, at: Date.now() })
    if (!item) return this.snapshot().musicFavorites
    this.data.musicFavorites = [item, ...this.data.musicFavorites.filter((old) => old.key !== item.key)].slice(0, MAX_MUSIC_FAVORITES)
    this._write()
    return this.snapshot().musicFavorites
  }

  removeMusicFavorite(key) {
    const target = cleanText(key, 200)
    this.data.musicFavorites = this.data.musicFavorites.filter((item) => item.key !== target)
    this._write()
    return this.snapshot().musicFavorites
  }

  clearMusicFavorites() {
    this.data.musicFavorites = []
    this._write()
    return []
  }

  saveMusicCookies(patch = {}) {
    const next = { ...this.data.musicCookies }
    for (const key of Object.keys(MUSIC_COOKIE_KEYS)) {
      if (patch[key] === null) delete next[key]
      else if (typeof patch[key] === 'string' && patch[key].trim()) next[key] = cleanText(patch[key], 20000)
    }
    this.data.musicCookies = normalizeMusicCookies(next)
    this._write()
    return this.snapshot().musicLogin
  }

  getMusicCookie(key) {
    return String(this.data.musicCookies?.[key] || '')
  }

  musicLoginState() {
    return musicLoginFromCookies(this.data.musicCookies || {})
  }

  // 用远端线路清单覆盖内置线路，保留用户自建线路与启用状态
  applyRemoteLines(remoteLines) {
    const incoming = (Array.isArray(remoteLines) ? remoteLines : [])
      .map((line, index) => normalizeLine({ ...line, builtin: true }, index))
      .filter(Boolean)
    if (!incoming.length) return { applied: 0 }
    const enabledState = new Map(this.data.lines.map((line) => [line.id, line.enabled]))
    const custom = this.data.lines.filter((line) => !line.builtin)
    const builtin = incoming.map((line) => ({
      ...line,
      enabled: enabledState.has(line.id) ? enabledState.get(line.id) : line.enabled !== false,
    }))
    this.data.lines = [...builtin, ...custom]
    if (!this.data.lines.some((line) => line.id === this.data.defaultLineId)) {
      this.data.defaultLineId = this.data.lines[0]?.id || ''
    }
    this._write()
    return { applied: builtin.length }
  }

  // -------------------------------------------------------------------------
  // 播放器偏好（倍速 / 音量 / 清晰度）
  // -------------------------------------------------------------------------
  savePlayerPrefs(patch = {}) {
    this.data.player = normalizePlayerPrefs({ ...this.data.player, ...patch })
    this._writeSoon()
    return this.data.player
  }

  playerPrefs() {
    return normalizePlayerPrefs(this.data.player)
  }

  // -------------------------------------------------------------------------
  // 每部剧上次成功的线路：seriesKey / 平台+剧名 都可能作为键
  // -------------------------------------------------------------------------
  rememberLine(key, lineId) {
    const safeKey = cleanText(key, 220)
    const safeLine = cleanText(lineId, 80)
    if (!safeKey || !safeLine) return this.snapshot().lineMemory
    const memory = { ...this.data.lineMemory, [safeKey]: { lineId: safeLine, at: Date.now() } }
    this.data.lineMemory = normalizeLineMemory(memory)
    this._writeSoon()
    return this.snapshot().lineMemory
  }

  lineMemory() {
    return this.data.lineMemory || {}
  }

  // -------------------------------------------------------------------------
  // 追剧订阅
  // -------------------------------------------------------------------------
  listFollows() {
    return this.data.follows || []
  }

  addFollow(entry = {}) {
    const item = normalizeFollow({ ...entry, at: Date.now() })
    if (!item) return { ok: false, error: '链接无效' }
    const exists = (this.data.follows || []).find((old) => old.id === item.id)
    if (exists) {
      Object.assign(exists, item, { at: exists.at, newCount: exists.newCount })
      this._writeSoon()
      return { ok: true, duplicate: true, follows: this.data.follows }
    }
    this.data.follows = [item, ...(this.data.follows || [])].slice(0, 100)
    this._writeSoon()
    return { ok: true, follows: this.data.follows }
  }

  removeFollow(id) {
    const target = cleanText(id, 200)
    this.data.follows = (this.data.follows || []).filter((item) => item.id !== target)
    this._writeSoon()
    return this.data.follows
  }

  updateFollow(id, patch = {}) {
    const target = cleanText(id, 200)
    const item = (this.data.follows || []).find((old) => old.id === target)
    if (!item) return this.data.follows
    if (Number.isFinite(Number(patch.lastCount))) item.lastCount = Math.max(0, Number(patch.lastCount))
    if (patch.lastEpisode !== undefined) item.lastEpisode = cleanText(patch.lastEpisode, 30)
    if (Number.isFinite(Number(patch.newCount))) item.newCount = Math.max(0, Number(patch.newCount))
    if (patch.cover !== undefined) item.cover = cleanText(patch.cover, 1200)
    if (patch.title !== undefined) item.title = cleanText(patch.title, 150) || item.title
    item.lastCheckAt = Number(patch.lastCheckAt) || Date.now()
    this._writeSoon()
    return this.data.follows
  }

  // -------------------------------------------------------------------------
  // 本地片库：目录、最近播放、播放进度
  // -------------------------------------------------------------------------
  setLibraryRoots(roots) {
    this.data.library = {
      ...(this.data.library || { roots: [], recent: [] }),
      roots: (Array.isArray(roots) ? roots : []).map((root) => cleanText(root, 1200)).filter(Boolean).slice(0, 20),
    }
    this._write()
    return this.data.library
  }

  markRecentFile(file) {
    const safe = cleanText(file, 1200)
    if (!safe) return this.data.library
    const lib = this.data.library || { roots: [], recent: [] }
    lib.recent = [safe, ...(lib.recent || []).filter((item) => item !== safe)].slice(0, 50)
    this.data.library = lib
    this._writeSoon()
    return lib
  }

  saveLocalProgress(file, state = {}) {
    const safe = cleanText(file, 1200)
    if (!safe) return this.data.localProgress
    const t = Math.max(0, Number(state.t) || 0)
    if (t < 5) {
      delete this.data.localProgress[safe]
    } else {
      this.data.localProgress = normalizeLocalProgress({
        ...this.data.localProgress,
        [safe]: { t, duration: Math.max(0, Number(state.duration) || 0), at: Date.now() },
      })
    }
    this._writeSoon()
    return this.data.localProgress
  }

  removeLocalProgress(file) {
    delete this.data.localProgress[cleanText(file, 1200)]
    this._writeSoon()
    return this.data.localProgress
  }

  // -------------------------------------------------------------------------
  // 长视频下载任务（可续传）
  // -------------------------------------------------------------------------
  listDownloadTasks() {
    return this.data.downloadTasks || []
  }

  saveDownloadTask(entry = {}) {
    const item = normalizeDownloadTask(entry)
    if (!item) return this.data.downloadTasks
    const list = [...(this.data.downloadTasks || [])]
    const index = list.findIndex((old) => old.id === item.id)
    if (index >= 0) list[index] = { ...list[index], ...item, at: list[index].at || item.at }
    else list.unshift(item)
    this.data.downloadTasks = list.slice(0, 60)
    this._writeSoon()
    return this.data.downloadTasks
  }

  removeDownloadTask(id) {
    const target = cleanText(id, 80)
    this.data.downloadTasks = (this.data.downloadTasks || []).filter((item) => item.id !== target)
    this._writeSoon()
    return this.data.downloadTasks
  }

  // -------------------------------------------------------------------------
  // 配置导出 / 导入（不含 Cookie、下载记录和登录态）
  // -------------------------------------------------------------------------
  exportData() {
    const data = this.data
    return {
      format: 'changshipin-config',
      version: 1,
      app: CONFIG_VERSION,
      exportedAt: new Date().toISOString(),
      settings: {
        autoUpdate: data.autoUpdate !== false,
        autoFallback: data.autoFallback !== false,
        autoLineTest: data.autoLineTest !== false,
        closeToTray: data.closeToTray === true,
      },
      lines: data.lines,
      defaultLineId: data.defaultLineId,
      history: data.history,
      shortHistory: data.shortHistory,
      musicHistory: data.musicHistory,
      musicFavorites: data.musicFavorites,
      follows: data.follows,
      player: data.player,
      lineMemory: data.lineMemory,
      library: { roots: data.library?.roots || [] },
    }
  }

  importData(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('文件格式不正确')
    if (raw.format && raw.format !== 'changshipin-config') throw new Error('不是本程序导出的配置文件')
    let lines = null
    if (Array.isArray(raw.lines) && raw.lines.length) {
      lines = raw.lines.map(normalizeLine).filter(Boolean).slice(0, 200)
      if (!lines.length) lines = null
    }
    if (lines) {
      this.data.lines = lines
      this.data.defaultLineId = lines.some((line) => line.id === raw.defaultLineId) ? raw.defaultLineId : lines[0].id
    }
    if (raw.settings && typeof raw.settings === 'object') {
      const s = raw.settings
      if (typeof s.autoUpdate === 'boolean') this.data.autoUpdate = s.autoUpdate
      if (typeof s.autoFallback === 'boolean') this.data.autoFallback = s.autoFallback
      if (typeof s.autoLineTest === 'boolean') this.data.autoLineTest = s.autoLineTest
      if (typeof s.closeToTray === 'boolean') this.data.closeToTray = s.closeToTray
    }
    if (Array.isArray(raw.history)) this.data.history = normalizeHistory(raw.history)
    if (Array.isArray(raw.shortHistory)) this.data.shortHistory = normalizeShortHistory(raw.shortHistory)
    if (Array.isArray(raw.musicHistory)) this.data.musicHistory = normalizeMusicList(raw.musicHistory, MAX_MUSIC_HISTORY)
    if (Array.isArray(raw.musicFavorites)) this.data.musicFavorites = normalizeMusicList(raw.musicFavorites, MAX_MUSIC_FAVORITES)
    if (Array.isArray(raw.follows)) this.data.follows = normalizeFollows(raw.follows)
    if (raw.player && typeof raw.player === 'object') this.data.player = normalizePlayerPrefs(raw.player)
    if (raw.lineMemory && typeof raw.lineMemory === 'object') this.data.lineMemory = normalizeLineMemory(raw.lineMemory)
    if (raw.library && Array.isArray(raw.library.roots)) this.setLibraryRoots(raw.library.roots)
    this._write()
    return { ok: true, snapshot: this.snapshot() }
  }

  // 跨设备同步：把服务器上的一份合并进来（同一部剧 / 同一首歌按时间取新的，收藏取并集）
  mergeRemote(payload = {}) {
    if (!payload || typeof payload !== 'object') return { ok: false, applied: 0 }
    const mergeBy = (local, remote, keyOf, atOf, max) => {
      const map = new Map()
      for (const item of Array.isArray(local) ? local : []) {
        const key = keyOf(item)
        if (key) map.set(key, item)
      }
      for (const item of Array.isArray(remote) ? remote : []) {
        const key = keyOf(item)
        if (!key) continue
        const old = map.get(key)
        if (!old || (atOf(item) || 0) > (atOf(old) || 0)) map.set(key, item)
      }
      return [...map.values()].sort((left, right) => (atOf(right) || 0) - (atOf(left) || 0)).slice(0, max)
    }

    const before = {
      history: this.data.history.length,
      shortHistory: this.data.shortHistory.length,
      musicFavorites: this.data.musicFavorites.length,
      follows: (this.data.follows || []).length,
    }

    if (Array.isArray(payload.history)) {
      this.data.history = normalizeHistory(
        mergeBy(this.data.history, payload.history, (item) => cleanText(item?.url, 2000), (item) => item?.at, MAX_HISTORY),
      )
    }
    if (Array.isArray(payload.shortHistory)) {
      this.data.shortHistory = normalizeShortHistory(
        mergeBy(
          this.data.shortHistory,
          payload.shortHistory,
          (item) => cleanText(item?.url, 2000),
          (item) => item?.at,
          MAX_SHORT_HISTORY,
        ),
      )
    }
    if (Array.isArray(payload.musicFavorites)) {
      this.data.musicFavorites = normalizeMusicList(
        mergeBy(
          this.data.musicFavorites,
          payload.musicFavorites,
          (item) => cleanText(item?.key, 200),
          (item) => item?.at,
          MAX_MUSIC_FAVORITES,
        ),
        MAX_MUSIC_FAVORITES,
      )
    }
    if (Array.isArray(payload.musicHistory)) {
      this.data.musicHistory = normalizeMusicList(
        mergeBy(
          this.data.musicHistory,
          payload.musicHistory,
          (item) => cleanText(item?.key, 200),
          (item) => item?.at,
          MAX_MUSIC_HISTORY,
        ),
        MAX_MUSIC_HISTORY,
      )
    }
    if (Array.isArray(payload.follows)) {
      const merged = mergeBy(
        this.data.follows || [],
        payload.follows,
        (item) => cleanText(item?.id, 200),
        (item) => item?.lastCheckAt || item?.at,
        100,
      ).map((item) => {
        const old = (this.data.follows || []).find((entry) => entry.id === item.id)
        return old
          ? { ...item, lastCount: Math.max(old.lastCount || 0, item.lastCount || 0), newCount: Math.max(old.newCount || 0, item.newCount || 0) }
          : item
      })
      this.data.follows = normalizeFollows(merged)
    }
    if (payload.lineMemory && typeof payload.lineMemory === 'object') {
      const merged = { ...this.data.lineMemory }
      for (const [key, value] of Object.entries(payload.lineMemory)) {
        const local = merged[key]
        if (!local || (Number(value?.at) || 0) > (Number(local?.at) || 0)) merged[key] = value
      }
      this.data.lineMemory = normalizeLineMemory(merged)
    }
    if (payload.player && typeof payload.player === 'object' && this.data.player?.rate === 1 && this.data.player?.volume === 1) {
      // 本地还是默认值时才采纳远端的倍速 / 音量，避免覆盖刚调好的偏好
      this.data.player = normalizePlayerPrefs(payload.player)
    }

    this._writeSoon()
    return {
      ok: true,
      applied:
        Math.max(0, this.data.history.length - before.history) +
        Math.max(0, this.data.shortHistory.length - before.shortHistory) +
        Math.max(0, this.data.musicFavorites.length - before.musicFavorites) +
        Math.max(0, (this.data.follows || []).length - before.follows),
    }
  }

  markSynced(at = Date.now()) {
    this.data.syncAt = Number(at) || Date.now()
    this._writeSoon()
  }
}

module.exports = { Store, normalizeLine }

