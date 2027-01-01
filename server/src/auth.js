import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import { config } from './config.js'
import { one } from './db.js'

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase()
}

export function isEmail(value) {
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(String(value || '').trim())
}

export function normalizeIp(req) {
  const raw = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim()
  return raw.replace(/^::ffff:/, '')
}

// 只落库脱敏后的 IP：IPv4 保留前两段，IPv6 保留前两组
export function maskIp(ip) {
  const value = String(ip || '')
  if (!value) return ''
  if (value.includes(':')) return value.split(':').slice(0, 2).join(':') + '::'
  const parts = value.split('.')
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.x.x`
  return value.slice(0, 12)
}

export function codeHash(email, purpose, code) {
  return crypto
    .createHash('sha256')
    .update(`${normalizeEmail(email)}|${purpose}|${code}|${config.jwtSecret || 'dev'}`)
    .digest('hex')
}

export function generateCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
}

export function signToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      email: user.email,
      ver: Number(user.token_version) || 0,
    },
    config.jwtSecret || 'dev-secret',
    { expiresIn: `${config.jwtDays}d` },
  )
}

// 退出登录 / 改密码后把旧 token 全部作废：库里 token_version +1，校验时比对
export async function revokeTokens(userId) {
  const row = await one('UPDATE users SET token_version = COALESCE(token_version, 0) + 1 WHERE id = $1 RETURNING token_version', [
    userId,
  ])
  return Number(row?.token_version) || 0
}

export function publicUser(row) {
  if (!row) return null
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  }
}

function readToken(req) {
  const header = String(req.headers.authorization || '')
  if (!header.toLowerCase().startsWith('bearer ')) return ''
  return header.slice(7).trim()
}

export async function authRequired(req, res, next) {
  const token = readToken(req)
  if (!token) return res.status(401).json({ ok: false, error: '请先登录' })
  let payload
  try {
    payload = jwt.verify(token, config.jwtSecret || 'dev-secret')
  } catch {
    return res.status(401).json({ ok: false, error: '登录已过期，请重新登录' })
  }
  const user = await one('SELECT * FROM users WHERE id = $1', [payload.sub])
  if (!user) return res.status(401).json({ ok: false, error: '账号不存在' })
  if (!user.status) return res.status(403).json({ ok: false, error: '账号已被禁用，请联系管理员' })
  // token_version 对不上说明用户已经退出登录 / 改过密码，这个 token 作废
  if (Number(payload.ver || 0) !== Number(user.token_version || 0)) {
    return res.status(401).json({ ok: false, error: '登录状态已失效，请重新登录' })
  }
  req.user = user
  next()
}

export function adminRequired(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ ok: false, error: '需要管理员权限' })
  }
  next()
}

// 可选的登录态：带 token 就解析，不带也放行（埋点接口用）
export async function authOptional(req, _res, next) {
  const token = readToken(req)
  if (!token) return next()
  try {
    const payload = jwt.verify(token, config.jwtSecret || 'dev-secret')
    const user = await one('SELECT id, role, status FROM users WHERE id = $1', [payload.sub])
    if (user && user.status) req.user = user
  } catch {
    /* 忽略无效 token */
  }
  next()
}

const memoryBuckets = new Map()

function memoryLimit(key, limit, windowMs, amount = 1) {
  const now = Date.now()
  const list = (memoryBuckets.get(key) || []).filter((time) => now - time < windowMs)
  if (list.length + amount > limit) {
    memoryBuckets.set(key, list)
    return false
  }
  for (let i = 0; i < amount; i += 1) list.push(now)
  memoryBuckets.set(key, list)
  if (memoryBuckets.size > 5000) {
    for (const [k, times] of memoryBuckets) {
      if (!times.length || now - times[times.length - 1] > windowMs) memoryBuckets.delete(k)
    }
  }
  return true
}

// 固定窗口限流：计数落在 rate_limits 表里，多实例 / 重启后依然有效。
// amount 用于按事件条数计权重（配额）；数据库不可用时退回进程内计数，避免整站因为限流表故障而不可用。
export async function rateLimit(key, limit, windowMs, amount = 1) {
  const add = Math.max(1, Math.min(500, Math.round(Number(amount) || 1)))
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs)
  try {
    const row = await one(
      `INSERT INTO rate_limits (key, window_start, hits) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN rate_limits.window_start = EXCLUDED.window_start THEN rate_limits.hits + EXCLUDED.hits ELSE EXCLUDED.hits END,
         window_start = EXCLUDED.window_start
       RETURNING hits`,
      [String(key).slice(0, 200), windowStart, add],
    )
    if (Math.random() < 0.02) {
      await one("DELETE FROM rate_limits WHERE window_start < now() - interval '1 day'")
    }
    return Number(row?.hits || add) <= limit
  } catch (error) {
    console.error('[auth] 限流落库失败，改用内存限流：', error?.message || error)
    return memoryLimit(key, limit, windowMs, add)
  }
}

export function clientMeta(req, body = {}) {
  return {
    ip: maskIp(normalizeIp(req)),
    ua: String(req.headers['user-agent'] || '').slice(0, 240),
    version: String(body.version || '').slice(0, 32),
  }
}
