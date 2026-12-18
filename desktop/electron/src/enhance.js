'use strict'

/**
 * 清晰度补齐（画质增强）。
 *
 * 短视频平台给到的直链常常只有 360P / 540P / 720P：红果短剧网页版只有 360P，
 * 抖音、快手不少作品也只有 720P。这里在本地把已经下载好的成片重新编码，
 * 把短边补到 1080P 或 4K：
 *   - 缩放用 lanczos，缩完再轻度 unsharp，避免「软」得看不下去；
 *   - 竖屏按短边（宽度）算，横屏按短边（高度）算，长边等比；
 *   - 只动画面，音轨统一转 AAC 192k（源片是 ts / flv 时也稳）；
 *   - 原片保留，新成片放同目录，文件名带 -1080P / -4K；
 *   - 源片本身已经到了目标清晰度就直接跳过（平台原生够清就不用补）。
 *
 * 编码依赖本机 ffmpeg：程序会按 环境变量 → 用户选择 → 安装包内 → PATH →
 * 常见安装目录 的顺序自动找，不捆绑也不用安装包变胖；找不到时界面会给出
 * 「选择 ffmpeg.exe」的入口。
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawn, spawnSync } = require('node:child_process')

const MEDIA_EXT = /\.(?:mp4|m4v|ts|flv|webm|mkv|mov)$/i
const MAX_STDERR = 12000

const TARGETS = {
  '1080p': { key: '1080p', label: '1080P', shortSide: 1080, crf: 18, preset: 'medium' },
  '4k': { key: '4k', label: '4K', shortSide: 2160, crf: 20, preset: 'fast' },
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

// 从 `ffmpeg -i xxx` 的 stderr 里读时长 / 分辨率 / 有没有音轨
function parseProbe(text) {
  const raw = String(text || '')
  const durationMatch = raw.match(/Duration:\s*(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/)
  const duration = durationMatch
    ? Number(durationMatch[1]) * 3600 + Number(durationMatch[2]) * 60 + Number(durationMatch[3])
    : 0
  const videoLine = raw.split(/\r?\n/).find((line) => /#\d+:\d+.*Video:/.test(line)) || ''
  const sizeMatch = videoLine.match(/(\d{2,5})x(\d{2,5})/)
  const width = sizeMatch ? Number(sizeMatch[1]) : 0
  const height = sizeMatch ? Number(sizeMatch[2]) : 0
  const hasAudio = /#\d+:\d+.*Audio:/.test(raw)
  return { duration, width, height, hasAudio }
}

// 目标清晰度 → 缩放计划。竖屏视频的「1080P」是宽 1080，横屏是宽 1920，
// 所以这里统一按短边算，长边等比（-2 保证是偶数，libx264 要求）。
function planEnhance({ width, height, target }) {
  const info = targetInfo(target)
  if (!info) return { ok: false, error: '补齐目标只支持 1080P / 4K' }
  const w = Number(width) || 0
  const h = Number(height) || 0
  if (!w || !h) return { ok: false, error: '没有读到视频分辨率，可能不是标准 MP4' }
  const shortSide = Math.min(w, h)
  if (shortSide >= info.shortSide) {
    return {
      ok: true,
      skip: true,
      target: info.key,
      label: info.label,
      reason: `源片短边已经是 ${shortSide}P，达到 ${info.label}，不需要再补齐`,
      filter: '',
      shortSide,
      upscale: 1,
    }
  }
  const portrait = h >= w
  const scale = portrait ? `scale=${info.shortSide}:-2` : `scale=-2:${info.shortSide}`
  const filter = `${scale}:flags=lanczos,unsharp=5:5:0.7:5:5:0`
  const even = (value) => Math.max(2, Math.round(value / 2) * 2)
  return {
    ok: true,
    skip: false,
    target: info.key,
    label: info.label,
    filter,
    width: portrait ? info.shortSide : even((w / h) * info.shortSide),
    height: portrait ? even((h / w) * info.shortSide) : info.shortSide,
    shortSide,
    upscale: Number((info.shortSide / shortSide).toFixed(2)),
    reason: '',
  }
}

function buildEnhanceArgs({ input, output, filter, target = '1080p', hasAudio = true }) {
  const info = targetInfo(target) || TARGETS['1080p']
  const args = [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-i',
    String(input),
    '-vf',
    String(filter),
    '-map',
    '0:v:0',
  ]
  if (hasAudio) args.push('-map', '0:a:0?')
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    info.preset,
    '-crf',
    String(info.crf),
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
  )
  if (hasAudio) args.push('-c:a', 'aac', '-b:a', '192k')
  else args.push('-an')
  args.push(String(output))
  return args
}

// ffmpeg 的进度行形如 `frame= 512 fps=.. time=00:00:12.34 bitrate=...`，
// 一次 data 里可能有多行，取最后一个。
function parseProgressTime(text) {
  const matches = String(text || '').match(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/g)
  if (!matches || !matches.length) return 0
  const last = matches[matches.length - 1].slice(5)
  const parts = last.split(':')
  return Number(parts[0]) * 3600 + Number(parts[1]) * 60 + Number(parts[2])
}

// 按优先级列出可能的 ffmpeg 位置（去重，Windows 路径大小写不敏感）
function ffmpegCandidates({ env = process.env, resourcesPath = '', appPath = '', extraPath = '' } = {}) {
  const list = []
  const push = (value) => {
    const text = String(value || '').trim()
    if (text) list.push(text)
  }
  push(env.CHANGSPIN_FFMPEG)
  push(extraPath)
  if (resourcesPath) {
    push(path.join(resourcesPath, 'ffmpeg', 'ffmpeg.exe'))
    push(path.join(resourcesPath, 'ffmpeg.exe'))
    push(path.join(resourcesPath, 'bin', 'ffmpeg.exe'))
  }
  if (appPath) {
    push(path.join(appPath, 'ffmpeg', 'ffmpeg.exe'))
    push(path.join(appPath, 'vendor', 'ffmpeg', 'ffmpeg.exe'))
  }
  const pathValue = String(env.PATH || env.Path || '')
  for (const dir of pathValue.split(path.delimiter)) {
    if (dir) push(path.join(dir, 'ffmpeg.exe'))
  }
  const local = String(env.LOCALAPPDATA || '')
  const profile = String(env.USERPROFILE || '')
  const programFiles = String(env.ProgramFiles || '')
  const programFilesX86 = String(env['ProgramFiles(x86)'] || '')
  for (const drive of ['C:', 'D:', 'E:']) {
    push(`${drive}\\ffmpeg\\bin\\ffmpeg.exe`)
    push(`${drive}\\ffmpeg\\ffmpeg.exe`)
  }
  if (local) {
    push(path.join(local, 'ffmpeg', 'ffmpeg.exe'))
    push(path.join(local, 'Programs', 'ffmpeg', 'bin', 'ffmpeg.exe'))
    push(path.join(local, 'Microsoft', 'WinGet', 'Links', 'ffmpeg.exe'))
  }
  if (profile) push(path.join(profile, 'scoop', 'shims', 'ffmpeg.exe'))
  if (profile) push(path.join(profile, 'scoop', 'apps', 'ffmpeg', 'current', 'bin', 'ffmpeg.exe'))
  if (programFiles) push(path.join(programFiles, 'ffmpeg', 'bin', 'ffmpeg.exe'))
  if (programFilesX86) push(path.join(programFilesX86, 'ffmpeg', 'bin', 'ffmpeg.exe'))
  push('C:\\ProgramData\\chocolatey\\bin\\ffmpeg.exe')
  push('ffmpeg')

  const seen = new Set()
  return list.filter((item) => {
    const key = item.toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function probeBinary(exe) {
  try {
    const result = spawnSync(exe, ['-hide_banner', '-version'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
    })
    if (result.status !== 0) return { ok: false, error: (result.stderr || '').split(/\r?\n/)[0] || '' }
    const version = String(result.stdout || '').split(/\r?\n/)[0].trim()
    return { ok: true, version }
  } catch (error) {
    return { ok: false, error: String(error?.message || error) }
  }
}

function detectFfmpeg(options = {}) {
  const candidates = ffmpegCandidates(options)
  for (const candidate of candidates) {
    const isBare = !path.isAbsolute(candidate)
    if (!isBare && !fs.existsSync(candidate)) continue
    const probe = probeBinary(candidate)
    if (probe.ok) return { available: true, path: candidate, version: probe.version, error: '' }
  }
  return { available: false, path: '', version: '', error: '没有找到 ffmpeg' }
}

// 输出文件名：`名字 1080P.mp4`，已存在就加 (1)(2)，不覆盖任何已有文件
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

class Enhancer {
  constructor({ store = null, log = () => {}, onState = () => {}, resourcesPath = '', appPath = '' } = {}) {
    this.store = store
    this.log = log
    this.onState = onState
    this.resourcesPath = resourcesPath
    this.appPath = appPath
    this.jobs = new Map()
    this.queue = []
    this.current = null
    this.counter = 0
    this.detected = null
  }

  detect({ refresh = false } = {}) {
    if (!refresh && this.detected) return this.detected
    const extraPath = String(this.store?.get?.('enhanceFfmpeg') || '')
    this.detected = detectFfmpeg({
      env: process.env,
      resourcesPath: this.resourcesPath,
      appPath: this.appPath,
      extraPath,
    })
    if (this.detected.available) {
      this.log?.(`[画质补齐] 使用 ffmpeg：${this.detected.path}`)
    } else {
      this.log?.('[画质补齐] 本机没有找到 ffmpeg，需要用户在界面里选择')
    }
    return this.detected
  }

  useFfmpeg(file) {
    const exe = String(file || '').trim()
    if (!exe) return { ok: false, error: '没有选择 ffmpeg.exe' }
    if (!fs.existsSync(exe)) return { ok: false, error: '这个路径下没有找到文件' }
    const probe = probeBinary(exe)
    if (!probe.ok) return { ok: false, error: `这个文件不是可用的 ffmpeg（${probe.error || '版本检测失败'}）` }
    this.store?.saveSettings?.({ enhanceFfmpeg: exe })
    this.detected = { available: true, path: exe, version: probe.version, error: '' }
    return { ok: true, path: exe, version: probe.version }
  }

  status({ refresh = false } = {}) {
    const detected = this.detect({ refresh })
    return {
      available: Boolean(detected.available),
      path: detected.path || '',
      version: detected.version || '',
      note: detected.available
        ? ''
        : '没有找到自带 ffmpeg（正常安装时它在程序目录的 resources\\ffmpeg 下）。可以点「选择 ffmpeg.exe」指到任意一个 ffmpeg，也可以先到 gyan.dev 下载一个解压后再指过来。',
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
      percent: job.percent,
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

  probeFile(file) {
    const detected = this.detect()
    if (!detected.available) return { ok: false, error: '没有找到 ffmpeg' }
    const result = spawnSync(detected.path, ['-hide_banner', '-i', String(file)], {
      encoding: 'utf8',
      timeout: 20000,
      windowsHide: true,
    })
    // ffmpeg -i 只读头部，正常也会以 1 退出，信息在 stderr
    const info = parseProbe(result.stderr || result.stdout || '')
    if (!info.width || !info.height) return { ok: false, error: '读不到视频分辨率，可能不是标准 MP4' }
    return { ok: true, ...info }
  }

  start({ sourcePath, target = '1080p', title = '', platform = '' } = {}) {
    const detected = this.detect()
    if (!detected.available) {
      return { ok: false, error: '本机没有找到 ffmpeg，先在「画质补齐」里选择 ffmpeg.exe' }
    }
    const file = path.resolve(String(sourcePath || ''))
    if (!file || !fs.existsSync(file)) return { ok: false, error: '文件不存在（可能已被移动或删除）' }
    if (!MEDIA_EXT.test(file)) return { ok: false, error: '只支持 mp4 / ts / flv / mkv / mov 等常见视频文件' }
    const info = targetInfo(target)
    if (!info) return { ok: false, error: '补齐目标只支持 1080P / 4K' }
    // 同一个文件 + 同一个目标已经在排队 / 处理中，不重复提交
    for (const job of this.jobs.values()) {
      if (
        job.sourcePath === file &&
        job.target === info.key &&
        (job.status === 'queued' || job.status === 'running')
      ) {
        return { ok: true, id: job.id, duplicated: true }
      }
    }

    const probed = this.probeFile(file)
    if (!probed.ok) return { ok: false, error: probed.error }

    const plan = planEnhance({ width: probed.width, height: probed.height, target: info.key })
    if (!plan.ok) return { ok: false, error: plan.error }

    const id = `enh-${Date.now()}-${++this.counter}`
    const job = {
      id,
      status: plan.skip ? 'skipped' : 'queued',
      percent: plan.skip ? 100 : 0,
      title: String(title || path.basename(file)).slice(0, 120),
      platform: String(platform || '').slice(0, 40),
      target: info.key,
      label: info.label,
      sourcePath: file,
      outputPath: '',
      sourceWidth: probed.width,
      sourceHeight: probed.height,
      width: probed.width,
      height: probed.height,
      duration: probed.duration,
      hasAudio: probed.hasAudio,
      filter: plan.filter,
      error: '',
      note: plan.skip ? plan.reason : '',
      at: Date.now(),
      finishedAt: plan.skip ? Date.now() : 0,
      cancelled: false,
      child: null,
    }
    job.width = plan.skip ? probed.width : plan.width || probed.width
    job.height = plan.skip ? probed.height : plan.height || probed.height
    if (!plan.skip) job.outputPath = outputPathFor(file, info.label)

    this.jobs.set(id, job)
    this.trim()
    this.emit(job)
    if (!plan.skip) {
      this.queue.push(job)
      this.pump()
    } else {
      this.log?.(`[画质补齐] 跳过 ${path.basename(file)}：${plan.reason}`)
    }
    return { ok: true, id, skipped: Boolean(plan.skip), note: job.note, outputPath: job.outputPath }
  }

  pump() {
    if (this.current) return
    const job = this.queue.shift()
    if (!job) return
    this.current = job
    this.run(job).catch((error) => {
      job.status = 'failed'
      job.error = String(error?.message || error).slice(0, 200)
      job.finishedAt = Date.now()
      this.emit(job)
      this.log?.(`[画质补齐] 失败：${error?.stack || error}`)
    }).finally(() => {
      this.current = null
      this.pump()
    })
  }

  run(job) {
    const detected = this.detect()
    if (!detected.available) {
      job.status = 'failed'
      job.error = '没有找到 ffmpeg'
      job.finishedAt = Date.now()
      this.emit(job)
      return Promise.resolve()
    }
    const args = buildEnhanceArgs({
      input: job.sourcePath,
      output: job.outputPath,
      filter: job.filter,
      target: job.target,
      hasAudio: job.hasAudio,
    })
    job.status = 'running'
    job.percent = 1
    job.startedAt = Date.now()
    this.emit(job)
    this.log?.(`[画质补齐] 开始：${path.basename(job.sourcePath)} → ${job.label}`)

    return new Promise((resolve) => {
      let stderr = ''
      let lastEmit = 0
      const child = spawn(detected.path, args, { windowsHide: true })
      job.child = child
      child.stderr.on('data', (chunk) => {
        const text = String(chunk)
        stderr = (stderr + text).slice(-MAX_STDERR)
        const seconds = parseProgressTime(text)
        if (seconds > 0 && job.duration > 0) {
          const percent = Math.max(1, Math.min(99, Math.round((seconds / job.duration) * 100)))
          if (percent > job.percent) job.percent = percent
        }
        const now = Date.now()
        if (now - lastEmit > 600) {
          lastEmit = now
          this.emit(job)
        }
      })
      child.on('error', (error) => {
        job.status = 'failed'
        job.error = String(error?.message || error).slice(0, 200)
        job.finishedAt = Date.now()
        this.emit(job)
        resolve()
      })
      child.on('close', (code) => {
        job.child = null
        if (job.cancelled) {
          job.status = 'cancelled'
          job.percent = 0
          job.note = '已取消，临时文件已清理'
          job.finishedAt = Date.now()
          try {
            fs.rmSync(job.outputPath, { force: true })
          } catch {
            /* 忽略 */
          }
          this.emit(job)
          resolve()
          return
        }
        const saved = job.outputPath && fs.existsSync(job.outputPath) ? fs.statSync(job.outputPath).size : 0
        if (code === 0 && saved > 0) {
          job.status = 'done'
          job.percent = 100
          job.note = ''
          job.finishedAt = Date.now()
          this.log?.(`[画质补齐] 完成：${job.outputPath}（${(saved / 1024 / 1024).toFixed(1)} MB）`)
        } else {
          job.status = 'failed'
          job.error = this.errorLine(stderr) || `ffmpeg 退出码 ${code}`
          job.finishedAt = Date.now()
          this.log?.(`[画质补齐] 失败：${job.error}`)
          try {
            if (saved && saved > 0) fs.rmSync(job.outputPath, { force: true })
          } catch {
            /* 忽略 */
          }
        }
        this.emit(job)
        resolve()
      })
    })
  }

  errorLine(stderr) {
    const lines = String(stderr || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
    const hit = [...lines].reverse().find((line) => /error|invalid|failed|no such|denied/i.test(line))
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
    try {
      job.child?.kill()
    } catch {
      /* 忽略 */
    }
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
    const finished = [...this.jobs.values()].filter(
      (job) => job.status !== 'running' && job.status !== 'queued',
    )
    if (finished.length <= limit) return
    for (const job of finished.slice(0, finished.length - limit)) this.jobs.delete(job.id)
  }

  dispose() {
    for (const job of this.jobs.values()) {
      if (job.status === 'running') {
        job.cancelled = true
        try {
          job.child?.kill()
        } catch {
          /* 忽略 */
        }
      }
    }
  }
}

module.exports = {
  TARGETS,
  MEDIA_EXT,
  normalizeTarget,
  targetInfo,
  parseProbe,
  planEnhance,
  buildEnhanceArgs,
  parseProgressTime,
  ffmpegCandidates,
  detectFfmpeg,
  outputPathFor,
  Enhancer,
}