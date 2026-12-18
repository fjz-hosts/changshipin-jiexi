'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  normalizeTarget,
  targetInfo,
  parseProbe,
  planEnhance,
  buildEnhanceArgs,
  parseProgressTime,
  ffmpegCandidates,
  outputPathFor,
} = require('../src/enhance')

// ffmpeg -i 的真实输出片段（只读头部，正常也以 1 退出）
const PROBE_TEXT = [
  'ffmpeg version 7.1-full_build-www.gyan.dev',
  '  Duration: 00:01:02.50, start: 0.000000, bitrate: 1200 kb/s',
  '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p, 720x1280 [SAR 1:1 DAR 9:16], 1000 kb/s, 30 fps',
  '  Stream #0:1[0x2](und): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 128 kb/s',
].join('\n')

test('补齐目标：只认 1080P / 4K', () => {
  assert.equal(normalizeTarget('1080p'), '1080p')
  assert.equal(normalizeTarget('1080'), '1080p')
  assert.equal(normalizeTarget('4K'), '4k')
  assert.equal(normalizeTarget('2160p'), '4k')
  assert.equal(normalizeTarget('720p'), '')
  assert.equal(targetInfo('4k').shortSide, 2160)
  assert.equal(targetInfo('1080p').label, '1080P')
})

test('探针解析：时长 / 分辨率 / 音轨', () => {
  const info = parseProbe(PROBE_TEXT)
  assert.equal(info.width, 720)
  assert.equal(info.height, 1280)
  assert.equal(Math.round(info.duration), 63)
  assert.equal(info.hasAudio, true)
})

test('竖屏 720P 补到 1080P：按短边（宽）放大，长边等比', () => {
  const plan = planEnhance({ width: 720, height: 1280, target: '1080p' })
  assert.equal(plan.ok, true)
  assert.equal(plan.skip, false)
  assert.equal(plan.width, 1080)
  assert.equal(plan.height, 1920)
  assert.match(plan.filter, /^scale=1080:-2:flags=lanczos,unsharp=/)
})

test('横屏 720P 补到 4K：按短边（高）放大到 2160，宽 3840', () => {
  const plan = planEnhance({ width: 1280, height: 720, target: '4k' })
  assert.equal(plan.skip, false)
  assert.equal(plan.width, 3840)
  assert.equal(plan.height, 2160)
  assert.match(plan.filter, /^scale=-2:2160:flags=lanczos,unsharp=/)
  assert.equal(plan.upscale, 3)
})

test('源片已经是 1080P 就直接跳过，不重复编码', () => {
  const plan = planEnhance({ width: 1080, height: 1920, target: '1080p' })
  assert.equal(plan.skip, true)
  assert.equal(plan.filter, '')
  assert.match(plan.reason, /不需要再补齐/)
  // 1080P 源补 4K 仍然要处理
  assert.equal(planEnhance({ width: 1080, height: 1920, target: '4k' }).skip, false)
})

test('分辨率读不到时明确报错，不乱跑 ffmpeg', () => {
  const plan = planEnhance({ width: 0, height: 0, target: '1080p' })
  assert.equal(plan.ok, false)
  assert.match(plan.error, /分辨率/)
})

test('ffmpeg 参数：lanczos 缩放 + libx264 + AAC 音轨', () => {
  const args = buildEnhanceArgs({
    input: 'C:\\demo\\a.mp4',
    output: 'C:\\demo\\a 1080P.mp4',
    filter: 'scale=-2:1080:flags=lanczos,unsharp=5:5:0.7:5:5:0',
    target: '1080p',
    hasAudio: true,
  })
  assert.equal(args[args.indexOf('-vf') + 1], 'scale=-2:1080:flags=lanczos,unsharp=5:5:0.7:5:5:0')
  assert.equal(args[args.indexOf('-c:v') + 1], 'libx264')
  assert.equal(args[args.indexOf('-crf') + 1], '18')
  assert.equal(args[args.indexOf('-c:a') + 1], 'aac')
  assert.equal(args[args.length - 1], 'C:\\demo\\a 1080P.mp4')

  const silent = buildEnhanceArgs({ input: 'a.mp4', output: 'b.mp4', filter: 'scale=-2:2160', target: '4k', hasAudio: false })
  assert.ok(silent.includes('-an'))
  assert.ok(!silent.includes('-c:a'))
  assert.equal(silent[silent.indexOf('-crf') + 1], '20')
})

test('进度解析：取最后一行 time', () => {
  const chunk = 'frame= 10 time=00:00:01.50 bitrate=1kb\nframe= 20 time=00:00:12.34 bitrate=1kb\n'
  assert.equal(Math.round(parseProgressTime(chunk) * 100) / 100, 12.34)
  assert.equal(parseProgressTime('frame= 1 fps=0.0'), 0)
})

test('ffmpeg 查找顺序：环境变量 → 用户选择 → 安装包内 → PATH', () => {
  const list = ffmpegCandidates({
    env: { CHANGSPIN_FFMPEG: 'C:\\custom\\ffmpeg.exe', PATH: 'C:\\bin', USERPROFILE: 'C:\\Users\\a' },
    resourcesPath: 'C:\\app\\resources',
    appPath: 'C:\\app',
    extraPath: 'D:\\picked\\ffmpeg.exe',
  })
  assert.equal(list[0], 'C:\\custom\\ffmpeg.exe')
  assert.equal(list[1], 'D:\\picked\\ffmpeg.exe')
  assert.equal(list[2], path.join('C:\\app\\resources', 'ffmpeg', 'ffmpeg.exe'))
  assert.ok(list.includes(path.join('C:\\bin', 'ffmpeg.exe')))
  assert.equal(new Set(list.map((item) => item.toLowerCase())).size, list.length, '不应重复')
})

test('输出文件名：同目录加 -1080P，重名自动加序号，不覆盖', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-enh-'))
  const source = path.join(dir, '抖音 测试视频.mp4')
  fs.writeFileSync(source, 'demo')
  const first = outputPathFor(source, '1080P')
  assert.equal(path.basename(first), '抖音 测试视频 1080P.mp4')
  fs.writeFileSync(first, 'x')
  const second = outputPathFor(source, '1080P')
  assert.equal(path.basename(second), '抖音 测试视频 1080P (1).mp4')
  // 已经带目标的文件不会再叠一层后缀
  assert.equal(path.basename(outputPathFor(first, '1080P')), '抖音 测试视频 1080P (1).mp4')
  fs.rmSync(dir, { recursive: true, force: true })
})