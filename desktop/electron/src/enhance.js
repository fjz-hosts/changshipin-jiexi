'use strict'

/**
 * 画质补齐（云端 AI 超分）。
 *
 * 短视频平台常常只给到 360P / 540P / 720P（红果短剧网页版只有 360P，抖音、快手不少作品只有 720P）。
 * 本地用 ffmpeg 插值只是把糊的地方放大，不会长出细节，所以这里改成调用云端 AI 增强：
 *
 *   探测（probe-video-metadata）→ 提交（enhance-video）→ 轮询（query-task）→ 下载成片
 *
 * 依赖本机的 mediakit-cli 与它自己的云端凭证（豆包工作环境自带）。这两样都不随安装包分发，
 * 所以检测不到时界面明确说「未检测到云端画质环境」，**不做任何本地放大兜底**，
 * 避免再出现「补完还不如原片」的假成片。
 *
 * 云端硬限制：时长 ≤ 10 分钟、长边 360–2560、短边 360–1440、文件 < 10GB；
 * 输出是 24 小时临时链接，所以成片必须立刻下载到本地（原片保留）。
 */

const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn, spawnSync } = require('node:child_process')

const MEDIA_EXT = /\.(?:mp4|m4v|ts|flv|webm|mkv|mov)$/i
const MAX_OUTPUT = 12000
// 云端限制（见 mediakit-cli video enhance-video 的入参说明）
const LIMITS = {
  maxDuration: 600,
  longSideMin: 360,
  longSideMax: 2560,
  shortSideMin: 360,
  shortSideMax: 1440,
  maxSizeGB: 10,
}
const TARGETS = {
  '1080p': {
    key: '1080p',
    label: '1080P',
    shortSide: 1080,
    resolution: '1080p',
    toolVersion: 'standard',
    scene: 'ugc',
    estimateFactor: 20,
  },
  '4k': {
    key: '4k',
    label: '4K',
    shortSide: 2160,
    resolution: '4k',
    toolVersion: 'professional',
    enhanceStyle: 'hd',
    bitrateLevel: 'high',
    estimateFactor: 30,
  },
}

function normalizeTarget(value) {
  const text = String(value || '').trim().toLowerCase()
  if (!text) return ''
  if (text === '4k' || text === '2160' || text === '2160p' || text === 'uhd') return '4k'
  if (text === '1080' || text === '1080p' || text === 'fhd' || text === 'fullhd') return '1080p'
  return ''
}

function targetInfo(value) {
  const key = normalizeTarget(value)
  return key ? TARGETS[key] : null
}

// 云端返回的 JSON 里既有 task 字段也有 probe 元数据，统一从文本里取第一个 JSON 对象
function parseCliJson(text) {
  const raw = String(text || '').trim()
  if (!raw) return null
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(raw.slice(start, end + 1))
  } catch {
    return null
  }
}

// probe-video-metadata 的终态 → { width, height, duration, hasAudio, size }
function parseProbe(payload) {
  const video = payload?.video_stream_meta || {}
  const audio = payload?.audio_stream_meta || null
  const format = payload?.format_meta || {}
  const width = Number(video.width) || 0
  const height = Number(video.height) || 0
  return {
    width,
    height,
    duration: Number(video.duration) || Number(format.duration) || 0,
    hasAudio: Boolean(audio),
    size: Number(format.size) || 0,
    codec: String(video.codec || ''),
    fps: Number(video.fps) || 0,
  }
}

