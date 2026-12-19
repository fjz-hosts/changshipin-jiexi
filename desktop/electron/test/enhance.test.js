'use strict'

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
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
  cliPickStartDir,
  cliCandidates,
  outputPathFor,
  Enhancer,
} = require('../src/enhance')

// query-task 完成态的真实返回片段（去掉了几百行无关字段）
const DONE_PAYLOAD = {
  success: true,
  task_id: 'amk-tool-probe-video-metadata-1',
  status: 'completed',
  video_stream_meta: { width: 720, height: 1280, duration: 62.5, fps: 30, codec: 'h264' },
  audio_stream_meta: { codec: 'aac', channels: 2 },
  format_meta: { size: 10485760, duration: 62.5 },
}

test('补齐目标：只认 1080P / 4K', () => {
  assert.equal(normalizeTarget('1080p'), '1080p')
  assert.equal(normalizeTarget('1080'), '1080p')
  assert.equal(normalizeTarget('4K'), '4k')
  assert.equal(normalizeTarget('2160p'), '4k')
  assert.equal(normalizeTarget('720p'), '')
  assert.equal(targetInfo('4k').shortSide, 2160)
  assert.equal(targetInfo('1080p').label, '1080P')
  // 4K 走专业版，1080P 走标准版 + ugc 场景
  assert.equal(targetInfo('4k').toolVersion, 'professional')
  assert.equal(targetInfo('1080p').scene, 'ugc')
})

test('云端返回解析：剥掉日志取 JSON 对象', () => {
  const text = '[info] task submitted\n{"success":true,"task_id":"amk-1"}\n[done]\n'
  assert.equal(parseCliJson(text).task_id, 'amk-1')
  assert.equal(parseCliJson('no json here'), null)
  assert.equal(parseCliJson(''), null)
})

test('探针解析：时长 / 分辨率 / 音轨', () => {
  const info = parseProbe(DONE_PAYLOAD)
  assert.equal(info.width, 720)
  assert.equal(info.height, 1280)
  assert.equal(Math.round(info.duration), 63)
  assert.equal(info.hasAudio, true)
  assert.equal(parseProbe({ video_stream_meta: { width: 720, height: 1280 } }).hasAudio, false)
})

test('竖屏 720P 补到 1080P：按短边（宽）算，长边等比', () => {
  const plan = planEnhance({ width: 720, height: 1280, target: '1080p' })
  assert.equal(plan.ok, true)
  assert.equal(plan.skip, false)
  assert.equal(plan.width, 1080)
  assert.equal(plan.height, 1920)
})

test('横屏 720P 补到 4K：短边（高）2160，宽 3840', () => {
  const plan = planEnhance({ width: 1280, height: 720, target: '4k' })
  assert.equal(plan.skip, false)
  assert.equal(plan.width, 3840)
  assert.equal(plan.height, 2160)
  assert.equal(plan.upscale, 3)
})

test('源片已经是 1080P 就直接跳过，不重复处理', () => {
  const plan = planEnhance({ width: 1080, height: 1920, target: '1080p' })
  assert.equal(plan.skip, true)
  assert.match(plan.reason, /不需要/)
  // 1080P 源补 4K 仍然要处理
  assert.equal(planEnhance({ width: 1080, height: 1920, target: '4k' }).skip, false)
})

test('分辨率读不到时明确报错，不乱提交云端任务', () => {
  const plan = planEnhance({ width: 0, height: 0, target: '1080p' })
  assert.equal(plan.ok, false)
  assert.match(plan.error, /分辨率/)
})

test('云端硬限制：超 10 分钟、长边越界、文件过大都拦下', () => {
  const long = planEnhance({ width: 720, height: 1280, duration: 601, target: '1080p' })
  assert.equal(long.ok, false)
  assert.match(long.error, /10 分钟/)

  const wide = planEnhance({ width: 3840, height: 2160, duration: 30, target: '4k' })
  assert.equal(wide.ok, false)
  assert.match(wide.error, /长边/)

  const huge = planEnhance({ width: 720, height: 1280, duration: 30, size: 11 * 1024 ** 3, target: '1080p' })
  assert.equal(huge.ok, false)
  assert.match(huge.error, /10GB/)
})

test('提交参数：1080P 用 1080p/standard/ugc，4K 用 4k/professional/hd', () => {
  const small = buildEnhanceArgs({ input: 'C:\\demo\\a.mp4', target: '1080p', token: 'csp-1' })
  assert.equal(small[0], 'video')
  assert.equal(small[1], 'enhance-video')
  assert.equal(small[small.indexOf('--video-url') + 1], 'C:\\demo\\a.mp4')
  assert.equal(small[small.indexOf('--resolution') + 1], '1080p')
  assert.equal(small[small.indexOf('--tool-version') + 1], 'standard')
  assert.equal(small[small.indexOf('--scene') + 1], 'ugc')
  assert.equal(small[small.indexOf('--client-token') + 1], 'csp-1')
  // 帧率不传，保持源帧率
  assert.ok(!small.includes('--fps'))
  assert.ok(!small.includes('--bit-depth'))

  const big = buildEnhanceArgs({ input: 'C:\\demo\\a.mp4', target: '4k' })
  assert.equal(big[big.indexOf('--resolution') + 1], '4k')
  assert.equal(big[big.indexOf('--tool-version') + 1], 'professional')
  assert.equal(big[big.indexOf('--enhance-style') + 1], 'hd')
  assert.equal(big[big.indexOf('--bitrate-level') + 1], 'high')
  assert.ok(!big.includes('--scene'), '专业版不接受 --scene')
  assert.ok(!big.includes('--client-token'))
})

