#!/usr/bin/env node
/**
 * 把静态编译的 ffmpeg.exe 取到 desktop/electron/vendor/ffmpeg/ffmpeg.exe，
 * 由 electron-builder 的 extraResources 打进安装包（安装后位于 resources/ffmpeg/ffmpeg.exe）。
 *
 * 用法：
 *   node scripts/fetch-ffmpeg.mjs            # 已有可用文件就跳过
 *   node scripts/fetch-ffmpeg.mjs --force    # 强制重新下载
 *   node scripts/fetch-ffmpeg.mjs --check    # 只体检，不下载（缺失或损坏退出码 1）
 *
 * 说明：
 * - ffmpeg.exe 约 80MB，超过 GitHub 单文件 100MB 限制也太大，所以不入库；
 *   本地由 `npm run dist` 的 predist 自动调用，CI 由 release.yml 里单独一步调用。
 * - 单个 .gz 直链（eugeneware/ffmpeg-static 的 win32-x64 构建，GPL，含 libx264），
 *   比整包 zip 小一半，而且不用解压整个目录树。
 */
import { createWriteStream } from 'node:fs'
import { mkdir, rm, stat, readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { createGunzip } from 'node:zlib'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = path.join(ROOT, 'desktop', 'electron', 'vendor', 'ffmpeg')
const OUT_FILE = path.join(OUT_DIR, 'ffmpeg.exe')
const META_FILE = path.join(OUT_DIR, 'SOURCE.txt')

const RELEASE = 'b6.0'
const NAME = 'ffmpeg-win32-x64.gz'
const GH_URL = `https://github.com/eugeneware/ffmpeg-static/releases/download/${RELEASE}/${NAME}`

// 镜像优先（项目更新源已经在用 gh.monlor.com，实测这里最快），直连垫底
const SOURCES = [
  `https://gh.monlor.com/${GH_URL}`,
  GH_URL,
  `https://gh-proxy.com/${GH_URL}`,
  `https://ghfast.top/${GH_URL}`,
]

const args = new Set(process.argv.slice(2))
const force = args.has('--force')
const checkOnly = args.has('--check')

function log(message) {
  process.stdout.write(`${message}\n`)
}

function verify(file) {
  const result = spawnSync(file, ['-version'], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
  const text = `${result.stdout || ''}${result.stderr || ''}`
  if (result.status !== 0 || !/ffmpeg version/i.test(text)) return { ok: false, text }
  const first = text.split(/\r?\n/)[0].trim()
  const encoders = spawnSync(file, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true, timeout: 20000 })
  const enc = `${encoders.stdout || ''}`
  return { ok: true, first, libx264: /libx264/.test(enc), aac: /\baac\b/.test(enc) }
}

async function download(url, dest) {
  const response = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'changshipin-builder' } })
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
  const total = Number(response.headers.get('content-length') || 0)
  log(`  下载 ${url}${total ? ` · ${(total / 1048576).toFixed(1)}MB` : ''}`)
  const tmpGz = `${dest}.gz`
  await pipeline(Readable.fromWeb(response.body), createWriteStream(tmpGz))
  await pipeline(
    (await import('node:fs')).createReadStream(tmpGz),
    createGunzip(),
    createWriteStream(dest),
  )
  await rm(tmpGz, { force: true })
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true })

  if (!force) {
    try {
      const info = await stat(OUT_FILE)
      const result = verify(OUT_FILE)
      if (result.ok && result.libx264) {
        log(`ffmpeg 已就绪：${OUT_FILE} · ${(info.size / 1048576).toFixed(1)}MB`)
        log(`  ${result.first}`)
        return
      }
      log('现有 ffmpeg.exe 不可用或缺 libx264，重新获取')
    } catch {
      if (checkOnly) {
        log('缺少 desktop/electron/vendor/ffmpeg/ffmpeg.exe，先运行 node scripts/fetch-ffmpeg.mjs')
        process.exit(1)
      }
      log('本地还没有 ffmpeg.exe，开始获取')
    }
  }
  if (checkOnly) {
    log('ffmpeg.exe 状态正常')
    return
  }

  let lastError = null
  for (const url of SOURCES) {
    try {
      await rm(OUT_FILE, { force: true })
      await download(url, OUT_FILE)
      const result = verify(OUT_FILE)
      if (!result.ok) throw new Error('下载到的文件不能运行')
      if (!result.libx264) throw new Error('构建里没有 libx264，无法做高质量重编码')
      const info = await stat(OUT_FILE)
      const source = await readFile(META_FILE, 'utf8').catch(() => '')
      await writeFile(
        META_FILE,
        [
          '打包进安装包的 ffmpeg（由 scripts/fetch-ffmpeg.mjs 自动获取，不要手工改）',
          `来源：${url}`,
          `版本：${result.first}`,
          `大小：${info.size} 字节`,
          `libx264：${result.libx264 ? '有' : '无'} · aac：${result.aac ? '有' : '无'}`,
          `获取时间：${new Date().toISOString()}`,
          source.includes('许可证') ? '' : '许可证：GPL（ffmpeg + libx264），随应用一起分发，未修改二进制。',
        ]
          .filter(Boolean)
          .join('\n'),
        'utf8',
      )
      log(`完成：${OUT_FILE} · ${(info.size / 1048576).toFixed(1)}MB`)
      log(`  ${result.first}`)
      return
    } catch (error) {
      lastError = error
      log(`  失败：${error.message}`)
    }
  }
  log(`所有源都失败：${lastError?.message || '未知错误'}`)
  log('可以手动下载 ffmpeg.exe 放到 desktop/electron/vendor/ffmpeg/ffmpeg.exe（需要含 libx264 的 GPL 构建）')
  process.exit(1)
}

main().catch((error) => {
  log(`获取 ffmpeg 失败：${error?.message || error}`)
  process.exit(1)
})