// 目标清晰度 → 计划（skip / 拦截 / 目标尺寸估算）
function planEnhance({ width, height, duration = 0, size = 0, target } = {}) {
  const info = targetInfo(target)
  if (!info) return { ok: false, error: '补齐目标只支持 1080P / 4K' }
  const w = Number(width) || 0
  const h = Number(height) || 0
  if (!w || !h) return { ok: false, error: '没有读到视频分辨率，可能不是标准视频' }
  const longSide = Math.max(w, h)
  const shortSide = Math.min(w, h)
  const seconds = Number(duration) || 0

  if (seconds > LIMITS.maxDuration + 0.5) {
    return {
      ok: false,
      error: `云端画质增强最多支持 10 分钟，这个视频 ${Math.round(seconds / 60)} 分钟，处理不了`,
    }
  }
  if (longSide < LIMITS.longSideMin || longSide > LIMITS.longSideMax) {
    return { ok: false, error: `云端只支持长边 360–2560，源片是 ${longSide}，先降到 2560 以内再补` }
  }
  if (shortSide < LIMITS.shortSideMin || shortSide > LIMITS.shortSideMax) {
    return { ok: false, error: `云端只支持短边 360–1440，源片是 ${shortSide}` }
  }
  if (size && size > LIMITS.maxSizeGB * 1024 * 1024 * 1024) {
    return { ok: false, error: `文件超过 ${LIMITS.maxSizeGB}GB，先压缩再补` }
  }
  if (shortSide >= info.shortSide) {
    return {
      ok: true,
      skip: true,
      target: info.key,
      label: info.label,
      reason: `源片短边已经是 ${shortSide}P，达到 ${info.label}，不需要再补`,
      shortSide,
    }
  }

  const portrait = h >= w
  const even = (value) => Math.max(2, Math.round(value / 2) * 2)
  return {
    ok: true,
    skip: false,
    target: info.key,
    label: info.label,
    width: portrait ? info.shortSide : even((w / h) * info.shortSide),
    height: portrait ? even((h / w) * info.shortSide) : info.shortSide,
    shortSide,
    upscale: Number((info.shortSide / shortSide).toFixed(2)),
    reason: '',
  }
}

// enhance-video 的参数（按目标档位给 standard / professional，帧率不传，保持源帧率）
function buildEnhanceArgs({ input, target = '1080p', token = '' }) {
  const info = targetInfo(target) || TARGETS['1080p']
  const args = [
    'video',
    'enhance-video',
    '--video-url',
    String(input),
    '--resolution',
    info.resolution,
    '--tool-version',
    info.toolVersion,
  ]
  if (info.scene) args.push('--scene', info.scene)
  if (info.enhanceStyle) args.push('--enhance-style', info.enhanceStyle)
  if (info.bitrateLevel) args.push('--bitrate-level', info.bitrateLevel)
  if (token) args.push('--client-token', token)
  return args
}

function taskStatus(payload) {
  const raw = String(payload?.status || '').toLowerCase()
  if (raw === 'completed' || raw === 'success' || raw === 'succeeded') return 'completed'
  if (raw === 'failed' || raw === 'error' || raw === 'cancelled' || raw === 'canceled') return 'failed'
  if (raw === 'queued' || raw === 'pending' || raw === 'waiting') return 'queued'
  return 'running'
}

function taskVideoUrl(payload) {
  return String(payload?.video_url || payload?.output?.video_url || payload?.result?.video_url || '')
}

function taskError(payload) {
  const raw = payload?.error || payload?.error_message || payload?.message || payload?.fail_reason || ''
  if (typeof raw === 'string') return raw.slice(0, 200)
  if (raw && typeof raw === 'object') return String(raw.message || raw.msg || raw.code || JSON.stringify(raw)).slice(0, 200)
  return ''
}

// 豆包工作（Doubao）目录里找 mediakit-cli.exe：
// 默认位置是 %LOCALAPPDATA%\Doubao\User Data\<配置>\sandbox_envs_dir\envs\<uuid>\override_dlcs\mediakit-cli.exe，
// 新版还会在 sandbox_envs_dir\.prepared_packages\... 里预留一份。这里在 sandbox_envs_dir 内做有界遍历，
// 不依赖固定 UUID / 固定层级；多个配置目录、多份副本都收进来（按修改时间从新到旧试）。
function discoverDoubaoClis(env = process.env) {
  const local = String(env.LOCALAPPDATA || '')
  if (!local) return []
  const found = []
  const seen = new Set()
  const add = (file) => {
    const key = file.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    try {
      const stat = fs.statSync(file)
      if (stat.isFile()) found.push({ path: file, mtime: stat.mtimeMs })
    } catch {
      /* 目录/文件在扫描期间消失就忽略 */
    }
  }
  const walk = (dir, depth) => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isFile()) {
        if (entry.name.toLowerCase() === 'mediakit-cli.exe') add(full)
      } else if (entry.isDirectory() && depth > 0) {
        const lower = entry.name.toLowerCase()
        if (lower === 'cache' || lower === 'code cache' || lower === 'gpucache' || lower === 'logs') continue
        walk(full, depth - 1)
      }
    }
  }
  let roots = []
  try {
    for (const entry of fs.readdirSync(local, { withFileTypes: true })) {
      if (entry.isDirectory() && /doubao/i.test(entry.name)) roots.push(path.join(local, entry.name))
    }
  } catch {
    roots = []
  }
  for (const root of roots) {
    const direct = path.join(root, 'sandbox_envs_dir')
    if (fs.existsSync(direct)) walk(direct, 4)
    const userData = path.join(root, 'User Data')
    let profiles = []
    try {
      profiles = fs
        .readdirSync(userData, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => path.join(userData, entry.name))
    } catch {
      profiles = []
    }
    for (const profile of profiles) {
      const sandbox = path.join(profile, 'sandbox_envs_dir')
      if (fs.existsSync(sandbox)) walk(sandbox, 4)
    }
  }
  return found.sort((a, b) => b.mtime - a.mtime).map((item) => item.path)
}

