'use strict'

// 埋点请求签名密钥。
// 仓库是公开的，线上构建时由 GitHub Actions（secret: TELEMETRY_SIGN_KEY）覆盖本文件，
// 仓库里只保留这个本地开发占位值；服务端线上用 server/.env 的 TELEMETRY_SIGN_KEY 校验。
module.exports = 'csp-tm-local-dev-key-2027'
