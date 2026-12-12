#!/usr/bin/env node
// 服务端零依赖检查：所有源文件过一遍 node --check。
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const files = []

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full)
    else if (entry.isFile() && entry.name.endsWith('.js')) files.push(full)
  }
}

walk(path.join(ROOT, 'src'))

let failed = 0
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
  } catch (error) {
    failed += 1
    console.error(`✗ ${path.relative(ROOT, file)}`)
    console.error(String(error.stderr || error.message).slice(0, 400))
  }
}

if (failed) {
  console.error(`服务端检查失败：${failed}/${files.length} 个文件有语法错误`)
  process.exit(1)
}
console.log(`服务端检查通过：${files.length} 个文件`)
