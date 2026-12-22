// 短视频批量下载回归：批量面板（收藏未登录引导 / UP 主合集 / 列表勾选 / 链接解析 / 关闭）
// 启动：electron . --remote-debugging-port=9345 --no-sandbox --disable-gpu（CHANGSPIN_SKIP_LOGIN=1 CHANGSPIN_SKIP_WHATS_NEW=1）
// 运行：node tools/cdp-test13.mjs
// 会联网读取 B 站公开接口（老番茄 UID 546195 的合集），不登录、不下载大文件。
import fs from 'node:fs'
import path from 'node:path'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const EP = process.env.CDP_ENDPOINT || 'http://127.0.0.1:9345'
const SHOT_DIR = path.join(process.cwd(), '.tmp', 'batch-test')

const targets = await (await fetch(EP + '/json/list')).json()
const mainT = targets.find((t) => t.type === 'page' && String(t.url).includes('index.html'))
if (!mainT) throw new Error('没有找到主窗口页面')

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
            const t = setTimeout(() => rej(new Error('timeout')), 60000)
            pending.set(i, (m) => {
              clearTimeout(t)
              res(m)
            })
          })
        },
        close: () => ws.close(),
      }),
    )
    ws.addEventListener('error', reject)
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data)
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m)
        pending.delete(m.id)
      }
    })
  })
}

const main = await connect(mainT.webSocketDebuggerUrl)
for (let i = 0; i < 80; i += 1) {
  const ready = await main.send('Runtime.evaluate', {
    expression: 'Boolean(window.__app && window.desktop && window.__app.openShortBatch)',
    returnByValue: true,
  })
  if (ready.result?.result?.value) break
  await sleep(250)
}

async function ev(expr) {
  const r = await main.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500))
  return r.result?.result?.value
}

async function shot(name) {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  const result = await main.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  fs.writeFileSync(path.join(SHOT_DIR, `${name}.png`), Buffer.from(result.result.data, 'base64'))
}

async function waitFor(expr, ms = 45000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    try {
      if (await ev(expr)) return true
    } catch {
      /* 继续等 */
    }
    await sleep(300)
  }
  return false
}

const report = []
const check = (name, ok, detail = '') => {
  report.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}