// 界面上给普通用户看的寻找提示（不是真路径，<编号> 是豆包工作生成的随机目录名）
function searchHintPath(env = process.env) {
  const local = String(env.LOCALAPPDATA || '')
  const base = local
    ? path.join(local, 'Doubao', 'User Data', 'Default', 'sandbox_envs_dir', 'envs')
    : '%LOCALAPPDATA%\\Doubao\\User Data\\Default\\sandbox_envs_dir\\envs'
  return path.join(base, '<编号>', 'override_dlcs', 'mediakit-cli.exe')
}

function doubaoRootExists(env = process.env) {
  const local = String(env.LOCALAPPDATA || '')
  if (!local) return false
  try {
    return fs
      .readdirSync(local, { withFileTypes: true })
      .some((entry) => entry.isDirectory() && /doubao/i.test(entry.name))
  } catch {
    return false
  }
}

// 手动指定时，文件选择框默认打开到已经看到的 mediakit-cli.exe 所在文件夹；
// 一台机器都没找到就打开豆包工作的 sandbox 目录（或配置目录），别让用户自己翻 AppData。
function cliPickStartDir({ env = process.env } = {}) {
  for (const candidate of cliCandidates({ env })) {
    if (!path.isAbsolute(candidate)) continue
    try {
      if (fs.existsSync(candidate)) return path.dirname(candidate)
    } catch {
      /* 忽略 */
    }
  }
  const local = String(env.LOCALAPPDATA || '')
  if (local) {
    const envRoot = path.join(local, 'Doubao', 'User Data', 'Default', 'sandbox_envs_dir', 'envs')
    if (fs.existsSync(envRoot)) return envRoot
    const userData = path.join(local, 'Doubao', 'User Data', 'Default')
    if (fs.existsSync(userData)) return userData
  }
  return ''
}

// mediakit-cli 的候选位置：环境变量 → 用户指定 → 安装目录 → PATH → 豆包工作的沙箱目录
function cliCandidates({ env = process.env, appPath = '', extraPath = '' } = {}) {
  const list = []
  const push = (value) => {
    const text = String(value || '').trim()
    if (text) list.push(text)
  }
  push(env.CHANGSPIN_MEDIAKIT)
  push(extraPath)
  if (appPath) {
    push(path.join(appPath, 'mediakit', 'mediakit-cli.exe'))
    push(path.join(appPath, 'vendor', 'mediakit', 'mediakit-cli.exe'))
  }
  const pathValue = String(env.PATH || env.Path || '')
  for (const dir of pathValue.split(path.delimiter)) {
    if (dir) push(path.join(dir, 'mediakit-cli.exe'))
  }
  for (const file of discoverDoubaoClis(env)) push(file)
  push('mediakit-cli')
  const seen = new Set()
  return list.filter((item) => {
    const key = item.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function runCli(exe, args, { timeout = 120000 } = {}) {
  return new Promise((resolve) => {
    let out = ''
    let err = ''
    let child = null
    try {
      child = spawn(exe, args, { windowsHide: true })
    } catch (error) {
      resolve({ ok: false, code: -1, out: '', err: String(error?.message || error), child: null })
      return
    }
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        /* 忽略 */
      }
    }, timeout)
    child.stdout?.on('data', (chunk) => {
      out = (out + String(chunk)).slice(-MAX_OUTPUT * 2)
    })
    child.stderr?.on('data', (chunk) => {
      err = (err + String(chunk)).slice(-MAX_OUTPUT)
    })
    const done = (code, extra = '') => {
      clearTimeout(timer)
      resolve({ ok: code === 0, code, out, err: extra || err, child: null })
    }
    child.on('error', (error) => done(-1, String(error?.message || error)))
    child.on('close', (code) => done(code === null ? -1 : code))
  })
}

