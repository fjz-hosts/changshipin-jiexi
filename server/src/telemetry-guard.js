// 埋点防伪：版本白名单、签名校验、请求格式校验、频率限制、自动拉黑
//
// 背景：埋点接口是公开的，谁都可以直接 POST 伪造 version / events。
// 防伪分两层：
//   1. 1.7.9 起客户端对 /api/telemetry/* 请求做 HMAC-SHA256 签名
//      （X-Tm-Ts / X-Tm-Nonce / X-Tm-Sign，签名内容 `${ts}.${nonce}.${rawBody}`），
//      时间窗 ±5 分钟 + nonce 一次性，防篡改、防重放；带正确签名的请求视为可信客户端，
//      **不做每日总量 / 每日下载量上限**（批量下载再大也照常上报），只保留防止脚本刷接口的
//      分钟级 / 小时级频率保护。
//   2. 1.5.0–1.7.8 老客户端未签名，继续放行，但只保留非常宽松的小时 / 每日总量上限，
//      超限只丢弃该批事件、不永久拉黑；明显伪造特征（单批大量 launch、同事件同时间戳批量重复）才拉黑。
//
// ⚠️ 发新版本时：把新版本号加进 OFFICIAL_VERSIONS 并重新部署服务端；
//    临时可用环境变量 TELEMETRY_EXTRA_VERSIONS=1.7.10,1.8.0 追加（逗号分隔）。
//    TELEMETRY_SIGN_KEY：线上部署到 server/.env，同时写入 GitHub Actions secret 供 CI 构建注入客户端。

import crypto from 'node:crypto'
import { one, query } from './db.js'
import { rateLimit } from './auth.js'

// 官方发布过、且内置了埋点上报代码的客户端版本（1.5.0 开始有 account.js 埋点）
export const OFFICIAL_VERSIONS = [
  '1.5.0', '1.5.1', '1.5.2', '1.5.3', '1.5.4', '1.5.5',
  '1.6.0', '1.6.1', '1.6.2',
  '1.7.0', '1.7.1', '1.7.2', '1.7.3', '1.7.4', '1.7.5', '1.7.6', '1.7.7', '1.7.8', '1.7.9',
]

// 从该版本起客户端埋点请求必须带有效签名
export const SIGNED_SINCE = '1.7.9'

export const LIMITS = {
  requestsPerMinutePerIp: 120,          // 单 IP 每分钟请求数
  // 已签名可信客户端：不设每日总量 / 每日下载量上限，只挡明显脚本化高频（批量下载几千首也够用）
  signedEventsPerMinutePerInstall: 600,
  signedEventsPerHourPerInstall: 12000,
  // 老版本未签名客户端：宽松上限，超限只丢该批数据、不拉黑
  legacyEventsPerHourPerInstall: 1200,
  legacyEventsPerDayPerInstall: 20000,
  ipEventsPerHour: 6000,
  ipEventsPerDay: 40000,
  launchesPerBatch: 5,                  // 单批事件里 launch 的最大条数（正常一次启动只报 1 条）
  duplicateEventBurst: 20,              // 同一批里「同事件 + 同时间戳」重复超过该数视为伪造
  maxEventsPerBatch: 100,               // 与客户端 flush 上限一致
}

// GitHub Actions 构建时会把仓库里的占位密钥替换成 secret；本地开发用占位值。
const FALLBACK_SIGN_KEY = 'csp-tm-local-dev-key-2027'

function activeSignKey() {
  return String(process.env.TELEMETRY_SIGN_KEY || '').trim() || FALLBACK_SIGN_KEY
}

function extraVersions() {
  const raw = process.env.TELEMETRY_EXTRA_VERSIONS || ''
  return raw.split(',').map((s) => s.trim()).filter(Boolean)
}

export function isAllowedVersion(version) {
  const v = String(version || '').trim()
  if (!v) return false
  if (OFFICIAL_VERSIONS.includes(v)) return true
  return extraVersions().includes(v)
}

function versionParts(value) {
  return String(value || '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)
}

// a >= b
function versionGte(a, b) {
  const left = versionParts(a)
  const right = versionParts(b)
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0)
    if (diff !== 0) return diff > 0
  }
  return true
}

export function requiresSignature(version) {
  return versionGte(version, SIGNED_SINCE)
}

