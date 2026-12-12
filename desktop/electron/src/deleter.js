'use strict'

/**
 * 可靠删除：删完一定回读确认，删不掉就老实报错。
 *
 * 背景：某些环境（安全软件、企业管控、被降权的 Electron 进程）里
 * `fs.rmSync` 会「返回成功但文件还在」。这里按从轻到重的顺序多试几种办法，
 * 每一步都回读确认，最后把真实结果告诉界面，避免「提示删掉了、文件却还在」。
 */

const fs = require('node:fs')
const { spawnSync } = require('node:child_process')

function wait(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    /* 不支持就跳过等待 */
  }
}

function exists(target) {
  try {
    return fs.existsSync(target)
  } catch {
    return false
  }
}

// 第一步：Node 自己的删除，带重试（刚下载完的文件常被杀软/索引短暂占用）
function viaNode(target) {
  let lastError = ''
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      fs.rmSync(target, { force: true, recursive: false, maxRetries: 2, retryDelay: 80 })
    } catch (error) {
      lastError = error?.code || String(error?.message || error)
    }
    if (!exists(target)) return { ok: true, method: attempt ? `node+retry${attempt}` : 'node' }
    wait(attempt < 2 ? 120 : 260)
  }
  return { ok: false, error: lastError }
}

// 第二步：让系统命令去删（独立进程，权限模型和当前进程不完全一样）
function viaCommand(target) {
  const quoted = `"${target}"`
  const escaped = target.replace(/'/g, "''")
  const attempts = [
    { name: 'cmd-del', exe: 'cmd.exe', args: ['/d', '/c', `del /f /q /a ${quoted}`] },
    {
      name: 'powershell-delete',
      exe: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', `[System.IO.File]::Delete('${escaped}')`],
    },
  ]
  for (const item of attempts) {
    try {
      spawnSync(item.exe, item.args, { windowsHide: true, timeout: 8000, stdio: 'ignore' })
    } catch {
      /* 命令本身跑不起来就换下一种 */
    }
    if (!exists(target)) return { ok: true, method: item.name }
  }
  return { ok: false }
}

/**
 * @param {string} target 要删的文件（调用方需先做目录白名单校验）
 * @returns {{ ok: boolean, missing?: boolean, method?: string, error?: string }}
 */
function deleteFile(target) {
  const file = String(target || '').trim()
  if (!file) return { ok: false, missing: true }
  if (!exists(file)) return { ok: true, missing: true, method: 'missing' }

  const byNode = viaNode(file)
  if (byNode.ok) return { ok: true, missing: false, method: byNode.method }

  const byCommand = viaCommand(file)
  if (byCommand.ok) return { ok: true, missing: false, method: byCommand.method }

  return {
    ok: false,
    error: byNode.error
      ? `文件没有删掉（${byNode.error}），可能被其他程序占用或当前账号没有删除权限`
      : '文件没有删掉，可能被其他程序占用或当前账号没有删除权限',
  }
}

module.exports = { deleteFile, fileExists: exists }
