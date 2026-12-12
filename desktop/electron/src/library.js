'use strict'

/**
 * 本地片库
 *
 * 把「下载」这条链路闭环：已经下到硬盘的视频不用再去文件夹里找播放器，
 * 在应用内就能浏览、播放、加载字幕、记住进度、删除。
 * 只扫描用户授权的目录（默认下载目录），删除操作也会校验路径，避免误删。
 */

const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { deleteFile } = require('./deleter')

const VIDEO_EXTS = new Set(['.mp4', '.mkv', '.ts', '.flv', '.webm', '.m4v', '.mov', '.avi'])
const SUBTITLE_EXTS = ['.srt', '.ass', '.vtt']
const MAX_FILES = 800
const MAX_DEPTH = 3

function isVideo(file) {
  return VIDEO_EXTS.has(path.extname(file).toLowerCase())
}

function isPathInside(target, root) {
  if (!target || !root) return false
  const rel = path.relative(path.resolve(root), path.resolve(target))
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function findSubtitle(videoPath) {
  const dir = path.dirname(videoPath)
  const base = path.basename(videoPath, path.extname(videoPath))
  for (const ext of SUBTITLE_EXTS) {
    const direct = path.join(dir, `${base}${ext}`)
    if (fs.existsSync(direct)) return { path: direct, kind: ext.slice(1) }
  }
  // 常见命名：xxx.zh-CN.srt / xxx.chs.ass
  try {
    const files = fs.readdirSync(dir)
    for (const ext of SUBTITLE_EXTS) {
      const hit = files.find(
        (name) => name.startsWith(`${base}.`) && name.toLowerCase().endsWith(ext) && name.length - base.length < 16,
      )
      if (hit) return { path: path.join(dir, hit), kind: ext.slice(1) }
    }
  } catch {
    /* 目录读不了就当没有字幕 */
  }
  return null
}

function scanDir(dir, depth, out) {
  if (out.length >= MAX_FILES) return
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) return
    if (entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      // 音乐目录里没有视频，跳过省一次遍历
      if (entry.name === '音乐' || depth >= MAX_DEPTH) continue
      scanDir(full, depth + 1, out)
      continue
    }
    if (!entry.isFile() || !isVideo(full)) continue
    let stat
    try {
      stat = fs.statSync(full)
    } catch {
      continue
    }
    if (!stat.size) continue
    const subtitle = findSubtitle(full)
    out.push({
      path: full,
      url: pathToFileURL(full).href,
      name: path.basename(full, path.extname(full)),
      fileName: entry.name,
      ext: path.extname(full).slice(1).toLowerCase(),
      size: stat.size,
      at: stat.mtimeMs,
      dir: path.dirname(full),
      subtitle: subtitle ? { path: subtitle.path, kind: subtitle.kind, url: pathToFileURL(subtitle.path).href } : null,
    })
  }
}

function listLibrary(roots = [], { limit = MAX_FILES } = {}) {
  const out = []
  const seen = new Set()
  const errors = []
  for (const root of (Array.isArray(roots) ? roots : []).slice(0, 20)) {
    if (!root || seen.has(path.resolve(root))) continue
    seen.add(path.resolve(root))
    try {
      const stat = fs.statSync(root)
      if (!stat.isDirectory()) continue
    } catch {
      errors.push(`${root} 不存在`)
      continue
    }
    scanDir(path.resolve(root), 1, out)
  }
  out.sort((left, right) => right.at - left.at)
  return { ok: true, items: out.slice(0, Math.max(1, Number(limit) || MAX_FILES)), errors }
}

function readSubtitleText(file, { maxBytes = 2 * 1024 * 1024 } = {}) {
  const stat = fs.statSync(file)
  if (!stat.isFile()) throw new Error('字幕不是文件')
  if (stat.size > maxBytes) throw new Error('字幕文件过大（超过 2MB）')
  let text = fs.readFileSync(file, 'utf8')
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  // 少数中文字幕是 GBK：UTF-8 解码出现大量替换符时换 GBK 再试一次
  if ((text.match(/\ufffd/g) || []).length > 8) {
    try {
      text = new TextDecoder('gbk').decode(fs.readFileSync(file))
    } catch {
      /* 没有 ICU 的运行时保持原样 */
    }
  }
  return text.slice(0, maxBytes)
}

function deleteMediaFile(file, roots = []) {
  const target = path.resolve(String(file || ''))
  const allowed = (Array.isArray(roots) ? roots : []).some((root) => isPathInside(target, root))
  if (!allowed) throw new Error('只允许删除片库目录里的文件')
  if (!isVideo(target)) throw new Error('只能删除视频文件')
  const subtitle = findSubtitle(target)
  const result = deleteFile(target)
  if (!result.ok) return { ok: false, error: result.error || '文件没有删掉' }
  // 顺手清掉同名字幕（删不掉不算失败，视频已经没了）
  let subtitleRemoved = false
  if (subtitle) {
    const sub = deleteFile(subtitle.path)
    subtitleRemoved = sub.ok && !sub.missing
  }
  return { ok: true, missing: Boolean(result.missing), subtitleRemoved }
}

module.exports = {
  VIDEO_EXTS,
  isVideo,
  findSubtitle,
  listLibrary,
  readSubtitleText,
  deleteMediaFile,
  isPathInside,
}