// 检查单个候选程序：是不是 mediakit-cli、doctor 是否显示云端就绪
function inspectCli(candidate) {
  const version = spawnSync(candidate, ['--version'], { encoding: 'utf8', timeout: 15000, windowsHide: true })
  const versionText = `${version.stdout || ''}${version.stderr || ''}`.trim()
  if (version.error || version.status !== 0) {
    return {
      ok: false,
      reason: 'version_failed',
      detail: String(version.error?.message || versionText || `退出码 ${version.status}`).slice(0, 160),
    }
  }
  if (!/mediakit-cli/i.test(versionText)) {
    return { ok: false, reason: 'not_cli', detail: versionText.split(/\r?\n/)[0].slice(0, 120) }
  }
  const doctor = spawnSync(candidate, ['doctor'], { encoding: 'utf8', timeout: 20000, windowsHide: true })
  const payload = parseCliJson(`${doctor.stdout || ''}`)
  if (!payload) {
    return {
      ok: false,
      reason: 'doctor_failed',
      detail: String(doctor.error?.message || doctor.stderr || `退出码 ${doctor.status}`).slice(0, 160),
    }
  }
  if (payload.cloud_ready !== true) {
    return { ok: false, reason: 'cloud_not_ready', detail: `cloud_ready=${String(payload.cloud_ready)}` }
  }
  return {
    ok: true,
    path: candidate,
    version: versionText.split(/\r?\n/)[0].trim(),
    endpoint: String(payload.endpoint || ''),
  }
}

function cliFailMessage(reason, detail) {
  if (reason === 'not_cli') return `选中的不是 mediakit-cli（它返回的是「${detail || '其它程序'}」）。请选豆包工作里的 mediakit-cli.exe`
  if (reason === 'version_failed') return `这个程序运行不起来：${detail || '无法执行'}`
  if (reason === 'cloud_not_ready') {
    return '找到了 mediakit-cli，但它显示云端环境还没就绪。先在豆包工作里登录一次，再回来点【重新检测】'
  }
  if (reason === 'doctor_failed') return `mediakit-cli 能运行，但检查云端环境失败：${detail || 'doctor 没有返回结果'}`
  return '这个程序用不了：不是 mediakit-cli，或者本机没有配置好云端凭证'
}

function detectCli({ env = process.env, appPath = '', extraPath = '' } = {}) {
  const candidates = cliCandidates({ env, appPath, extraPath })
  const failures = []
  for (const candidate of candidates) {
    const isBare = !path.isAbsolute(candidate) && !candidate.includes('\\') && !candidate.includes('/')
    if (!isBare && !fs.existsSync(candidate)) continue
    const checked = inspectCli(candidate)
    if (checked.ok) {
      return {
        available: true,
        path: checked.path,
        version: checked.version,
        endpoint: checked.endpoint,
        error: '',
        reason: '',
        failures,
      }
    }
    if (!isBare) failures.push({ path: candidate, reason: checked.reason, detail: checked.detail })
  }
  // 找得到文件但用不了时，把最接近可用的原因带回去，界面能对症提示
  const rank = { cloud_not_ready: 4, doctor_failed: 3, version_failed: 2, not_cli: 1 }
  const top = [...failures].sort((a, b) => (rank[b.reason] || 0) - (rank[a.reason] || 0))[0]
  return {
    available: false,
    path: '',
    version: '',
    endpoint: '',
    error: '没有找到可用的 mediakit-cli',
    reason: top?.reason || '',
    failedPath: top?.path || '',
    failures: failures.slice(0, 6),
  }
}