try {
  // 1. 打开批量面板：收藏夹 tab，未登录（隔离用户目录）应给登录引导
  await ev(`(async () => {
    window.__app.switchMode('short', { force: true });
    await new Promise((r) => setTimeout(r, 400));
    document.querySelector('#short-batch-toggle').click();
    return true;
  })()`)
  await sleep(300)
  const opened = await ev(`({
    open: window.__app.getShortBatch().open,
    hidden: document.querySelector('#short-batch').hidden,
    btn: document.querySelector('#short-batch-toggle').textContent.trim(),
    parseHidden: document.querySelector('#short-parse-row') ? true : false,
  })`)
  check('点「批量下载」打开面板（按钮变「返回解析」）', opened.open === true && opened.hidden === false && opened.btn === '返回解析', JSON.stringify(opened))

  await waitFor(`window.__app.getShortBatch().loading === false && Boolean(window.__app.getShortBatch().overview)`)
  const fav = await ev(`(() => {
    const b = window.__app.getShortBatch();
    const view = document.querySelector('#short-batch-view');
    return {
      loggedIn: b.overview && b.overview.loggedIn,
      ok: b.overview && b.overview.ok,
      text: view.innerText.replace(/\\s+/g, ' ').slice(0, 160),
      buttons: [...view.querySelectorAll('button')].map((x) => x.textContent.trim()),
    };
  })()`)
  check(
    '收藏夹 tab：未登录显示「打开 B 站登录 / 登录后刷新」',
    fav.loggedIn === false && fav.buttons.includes('打开 B 站登录') && fav.buttons.includes('登录后刷新'),
    fav.text,
  )
  await shot('01-fav-not-logged')

  // 2. UP 主合集 tab：读取 老番茄 UID 546195
  await ev(`(() => {
    document.querySelector('.short-batch-tab[data-btab=space]').click();
    const input = document.querySelector('#short-batch-space-input');
    input.value = '546195';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-baction=space-load]').click();
    return true;
  })()`)
  const spaceOk = await waitFor(`(() => {
    const b = window.__app.getShortBatch();
    return !b.spaceLoading && (Boolean(b.space) || Boolean(b.spaceError));
  })()`)
  const space = await ev(`(() => {
    const b = window.__app.getShortBatch();
    const rows = [...document.querySelectorAll('#short-batch-view .batch-folder')].map((el) => ({
      title: el.querySelector('b') ? el.querySelector('b').textContent.trim() : '',
      tag: el.querySelector('.batch-folder-tag') ? el.querySelector('.batch-folder-tag').textContent.trim() : '',
      type: el.dataset.type,
      count: el.dataset.id ? el.querySelector('small') ? el.querySelector('small').textContent.trim() : '' : '',
    }));
    return {
      ok: Boolean(b.space && b.space.ok),
      error: b.spaceError || '',
      name: b.space ? b.space.name : '',
      seasons: b.space ? (b.space.seasons || []).length : 0,
      series: b.space ? (b.space.series || []).length : 0,
      rows: rows.slice(0, 4),
      uploads: rows.some((x) => x.type === 'uploads'),
    };
  })()`)
  check(
    'UP 主合集 tab：读到老番茄的合集 / 系列 / 投稿入口',
    spaceOk && space.ok && space.name === '老番茄' && space.seasons > 0 && space.series > 0 && space.uploads,
    JSON.stringify({ name: space.name, seasons: space.seasons, series: space.series, error: space.error }),
  )
  await shot('02-space-loaded')

  // 3. 点开第一个合集 → 列表默认全选
  await ev(`(() => {
    const row = [...document.querySelectorAll('#short-batch-view .batch-folder')].find((el) => el.dataset.type === 'season') || document.querySelector('#short-batch-view .batch-folder');
    row.click();
    return true;
  })()`)
  const listOk = await waitFor(`(() => {
    const b = window.__app.getShortBatch();
    return Boolean(b.list) && !b.itemsLoading;
  })()`)
  const list = await ev(`(() => {
    const b = window.__app.getShortBatch();
    return {
      title: b.list ? b.list.title : '',
      total: b.list ? b.list.total : 0,
      items: document.querySelectorAll('#short-batch-items .batch-item').length,
      selected: b.selected.size,
      count: (document.querySelector('#short-batch-count') || {}).textContent || '',
      start: (document.querySelector('#short-batch-start') || {}).textContent || '',
      startDisabled: document.querySelector('#short-batch-start') ? document.querySelector('#short-batch-start').disabled : null,
      head: (document.querySelector('.batch-items-head') || {}).innerText || '',
      err: b.itemsError || '',
    };
  })()`)
  check(
    '点开合集：列出分集并默认全选，开始按钮可用',
    listOk && list.items > 0 && list.items === list.total && list.selected === list.items && list.startDisabled === false && /开始批量下载（\d+）/.test(list.start),
    JSON.stringify({ title: list.title, items: list.items, total: list.total, selected: list.selected, err: list.err }),
  )
  await shot('03-items-all-selected')

  // 4. 全不选 / 单条勾选 / 全选
  await ev(`document.querySelector('[data-baction=select-none]').click()`)
  await sleep(200)
  const none = await ev(`(() => {
    const b = window.__app.getShortBatch();
    return {
      selected: b.selected.size,
      count: document.querySelector('#short-batch-count').textContent,
      disabled: document.querySelector('#short-batch-start').disabled,
      on: document.querySelectorAll('#short-batch-items .batch-item.on').length,
    };
  })()`)
  check('全不选：计数归零、开始按钮禁用', none.selected === 0 && none.disabled === true && none.on === 0 && none.count === `已选 0 / ${list.items}`, JSON.stringify(none))

  await ev(`document.querySelector('#short-batch-items .batch-item').click()`)
  await sleep(200)
  const one = await ev(`(() => {
    const b = window.__app.getShortBatch();
    const first = document.querySelector('#short-batch-items .batch-item');
    return {
      selected: b.selected.size,
      firstOn: first.classList.contains('on'),
      check: first.querySelector('.ep-check').textContent,
      count: document.querySelector('#short-batch-count').textContent,
      disabled: document.querySelector('#short-batch-start').disabled,
      start: document.querySelector('#short-batch-start').textContent,
    };
  })()`)
  check('勾选单条：高亮 + 计数 + 按钮文案更新', one.selected === 1 && one.firstOn && one.check === '✓' && one.disabled === false && one.start === '开始批量下载（1）', JSON.stringify(one))

  await ev(`document.querySelector('[data-baction=select-all]').click()`)
  await sleep(200)
  const all = await ev(`window.__app.getShortBatch().selected.size`)
  check('全选恢复', all === list.items, String(all))

  // 5. 返回 UP 主页：输入和合集列表保留
  await ev(`document.querySelector('[data-baction=back]').click()`)
  await sleep(300)
  const back = await ev(`(() => {
    const b = window.__app.getShortBatch();
    return {
      source: Boolean(b.source),
      list: Boolean(b.list),
      input: (document.querySelector('#short-batch-space-input') || {}).value || '',
      rows: document.querySelectorAll('#short-batch-view .batch-folder').length,
      title: (document.querySelector('#short-batch-view .batch-user b') || {}).textContent || '',
    };
  })()`)
  check('返回：回到 UP 主页，输入和合集行保留', back.source === false && back.list === false && back.input === '546195' && back.rows > 0 && back.title === '老番茄', JSON.stringify(back))

  // 6. 链接 tab：粘贴合集链接直接加载
  await ev(`(() => {
    document.querySelector('.short-batch-tab[data-btab=link]').click();
    const input = document.querySelector('#short-batch-link-input');
    input.value = 'https://space.bilibili.com/546195/lists/1903592?type=season';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-baction=link-load]').click();
    return true;
  })()`)
  const linkOk = await waitFor(`(() => {
    const b = window.__app.getShortBatch();
    return !b.linkLoading && (Boolean(b.list) && !b.itemsLoading || Boolean(b.linkError));
  })()`)
  const link = await ev(`(() => {
    const b = window.__app.getShortBatch();
    return {
      error: b.linkError || '',
      sourceType: b.source ? b.source.type : '',
      title: b.list ? b.list.title : '',
      items: document.querySelectorAll('#short-batch-items .batch-item').length,
      total: b.list ? b.list.total : 0,
      selected: b.selected.size,
    };
  })()`)
  check(
    '链接 tab：B站合集链接 → 直接列出 23 集并默认全选',
    linkOk && link.error === '' && link.sourceType === 'season' && link.items === 23 && link.total === 23 && link.selected === 23,
    JSON.stringify(link),
  )
  await shot('04-link-season-list')

  // 7. 失效 / 不支持的链接给出中文提示
  await ev(`(async () => {
    document.querySelector('[data-baction=back]').click();
    await new Promise((r) => setTimeout(r, 200));
    const input = document.querySelector('#short-batch-link-input');
    input.value = 'https://www.bilibili.com/bangumi/play/ep12345';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-baction=link-load]').click();
    return true;
  })()`)
  const badOk = await waitFor(`(() => {
    const b = window.__app.getShortBatch();
    return !b.linkLoading && Boolean(b.linkError);
  })()`)
  const bad = await ev(`({ error: window.__app.getShortBatch().linkError, text: document.querySelector('#short-batch-view .batch-notice') ? document.querySelector('#short-batch-view .batch-notice').innerText : '' })`)
  check('不支持的链接：中文提示，不白屏', badOk && bad.error.includes('不支持'), bad.text || bad.error)

  // 8. 单条解析 IPC：拿第一集的清晰度（不真正下载）
  const bvid = await ev(`(async () => {
    document.querySelector('.short-batch-tab[data-btab=link]').click();
    const input = document.querySelector('#short-batch-link-input');
    input.value = 'https://space.bilibili.com/546195/lists/1903592?type=season';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-baction=link-load]').click();
    return true;
  })()`)
  await waitFor(`Boolean(window.__app.getShortBatch().list) && !window.__app.getShortBatch().itemsLoading`)
  const resolved = await ev(`(async () => {
    const b = window.__app.getShortBatch();
    const item = b.list.items[0];
    const r = await window.desktop.shortBatchResolve({ platform: 'bilibili', bvid: item.bvid, aid: item.aid });
    return {
      bvid: item.bvid,
      ok: Boolean(r && r.ok),
      error: r && r.error ? r.error : '',
      qualities: r && r.qualities ? r.qualities.map((q) => q.label || q.quality) : [],
      note: r && r.note ? r.note : '',
      hasDash: Boolean(r && r.qualities && r.qualities.some((q) => q.dash || q.videoUrl)),
      playable: Boolean(r && r.qualities && r.qualities.some((q) => q.url || q.dash || q.videoUrl)),
      firstKeys: r && r.qualities && r.qualities[0] ? Object.keys(r.qualities[0]).join(',') : '',
    };
  })()`)
  check(
    '单条解析：shortBatchResolve 返回可用清晰度',
    bvid && resolved.ok && resolved.qualities.length > 0 && resolved.playable,
    JSON.stringify(resolved),
  )

  // 8b. 批量任务失败路径（注入两条无法解析的条目，不真正下载）：状态标失败、可重试
  await ev(`(() => {
    const b = window.__app.getShortBatch();
    b.source = { platform: 'bilibili', platformName: '哔哩哔哩', type: 'fav', id: 'demo', mid: '1', title: '测试列表' };
    b.list = {
      platformName: '哔哩哔哩',
      title: '测试列表',
      total: 2,
      page: 1,
      hasMore: false,
      invalid: 0,
      warning: '',
      items: [
        { key: 'k1', platform: 'bilibili', platformName: '哔哩哔哩', title: '无效视频A', author: '', cover: '', duration: 10, views: 0, url: '', qualities: [] },
        { key: 'k2', platform: 'demo', platformName: '其他', title: '无链接视频B', author: '', cover: '', duration: 10, views: 0, url: 'not-a-url', qualities: [] },
      ],
    };
    b.selected = new Set(['k1', 'k2']);
    b.itemState = new Map();
    b.itemError = new Map();
    b.resolve = { running: false, done: 0, total: 0, failed: 0, current: '' };
    window.__app.openShortBatch('link');
    return true;
  })()`)
  await sleep(400)
  await ev(`document.querySelector('#short-batch-start').click()`)
  const failDone = await waitFor(`window.__app.getShortBatch().resolve.running === false && window.__app.getShortBatch().resolve.done === 2`, 30000)
  const failState = await ev(`(() => {
    const b = window.__app.getShortBatch();
    return {
      done: b.resolve.done,
      failed: b.resolve.failed,
      states: b.list.items.map((x) => b.itemState.get(x.key)),
      failedNodes: document.querySelectorAll('#short-batch-items .batch-item.failed').length,
      stateTexts: [...document.querySelectorAll('#short-batch-items .batch-item-state')].map((x) => x.textContent.trim()),
      progress: (document.querySelector('#short-batch-progress') || {}).textContent || '',
      startDisabled: document.querySelector('#short-batch-start') ? document.querySelector('#short-batch-start').disabled : null,
      selected: b.selected.size,
    };
  })()`)
  check(
    '批量任务失败路径：标红失败原因、进度汇总、保持勾选可重试',
    failDone && failState.done === 2 && failState.failed === 2 && failState.failedNodes === 2 && failState.selected === 2 && failState.startDisabled === false && /已加入 0 个，2 个失败/.test(failState.progress),
    JSON.stringify(failState),
  )
  await shot('05-batch-failed-state')

  // 9. 关闭面板：回到短视频解析界面
  await ev(`document.querySelector('#short-batch-close').click()`)
  await sleep(300)
  const closed = await ev(`({
    open: window.__app.getShortBatch().open,
    hidden: document.querySelector('#short-batch').hidden,
    btn: document.querySelector('#short-batch-toggle').textContent.trim(),
  })`)
  check('关闭面板：隐藏批量区，按钮恢复「批量下载」', closed.open === false && closed.hidden === true && closed.btn === '批量下载', JSON.stringify(closed))
} catch (error) {
  check('脚本执行', false, String(error && error.message ? error.message : error))
}

const failed = report.filter((item) => !item.ok)
console.log(`\n短视频批量下载回归：${report.length - failed.length}/${report.length} 通过`)
main.close()
process.exit(failed.length ? 1 : 0)