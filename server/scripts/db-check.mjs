#!/usr/bin/env node
/**
 * 真实数据库联调：建表 + 读写 + 接口端到端。
 *
 * 直接读 server/.env 里的 DATABASE_URL 连真实 Postgres（Supabase），
 * 起一个临时端口（默认 8124）的服务进程，用临时测试账号跑一遍：
 *   健康检查 / 建表迁移 / 同步读写 / token 吊销 / 限流落库 / 防枚举 / 反馈上下文 / 后台 CSP
 * 跑完删掉测试账号、同步数据、限流计数、登录日志，不留垃圾。
 *
 * 用法：cd server && node scripts/db-check.mjs
 */

import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import { config } from '../src/config.js'
import { closePool, initSchema, many, one, query } from '../src/db.js'
import { signToken } from '../src/auth.js'

const PORT = Number(process.env.CHECK_PORT) || 8124
const BASE = `http://127.0.0.1:${PORT}`
const FAKE_IP = '203.0.113.77' // 文档保留地址，限流桶与真人隔离
const stamp = Date.now()
const email = `selftest.${stamp}@example.com`
const username = `selftest${stamp}`.slice(0, 20)
const PASSWORD = 'SelfTest123456'

const results = []
let userId = null
let server = null

function record(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`)
}

async function call(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'X-Forwarded-For': FAKE_IP,
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let json = null
  try {
    json = await res.json()
  } catch {
    json = null
  }
  return { status: res.status, json, headers: res.headers }
}

async function waitForServer(timeoutMs = 40_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`)
      if (res.status === 200) return await res.json()
    } catch {
      /* 还没起来 */
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('服务进程 40 秒内没有起来')
}

