'use strict'

const crypto = require('crypto')
const telemetrySignKey = require('./telemetry-sign-key')

// 给埋点请求签名：HMAC-SHA256(密钥, `${ts}.${nonce}.${rawBody}`)
// 服务端用同一套算法验签，并校验时间窗 + nonce 防重放。
function signTelemetryRequest(rawBody, ts) {
  const tsText = String(ts || Date.now())
  const nonce = crypto.randomBytes(16).toString('hex')
  const sign = crypto
    .createHmac('sha256', telemetrySignKey)
    .update(`${tsText}.${nonce}.${rawBody || ''}`)
    .digest('hex')
  return {
    'X-Tm-Ts': tsText,
    'X-Tm-Nonce': nonce,
    'X-Tm-Sign': sign,
  }
}

module.exports = { signTelemetryRequest, telemetrySignKey }
