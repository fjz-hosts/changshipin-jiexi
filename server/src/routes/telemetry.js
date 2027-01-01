import express from 'express'
import { query } from '../db.js'
import { authOptional, normalizeIp, rateLimit } from '../auth.js'
import {
  DAY_MS,
  HOUR_MS,
  LIMITS,
  MINUTE_MS,
  blockInstall,
  consumeQuota,
  findBlock,
  isAllowedVersion,
  isInstallId,
  isOsLabel,
  looksLikeClientRequest,
  requiresSignature,
  verifyRequestSignature,
} from '../telemetry-guard.js'

export const telemetryRouter = express.Router()

const EVENTS = new Set([
  'launch',
  'parse',
  'short_resolve',
  'short_download',
  'music_search',
  'music_resolve',
  'music_download',
  'download',
  'cast',
  'error',
])

// 允许的最大事件时间偏差：60 天内（离线队列），未来最多 1 天（时钟误差）
const MAX_EVENT_AGE_MS = 60 * DAY_MS
const MAX_EVENT_FUTURE_MS = DAY_MS

function trim(value, max) {
  return value === undefined || value === null ? null : String(value).slice(0, max)
}

function hostOf(url) {
  try {
    const host = new URL(String(url)).hostname.toLowerCase()
    return host.slice(0, 100)
  } catch {
    return null
  }
}

function sanitizeEvent(raw) {
  const event = String(raw?.event || '')
  if (!EVENTS.has(event)) return null
  return {
    event,
    platform: trim(raw.platform, 24),
    subPlatform: trim(raw.subPlatform, 24),
    lineKind: trim(raw.lineKind, 24),
    result: raw.result === 'ok' || raw.result === 'fail' ? raw.result : null,
    errorCode: trim(raw.errorCode, 80),
    durationMs: Number.isFinite(Number(raw.durationMs)) ? Math.max(0, Math.min(3_600_000, Math.round(Number(raw.durationMs)))) : null,
    title: trim(raw.title, 180),
    host: trim(raw.host, 100) || hostOf(raw.url),
  }
}

// 可疑请求统一返回 200 + accepted:0，让客户端把这条队列丢掉、不要重试；
// 真正的限流（同一 IP 高频请求）才返回 429。
function ignore(res, reason) {
  return res.json({ ok: true, accepted: 0, ignored: reason })
}

async function upsertDevice(installId, userId, version, os) {
  await query(
    `INSERT INTO devices (install_id, user_id, version, os, last_seen)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (install_id) DO UPDATE SET
       user_id = COALESCE(EXCLUDED.user_id, devices.user_id),
       version = COALESCE(EXCLUDED.version, devices.version),
       os = COALESCE(EXCLUDED.os, devices.os),
       last_seen = now()`,
    [installId, userId, version, os],
  )
}

// 公共前置校验：客户端特征、格式、黑名单、版本白名单、OS 标签
async function precheck(req, res, { requireClient = true } = {}) {
  const ip = normalizeIp(req)
  if (requireClient && !looksLikeClientRequest(req)) {
    ignore(res, 'bad-client')
    return null
  }
  const installId = String(req.body?.installId || '').trim().slice(0, 64)
  if (!isInstallId(installId)) {
    ignore(res, 'bad-install-id')
    return null
  }
  if (!await rateLimit(`telemetry:req:${ip}`, LIMITS.requestsPerMinutePerIp, 60_000)) {
    res.status(429).json({ ok: false, error: '上报过于频繁' })
    return null
  }
  const blocked = await findBlock(installId, ip)
  if (blocked) {
    ignore(res, 'blocked')
    return null
  }
  const version = trim(req.body?.version, 32)
  if (!isAllowedVersion(version)) {
    ignore(res, 'unknown-version')
    return null
  }
  // 新版本（1.7.9+）必须带有效签名；老版本未签名仍放行（走宽松上限）
  if (requiresSignature(version) && !verifyRequestSignature(req)) {
    ignore(res, 'bad-signature')
    return null
  }
  const os = trim(req.body?.os, 64)
  if (!isOsLabel(os)) {
    ignore(res, 'bad-os')
    return null
  }
  return { ip, installId, version, os }
}