function startServer() {
  const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: serverRoot,
    env: { ...process.env, PORT: String(PORT), AUTO_MIGRATE: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', (chunk) => process.stdout.write(String(chunk)))
  child.stderr.on('data', (chunk) => process.stderr.write(String(chunk)))
  return child
}

async function cleanup() {
  try {
    if (userId) {
      await query('DELETE FROM user_state WHERE user_id = $1', [userId])
      await query('DELETE FROM feedback WHERE user_id = $1', [userId])
      await query('DELETE FROM user_login_logs WHERE user_id = $1 OR account = $2', [userId, email])
      await query('DELETE FROM email_codes WHERE email = $1', [email])
      await query('DELETE FROM devices WHERE user_id = $1', [userId])
      await query('DELETE FROM usage_events WHERE user_id = $1', [userId])
      await query('DELETE FROM users WHERE id = $1', [userId])
    }
    await query("DELETE FROM rate_limits WHERE key LIKE $1", [`%${FAKE_IP}%`])
    await query('DELETE FROM rate_limits WHERE key LIKE $1', [`%${username}%`])
  } catch (error) {
    console.error('[cleanup] 清理失败：', error?.message || error)
  }
}

try {
  if (!config.databaseUrl) throw new Error('没有读到 DATABASE_URL，请在 server/.env 里配置')

  console.log('[1/7] 连接数据库并建表…')
  await initSchema()
  const tables = await many(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('user_state','rate_limits','users','feedback')",
  )
  record('建表：user_state / rate_limits 存在', tables.length === 4, tables.map((row) => row.table_name).join(', '))

  const columns = await many(
    `SELECT table_name, column_name FROM information_schema.columns
     WHERE table_schema = 'public'
       AND ((table_name = 'users' AND column_name = 'token_version')
         OR (table_name = 'feedback' AND column_name = 'context'))`,
  )
  record('迁移列：users.token_version / feedback.context', columns.length === 2, columns.map((row) => `${row.table_name}.${row.column_name}`).join(', '))

  console.log('[2/7] 建临时测试账号…')
  const hash = await bcrypt.hash(PASSWORD, 10)
  const inserted = await one(
    `INSERT INTO users (email, username, password_hash, register_version, register_os)
     VALUES ($1, $2, $3, 'db-check', 'node') RETURNING *`,
    [email, username, hash],
  )
  userId = inserted.id
  record('插入测试用户', Boolean(userId), `${email} · token_version=${inserted.token_version}`)

  console.log('[3/7] 启动服务进程…')
  server = startServer()
  const health = await waitForServer()
  record('健康检查 /api/health', health?.ok === true, `version=${health?.version}`)

  const token = signToken(inserted)
  console.log('[4/7] 同步接口读写…')
  const noToken = await call('/api/sync')
  record('未登录拒绝同步', noToken.status === 401, `status=${noToken.status}`)

  const empty = await call('/api/sync', { token })
  record('首次拉取为空', empty.status === 200 && empty.json?.data === null)

  const put = await call('/api/sync', { method: 'PUT', token, body: { data: { history: [{ id: 'a', at: 1 }], player: { rate: 1.5 } } } })
  record('写入同步包', put.status === 200 && put.json?.bytes > 0, `bytes=${put.json?.bytes}`)

  const got = await call('/api/sync', { token })
  record('读回内容一致', got.json?.data?.player?.rate === 1.5 && got.json?.data?.history?.[0]?.id === 'a')

  const dbRow = await one('SELECT data, updated_at FROM user_state WHERE user_id = $1', [userId])
  record('user_state 真实落库（jsonb）', dbRow?.data?.player?.rate === 1.5, `updated_at=${dbRow?.updated_at?.toISOString?.() || dbRow?.updated_at}`)

  const tooBig = await call('/api/sync', { method: 'PUT', token, body: { data: { blob: 'x'.repeat(420 * 1024) } } })
  record('超过 400KB 拒绝', tooBig.status === 413, `status=${tooBig.status}`)

  const badShape = await call('/api/sync', { method: 'PUT', token, body: { data: [1, 2, 3] } })
  record('数组类型拒绝', badShape.status === 400, `status=${badShape.status}`)

  console.log('[5/7] token 吊销…')
  await query('UPDATE users SET token_version = token_version + 1 WHERE id = $1', [userId])
  const revoked = await call('/api/sync', { token })
  record('旧 token 失效（401）', revoked.status === 401 && /失效/.test(revoked.json?.error || ''), revoked.json?.error)

  const fresh = await one('SELECT * FROM users WHERE id = $1', [userId])
  const newToken = signToken(fresh)
  const afterRevoke = await call('/api/sync', { token: newToken })
  record('新 token 可用', afterRevoke.status === 200 && afterRevoke.json?.data?.player?.rate === 1.5)

  console.log('[6/7] 反馈上下文 / 防枚举 / 限流落库…')
  const fb = await call('/api/feedback', {
    method: 'POST',
    token: newToken,
    body: { type: 'bug', content: '联调测试反馈：请忽略这一条', rating: 3, version: '1.6.0', os: 'win32', context: { line: 'builtin-qq-native', url: 'https://v.qq.com/x/cover/demo.html', lastError: 'timeout' } },
  })
  const fbRow = fb.json?.id ? await one('SELECT context FROM feedback WHERE id = $1', [fb.json.id]) : null
  record('反馈带 context 落库', fb.status === 200 && fbRow?.context?.line === 'builtin-qq-native', JSON.stringify(fbRow?.context || null).slice(0, 80))

  const fbBig = await call('/api/feedback', {
    method: 'POST',
    token: newToken,
    body: { type: 'bug', content: '联调测试反馈：上下文超长应被丢弃', context: { dump: 'y'.repeat(5000) } },
  })
  const bigRow = fbBig.json?.id ? await one('SELECT context FROM feedback WHERE id = $1', [fbBig.json.id]) : null
  record('context 超 4KB 被丢弃（不报错）', fbBig.status === 200 && bigRow?.context === null)

  const enumResp = await call('/api/auth/login/send-code', { method: 'POST', body: { email: `nobody.${stamp}@example.com` } })
  record('未注册邮箱不暴露存在性', enumResp.status === 200 && enumResp.json?.ok === true && /如果该邮箱/.test(enumResp.json?.message || ''), enumResp.json?.message)

  let last = null
  for (let i = 0; i < 21; i += 1) {
    last = await call('/api/auth/login', { method: 'POST', body: { account: `no.one.${stamp}@example.com`, password: 'wrong-pass' } })
    if (last.status === 429) break
  }
  record('登录限流触发 429', last?.status === 429, `status=${last?.status}`)

  const rlRow = await one('SELECT key, hits FROM rate_limits WHERE key = $1', [`login:${FAKE_IP}`])
  record('限流计数落库 rate_limits', Boolean(rlRow) && rlRow.hits > 0, rlRow ? `${rlRow.key} hits=${rlRow.hits}` : '没有记录')

  console.log('[7/7] 后台 CSP / 清空同步…')
  const adminRes = await fetch(`${BASE}/admin/`, { headers: { 'X-Forwarded-For': FAKE_IP } })
  const csp = adminRes.headers.get('content-security-policy') || ''
  record('后台下发 CSP', adminRes.status === 200 && csp.includes("script-src 'self'"), csp.slice(0, 60) + '…')
  record('安全头 nosniff', adminRes.headers.get('x-content-type-options') === 'nosniff')

  const del = await call('/api/sync', { method: 'DELETE', token: newToken })
  const afterDel = await call('/api/sync', { token: newToken })
  record('DELETE 清空云端同步', del.status === 200 && afterDel.json?.data === null)

  server.kill()
  server = null

  const failed = results.filter((item) => !item.ok)
  console.log(`\n联调结果：${results.length - failed.length}/${results.length} 通过`)
  if (failed.length) {
    console.log('失败项：')
    for (const item of failed) console.log(`  - ${item.name}${item.detail ? `（${item.detail}）` : ''}`)
  }
  await cleanup()
  await closePool()
  process.exit(failed.length ? 1 : 0)
} catch (error) {
  console.error('\n联调中断：', error?.message || error)
  if (server) server.kill()
  await cleanup()
  await closePool().catch(() => {})
  process.exit(1)
}
