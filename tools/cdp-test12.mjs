// 云端补齐的界面回归：补齐完成后成片要进「下载队列」，× 要能连记录带本地文件一起删。
// 启动：cd desktop\electron && npx electron . --remote-debugging-port=9345 --no-sandbox --disable-gpu
//       （环境变量 CHANGSPIN_SKIP_LOGIN=1 CHANGSPIN_SKIP_WHATS_NEW=1）
// 运行：node tools\cdp-test12.mjs
//
// 依赖：本机 mediakit-cli 可用（豆包工作环境自带）+ .tmp\enhance-test\src.mp4 这个 4 秒测试片。
// 没有测试片或云端环境就直接 SKIP，不算失败。
import fs from 'node:fs'
import path from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const EP = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9345'
const SRC = path.join(process.cwd(), '.tmp', 'enhance-test', 'src.mp4')

if (!fs.existsSync(SRC)) {
  console.log(`SKIP  没有测试片 ${SRC}`)
  process.exit(0)
}

const pages = async () => await (await fetch(EP + '/json/list')).json()
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    let id = 1
    const pending = new Map()
    ws.addEventListener('open', () =>
      resolve({
        send(method, params = {}) {
          const i = id++
          ws.send(JSON.stringify({ id: i, method, params }))
          return new Promise((res, rej) => {
            const t = setTimeout(() => rej(new Error('timeout ' + method)), 180000)
            pending.set(i, (m) => {
              clearTimeout(t)
              if (m.error) rej(new Error(JSON.stringify(m.error)))
              else res(m.result)
            })
          })
        },
        close() {
          ws.close()
        },
      }),
    )
    ws.addEventListener('error', reject)
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data)
      const hit = pending.get(msg.id)
      if (hit) {
        pending.delete(msg.id)
        hit(msg)
      }
    })
  })
}

const list = await pages()
const page = list.find((item) => item.type === 'page' && /index\.html/.test(item.url || '')) || list.find((i) => i.type === 'page')
if (!page) {
  console.log('FAIL  没有找到页面（先启动带 9345 调试端口的开发版）')
  process.exit(1)
}
const c = await connect(page.webSocketDebuggerUrl)
const ev = async (expr) => {
  const result = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails.exception?.description || result.exceptionDetails))
  return result.result?.value
}

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
  if (!ok) failed += 1
}

const status = JSON.parse(await ev(`(async () => JSON.stringify(await window.desktop.enhanceStatus()))()`))
if (!status.available) {
  console.log('SKIP  本机没有云端画质环境：' + (status.note || ''))
  c.close()
  process.exit(0)
}
check('云端环境可用', true, status.version || '')

const started = JSON.parse(
  await ev(`(async () => {
    window.__app.getState().shortResult = { platformName: '哔哩哔哩' };
    const result = await window.__app.startEnhanceForFile(${JSON.stringify(SRC)}, '1080p', 'CDP 补齐测试');
    return JSON.stringify(result || {});
  })()`),
)
check('提交补齐任务', started.ok === true && Boolean(started.id), JSON.stringify(started))
if (!started.ok) {
  c.close()
  process.exit(1)
}

// 云端 4 秒素材大约 100 秒，留够余量
let task = null
for (let i = 0; i < 100; i += 1) {
  await sleep(5000)
  task = JSON.parse(
    await ev(`(() => {
      const list = (window.__app.getState().enhanceTasks || []);
      return JSON.stringify(list.find((item) => item.id === ${JSON.stringify(started.id)}) || null);
    })()`),
  )
  if (task && ['done', 'failed', 'cancelled'].includes(task.status)) break
}
check('补齐完成', task?.status === 'done', `${task?.status || 'timeout'} ${task?.error || ''}`)
if (task?.status !== 'done') {
  c.close()
  process.exit(1)
}

const queue = JSON.parse(
  await ev(`(() => {
    const item = (window.__app.getState().shortQueue || []).find((entry) => entry.id === ${JSON.stringify(started.id)});
    return JSON.stringify(item || null);
  })()`),
)
check('成片写进下载队列', Boolean(queue?.savedPath), queue?.savedPath || '')
check('成片文件真的落地', Boolean(queue?.savedPath) && fs.existsSync(queue.savedPath), queue?.savedPath || '')

// × 的确认弹窗要放过。先看主进程的删除结果，再走界面同一条路径刷新队列。
await ev(`window.confirm = () => true; true`)
const ipc = JSON.parse(
  await ev(`(async () => JSON.stringify(await window.desktop.shortDownloadRemove(${JSON.stringify(started.id)})))()`),
)
const blocked = ipc.ok !== true && /没有删掉/.test(String(ipc.error || ''))
if (blocked) {
  // 某些环境（沙箱 / 安全软件）会静默拦掉 Electron 进程内的删除：要求「如实报错 + 记录和文件都不动」
  console.log(`SKIP  Electron 进程内的删除被环境拦下（${ipc.error}）`)
  check('删不掉时如实报错并保留记录', ipc.records?.some((item) => item.id === started.id) === true, '')
  check('删不掉时文件也保留', fs.existsSync(queue?.savedPath || ''), queue?.savedPath || '')
  fs.rmSync(queue.savedPath, { force: true })
} else {
  check('× 删除记录并删文件', ipc.ok === true && ipc.removedFile === true, JSON.stringify(ipc))
  check('成片文件已删除', !queue?.savedPath || !fs.existsSync(queue.savedPath), queue?.savedPath || '')
}

// 文件不在之后，界面的 × 必须能把记录清掉（不能卡住）
const afterRemove = JSON.parse(
  await ev(`(async () => {
    const item = (window.__app.getState().shortQueue || []).find((entry) => entry.id === ${JSON.stringify(started.id)});
    if (item) await window.__app.removeShortDownloadRecord(item);
    return JSON.stringify({
      left: (window.__app.getState().shortQueue || []).some((entry) => entry.id === ${JSON.stringify(started.id)}),
      own: Boolean(item && item.own),
    });
  })()`),
)
check('记录的 own 标记保留', afterRemove.own === true, JSON.stringify(afterRemove))
check('× 之后队列里没有残留记录', afterRemove.left === false, JSON.stringify(afterRemove))
c.close()
console.log(failed ? `\n${failed} 项失败` : '\n全部通过')
process.exit(failed ? 1 : 0)

c.close()
console.log(failed ? `\n${failed} 项失败` : '\n全部通过')
process.exit(failed ? 1 : 0)