telemetryRouter.post('/events', authOptional, async (req, res, next) => {
  try {
    const meta = await precheck(req, res)
    if (!meta) return
    const { ip, installId, version, os } = meta

    const list = Array.isArray(req.body?.events) ? req.body.events : []
    if (!list.length) return ignore(res, 'empty')
    if (list.length > LIMITS.maxEventsPerBatch) return ignore(res, 'too-many-events')

    const now = Date.now()
    const events = []
    const seenKeys = new Map()
    let duplicateBurst = false
    for (const raw of list) {
      // 客户端 track() 会给每条事件带上 ts(毫秒时间戳)；时间明显不对的直接丢弃
      const ts = Number(raw?.ts)
      if (!Number.isFinite(ts) || ts < now - MAX_EVENT_AGE_MS || ts > now + MAX_EVENT_FUTURE_MS) continue
      const item = sanitizeEvent(raw)
      if (!item) continue
      events.push(item)
      // 伪造特征：同一批里大量「同事件 + 同毫秒时间戳」的重复事件（真实客户端每条 track 单独取时间）
      const key = `${item.event}|${ts}`
      const count = (seenKeys.get(key) || 0) + 1
      seenKeys.set(key, count)
      if (count > LIMITS.duplicateEventBurst) duplicateBurst = true
    }
    if (!events.length) return ignore(res, 'no-valid-event')

    // 伪造特征：一批里塞了好几条 launch（真实客户端一次启动只报 1 条，离线积压也极少超过 5 条）
    const launches = events.filter((item) => item.event === 'launch').length
    if (launches > LIMITS.launchesPerBatch) {
      await blockInstall(installId, `单批 launch 异常(${launches} 条)，疑似伪造上报`)
      return ignore(res, 'launch-burst')
    }
    if (duplicateBurst) {
      await blockInstall(installId, '同事件同时间戳批量重复，疑似伪造上报')
      return ignore(res, 'duplicate-burst')
    }

    // 频率保护：
    // - 已签名可信客户端（1.7.9+）：不设每日总量 / 每日下载量上限，只挡分钟 / 小时级的脚本化高频；
    // - 老版本未签名客户端：宽松的小时 / 每日上限，超限只丢弃该批数据、不拉黑（避免误伤正常重度用户）；
    // - IP 级上限防止换 installId 绕过，超限丢弃。
    const signed = requiresSignature(version)
    if (signed) {
      const withinMinute = await consumeQuota(`telemetry:q:sm:${installId}`, LIMITS.signedEventsPerMinutePerInstall, MINUTE_MS, events.length)
      if (!withinMinute) return ignore(res, 'install-rate-limited')
      const withinHour = await consumeQuota(`telemetry:q:sh:${installId}`, LIMITS.signedEventsPerHourPerInstall, HOUR_MS, events.length)
      if (!withinHour) return ignore(res, 'install-hourly-rate-limited')
    } else {
      const withinHour = await consumeQuota(`telemetry:q:ih:${installId}`, LIMITS.legacyEventsPerHourPerInstall, HOUR_MS, events.length)
      if (!withinHour) return ignore(res, 'install-hourly-quota')
      const withinDay = await consumeQuota(`telemetry:q:id:${installId}`, LIMITS.legacyEventsPerDayPerInstall, DAY_MS, events.length)
      if (!withinDay) return ignore(res, 'install-daily-quota')
    }
    const withinIpHour = await consumeQuota(`telemetry:q:iph:${ip}`, LIMITS.ipEventsPerHour, HOUR_MS, events.length)
    if (!withinIpHour) return ignore(res, 'ip-hourly-quota')
    const withinIpDay = await consumeQuota(`telemetry:q:ipd:${ip}`, LIMITS.ipEventsPerDay, DAY_MS, events.length)
    if (!withinIpDay) return ignore(res, 'ip-daily-quota')

    await upsertDevice(installId, req.user?.id || null, version, os)

    const values = []
    const params = []
    events.forEach((item, index) => {
      const base = index * 12
      values.push(
        `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12})`,
      )
      params.push(
        installId,
        req.user?.id || null,
        item.event,
        item.platform,
        item.subPlatform,
        item.lineKind,
        item.result,
        item.errorCode,
        item.durationMs,
        item.title,
        item.host,
        version,
      )
    })
    await query(
      `INSERT INTO usage_events
       (install_id, user_id, event, platform, sub_platform, line_kind, result, error_code, duration_ms, title, host, version)
       VALUES ${values.join(',')}`,
      params,
    )
    res.json({ ok: true, accepted: events.length })
  } catch (error) {
    next(error)
  }
})

telemetryRouter.post('/heartbeat', authOptional, async (req, res, next) => {
  try {
    const meta = await precheck(req, res)
    if (!meta) return
    const { installId, version, os } = meta
    await upsertDevice(installId, req.user?.id || null, version, os)
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})
