/**
 * electron-builder 打包前钩子：确保 ffmpeg.exe 就位。
 *
 * 安装包要带上 `resources\ffmpeg\ffmpeg.exe`（画质补齐用），
 * 这个文件 77MB、不入库，所以本地 `npm run dist` 和 CI 的 `npx electron-builder` 都靠这里现取。
 * 取不到就抛错，宁可构建失败也不要出一个点「下载并补齐」才发现没有 ffmpeg 的安装包。
 */
const { spawnSync } = require('node:child_process')
const path = require('node:path')

module.exports = async function beforePack() {
  const root = path.resolve(__dirname, '..', '..', '..')
  const script = path.join(root, 'scripts', 'fetch-ffmpeg.mjs')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const result = spawnSync(process.execPath, [script], { stdio: 'inherit', cwd: root, env })
  if (result.status !== 0) {
    throw new Error('ffmpeg 准备失败，先手动跑 node scripts/fetch-ffmpeg.mjs 看具体原因')
  }
}