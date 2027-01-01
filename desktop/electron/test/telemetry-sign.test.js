'use strict'

const test = require('node:test')
const assert = require('node:assert')
const crypto = require('crypto')
const { signTelemetryRequest, telemetrySignKey } = require('../src/telemetry-sign')

test('埋点签名头格式与 HMAC 计算正确', () => {
  const raw = JSON.stringify({ installId: 'x', version: '1.7.9', events: [] })
  const headers = signTelemetryRequest(raw, 1798761600000)
  assert.equal(headers['X-Tm-Ts'], '1798761600000')
  assert.match(headers['X-Tm-Nonce'], /^[0-9a-f]{32}$/)
  assert.match(headers['X-Tm-Sign'], /^[0-9a-f]{64}$/)
  const expected = crypto
    .createHmac('sha256', telemetrySignKey)
    .update(`${headers['X-Tm-Ts']}.${headers['X-Tm-Nonce']}.${raw}`)
    .digest('hex')
  assert.equal(headers['X-Tm-Sign'], expected)
})

test('同一内容两次签名 nonce 不重复', () => {
  const raw = '{"a":1}'
  const a = signTelemetryRequest(raw)
  const b = signTelemetryRequest(raw)
  assert.notEqual(a['X-Tm-Nonce'], b['X-Tm-Nonce'])
  assert.notEqual(a['X-Tm-Sign'], b['X-Tm-Sign'])
})
