#!/usr/bin/env node
/**
 * 零依赖 lint：不装 ESLint 也能在 CI / 离线环境跑。
 *
 * 做三件事：
 *   1. 所有源码过一遍 `node --check`（语法必须过）
 *   2. 渲染层禁止 console.log / debugger 这类调试残留
 *   3. 统一基本风格：不允许 CRLF、行尾空格、超长行
 *
 * 需要更细的规则时再接入 ESLint（eslint.config.mjs 已备好）。
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'release', '.tmp', 'vendor'])
const MAX_LINE = 400

const problems = []

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.github') continue
    if (SKIP_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full)
  }
  return out
}

const files = walk(path.join(ROOT, 'src'))
for (const file of files) {
  const rel = path.relative(ROOT, file)
  const text = fs.readFileSync(file, 'utf8')

  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
  } catch (error) {
    problems.push(`${rel}: 语法错误\n${String(error.stderr || error.message).slice(0, 400)}`)
    continue
  }

  if (text.includes('\r\n')) problems.push(`${rel}: 含 CRLF 换行，请统一成 LF`)
  const lines = text.split('\n')
  lines.forEach((line, index) => {
    if (/[ \t]+$/.test(line)) problems.push(`${rel}:${index + 1}: 行尾有多余空白`)
    if (line.length > MAX_LINE) problems.push(`${rel}:${index + 1}: 单行超过 ${MAX_LINE} 字符（${line.length}）`)
  })

  if (rel.startsWith('src/renderer/')) {
    lines.forEach((line, index) => {
      if (/\bconsole\.log\s*\(/.test(line)) problems.push(`${rel}:${index + 1}: 渲染层不要留 console.log`)
      if (/\bdebugger\b/.test(line)) problems.push(`${rel}:${index + 1}: 不要提交 debugger`)
    })
  }
}

if (problems.length) {
  console.error(`lint 失败，共 ${problems.length} 处：`)
  for (const item of problems.slice(0, 80)) console.error(`  - ${item}`)
  process.exit(1)
}

console.log(`lint 通过：${files.length} 个文件（node --check + 风格检查）`)