// 客户端用 crypto.randomUUID() 生成 v4 UUID
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export function isInstallId(value) {
  return UUID_V4.test(String(value || '').trim())
}

// 客户端统一带 Accept: application/json；直接 curl 默认是 */*
export function looksLikeClientRequest(req) {
  return String(req.headers.accept || '').toLowerCase().includes('application/json')
}

// 客户端 osLabel 形如 "win32 10.0.19045" / "darwin 24.0.0" / "linux 6.1.0"
export function isOsLabel(value) {
  const v = String(value || '').trim()
  return v.length > 0 && v.length <= 64 && /^(win32|darwin|linux)\b/.test(v)
}

const SIGN_MAX_SKEW_MS = 5 * 60 * 1000
const nonceCache = new Map()

function pruneNonces(now) {
  for (const [key, expiresAt] of nonceCache) {
    if (expiresAt <= now) nonceCache.delete(key)
  }
  // 极端情况下仍然很大时，按插入顺序丢掉最旧的一批
  if (nonceCache.size > 20000) {
    let drop = nonceCache.size - 10000
    for (const key of nonceCache.keys()) {
      nonceCache.delete(key)
      drop -= 1
      if (drop <= 0) break
    }
  }
}

// 校验请求签名：时间戳在 ±5 分钟内、HMAC 正确、同一 (installId, nonce) 未用过
export function verifyRequestSignature(req) {
  const ts = String(req.headers['x-tm-ts'] || '').trim()
  const nonce = String(req.headers['x-tm-nonce'] || '').trim()
  const sign = String(req.headers['x-tm-sign'] || '').trim()
  if (!/^\d{10,16}$/.test(ts)) return false
  if (!/^[0-9a-f]{16,64}$/i.test(nonce)) return false
  if (!/^[0-9a-f]{64}$/i.test(sign)) return false
  const now = Date.now()
  const tsNumber = Number(ts)
  if (Math.abs(now - tsNumber) > SIGN_MAX_SKEW_MS) return false
  const raw = Buffer.isBuffer(req.rawBody) ? req.rawBody.toString('utf8') : ''
  const expected = crypto.createHmac('sha256', activeSignKey()).update(`${ts}.${nonce}.${raw}`).digest()
  const given = Buffer.from(sign, 'hex')
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false
  const replayKey = `${String(req.body?.installId || '')}:${nonce}`
  const existing = nonceCache.get(replayKey)
  if (existing && existing > now) return false
  nonceCache.set(replayKey, now + SIGN_MAX_SKEW_MS * 2)
  if (nonceCache.size > 10000) pruneNonces(now)
  return true
}

export async function findBlock(installId, ip) {
  try {
    return await one(
      `SELECT kind, key, reason FROM telemetry_blocklist
       WHERE (kind = 'install' AND key = $1) OR (kind = 'ip' AND key = $2)
       LIMIT 1`,
      [String(installId || ''), String(ip || '')],
    )
  } catch (error) {
    // 表还没建好时不影响正常上报（应用启动时会自动建表）
    console.error('[telemetry] 查询黑名单失败：', error?.message || error)
    return null
  }
}

export async function blockInstall(installId, reason) {
  try {
    await query(
      `INSERT INTO telemetry_blocklist (kind, key, reason) VALUES ('install', $1, $2)
       ON CONFLICT (kind, key) DO NOTHING`,
      [String(installId).slice(0, 64), String(reason || '').slice(0, 200)],
    )
  } catch (error) {
    console.error('[telemetry] 自动拉黑设备失败：', error?.message || error)
  }
}

export async function blockIp(ip, reason) {
  try {
    await query(
      `INSERT INTO telemetry_blocklist (kind, key, reason) VALUES ('ip', $1, $2)
       ON CONFLICT (kind, key) DO NOTHING`,
      [String(ip || '').slice(0, 64), String(reason || '').slice(0, 200)],
    )
  } catch (error) {
    console.error('[telemetry] 自动拉黑 IP 失败：', error?.message || error)
  }
}

// 带权重的固定窗口配额：一次请求可计入多条事件，共用 rate_limits 表（多实例 / 重启后仍有效）
export async function consumeQuota(key, limit, windowMs, amount = 1) {
  return rateLimit(key, limit, windowMs, amount)
}

export const MINUTE_MS = 60 * 1000
export const HOUR_MS = 60 * MINUTE_MS
export const DAY_MS = 24 * HOUR_MS
