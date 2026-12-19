'use strict'

/**
 * 打包前的自检（node 端）：`electron . --smoke-test`
 * 验证渲染进程能加载、preload 暴露正常、平台识别正确，
 * 并用本地测试服务器验证取流代理的播放列表改写与 Referer 透传。
 */

const http = require('node:http')
const path = require('node:path')
const fs = require('node:fs')
const { net, webContents } = require('electron')

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

async function waitFor(check, timeout = 8000, interval = 100) {
  const started = Date.now()
  while (Date.now() - started < timeout) {
    const value = await check()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, interval))
  }
  return null
}

async function runSmoke({ app, window, proxy, store }) {
  const checks = []
  const check = (name, ok, detail = '') => {
    checks.push({ name, ok: Boolean(ok), detail })
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
  }

  // ---- 1. 渲染进程 ----
  if (window.webContents.isLoading()) {
    await new Promise((resolve) => window.webContents.once('did-finish-load', resolve))
  }
  const ready = await waitFor(() => window.webContents.executeJavaScript('Boolean(window.__app && window.desktop)'))
  check('渲染进程初始化（window.desktop + window.__app）', ready)

  const title = await window.webContents.executeJavaScript('document.title')
  check('窗口标题', String(title).includes('音视频解析'), title)

  const cards = await window.webContents.executeJavaScript('document.querySelectorAll(".platform-card[data-platform]").length')
  check('四个平台快捷入口', cards === 4, String(cards))
  const picks = await window.webContents.executeJavaScript('document.querySelectorAll("#platform-picks .pick").length')
  check('找剧支持四个平台', picks === 4, String(picks))

  const detect = await window.webContents.executeJavaScript(`(() => {
    const cases = [
      ['https://www.iqiyi.com/v_b13ju3xx7s.html?lt=2', 'iqiyi'],
      ['https://v.qq.com/x/cover/mzc002001w361jz/x4102olnagg.html', 'qq'],
      ['https://v.youku.com/v_show/id_XNjU3MzkyOTA0NA==.html?spm=a2hkl', 'youku'],
      ['https://www.mgtv.com/b/817372/24769759.html?no_wakeup=1', 'mgtv'],
      ['https://example.com/video.mp4', null],
    ]
    return cases.map(([url, expected]) => ({ url, expected, actual: window.__app.detectPlatform(url) }))
  })()`)
  for (const item of detect) {
    check(`识别平台 ${item.expected || '未知'}`, item.actual === item.expected, `${item.actual}`)
  }

  const shell = await window.webContents.executeJavaScript(
    'document.querySelector("#url-input") !== null && document.querySelector("#btn-parse") !== null',
  )
  check('解析输入框与按钮', shell)

  // ---- 2. 取流代理 ----
  const received = { referer: '', cookie: '', ranges: [] }
  let segmentCounter = 0
  const testServer = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    if (url.pathname === '/test.m3u8') {
      const body = [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-TARGETDURATION:4',
        '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
        '#EXTINF:4.0,',
        'seg1.ts',
        '#EXTINF:4.0,',
        `http://127.0.0.1:${testServer.address().port}/seg2.ts`,
        '#EXT-X-ENDLIST',
      ].join('\n')
      response.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' })
      response.end(body)
      return
    }
    if (url.pathname === '/seg1.ts' || url.pathname === '/seg2.ts') {
      segmentCounter += 1
      received.referer = String(request.headers.referer || '')
      received.cookie = String(request.headers.cookie || '')
      received.ranges.push(String(request.headers.range || ''))
      response.writeHead(200, { 'content-type': 'video/mp2t' })
      response.end(`SEGMENT-${url.pathname}`)
      return
    }
    if (url.pathname === '/key.bin') {
      response.writeHead(200, { 'content-type': 'application/octet-stream' })
      response.end(Buffer.alloc(16, 7))
      return
    }
    if (url.pathname === '/video.mp4') {
      response.writeHead(200, { 'content-type': 'video/mp4' })
      response.end('MP4-DATA')
      return
    }
    response.writeHead(404)
    response.end('nope')
  })
  const testPort = await listen(testServer)
  const upstreamPlaylist = `http://127.0.0.1:${testPort}/test.m3u8`

  try {
    const proxied = proxy.resourceUrl(upstreamPlaylist, 'https://www.iqiyi.com/', 'sid=cookie-test')
    const playlistResponse = await net.fetch(proxied)
    const playlistText = await playlistResponse.text()
    check('代理播放列表 200', playlistResponse.status === 200, `${playlistResponse.status} ${playlistText.slice(0, 120)}`)
    check('播放列表被改写为代理地址', playlistText.includes(`${proxy.base}/stream?t=`))
    check('播放列表不含原始相对地址', !/^seg1\.ts$/m.test(playlistText))
    check('密钥地址被改写', /#EXT-X-KEY:.*URI="http:\/\/127\.0\.0\.1:\d+\/stream\?/.test(playlistText))
    check('绝对分片地址被改写', !playlistText.includes(`127.0.0.1:${testPort}/seg2.ts`), '应只剩代理地址')

    const segmentUrl = playlistText
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.startsWith(proxy.base))
    if (!segmentUrl) {
      check('代理分片可播放', false, '播放列表里没有代理分片地址')
    } else {
      const segmentResponse = await net.fetch(segmentUrl)
      const segmentBody = await segmentResponse.text()
      check('代理分片可播放', segmentResponse.status === 200 && segmentBody.startsWith('SEGMENT-'), segmentBody)
      check('分片 Referer 透传（沿用原始页面）', received.referer === 'https://www.iqiyi.com/', received.referer)
      check('分片 Cookie 透传', received.cookie === 'sid=cookie-test', received.cookie)
    }

    const mp4 = await net.fetch(proxy.resourceUrl(`http://127.0.0.1:${testPort}/video.mp4`, 'https://v.qq.com/'))
    const mp4Body = await mp4.text()
    check('代理 mp4 透传', mp4.status === 200 && mp4Body === 'MP4-DATA')

    const denied = await net.fetch(proxy.resourceUrl(`http://127.0.0.1:${testPort}/video.mp4`).replace(/t=[a-f0-9]+/, 't=bad'))
    check('代理令牌校验', denied.status === 403, String(denied.status))

    // ---- 2.5 投屏（DLNA 发现 / SOAP / 局域网大屏播放页） ----
    const cast = require('./cast')
    const lanList = cast.lanAddresses()
    check(
      '投屏：局域网地址推导',
      Array.isArray(lanList) && lanList.every((item) => cast.isPrivateIPv4(item.address)),
      JSON.stringify(lanList.map((item) => item.address)),
    )
    check(
      '投屏：同网段匹配',
      cast.inSameSubnet('192.168.1.5', '255.255.255.0', '192.168.1.23') === true &&
        cast.inSameSubnet('192.168.1.5', '255.255.255.0', '192.168.2.23') === false,
    )
    const descXml =
      "<?xml version='1.0'?><root><device><deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType>" +
      '<friendlyName>客厅电视 &amp; 盒子</friendlyName><manufacturer>Xiaomi</manufacturer><modelName>MiTV</modelName>' +
      '<UDN>uuid:smoke-cast</UDN><serviceList>' +
      '<service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType>' +
      '<controlURL>/upnp/control/AVTransport1</controlURL></service>' +
      '<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType>' +
      '<controlURL>upnp/control/Rcs1</controlURL></service></serviceList></device></root>'
    const desc = cast.parseDeviceDescription(descXml, 'http://192.168.1.23:49152/desc.xml')
    check(
      '投屏：设备描述解析',
      desc?.friendlyName === '客厅电视 & 盒子' &&
        desc?.udn === 'uuid:smoke-cast' &&
        desc?.services?.avTransport?.controlURL === 'http://192.168.1.23:49152/upnp/control/AVTransport1' &&
        desc?.services?.renderingControl?.controlURL === 'http://192.168.1.23:49152/upnp/control/Rcs1',
      JSON.stringify(desc),
    )
    const soapBody = cast.buildSoapEnvelope('urn:schemas-upnp-org:service:AVTransport:1', 'SetAVTransportURI', {
      InstanceID: 0,
      CurrentURI: 'http://192.168.1.5:9000/stream.m3u8?a=1&b=2',
      CurrentURIMetaData: '<DIDL-Lite>',
    })
    check(
      '投屏：SOAP 指令与转义',
      soapBody.includes('<u:SetAVTransportURI xmlns:u="urn:schemas-upnp-org:service:AVTransport:1">') &&
        soapBody.includes('http://192.168.1.5:9000/stream.m3u8?a=1&amp;b=2') &&
        soapBody.includes('&lt;DIDL-Lite&gt;'),
      soapBody.slice(0, 120),
    )
    const castManager = new cast.CastManager({ proxy })
    const castSource = `http://127.0.0.1:${proxy.port}/stream?t=${proxy.token}&u=c2VnbWVudA`
    const lanUrl = castManager.localToLan(castSource, '192.168.1.23', 'hls')
    if (lanList.length) {
      check(
        '投屏：代理地址换成局域网地址',
        /^http:\/\/\d{1,3}(\.\d{1,3}){3}:\d+\/stream\.m3u8\?t=/.test(lanUrl),
        lanUrl,
      )
    } else {
      check('投屏：没有局域网时明确失败', lanUrl === '', lanUrl)
    }
    const mirrorResponse = await net.fetch(
      `${proxy.base}/mirror?t=${proxy.token}&ty=hls&n=${encodeURIComponent('烟雾<测试>')}`,
    )
    const mirrorBody = await mirrorResponse.text()
    check(
      '投屏：大屏播放页可访问',
      mirrorResponse.status === 200 &&
        mirrorBody.includes('/hls.min.js') &&
        mirrorBody.includes('烟雾&lt;测试&gt;') &&
        mirrorBody.includes('投屏播放') &&
        mirrorBody.includes('全屏播放') &&
        mirrorBody.includes('requestFullscreen'),
      `${mirrorResponse.status} ${mirrorBody.length}`,
    )
    const hlsAsset = await net.fetch(`${proxy.base}/hls.min.js`)
    const hlsBody = await hlsAsset.text()
    check(
      '投屏：大屏页 HLS 脚本可加载',
      hlsAsset.status === 200 && hlsBody.length > 100000,
      `${hlsAsset.status} ${hlsBody.length}`,
    )
    // 播放列表里的分片要改写成「请求者看到的地址」，电视才拉得到
    const playlistUrl = proxy.resourceUrl(upstreamPlaylist, 'https://www.iqiyi.com/', '')
    const parsedPlaylist = new URL(playlistUrl)
    const hostPlaylist = await new Promise((resolve, reject) => {
      const request = http.request(
        {
          host: '127.0.0.1',
          port: proxy.port,
          path: `${parsedPlaylist.pathname}${parsedPlaylist.search}`,
          method: 'GET',
          headers: { Host: `192.168.9.9:${proxy.port}` },
        },
        (response) => {
          const chunks = []
          response.on('data', (chunk) => chunks.push(chunk))
          response.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
        },
      )
      request.on('error', reject)
      request.end()
    })
    check(
      '投屏：播放列表按访问地址改写',
      hostPlaylist.includes(`192.168.9.9:${proxy.port}/stream?t=`),
      hostPlaylist.slice(0, 140),
    )
  } finally {
    testServer.close()
  }

  // ---- 3. 配置 ----
  const config = store.snapshot()
  check('配置含内置线路', Array.isArray(config.lines) && config.lines.length >= 5, `${config.lines.length} 条`)
  check('平台数配置一致', config.lines.filter((line) => line.enabled).length >= 1)

  // ---- 3.1 观看历史（一部剧一条：最近集数 + 进度） ----
  const historyCheck = await window.webContents.executeJavaScript(`(async () => {
    const first = 'https://www.iqiyi.com/v_smoke_history.html'
    const second = 'https://www.iqiyi.com/v_smoke_history2.html'
    await window.desktop.addHistory({ url: first, lineId: 'builtin-789', lineName: '789解析', title: '烟雾测试剧 第2集', episode: '第2集' })
    await window.desktop.updateHistory({ url: first, progress: 120, duration: 300 })
    const list = await window.desktop.addHistory({ url: second, title: '烟雾测试剧 第3集', episode: '第3集' })
    const merged = list.find((entry) => entry.title === '烟雾测试剧') || {}
    const withProgress = await window.desktop.updateHistory({ url: second, progress: 60, duration: 300 })
    const item = withProgress.find((entry) => entry.url === second) || {}
    const seriesCount = withProgress.filter((entry) => entry.title === '烟雾测试剧').length
    const removed = await window.desktop.removeHistory(second)
    const afterRemove = removed.filter((entry) => entry.title === '烟雾测试剧').length
    return JSON.stringify({
      mergedEpisode: merged.episode,
      seriesCount,
      title: item.title,
      episode: item.episode,
      progress: item.progress,
      duration: item.duration,
      afterRemove,
    })
  })()`)
  const historyItem = JSON.parse(historyCheck)
  check(
    '观看历史：同一部剧只保留一条（最近集数 + 进度）',
    historyItem.mergedEpisode === '第3集' &&
      historyItem.seriesCount === 1 &&
      historyItem.title === '烟雾测试剧' &&
      historyItem.episode === '第3集' &&
      historyItem.progress === 60 &&
      historyItem.duration === 300 &&
      historyItem.afterRemove === 0,
    historyCheck,
  )

  // 旧版本一集一条，升级后应该自动合并成一部剧一条
  const { Store } = require('./store')
  const tempDir = path.join(app.getPath('userData'), `smoke-store-${process.pid}`)
  let migrationCheck = {}
  try {
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 })
    fs.mkdirSync(tempDir, { recursive: true })
    fs.writeFileSync(
      path.join(tempDir, 'config.json'),
      JSON.stringify({
        history: [
          { url: 'https://www.iqiyi.com/v_old_1.html', title: '旧版测试剧 第1集', episode: '第1集', progress: 100, duration: 300, at: 1000 },
          { url: 'https://www.iqiyi.com/v_old_2.html', title: '旧版测试剧 第2集', episode: '第2集', progress: 50, duration: 300, at: 2000 },
        ],
      }),
      'utf8',
    )
    const history = new Store(tempDir).snapshot().history
    migrationCheck = {
      count: history.length,
      title: history[0] && history[0].title,
      episode: history[0] && history[0].episode,
      progress: history[0] && history[0].progress,
    }
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 })
    } catch {
      // 打包版首次运行可能被杀软占用，清理失败不影响自检结论
    }
  }
  check(
    '观看历史：旧配置按集记录自动合并',
    migrationCheck.count === 1 && migrationCheck.title === '旧版测试剧' && migrationCheck.episode === '第2集' && migrationCheck.progress === 50,
    JSON.stringify(migrationCheck),
  )

  // ---- 3.2 下载记录：跨重启保存 / 删记录时删文件 ----
  {
    const { removeFileInRoot } = require('./downloadfiles')
    const dlRoot = path.join(app.getPath('userData'), `smoke-dl-files-${process.pid}`)
    const dlStoreDir = path.join(app.getPath('userData'), `smoke-dl-store-${process.pid}`)
    try {
      fs.rmSync(dlRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 })
      fs.rmSync(dlStoreDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 })
      fs.mkdirSync(path.join(dlRoot, '烟雾测试短剧'), { recursive: true })
      const video = path.join(dlRoot, '烟雾测试短剧', '第1集.mp4')
      const lyric = path.join(dlRoot, '音乐', '网易云音乐', '晴天 - 周杰伦.lrc')
      fs.mkdirSync(path.dirname(lyric), { recursive: true })
      fs.writeFileSync(video, 'demo')
      fs.writeFileSync(lyric, 'demo')
      const musicFile = path.join(dlRoot, '音乐', '网易云音乐', '晴天 - 周杰伦.mp3')
      fs.writeFileSync(musicFile, 'demo')

      const writer = new Store(dlStoreDir)
      writer.saveShortDownload({ id: 'short-1', title: '烟雾测试视频', platform: '哔哩哔哩', status: 'running', percent: 42, at: 1000 })
      writer.saveShortDownload({ id: 'short-2', title: '烟雾测试短剧 第1集', platform: '抖音', status: 'done', percent: 100, savedPath: video, at: 2000 })
      writer.saveMusicDownload({ id: 'music-1', title: '晴天 - 周杰伦', platformName: '网易云音乐', status: 'done', savedPath: musicFile, lyricPath: lyric, at: 3000 })
      writer.saveMusicDownload({ id: 'music-2', title: '稻香 - 周杰伦', platformName: '网易云音乐', status: 'queued', at: 4000 })

      const reloaded = new Store(dlStoreDir).snapshot()
      const runningRecord = reloaded.shortDownloads.find((item) => item.id === 'short-1') || {}
      const doneRecord = reloaded.shortDownloads.find((item) => item.id === 'short-2') || {}
      check(
        '下载记录：重启后仍在，未下完的标记为已中断',
        reloaded.shortDownloads.length === 2 &&
          runningRecord.status === 'interrupted' &&
          doneRecord.status === 'done' &&
          doneRecord.savedPath === video,
        JSON.stringify(reloaded.shortDownloads.map((item) => [item.id, item.status])),
      )
      check(
        '下载记录：音乐记录重启后仍在且按时间新的在前',
        reloaded.musicDownloads.length === 2 &&
          reloaded.musicDownloads[0].id === 'music-2' &&
          reloaded.musicDownloads[1].id === 'music-1',
        JSON.stringify(reloaded.musicDownloads.map((item) => item.id)),
      )

      const fileDeleted = removeFileInRoot(video, dlRoot)
      // 有的机器（沙箱 / 文件防护软件）会静默拦掉 Electron 进程内的删除：先自检本机能不能真删，
      // 能删就断言「文件与空目录都没了」；不能删则要求删除逻辑老实返回失败和原因（绝不假装成功）。
      const delProbe = path.join(dlRoot, `del-probe-${process.pid}.txt`)
      fs.writeFileSync(delProbe, 'x')
      try {
        fs.rmSync(delProbe, { force: true })
      } catch {
        /* 记在下面的判定里 */
      }
      const deletesWork = !fs.existsSync(delProbe)
      const videoGone = deletesWork ? await waitFor(() => !fs.existsSync(video), 5000, 200) : false
      const dirGone = deletesWork ? await waitFor(() => !fs.existsSync(path.dirname(video)), 3000, 200) : false
      const honestFailure = fileDeleted.removed === false && Boolean(fileDeleted.error)
      check(
        '下载记录：删记录时文件一起删掉，空的剧名文件夹也清掉',
        deletesWork ? fileDeleted.removed === true && Boolean(videoGone && dirGone) : honestFailure,
        JSON.stringify({
          ...fileDeleted,
          deletesWork,
          videoGone,
          dirGone,
          note: deletesWork ? '' : '本机 Electron 进程内删除被拦截，改为校验「老实报错」而不是假装成功',
          entries: fs.existsSync(path.dirname(video)) ? fs.readdirSync(path.dirname(video)) : [],
        }),
      )

      const outsideDir = path.join(app.getPath('userData'), `smoke-dl-outside-${process.pid}`)
      fs.mkdirSync(outsideDir, { recursive: true })
      const decoy = path.join(outsideDir, 'keep.txt')
      fs.writeFileSync(decoy, 'keep')
      const outside = removeFileInRoot(decoy, dlRoot)
      check(
        '下载记录：拒绝删除下载目录外的文件',
        outside.removed === false && Boolean(outside.error) && fs.existsSync(decoy),
        JSON.stringify(outside),
      )

      const remover = new Store(dlStoreDir)
      const leftShort = remover.removeShortDownload('short-2')
      const leftMusic = remover.removeMusicDownload('music-1')
      check(
        '下载记录：单条删除只删这一条',
        leftShort.length === 1 && leftShort[0].id === 'short-1' && leftMusic.length === 1 && leftMusic[0].id === 'music-2',
        JSON.stringify({ leftShort: leftShort.map((item) => item.id), leftMusic: leftMusic.map((item) => item.id) }),
      )
      try {
        fs.rmSync(outsideDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 })
      } catch {
        /* 临时目录清理失败（杀软占用）不影响自检结论 */
      }
    } finally {
      for (const dir of [dlRoot, dlStoreDir]) {
        try {
          fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 120 })
        } catch {
          /* 清理失败不影响自检结论 */
        }
      }
    }
  }

  // ---- 3.3 选集 / 下载的纯逻辑 ----
  const series = require('./series')
  const { parsePlaylist, sanitizeFileName } = require('./download')
  const objectText = 'window.__X__ = {"a":{"b":"}{"},"c":[1,2],"d":"x\\"y"} ;tail'
  const parsedObject = JSON.parse(series.sliceJsonObject(objectText, objectText.indexOf('{')))
  check(
    '选集：内嵌 JSON 截取（花括号/转义）',
    parsedObject.a.b === '}{' && parsedObject.d === 'x"y' && parsedObject.c.length === 2,
    JSON.stringify(parsedObject),
  )
  const fakeYouku = {
    pageMap: { extra: { videoId: 'v1' } },
    moduleList: [
      {
        title: '选集',
        type: 10013,
        itemList: [
          { title: '测试剧 第1集', stage: 1, action: { value: 'v1', extra: { showId: 's1' } } },
          { title: '测试剧 第2集', stage: 2, action: { value: 'v2', extra: { showId: 's1' } } },
          { title: '相关推荐剧', stage: 9, action: { value: 'v9', extra: { showId: 's2' } } },
        ],
      },
    ],
  }
  const youku = series.youkuEpisodesFromData(fakeYouku)
  check('选集：优酷过滤相关推荐', youku.episodes.length === 2 && youku.showId === 's1', JSON.stringify(youku))
  const playlist = parsePlaylist(
    '#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI="k.bin",IV=0x000102030405060708090a0b0c0d0e0f\n#EXTINF:2,\na.ts\n#EXTINF:2,\nb.ts\n#EXT-X-ENDLIST',
    'https://example.test/a.m3u8',
  )
  check(
    '下载：HLS 播放列表解析',
    playlist.segments.length === 2 && playlist.key?.uri === 'https://example.test/k.bin' && !playlist.encryptedUnsupported,
    JSON.stringify({ segments: playlist.segments, key: playlist.key }),
  )
  const badName = sanitizeFileName('剧 第1集 <a>:b?.ts')
  check('下载：文件名清洗', !/[<>:"/\\|?*]/.test(badName), badName)
  const unsupported = await series.resolveSeries({ url: 'https://example.com/not-video' })
  check('选集：不支持的平台返回明确错误', unsupported.ok === false && /平台/.test(unsupported.error || ''), JSON.stringify(unsupported))

  // ---- 3.4 资源站剧名匹配 / 解析失败判定 ----
  const titlematch = require('./titlematch')
  const movieInfo = titlematch.parseTitleInfo(
    '九年青春，终极一战！_动漫_高清完整版视频在线观看 斗破苍穹剧场版 双帝之战',
  )
  check(
    '资源站：从「标语_分类_剧名」标题里拆出真实剧名',
    movieInfo.names.includes('斗破苍穹剧场版 双帝之战') && movieInfo.names.includes('斗破苍穹剧场版'),
    JSON.stringify(movieInfo.names),
  )
  const movieMatch = titlematch.matchCmsList(
    [{ vod_name: '斗破苍穹剧场版 双帝之战?', vod_play_url: '第01集$https://example.test/a.m3u8' }],
    movieInfo.names,
  )
  check(
    '资源站：剧名多一个「?」也能匹配',
    movieMatch.mode === 'exact' && movieMatch.items.length === 1,
    JSON.stringify(movieMatch),
  )
  const moviePick = titlematch.pickCmsStream(movieMatch.items[0].vod_play_url, 0, { movie: true })
  check('资源站：剧场版没有集数也能取正片', /example\.test/.test(moviePick.url), JSON.stringify(moviePick))
  const cmsSeriesUrl = Array.from({ length: 8 }, (_, i) => `第0${i + 1}集$https://example.test/${i + 1}.m3u8`).join('#')
  check(
    '资源站：剧集按集数精确取流，不串集',
    titlematch.pickCmsStream(cmsSeriesUrl, 5).url.endsWith('/5.m3u8') &&
      titlematch.pickCmsStream(cmsSeriesUrl, 0).url === '',
    JSON.stringify({ five: titlematch.pickCmsStream(cmsSeriesUrl, 5), zero: titlematch.pickCmsStream(cmsSeriesUrl, 0) }),
  )
  const reportParseResult = await window.webContents.executeJavaScript(
    "window.desktop.reportParse({ result: 'ok', platform: '测试', lineKind: 'cms', url: 'https://v.qq.com/x/cover/a/b.html' })",
  )
  check('埋点：解析结果上报接口可用', reportParseResult?.ok === true, JSON.stringify(reportParseResult))


  // 渲染层：选集条渲染 / 高亮
  const seriesBar = await window.webContents.executeJavaScript(`(() => {
    const fake = {
      platform: 'mgtv',
      title: '烟雾测试剧',
      seriesKey: 'smoke:series',
      episodes: [1, 2, 3].map((n) => ({ label: '第' + n + '集', title: '烟雾测试剧 第' + n + '集', url: 'https://www.mgtv.com/b/1/' + n + '.html', index: n })),
    }
    window.__app.getState().currentVideoUrl = 'https://www.mgtv.com/b/1/2.html'
    window.__app.showSeries(fake)
    const bar = document.querySelector('#episode-bar')
    const active = document.querySelector('#episode-list .episode-item.active')
    const result = {
      hidden: bar.hidden,
      count: document.querySelectorAll('#episode-list .episode-item').length,
      active: active ? active.textContent : '',
      name: document.querySelector('#episode-series-name').textContent,
    }
    window.__app.showSeries(null)
    window.__app.getState().currentVideoUrl = ''
    return JSON.stringify(result)
  })()`)
  const barState = JSON.parse(seriesBar)
  check(
    '选集条：渲染并高亮当前集',
    barState.hidden === false && barState.count === 3 && barState.active.includes('第2集') && barState.name === '烟雾测试剧',
    seriesBar,
  )

  // 渲染层：历史按平台分组 / 搜索
  const groupedHistory = await window.webContents.executeJavaScript(`(async () => {
    const base = 'https://www.iqiyi.com/v_smoke_group_'
    await window.desktop.addHistory({ url: base + '1.html', title: '分组测试剧A 第1集', episode: '第1集' })
    const list = await window.desktop.addHistory({ url: base + '2.html', title: '分组测试剧B 第1集', episode: '第1集' })
    window.__app.getState().config.history = list
    const sort = document.querySelector('#history-sort')
    sort.value = 'grouped'
    sort.dispatchEvent(new Event('change'))
    const groups = document.querySelectorAll('#history-list .history-group').length
    const items = document.querySelectorAll('#history-list .history-item').length
    const input = document.querySelector('#history-search-input')
    input.value = 'zzz-not-exist'
    input.dispatchEvent(new Event('input'))
    const empty = document.querySelector('#history-list .empty-row')?.textContent || ''
    input.value = ''
    input.dispatchEvent(new Event('input'))
    sort.value = 'recent'
    sort.dispatchEvent(new Event('change'))
    await window.desktop.removeHistory(base + '1.html')
    await window.desktop.removeHistory(base + '2.html')
    return JSON.stringify({ groups, items, empty })
  })()`)
  const grouped = JSON.parse(groupedHistory)
  check(
    '观看历史：按平台分组 + 搜索无结果提示',
    grouped.groups === 1 && grouped.items === 2 && grouped.empty.includes('没有匹配'),
    groupedHistory,
  )

  // 渲染层：音乐模式（五个平台 / 搜索 / 播放器 / 四个列表页签）
  const musicCheck = await window.webContents.executeJavaScript(`(async () => {
    window.__app.switchMode('music', { force: true })
    await new Promise((resolve) => setTimeout(resolve, 500))
    const result = {
      visible: !document.querySelector('#music-panel').hidden,
      cards: document.querySelectorAll('#music-platform-grid .music-platform-card').length,
      search: Boolean(document.querySelector('#music-search-input') && document.querySelector('#music-search-btn')),
      player: Boolean(document.querySelector('#music-player') && document.querySelector('#music-audio')),
      tabs: document.querySelectorAll('#music-tabs button[data-mtab]').length,
      hasApi: typeof window.desktop.musicSearch === 'function' && typeof window.desktop.musicDownload === 'function',
    }
    window.__app.switchMode('long', { force: true })
    return JSON.stringify(result)
  })()`)
  const music = JSON.parse(musicCheck)
  check(
    '音乐模式：5 个平台 / 搜索 / 播放器 / 记录与收藏',
    music.visible && music.cards === 5 && music.search && music.player && music.tabs === 4 && music.hasApi,
    musicCheck,
  )

  // 短视频历史与长视频历史分开存
  const shortHistoryCheck = await window.webContents.executeJavaScript(`(async () => {
    const entry = { url: 'https://v.douyin.com/smoke-short/', platform: 'douyin', platformName: '抖音', title: '烟雾短视频', author: '测试', duration: 12 }
    const shortList = await window.desktop.shortHistoryAdd(entry)
    const config = await window.desktop.getConfig()
    const result = {
      shortCount: shortList.filter((item) => item.url === entry.url).length,
      longCount: config.history.filter((item) => item.url === entry.url).length,
      title: shortList.find((item) => item.url === entry.url)?.title || '',
    }
    await window.desktop.shortHistoryRemove(entry.url)
    return JSON.stringify(result)
  })()`)
  const shortHistory = JSON.parse(shortHistoryCheck)
  check(
    '短视频历史：和长视频历史分开保存',
    shortHistory.shortCount === 1 && shortHistory.longCount === 0 && shortHistory.title === '烟雾短视频',
    shortHistoryCheck,
  )

  // 渲染层：图文教程入口 / 章节 / 图片
  const guideCheck = await window.webContents.executeJavaScript(`(async () => {
    document.querySelector('#btn-guide').click()
    await new Promise((resolve) => setTimeout(resolve, 600))
    const modal = document.querySelector('#guide-modal')
    const open = Boolean(modal) && !modal.hidden
    const sections = document.querySelectorAll('#guide-content .guide-section').length
    const navs = document.querySelectorAll('#guide-nav button[data-guide]').length
    const images = Array.from(document.querySelectorAll('#guide-content img'))
    const loaded = images.filter((img) => img.complete && img.naturalWidth > 0).length
    const missing = images.filter((img) => img.complete && img.naturalWidth === 0).map((img) => img.getAttribute('src'))
    document.querySelector('#guide-close').click()
    return JSON.stringify({ open, sections, navs, images: images.length, loaded, missing })
  })()`)
  const guide = JSON.parse(guideCheck)
  check(
    '图文教程：入口 / 章节 / 配图加载',
    guide.open === true && guide.sections >= 9 && guide.navs >= 10 && guide.images >= 9 && guide.loaded === guide.images,
    guideCheck,
  )

  // ---- 3.3 投屏：渲染层入口 / 设备列表 ----
  const castUiCheck = await window.webContents.executeJavaScript(`(() => {
    const button = document.querySelector('#btn-cast')
    const modal = document.querySelector('#cast-modal')
    const input = document.querySelector('#cast-url')
    return JSON.stringify({
      button: Boolean(button),
      disabled: button ? button.disabled : null,
      dimmed: button ? button.classList.contains('is-disabled') : null,
      modal: Boolean(modal),
      hidden: modal ? modal.hidden : null,
      readonly: input ? input.readOnly : null,
      shortEntry: Boolean(document.querySelector('#short-cast')),
      qr: Boolean(document.querySelector('#cast-qr')),
      sniffApi: typeof window.desktop.castSniff === 'function',
      qrApi: typeof window.desktop.castQr === 'function',
      source: window.__app.currentCastSource(),
    })
  })()`)
  const castUi = JSON.parse(castUiCheck)
  check(
    '投屏：入口与弹窗就绪（无视频时按钮置灰、点击提示）',
    castUi.button === true &&
      castUi.disabled === false &&
      castUi.dimmed === true &&
      castUi.modal === true &&
      castUi.hidden === true &&
      castUi.readonly === true &&
      castUi.shortEntry === true &&
      castUi.qr === true &&
      castUi.sniffApi === true &&
      castUi.qrApi === true &&
      castUi.source === null,
    castUiCheck,
  )

  const castDevicesCheck = await window.webContents.executeJavaScript(`(() => {
    window.__app.showCastDevices([
      { id: 'uuid:tv1', name: '客厅电视', model: 'MiTV', manufacturer: 'Xiaomi', host: '192.168.1.23' },
      { id: 'uuid:box1', name: '投影仪', model: '', manufacturer: '', host: '192.168.1.30' },
    ])
    const items = Array.from(document.querySelectorAll('#cast-devices .cast-device'))
    const names = items.map((item) => item.querySelector('.cast-device-name').textContent)
    const status = document.querySelector('#cast-scan-status').textContent
    window.__app.showCastDevices([])
    return JSON.stringify({ count: items.length, names, status })
  })()`)
  const castDevices = JSON.parse(castDevicesCheck)
  check(
    '投屏：设备列表渲染',
    castDevices.count === 2 && castDevices.names.join(',') === '客厅电视,投影仪' && castDevices.status.includes('2'),
    castDevicesCheck,
  )

  // ---- 3.6 清晰度补齐（短视频：360P / 720P → 1080P / 4K，云端 AI 超分）----
  const enhance = require('./enhance')
  const { SHORT_PLATFORMS: SHORT_LIST } = require('./shortvideo')
  const planPortrait = enhance.planEnhance({ width: 720, height: 1280, target: '1080p' })
  check(
    '补齐：竖屏 720P 补到 1080P（短边 1080，长边等比）',
    planPortrait.skip === false && planPortrait.width === 1080 && planPortrait.height === 1920,
    JSON.stringify(planPortrait),
  )
  const plan4k = enhance.planEnhance({ width: 1280, height: 720, target: '4k' })
  check(
    '补齐：横屏 720P 补到 4K（3840×2160）',
    plan4k.skip === false && plan4k.width === 3840 && plan4k.height === 2160,
    JSON.stringify(plan4k),
  )
  const planSkip = enhance.planEnhance({ width: 1080, height: 1920, target: '1080p' })
  check(
    '补齐：源片已经是 1080P 就跳过，不重复处理',
    planSkip.skip === true && /不需要/.test(planSkip.reason || ''),
    JSON.stringify(planSkip),
  )
  const planTooLong = enhance.planEnhance({ width: 720, height: 1280, duration: 901, target: '1080p' })
  check(
    '补齐：超过 10 分钟直接拦下（云端硬限制，不截断）',
    planTooLong.ok === false && /10 分钟/.test(planTooLong.error || ''),
    JSON.stringify(planTooLong),
  )
  check(
    '补齐：五个短视频平台都登记了补齐能力（B 站原生 4K 默认不补）',
    SHORT_LIST.length === 5 &&
      SHORT_LIST.every(
        (item) =>
          item.enhance &&
          item.enhance.note &&
          (!item.enhance.target || Boolean(enhance.normalizeTarget(item.enhance.target))),
      ),
    SHORT_LIST.map((item) => `${item.key}:${item.enhance?.target || 'off'}`).join(','),
  )

  const enhanceUiCheck = await window.webContents.executeJavaScript(`(async () => {
    const select = document.querySelector('#short-enhance-target')
    let status = null
    try { status = await window.desktop.enhanceStatus() } catch (error) { status = { available: false, error: String((error && error.message) || error) } }
    return JSON.stringify({
      select: Boolean(select),
      options: select ? Array.from(select.options).map((option) => option.value) : [],
      button: Boolean(document.querySelector('#short-enhance-download')),
      panel: Boolean(document.querySelector('#short-enhance-list')),
      hint: Boolean(document.querySelector('#short-enhance-hint')),
      api: typeof window.desktop.enhanceStart === 'function',
      cloud: Boolean(status && status.cloud),
      hintPath: (status && status.hintPath) || '',
      hasDoubao: Boolean(status && typeof status.hasDoubao === 'boolean'),
      pick: Boolean(document.querySelector('#short-enhance-pick')),
      rescan: Boolean(document.querySelector('#short-enhance-rescan')),
      help: Boolean(document.querySelector('#short-enhance-help')),
      note: (status && status.note) || '',
    })
  })()`)
  const enhanceUi = JSON.parse(enhanceUiCheck)
  check(
    '补齐：界面有 1080P / 4K 入口，状态显示云端画质环境，并带手动指定 / 重新检测入口',
    enhanceUi.select === true &&
      enhanceUi.options.join(',') === ',1080p,4k' &&
      enhanceUi.button === true &&
      enhanceUi.panel === true &&
      enhanceUi.hint === true &&
      enhanceUi.api === true &&
      enhanceUi.cloud === true &&
      enhanceUi.hintPath.includes('sandbox_envs_dir') &&
      enhanceUi.hasDoubao === true &&
      enhanceUi.pick === true &&
      enhanceUi.rescan === true &&
      enhanceUi.help === true,
    enhanceUiCheck,
  )

  // mediakit-cli 不随安装包分发：安装目录与 PATH 的候选要能命中（沙箱目录的枚举由单测覆盖）
  const cliList = enhance.cliCandidates({
    env: { LOCALAPPDATA: '', PATH: 'C:\\bin' },
    appPath: 'C:\\App',
  })
  const cliLower = cliList.map((item) => item.replace(/\\/g, '/').toLowerCase())
  check(
    '补齐：mediakit-cli 探测覆盖安装目录 / PATH',
    cliLower.includes('c:/app/mediakit/mediakit-cli.exe') &&
      cliLower.includes('c:/bin/mediakit-cli.exe') &&
      cliLower.includes('mediakit-cli'),
    cliLower.slice(0, 4).join(' , '),
  )

  // ---- 3.7 更新日志：升级后第一次进入自动弹一次 ----
  const whatsNewCheck = await window.webContents.executeJavaScript(`(async () => {
    const info = await window.desktop.info()
    const config = await window.desktop.getConfig()
    const list = Array.isArray(window.APP_CHANGELOG) ? window.APP_CHANGELOG : []
    return JSON.stringify({
      modal: Boolean(document.querySelector('#changelog-modal')),
      api: typeof window.__app?.maybeShowWhatsNew === 'function',
      seen: typeof config.lastSeenVersion === 'string',
      latest: list[0]?.version || '',
      version: info.version || '',
      items: Array.isArray(list[0]?.items) ? list[0].items.length : 0,
    })
  })()`)
  const whatsNew = JSON.parse(whatsNewCheck)
  check(
    '更新日志：首启弹窗入口 + 当前版本有更新条目',
    whatsNew.modal === true &&
      whatsNew.api === true &&
      whatsNew.seen === true &&
      whatsNew.latest === whatsNew.version &&
      whatsNew.items >= 3,
    whatsNewCheck,
  )

  // ---- 3.5 在线解析链路（可选，需要外网）----
  if (process.env.CHANGSPIN_SMOKE_ONLINE === '1') {
    const sample = 'https://www.iqiyi.com/v_b13ju3xx7s.html?lt=2'
    const parsed = await window.webContents.executeJavaScript(
      `window.desktop.parse({ url: ${JSON.stringify(sample)}, lineId: 'builtin-77flv' })`,
    )
    check('在线线路返回解析页', parsed?.ok === true && parsed.kind === 'page', JSON.stringify(parsed).slice(0, 180))
    if (parsed?.ok) {
      const loaded = await window.webContents.executeJavaScript(`new Promise((resolve) => {
        const wv = document.querySelector('#parse-view')
        const timer = setTimeout(() => resolve({ ok: false, error: '30s timeout' }), 30000)
        const done = () => { clearTimeout(timer); resolve({ ok: true, url: wv.getURL() }) }
        const fail = (event) => {
          if (!event.isMainFrame || event.errorCode === -3) return
          clearTimeout(timer)
          resolve({ ok: false, error: event.errorDescription || String(event.errorCode) })
        }
        wv.addEventListener('did-finish-load', done, { once: true })
        wv.addEventListener('did-fail-load', fail)
        wv.src = ${JSON.stringify(parsed.url)}
      })`)
      check('解析页在内置浏览器中打开', loaded?.ok === true, JSON.stringify(loaded).slice(0, 180))
      if (process.env.CHANGSPIN_SMOKE_SHOT) {
        window.showInactive()
        await window.webContents.executeJavaScript(
          "['empty','loading','error','video'].forEach((id) => { document.querySelector('#view-' + id).hidden = true }); document.querySelector('#view-webview').hidden = false",
        )
        await new Promise((resolve) => setTimeout(resolve, 4000))
        const pageInfo = await window.webContents.executeJavaScript(`(async () => {
          const wv = document.querySelector('#parse-view')
          const info = { url: '', title: '', text: '', frames: 0 }
          try { info.url = wv.getURL() } catch {}
          try { info.title = wv.getTitle() } catch {}
          try { info.ua = await wv.executeJavaScript('navigator.userAgent') } catch (e) { info.ua = 'ERR ' + e.message }
          try { info.frames = wv.getWebContentsId ? (wv.isLoading() ? -1 : 0) : 0 } catch {}
          try { info.text = String(await wv.executeJavaScript('document.body ? document.body.innerText.slice(0, 300) : "(no body)"')) } catch (e) { info.text = 'ERR ' + e.message }
          try {
            info.dom = await wv.executeJavaScript("({ htmlLen: document.documentElement.innerHTML.length, videos: [...document.querySelectorAll('video')].map(function (v) { return v.src || '' }), iframes: [...document.querySelectorAll('iframe')].map(function (f) { return f.src || '' }) })")
          } catch (e) { info.dom = { error: String(e.message) } }
          return info
        })()`)
        const domOk = Boolean(
          pageInfo.dom &&
            (pageInfo.dom.htmlLen > 800 ||
              (Array.isArray(pageInfo.dom.videos) && pageInfo.dom.videos.length) ||
              (Array.isArray(pageInfo.dom.iframes) && pageInfo.dom.iframes.length)),
        )
        check('解析页 DOM 正常', domOk, JSON.stringify(pageInfo.dom).slice(0, 300))
        check('解析页使用普通浏览器 UA', /Edg\//.test(String(pageInfo.ua || '')) && !/Electron/i.test(String(pageInfo.ua || '')), String(pageInfo.ua).slice(0, 80))
        try {
          const wvId = await window.webContents.executeJavaScript("document.querySelector('#parse-view').getWebContentsId()")
          const wvContents = webContents.fromId(wvId)
          const frames = wvContents.mainFrame.framesInSubtree
          const reports = []
          for (const frame of frames.slice(1)) {
            try {
              const result = await frame.executeJavaScript(
                '({ title: document.title, hasVideo: Boolean(document.querySelector("video")), textLen: document.body ? document.body.innerText.length : 0 })',
              )
              reports.push({ url: frame.url, ...result })
            } catch (error) {
              reports.push({ url: frame.url, error: String(error?.message || error).slice(0, 80) })
            }
          }
          check('解析页内嵌播放器已加载', reports.some((item) => item.hasVideo || item.textLen > 0), JSON.stringify(reports).slice(0, 400))
        } catch (error) {
          check('解析页内嵌播放器已加载', false, String(error?.message || error).slice(0, 160))
        }
        try {
          const image = await window.webContents.capturePage()
          const parseShot = process.env.CHANGSPIN_SMOKE_SHOT.replace(/\.png$/i, '-parse.png')
          fs.writeFileSync(parseShot, image.toPNG())
          check('解析页截图已保存', true, parseShot)
        } catch (error) {
          check('解析页截图已保存', false, String(error?.message || error))
        }
        try {
          const inner = await window.webContents.executeJavaScript(
            "(async () => { const wv = document.querySelector('#parse-view'); const img = await wv.capturePage(); return img.toDataURL() })()",
          )
          const base64 = String(inner || '').replace(/^data:image\/png;base64,/, '')
          const innerShot = process.env.CHANGSPIN_SMOKE_SHOT.replace(/\.png$/i, '-webview.png')
          fs.writeFileSync(innerShot, Buffer.from(base64, 'base64'))
          check('webview 自身截图已保存', true, innerShot)
        } catch (error) {
          check('webview 自身截图已保存', false, String(error?.message || error))
        }
      }
      try {
        window.webContents.executeJavaScript("document.querySelector('#parse-view').stop()")
      } catch {
        /* 忽略 */
      }
    }
  }

  // ---- 4. 截图（可选） ----
  const shotPath = process.env.CHANGSPIN_SMOKE_SHOT
  if (shotPath) {
    window.showInactive()
    await new Promise((resolve) => setTimeout(resolve, 900))
    try {
      const image = await window.webContents.capturePage()
      fs.mkdirSync(path.dirname(shotPath), { recursive: true })
      fs.writeFileSync(shotPath, image.toPNG())
      check('界面截图已保存', true, shotPath)
    } catch (error) {
      check('界面截图已保存', false, String(error?.message || error))
    }
  }

  const failed = checks.filter((item) => !item.ok).length
  return { checks, failed, passed: checks.length - failed }
}

module.exports = { runSmoke }