test('任务状态归一：completed / failed / 排队 / 处理中', () => {
  assert.equal(taskStatus({ status: 'completed' }), 'completed')
  assert.equal(taskStatus({ status: 'SUCCESS' }), 'completed')
  assert.equal(taskStatus({ status: 'failed' }), 'failed')
  assert.equal(taskStatus({ status: 'queued' }), 'queued')
  assert.equal(taskStatus({ status: 'running' }), 'running')
  assert.equal(taskStatus({}), 'running')
  assert.equal(taskVideoUrl({ video_url: 'https://cdn/x.mp4' }), 'https://cdn/x.mp4')
  assert.equal(taskVideoUrl({}), '')
  assert.equal(taskError({ error: { message: 'rate limit' } }), 'rate limit')
  assert.match(taskError({ error_message: 'quota exceeded' }), /quota/)
})

test('mediakit-cli 查找顺序：环境变量 → 用户指定 → 安装目录 → PATH → 沙箱目录', () => {
  const list = cliCandidates({
    env: { CHANGSPIN_MEDIAKIT: 'C:\\custom\\mediakit-cli.exe', PATH: 'C:\\bin', LOCALAPPDATA: '' },
    appPath: 'C:\\app',
    extraPath: 'D:\\picked\\mediakit-cli.exe',
  })
  assert.equal(list[0], 'C:\\custom\\mediakit-cli.exe')
  assert.equal(list[1], 'D:\\picked\\mediakit-cli.exe')
  assert.equal(list[2], path.join('C:\\app', 'mediakit', 'mediakit-cli.exe'))
  assert.ok(list.includes(path.join('C:\\bin', 'mediakit-cli.exe')))
  assert.equal(list[list.length - 1], 'mediakit-cli')
  assert.equal(new Set(list.map((item) => item.toLowerCase())).size, list.length, '不应重复')
})

test('mediakit-cli 查找：豆包工作环境的沙箱目录也会枚举', () => {
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-cli-'))
  const envDir = path.join(local, 'Doubao', 'User Data', 'Default', 'sandbox_envs_dir', 'envs', 'uuid-1')
  fs.mkdirSync(path.join(envDir, 'override_dlcs'), { recursive: true })
  const inEnv = path.join(envDir, 'override_dlcs', 'mediakit-cli.exe')
  fs.writeFileSync(inEnv, 'demo')
  // 新版豆包工作还会在 .prepared_packages 里预留一份；多配置目录（Profile 1）也要能找到
  const preparedDir = path.join(
    local,
    'Doubao',
    'User Data',
    'Profile 1',
    'sandbox_envs_dir',
    '.prepared_packages',
    '2',
    'dlcs',
    'hash-1',
  )
  fs.mkdirSync(preparedDir, { recursive: true })
  const inPrepared = path.join(preparedDir, 'mediakit-cli.exe')
  fs.writeFileSync(inPrepared, 'demo')
  const env = { LOCALAPPDATA: local, PATH: '' }
  const discovered = discoverDoubaoClis(env)
  assert.ok(discovered.includes(inEnv), discovered.join(' | '))
  assert.ok(discovered.includes(inPrepared), discovered.join(' | '))
  const list = cliCandidates({ env, appPath: '' })
  assert.ok(list.includes(inEnv) && list.includes(inPrepared), list.join(' | '))
  assert.equal(cliPickStartDir({ env }), path.dirname(discovered[0]))
  assert.match(searchHintPath(env), /sandbox_envs_dir/)
  fs.rmSync(local, { recursive: true, force: true })
})

test('useCli：指定了不能运行的程序时，返回具体失败原因，不偷偷换别的程序', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-badcli-'))
  const fake = path.join(dir, 'not-cli.exe')
  fs.writeFileSync(fake, 'not a real exe')
  const enhancer = new Enhancer({ store: { get: () => '', saveSettings: () => {} } })
  const used = enhancer.useCli(fake)
  assert.equal(used.ok, false)
  assert.match(used.error, /不是 mediakit-cli|运行不起来/)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('未探测到 CLI 时状态不长期缓存，下一次 status 会重新探测', () => {
  const local = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-cache-'))
  const savedLocal = process.env.LOCALAPPDATA
  const savedPath = process.env.PATH
  process.env.LOCALAPPDATA = local
  process.env.PATH = ''
  try {
    const enhancer = new Enhancer({ store: { get: () => '' } })
    const first = enhancer.status()
    assert.equal(first.available, false)
    assert.equal(typeof first.hintPath, 'string')
    assert.equal(first.hasDoubao, false)
    // 模拟用户后来把 mediakit-cli 放进沙箱目录：不应被上一次「不可用」卡死
    const envDir = path.join(local, 'Doubao', 'User Data', 'Default', 'sandbox_envs_dir', 'envs', 'uuid-1')
    fs.mkdirSync(path.join(envDir, 'override_dlcs'), { recursive: true })
    const exe = path.join(envDir, 'override_dlcs', 'mediakit-cli.exe')
    fs.writeFileSync(exe, 'demo')
    enhancer.detectedAt = 0
    const second = enhancer.status()
    assert.equal(second.hasDoubao, true)
    assert.ok(enhancer.list !== undefined)
    assert.ok(second.available === false) // 假 exe 跑不起来，但说明真的重新探测了
    assert.ok(second.reason === 'version_failed' || second.reason === 'not_cli', second.reason)
  } finally {
    if (savedLocal === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = savedLocal
    if (savedPath === undefined) delete process.env.PATH
    else process.env.PATH = savedPath
    fs.rmSync(local, { recursive: true, force: true })
  }
})

test('输出文件名：同目录加「 1080P」，重名自动加序号，不覆盖', () => {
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