// 成片文件名：`名字 1080P.mp4`，重名加 (1)(2)，不覆盖任何已有文件
function outputPathFor(sourcePath, label) {
  const dir = path.dirname(sourcePath)
  const ext = path.extname(sourcePath)
  const base = path.basename(sourcePath, ext).replace(/[-_ ](?:1080P|4K|2160P|2K)$/i, '').trim() || '视频'
  let candidate = path.join(dir, `${base} ${label}.mp4`)
  let index = 1
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} ${label} (${index}).mp4`)
    index += 1
  }
  return candidate
}

function elapsedText(ms) {
  const total = Math.max(0, Math.round(ms / 1000))
  const m = Math.floor(total / 60)
  const s = total % 60
  return m ? `${m} 分 ${String(s).padStart(2, '0')} 秒` : `${s} 秒`
}

class Enhancer {
  constructor({ store = null, log = () => {}, onState = () => {}, appPath = '', onDone = null } = {}) {
    this.store = store
    this.log = log
    this.onState = onState
    this.onDone = onDone
    this.appPath = appPath
    this.jobs = new Map()
    this.queue = []
    this.current = null
    this.counter = 0
    this.detected = null
    this.detectedAt = 0
    this.lastLogKey = ''
    this.lastLogAt = 0
  }

  // 探测不到的结论不做长期缓存：刚升级完 / 豆包工作还没启动时可能一次性失败，
  // 之后打开「短视频」或点「重新检测」都会重新探测（1.5 秒内重复调用复用上一次结果）。
  detect({ refresh = false } = {}) {
    const now = Date.now()
    if (!refresh && this.detected && now - this.detectedAt < 1500) return this.detected
    const extraPath = String(this.store?.get?.('enhanceFfmpeg') || '')
    const started = Date.now()
    this.detected = detectCli({ env: process.env, appPath: this.appPath, extraPath })
    this.detectedAt = Date.now()
    const detail = (this.detected.failures || [])
      .map((item) => `${path.basename(item.path)}（${item.reason}${item.detail ? `：${item.detail}` : ''}）`)
      .slice(0, 3)
      .join('；')
    const logKey = this.detected.available ? `ok:${this.detected.path}` : `no:${detail}`
    if (logKey !== this.lastLogKey || now - this.lastLogAt > 30000) {
      this.lastLogKey = logKey
      this.lastLogAt = now
      this.log?.(
        this.detected.available
          ? `[画质补齐] 云端增强可用：${this.detected.path}`
          : `[画质补齐] 没有找到可用的 mediakit-cli（用时 ${Date.now() - started}ms${detail ? `；${detail}` : ''}）`,
      )
    }
    return this.detected
  }

  pickStartDir() {
    return cliPickStartDir({ env: process.env })
  }

  useCli(file) {
    const exe = String(file || '').trim()
    if (!exe) return { ok: false, error: '没有选择 mediakit-cli.exe' }
    if (!fs.existsSync(exe)) return { ok: false, error: '这个路径下没有找到文件' }
    // 只认用户选中的这一个文件，不能悄悄换成别处找到的 CLI
    const checked = inspectCli(exe)
    if (!checked.ok) return { ok: false, error: cliFailMessage(checked.reason, checked.detail) }
    const probe = { available: true, path: checked.path, version: checked.version, endpoint: checked.endpoint, error: '', reason: '', failures: [] }
    this.store?.saveSettings?.({ enhanceFfmpeg: exe })
    this.detected = probe
    this.detectedAt = Date.now()
    this.lastLogKey = ''
    this.log?.(`[画质补齐] 已指定 mediakit-cli：${probe.path}`)
    return { ok: true, path: probe.path, version: probe.version }
  }

  status({ refresh = false } = {}) {
    const detected = this.detect({ refresh })
    const reason = detected.available ? '' : detected.reason || ''
    let note = '云端 AI 超分：时长 ≤ 10 分钟，4K 要等比较久'
    if (!detected.available) {
      note =
        reason === 'cloud_not_ready'
          ? '找到了 mediakit-cli，但豆包工作的云端环境还没就绪（先在豆包工作里登录一次，再点【重新检测】）'
          : '未检测到画质增强程序（豆包工作自带的 mediakit-cli）'
    }
    return {
      cloud: true,
      available: Boolean(detected.available),
      path: detected.path || '',
      version: detected.version || '',
      reason,
      failedPath: detected.failedPath || '',
      hintPath: searchHintPath(),
      hasDoubao: doubaoRootExists(),
      note,
      tasks: this.list(),
    }
  }

  list() {
    return [...this.jobs.values()].map((job) => this.serialize(job))
  }

  serialize(job) {
    return {
      id: job.id,
      status: job.status,
      stage: job.stage || '',
      percent: job.percent,
      elapsed: job.startedAt ? Math.round(((job.finishedAt || Date.now()) - job.startedAt) / 1000) : 0,
      title: job.title,
      platform: job.platform,
      target: job.target,
      label: job.label,
      sourcePath: job.sourcePath,
      outputPath: job.outputPath,
      width: job.width,
      height: job.height,
      duration: job.duration,
      error: job.error,
      note: job.note,
      at: job.at,
      finishedAt: job.finishedAt || 0,
    }
  }

  emit(job) {
    try {
      this.onState?.(this.serialize(job))
    } catch (error) {
      this.log?.(`[画质补齐] 状态回传失败：${error?.message || error}`)
    }
  }

  async call(args, options = {}) {
    const detected = this.detect()
    if (!detected.available) return { ok: false, payload: null, error: '没有找到 mediakit-cli' }
    const result = await runCli(detected.path, args, options)
    const payload = parseCliJson(result.out)
    if (result.code !== 0) {
      return {
        ok: false,
        payload,
        error: taskError(payload) || this.errorLine(result.err) || `mediakit-cli 退出码 ${result.code}`,
      }
    }
    if (payload && payload.success === false) {
      return { ok: false, payload, error: taskError(payload) || '云端返回失败' }
    }
    return { ok: true, payload, error: '' }
  }

  // 云端探测：拿分辨率 / 时长 / 是否有音轨
  async probeFile(file) {
    const target = path.resolve(String(file || ''))
    if (!target || !fs.existsSync(target)) return { ok: false, error: '文件不存在（可能已被移动或删除）' }
    const submit = await this.call(['video', 'probe-video-metadata', '--video-url', target], { timeout: 180000 })
    if (!submit.ok) return { ok: false, error: submit.error }
    const taskId = String(submit.payload?.task_id || '')
    if (!taskId) return { ok: false, error: '云端没有返回任务号' }
    const done = await this.waitTask(taskId, { maxMs: 180000 })
    if (!done.ok) return { ok: false, error: done.error }
    const info = parseProbe(done.payload)
    if (!info.width || !info.height) return { ok: false, error: '读不到视频分辨率，可能不是标准视频' }
    return { ok: true, ...info }
  }

  async waitTask(taskId, { maxMs = 0, onTick = null } = {}) {
    const started = Date.now()
    let interval = 4000
    for (;;) {
      const result = await this.call(['shared', 'query-task', '--task-id', taskId], { timeout: 90000 })
      const status = taskStatus(result.payload)
      if (status === 'completed') return { ok: true, payload: result.payload }
      if (status === 'failed') {
        return { ok: false, error: taskError(result.payload) || result.error || '云端任务失败', payload: result.payload }
      }
      onTick?.(result.payload, Date.now() - started)
      if (maxMs && Date.now() - started > maxMs) {
        return { ok: false, error: '等待云端超时，稍后再试', payload: result.payload }
      }
      await new Promise((resolve) => setTimeout(resolve, interval))
      interval = Math.min(20000, Math.round(interval * 1.3))
    }
  }

  async start({ sourcePath, target = '1080p', title = '', platform = '' } = {}) {
    const detected = this.detect()
    if (!detected.available) {
      return {
        ok: false,
        error: '本机没有云端画质增强环境（mediakit-cli），这个能力不随安装包分发',
      }
    }
    const file = path.resolve(String(sourcePath || ''))
    if (!file || !fs.existsSync(file)) return { ok: false, error: '文件不存在（可能已被移动或删除）' }
    if (!MEDIA_EXT.test(file)) return { ok: false, error: '只支持 mp4 / ts / flv / mkv / mov 等常见视频文件' }
    const info = targetInfo(target)
    if (!info) return { ok: false, error: '补齐目标只支持 1080P / 4K' }
    for (const job of this.jobs.values()) {
      if (job.sourcePath === file && job.target === info.key && (job.status === 'queued' || job.status === 'running')) {
        return { ok: true, id: job.id, duplicated: true }
      }
    }

    const probed = await this.probeFile(file)
    if (!probed.ok) return { ok: false, error: probed.error }

    const plan = planEnhance({
      width: probed.width,
      height: probed.height,
      duration: probed.duration,
      size: probed.size,
      target: info.key,
    })
    if (!plan.ok) return { ok: false, error: plan.error }

    const id = `enh-${Date.now()}-${++this.counter}`
    const job = {
      id,
      status: plan.skip ? 'skipped' : 'queued',
      stage: '',
      percent: plan.skip ? 100 : 0,
      title: String(title || path.basename(file)).slice(0, 120),
      platform: String(platform || '').slice(0, 40),
      target: info.key,
      label: info.label,
      sourcePath: file,
      outputPath: plan.skip ? '' : outputPathFor(file, info.label),
      width: plan.skip ? probed.width : plan.width || probed.width,
      height: plan.skip ? probed.height : plan.height || probed.height,
      sourceWidth: probed.width,
      sourceHeight: probed.height,
      duration: probed.duration,
      error: '',
      note: plan.skip ? plan.reason : '',
      at: Date.now(),
      startedAt: 0,
      finishedAt: plan.skip ? Date.now() : 0,
      estimateMs: Math.max(60000, Math.round(probed.duration * info.estimateFactor * 1000)),
      cancelled: false,
      child: null,
    }

    this.jobs.set(id, job)
    this.trim()
    this.emit(job)
    if (plan.skip) {
      this.log?.(`[画质补齐] 跳过 ${path.basename(file)}：${plan.reason}`)
    } else {
      this.queue.push(job)
      this.pump()
    }
    return { ok: true, id, skipped: Boolean(plan.skip), note: job.note, outputPath: job.outputPath }
  }

  pump() {
    if (this.current) return
    const job = this.queue.shift()
    if (!job) return
    this.current = job
    this.run(job)
      .catch((error) => {
        job.status = 'failed'
        job.error = String(error?.message || error).slice(0, 200)
        job.stage = ''
        job.finishedAt = Date.now()
        this.emit(job)
        this.log?.(`[画质补齐] 失败：${error?.stack || error}`)
      })
      .finally(() => {
        this.current = null
        this.pump()
      })
  }

  setStage(job, stage, percent) {
    job.stage = stage
    if (typeof percent === 'number') job.percent = Math.max(job.percent || 0, Math.min(99, Math.round(percent)))
    this.emit(job)
  }

  async run(job) {
    const info = targetInfo(job.target) || TARGETS['1080p']
    job.status = 'running'
    job.startedAt = Date.now()
    job.percent = 2
    this.setStage(job, '提交云端任务', 5)
    this.log?.(`[画质补齐] 开始：${path.basename(job.sourcePath)} → ${job.label}（云端 AI 超分）`)

    const token = `csp-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`
    const submit = await this.call(buildEnhanceArgs({ input: job.sourcePath, target: job.target, token }), {
      timeout: 300000,
    })
    if (job.cancelled) return this.finishCancelled(job)
    if (!submit.ok) return this.finishFailed(job, submit.error)
    const taskId = String(submit.payload?.task_id || '')
    if (!taskId) return this.finishFailed(job, '云端没有返回任务号')

    this.setStage(job, '云端排队 / 处理中', 8)
    const result = await this.waitTask(taskId, {
      onTick: (payload, elapsed) => {
        if (job.cancelled) return
        const ratio = Math.min(1, elapsed / job.estimateMs)
        job.stage = taskStatus(payload) === 'queued' ? '云端排队中' : '云端 AI 超分处理中'
        job.percent = Math.min(90, Math.round(8 + ratio * 82))
        this.emit(job)
      },
    })
    if (job.cancelled) return this.finishCancelled(job)
    if (!result.ok) return this.finishFailed(job, result.error)

    const url = taskVideoUrl(result.payload)
    if (!url) return this.finishFailed(job, '云端完成但没有返回成片地址')

    this.setStage(job, '下载成片', 90)
    const saved = await this.download(url, job.outputPath, job)
    if (job.cancelled) return this.finishCancelled(job)
    if (!saved.ok) return this.finishFailed(job, saved.error)

    job.status = 'done'
    job.stage = ''
    job.percent = 100
    job.note = ''
    job.finishedAt = Date.now()
    this.emit(job)
    this.log?.(`[画质补齐] 完成：${job.outputPath}（${(saved.bytes / 1024 / 1024).toFixed(1)} MB）`)
    try {
      this.onDone?.(this.serialize(job))
    } catch (error) {
      this.log?.(`[画质补齐] 记录成片失败：${error?.message || error}`)
    }
  }

  async download(url, outputPath, job) {
    const temp = `${outputPath}.part`
    try {
      const response = await fetch(url)
      if (!response.ok || !response.body) return { ok: false, error: `下载成片失败：HTTP ${response.status}` }
      const total = Number(response.headers.get('content-length') || 0)
      const { Readable } = require('node:stream')
      const fsPromises = require('node:stream/promises')
      const handle = fs.createWriteStream(temp)
      let received = 0
      const reader = Readable.fromWeb(response.body)
      reader.on('data', (chunk) => {
        received += chunk.length
        if (total) {
          job.percent = Math.min(99, Math.round(90 + (received / total) * 9))
          job.stage = `下载成片 ${Math.round((received / total) * 100)}%`
        }
        if (Date.now() - (job.lastEmit || 0) > 500) {
          job.lastEmit = Date.now()
          this.emit(job)
        }
      })
      await fsPromises.pipeline(reader, handle)
      // 等文件句柄真正关掉再改名 / 交给后续删除，否则 Windows 上会出现「刚写完的成片删不掉」
      if (!handle.closed) {
        await new Promise((resolve) => {
          handle.once('close', resolve)
          setTimeout(resolve, 2000)
        })
      }
      if (job.cancelled) {
        fs.rmSync(temp, { force: true })
        return { ok: false, error: '已取消' }
      }
      const size = fs.statSync(temp).size
      if (!size) {
        fs.rmSync(temp, { force: true })
        return { ok: false, error: '成片是空文件' }
      }
      fs.renameSync(temp, outputPath)
      return { ok: true, bytes: size }
    } catch (error) {
      try {
        fs.rmSync(temp, { force: true })
      } catch {
        /* 忽略 */
      }
      return { ok: false, error: String(error?.message || error).slice(0, 200) }
    }
  }

  finishCancelled(job) {
    job.status = 'cancelled'
    job.stage = ''
    job.percent = 0
    job.note = '已取消（云端任务可能仍在跑，成片不会再下载）'
    job.finishedAt = Date.now()
    try {
      if (job.outputPath) fs.rmSync(job.outputPath, { force: true })
      if (job.outputPath) fs.rmSync(`${job.outputPath}.part`, { force: true })
    } catch {
      /* 忽略 */
    }
    this.emit(job)
  }

  finishFailed(job, message) {
    job.status = 'failed'
    job.stage = ''
    job.error = String(message || '未知原因').slice(0, 200)
    job.finishedAt = Date.now()
    this.emit(job)
    this.log?.(`[画质补齐] 失败：${job.error}`)
  }

  errorLine(stderr) {
    const lines = String(stderr || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const hit = [...lines].reverse().find((line) => /error|invalid|failed|no such|denied|not found/i.test(line))
    return String(hit || lines[lines.length - 1] || '').slice(0, 200)
  }

  cancel(id) {
    const job = this.jobs.get(String(id || ''))
    if (!job) return false
    if (job.status === 'queued') {
      this.queue = this.queue.filter((item) => item.id !== job.id)
      job.status = 'cancelled'
      job.finishedAt = Date.now()
      this.emit(job)
      return true
    }
    if (job.status !== 'running') return false
    job.cancelled = true
    return true
  }

  clearFinished() {
    for (const [id, job] of [...this.jobs.entries()]) {
      if (job.status === 'running' || job.status === 'queued') continue
      this.jobs.delete(id)
    }
    return this.list()
  }

  trim(limit = 30) {
    const finished = [...this.jobs.values()].filter((job) => job.status !== 'running' && job.status !== 'queued')
    if (finished.length <= limit) return
    for (const job of finished.slice(0, finished.length - limit)) this.jobs.delete(job.id)
  }

  dispose() {
    for (const job of this.jobs.values()) {
      if (job.status === 'running') job.cancelled = true
    }
  }
}

module.exports = {
  TARGETS,
  LIMITS,
  MEDIA_EXT,
  normalizeTarget,
  targetInfo,
  parseCliJson,
  parseProbe,
  planEnhance,
  buildEnhanceArgs,
  taskStatus,
  taskVideoUrl,
  taskError,
  discoverDoubaoClis,
  searchHintPath,
  doubaoRootExists,
  cliPickStartDir,
  cliCandidates,
  detectCli,
  outputPathFor,
  elapsedText,
  Enhancer,
}