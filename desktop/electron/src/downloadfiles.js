'use strict'

/**
 * 下载记录删除时用的文件操作。
 *
 * 渲染进程只传下载记录 id，路径由主进程从 config.json 里读，
 * 并且只允许删「下载目录」里面的文件（防止被诱导去删别的路径）。
 */

const fs = require('node:fs')
const path = require('node:path')
const { deleteFile } = require('./deleter')

function isPathInside(target, root) {
  if (!root) return false
  const rel = path.relative(root, target)
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

// 同步等待：删除后目录/文件可能处于「延迟删除」状态，给系统一点时间真正落盘
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    /* 主线程不支持时跳过等待 */
  }
}

// 删完文件后，从文件所在的文件夹往上清掉空目录（短剧的「剧名」文件夹、音乐的平台文件夹）；
// 下载根目录本身不动。Windows 上杀软/索引偶尔会短暂占用目录，失败重试几次再放弃。
function pruneEmptyDirs(startDir, root) {
  const wait = sleepSync
  let current = path.resolve(startDir)
  while (isPathInside(current, root)) {
    let removed = false
    for (let attempt = 0; attempt < 8 && !removed; attempt += 1) {
      try {
        fs.rmdirSync(current)
        removed = true
      } catch (error) {
        // ENOENT 说明目录已经不在了，继续往上清
        if (error?.code === 'ENOENT') {
          removed = true
          break
        }
        // ENOTEMPTY 也可能是刚删完文件还没真正落盘（Windows 延迟删除 / 杀软扫描），重试几次再判断
        if (error?.code !== 'ENOTEMPTY' && error?.code !== 'EEXIST' && error?.code !== 'EBUSY' && error?.code !== 'EPERM' && error?.code !== 'EACCES') {
          return
        }
        if (attempt > 2) wait(200)
        else wait(60)
      }
    }
    if (!removed) return
    current = path.dirname(current)
  }
}

function removeFileInRoot(rawPath, rootDir) {
  const file = String(rawPath || '').trim()
  if (!file) return { removed: false, missing: true }
  const root = path.resolve(String(rootDir || ''))
  const target = path.resolve(file)
  if (!root || !isPathInside(target, root)) {
    return { removed: false, error: '文件不在下载目录里，已跳过删除' }
  }
  try {
    if (!fs.existsSync(target)) return { removed: false, missing: true }
    if (fs.lstatSync(target).isDirectory()) return { removed: false, error: '目标不是文件' }
    // 删除一定要回读确认：某些环境里 rmSync 会「报成功但文件还在」，deleter 会换成系统命令再试
    const result = deleteFile(target)
    if (!result.ok) return { removed: false, error: result.error || '文件没有删掉' }
    pruneEmptyDirs(path.dirname(target), root)
    return { removed: !result.missing, missing: Boolean(result.missing), method: result.method }
  } catch (error) {
    return { removed: false, error: String(error?.message || error).slice(0, 160) }
  }
}

// 画质补齐写出来的成片：路径是我们自己定的（视频原片同目录），可能在下载目录之外
// （用户把原片存在别处时）。这类文件只允许删媒体文件本身，不碰目录、不往上清空目录。
function removeOwnedMediaFile(rawPath) {
  const file = String(rawPath || '').trim()
  if (!file) return { removed: false, missing: true }
  const target = path.resolve(file)
  if (!/\.(?:mp4|m4v|ts|flv|mkv|mov|webm)$/i.test(target)) {
    return { removed: false, error: '不是媒体文件，已跳过删除' }
  }
  try {
    if (!fs.existsSync(target)) return { removed: false, missing: true }
    if (fs.lstatSync(target).isDirectory()) return { removed: false, error: '目标不是文件' }
    const result = deleteFile(target)
    if (!result.ok) return { removed: false, error: result.error || '文件没有删掉' }
    return { removed: !result.missing, missing: Boolean(result.missing), method: result.method }
  } catch (error) {
    return { removed: false, error: String(error?.message || error).slice(0, 160) }
  }
}

module.exports = { isPathInside, pruneEmptyDirs, removeFileInRoot, removeOwnedMediaFile }
