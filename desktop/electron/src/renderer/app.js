(() => {
  'use strict'

  // 与主进程 platforms.js 保持一致的精简版
  const PLATFORMS = [
    { key: 'iqiyi', name: '爱奇艺', color: '#00d95f', hosts: ['iqiyi.com', 'iq.com'], home: 'https://www.iqiyi.com/', icon: 'assets/platform-iqiyi.png' },
    { key: 'qq', name: '腾讯视频', color: '#2b8cff', hosts: ['v.qq.com', 'qq.com'], home: 'https://v.qq.com/', icon: 'assets/platform-qq.png' },
    { key: 'youku', name: '优酷', color: '#35a6ff', hosts: ['youku.com', 'tudou.com'], home: 'https://www.youku.com/', icon: 'assets/platform-youku.png' },
    { key: 'mgtv', name: '芒果TV', color: '#ff8a1f', hosts: ['mgtv.com'], home: 'https://www.mgtv.com/', icon: 'assets/platform-mgtv.png' },
  ]

  // 与主进程 shortvideo.js 保持一致；图标使用各平台官方 App 图标
  const SHORT_PLATFORMS = [
    { key: 'douyin', name: '抖音', short: '抖', color: '#ff2d55', hosts: ['douyin.com', 'iesdouyin.com'], home: 'https://www.douyin.com/', partition: 'persist:short-douyin', hint: 'v.douyin.com/xxx', icon: 'assets/platform-douyin.png' },
    { key: 'bilibili', name: '哔哩哔哩', short: 'B', color: '#fb7299', hosts: ['bilibili.com', 'b23.tv', 'bili2233.cn'], home: 'https://www.bilibili.com/', partition: 'persist:short-bilibili', hint: 'b23.tv/xxx 或 BV号', icon: 'assets/platform-bilibili.png' },
    { key: 'acfun', name: 'AcFun', short: 'A', color: '#fd4c5d', hosts: ['acfun.cn', 'aixifan.com'], home: 'https://www.acfun.cn/', partition: 'persist:short-acfun', hint: 'acfun.cn/v/acxxxxx', icon: 'assets/platform-acfun.png' },
    { key: 'hongguo', name: '红果短剧', short: '果', color: '#ff6a3d', hosts: ['hongguoduanju.com', 'novelquickapp.com'], home: 'https://hongguoduanju.com/', partition: 'persist:short-hongguo', hint: 'hongguoduanju.com/detail?series_id=', icon: 'assets/platform-hongguo.png' },
    { key: 'kuaishou', name: '快手', short: '快', color: '#ff7700', hosts: ['kuaishou.com', 'kuaishouapp.com', 'gifshow.com'], home: 'https://www.kuaishou.com/', partition: 'persist:short-kuaishou', hint: 'v.kuaishou.com/xxx', icon: 'assets/platform-kuaishou.png' },
  ]

  const SEARCH_URLS = {
    iqiyi: (q) => `https://so.iqiyi.com/so/q_${encodeURIComponent(q)}`,
    qq: (q) => `https://v.qq.com/x/search/?q=${encodeURIComponent(q)}`,
    youku: (q) => `https://so.youku.com/search_video/q_${encodeURIComponent(q)}`,
    mgtv: (q) => `https://so.mgtv.com/so?k=${encodeURIComponent(q)}`,
    douyin: (q) => `https://www.douyin.com/search/${encodeURIComponent(q)}?type=video`,
    bilibili: (q) => `https://search.bilibili.com/all?keyword=${encodeURIComponent(q)}`,
    acfun: (q) => `https://www.acfun.cn/search?keyword=${encodeURIComponent(q)}`,
    hongguo: (q) => `https://hongguoduanju.com/search?query=${encodeURIComponent(q)}`,
    kuaishou: (q) => `https://www.kuaishou.com/search/video?searchKey=${encodeURIComponent(q)}`,
  }

  // 音乐平台：登录与限制弹窗、登录入口共用；图标与主进程 music.js 的清单一致
  const MUSIC_PLATFORMS = [
    { key: 'kuwo', name: '酷我音乐', short: '酷我', color: '#ffc233', icon: 'assets/platform-kuwo.png', note: '会员 / 版权歌曲可能只给试听；没有会员时自动换源到同名歌曲' },
    { key: 'kugou', name: '酷狗音乐', short: '酷狗', color: '#2ca2ff', icon: 'assets/platform-kugou.png', note: '部分 VIP / 版权歌曲需要登录；没有会员时自动换源' },
    { key: 'qqmusic', name: 'QQ音乐', short: 'QQ', color: '#31c27c', icon: 'assets/platform-qqmusic.png', note: '部分 VIP / 版权歌曲需要登录；没有会员时自动换源' },
    { key: 'netease', name: '网易云音乐', short: '网易云', color: '#ff5a5f', icon: 'assets/platform-netease.png', note: '部分 VIP / 版权歌曲需要登录；歌词缺失时会自动补全' },
    { key: 'qishui', name: '汽水音乐', short: '汽水', color: '#ff7a45', icon: 'assets/platform-qishui.png', note: '网页版不开放搜索、不支持登录；请在汽水 App 复制分享链接再解析，通常只有 30 秒试听' },
  ]

  // 各平台「需要登录 / 特殊限制」的提前说明；登录状态由主进程读 Cookie 判断
  const LOGIN_NOTES = {
    iqiyi: { name: '爱奇艺', note: 'VIP / 付费 / 云影院 / 超前点播需登录会员或购买；免费内容不受影响' },
    qq: { name: '腾讯视频', note: 'VIP / 付费 / 云影院 / 超前点播需登录会员或购买；免费内容不受影响' },
    youku: { name: '优酷', note: 'VIP / 付费内容需登录会员或购买；免费内容不受影响' },
    mgtv: { name: '芒果TV', note: '需要中国大陆网络；VIP 需登录会员；境外网络会提示地区限制' },
    bilibili: { name: '哔哩哔哩', note: '登录后通常可下 1080P（音视频分离流，下载时自动合并成 MP4，不需要 ffmpeg）；1080P60 / 4K 暂不支持' },
    douyin: { name: '抖音', note: '部分作品 / 高画质需登录；触发风控时先登录再解析' },
    kuaishou: { name: '快手', note: '网页有反爬，部分视频需登录；优先用隐藏窗口嗅探直链' },
    acfun: { name: 'AcFun', note: '高码率 / 会员视频可能需要登录；HLS 会自动转 MP4' },
    hongguo: { name: '红果短剧', note: '网页版仅开放前 3 集；完整分集需登录或使用红果 App' },
  }

  const LOGIN_WARNINGS = {
    long: {
      iqiyi: '爱奇艺未登录：VIP / 付费 / 云影院内容可能只有试看；需要时先点平台卡片登录会员',
      qq: '腾讯视频未登录：VIP / 付费 / 云影院内容可能只有试看；需要时先点平台卡片登录会员',
      youku: '优酷未登录：VIP / 付费内容可能只有试看；需要时先点平台卡片登录会员',
      mgtv: '芒果TV 未登录：VIP 内容会受限；另外需要中国大陆网络，境外会提示地区限制',
    },
    short: {
      hongguo: '红果未登录：网页版只开放前 3 集；完整分集需要登录或使用红果 App',
      douyin: '抖音未登录：部分作品 / 高画质可能拿不到；可先点平台卡片登录后再解析',
      kuaishou: '快手未登录：部分视频可能解析失败；可先登录后再试',
      acfun: 'AcFun 未登录：高码率 / 会员视频可能不可用',
    },
  }

  const icons = {
    play: '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor"/></svg>',
  }

  const state = {
    info: null,
    config: null,
    currentLineId: '',
    currentVideoUrl: '',
    lastResult: null,
    lineStatus: {},
    running: false,
    runToken: 0,
    hls: null,
    webviewPending: null,
    draftLines: null,
    fullscreen: false,
    fullscreenHinted: false,
    pendingTitle: '',
    pendingEpisode: '',
    currentTitle: '',
    currentEpisode: '',
    resumeAt: 0,
    runWatchdog: null,
    browsers: new Map(),
    browserKey: '',
    browserOpen: false,
    browserAutoParse: true,
    series: null,
    seriesOrder: 'asc',
    seriesCollapsed: false,
    seriesLoading: false,
    seriesPending: new Map(),
    autoNext: true,
    autoNextHandledFor: '',
    playerPollTimer: null,
    playerPollBusy: false,
    lastWebviewSave: 0,
    lastWebviewProgress: 0,
    webviewPlaying: false,
    playerPrefs: { rate: 1, volume: 1, muted: false },
    lastError: '',
    errorCount: 0,
    guideNavTimer: 0,
    guideMode: 'image',
    guideVideoId: '',
    historySort: 'recent',
    historyQuery: '',
    historyCollapsed: new Set(),
    lineHealth: {},
    hideDeadLines: false,
    lineHealthRunning: false,
    downloadId: '',
    downloadRunning: false,
    downloadPercent: 0,
    finishedDownloads: new Map(),
    trialTipFor: '',
    // ---------------- 短视频 ----------------
    mode: 'long',
    shortResult: null,
    shortBusy: false,
    shortQualityIndex: 0,
    shortQueue: [],
    shortQueueRunning: false,
    shortSelected: new Set(),
    shortActiveDownload: '',
    shortWaiters: new Map(),
    shortFinished: new Map(),
    shortHistory: [],
    shortStage: 'empty',
    shortBatch: {
      open: false,
      tab: 'fav',
      loading: false,
      error: '',
      overview: null,
      spaceLoading: false,
      spaceError: '',
      spaceInput: '',
      space: null,
      linkLoading: false,
      linkError: '',
      linkInput: '',
      source: null,
      list: null,
      itemsLoading: false,
      itemsError: '',
      selected: new Set(),
      itemState: new Map(),
      itemError: new Map(),
      resolve: { running: false, done: 0, total: 0, failed: 0, current: '' },
    },
    // ---------------- 登录状态提示 ----------------
    authStatus: {},
    loginHinted: new Set(),
    // ---------------- 投屏（电视 / 大屏） ----------------
    cast: {
      devices: [],
      scanning: false,
      busy: false,
      casting: false,
      deviceId: '',
      deviceName: '',
      transportState: '',
      position: 0,
      duration: 0,
      pageUrl: '',
      pageOnly: false,
      sniffing: false,
      source: null,
      error: '',
    },
  }

  const $ = (selector) => document.querySelector(selector)
  const $$ = (selector) => Array.from(document.querySelectorAll(selector))

  // ---------------------------------------------------------------------------
  // 工具
  // ---------------------------------------------------------------------------

  function detectPlatform(rawUrl) {
    let host = ''
    try {
      host = new URL(String(rawUrl).trim()).hostname.toLowerCase()
    } catch {
      return null
    }
    const platform = PLATFORMS.find((item) => item.hosts.some((h) => host === h || host.endsWith(`.${h}`)))
    return platform ? platform.key : null
  }

  function platformInfo(key) {
    return PLATFORMS.find((item) => item.key === key) || null
  }

  // 平台专属线路（芒果 / 腾讯 / 爱奇艺 / 优酷原生解析）只能处理对应平台的链接；
  // 用在别的平台链接上（例如「换线路」误切到芒果原生）只会白跑一趟并产生一条报错。
  function lineFitsPlatform(line, platformKey) {
    if (!line?.platform) return true
    if (!platformKey) return false
    return line.platform === platformKey
  }

  // 爱奇艺 / 优酷原生解析已确认失效（新版页面签名接口 / 匿名设备 -6004），不再参与自动换线
  function unsupportedNative(line) {
    return line?.kind === 'native' && (line.platform === 'iqiyi' || line.platform === 'youku')
  }

  function detectShortPlatform(rawUrl) {
    let host = ''
    try {
      host = new URL(String(rawUrl).trim()).hostname.toLowerCase()
    } catch {
      return null
    }
    const platform = SHORT_PLATFORMS.find((item) =>
      item.hosts.some((h) => host === h || host.endsWith(`.${h}`)),
    )
    return platform ? platform.key : null
  }

  function shortPlatformInfo(key) {
    return SHORT_PLATFORMS.find((item) => item.key === key) || null
  }

  // 只有真正的内容页才触发自动解析；平台首页 / 搜索页不算，否则一打开官网就会被弹回解析界面
  function detectShortVideoUrl(rawUrl) {
    let url = null
    try {
      url = new URL(String(rawUrl || ''))
    } catch {
      return null
    }
    const host = url.hostname.toLowerCase()
    const path = url.pathname
    if (host === 'v.douyin.com' || host.endsWith('.v.douyin.com')) return 'douyin'
    if (host.endsWith('douyin.com') || host.endsWith('iesdouyin.com')) {
      return /\/video\/\d+/.test(path) ||
        /\/note\/\d+/.test(path) ||
        /\/collection\/\d+/.test(path) ||
        /\/mix\/detail\/\d+/.test(path) ||
        url.searchParams.get('modal_id')
        ? 'douyin'
        : null
    }
    if (host === 'b23.tv' || host.endsWith('bili2233.cn')) return 'bilibili'
    if (host.endsWith('bilibili.com')) {
      return /\/video\/BV[0-9A-Za-z]{10}/.test(path) || /\/bangumi\/play\/(ep|ss)\d+/.test(path) ? 'bilibili' : null
    }
    if (host.endsWith('acfun.cn')) return /\/v\/ac\d+/.test(path) ? 'acfun' : null
    if (host.endsWith('hongguoduanju.com') || host.endsWith('novelquickapp.com')) {
      return (/\/detail/.test(path) && url.searchParams.get('series_id')) || /\/player\/\d+/.test(path) ? 'hongguo' : null
    }
    if (host === 'v.kuaishou.com' || host.endsWith('.v.kuaishou.com')) return 'kuaishou'
    if (host.endsWith('kuaishou.com')) return /\/short-video\/|\/fw\/photo\//.test(path) ? 'kuaishou' : null
    return null
  }

  // 内置浏览器里既可能是长视频页，也可能是短视频页
  function detectBrowserVideo(rawUrl) {
    return detectVideoPlatform(rawUrl) || detectShortVideoUrl(rawUrl)
  }

  function normalizeUrlText(raw) {
    let text = String(raw || '').trim()
    if (!text) return ''
    const match = text.match(/https?:\/\/[^\s"'<>，。、）)】]+/i)
    if (match) text = match[0]
    return text.replace(/[，。、；）)\]】]+$/, '')
  }

  function isHttpUrl(raw) {
    try {
      const url = new URL(String(raw || '').trim())
      return url.protocol === 'http:' || url.protocol === 'https:'
    } catch {
      return false
    }
  }

  function escapeHtml(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, (ch) => {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    })
  }

  function timeAgo(timestamp) {
    const diff = Date.now() - Number(timestamp || 0)
    if (diff < 60 * 1000) return '刚刚'
    if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
    if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`
    const date = new Date(Number(timestamp))
    return `${date.getMonth() + 1}-${String(date.getDate()).padStart(2, '0')}`
  }

  function cleanTitle(raw) {
    let text = String(raw || '')
      .replace(/\s+/g, ' ')
      .replace(/^【[^】]*】\s*/, '')
      .trim()
    if (!text) return ''
    text = text
      .replace(/\s*[-_|]\s*(爱奇艺|腾讯视频|优酷|芒果TV|芒果tv|在线观看|高清完整正版视频在线观看).*$/i, '')
      .replace(/\s*[-_|]\s*芒果TV.*$/i, '')
      .trim()
    if (!text || text.length < 2) return ''
    if (/在线视频网站|海量正版|高清完整正版|天生青春|腾讯视频$|爱奇艺$/i.test(text)) return ''
    return text.slice(0, 100)
  }

  function episodeOf(title) {
    const match = String(title || '').match(/(第\s*[0-9一二三四五六七八九十百千]+\s*[集期话回]|EP?\s*\d+|S\d+E\d+)/i)
    return match ? match[0].replace(/\s+/g, '') : ''
  }

  function historyTitle(item) {
    if (item.title) return item.title
    return `${item.platform || '视频'} · ${platformInfo(detectPlatform(item.url))?.name || '未命名'}`
  }

  function setStatus(text) {
    $('#status-text').textContent = text
  }

  function toast(message, kind = 'info', timeout = 3600) {
    const stack = $('#toast-stack')
    const node = document.createElement('div')
    node.className = `toast ${kind}`
    node.textContent = message
    stack.appendChild(node)
    const remove = () => {
      node.style.opacity = '0'
      node.style.transition = 'opacity .2s ease'
      setTimeout(() => node.remove(), 220)
    }
    node.addEventListener('click', remove)
    setTimeout(remove, timeout)
  }

  function formatSeconds(value) {
    const total = Math.max(0, Math.round(Number(value) || 0))
    if (!total) return ''
    const minutes = Math.floor(total / 60)
    const seconds = total % 60
    if (minutes >= 60) {
      const hours = Math.floor(minutes / 60)
      return `${hours} 小时 ${minutes % 60} 分`
    }
    if (minutes) return seconds ? `${minutes} 分 ${seconds} 秒` : `${minutes} 分`
    return `${seconds} 秒`
  }

  // 试看提示：平台对 付费 / 云影院 影片只下发几十秒到 5 分钟的试看流，
  // 第三方线路拿到后也会原样返回。这里明确告诉用户，并给出换线 / 官网观看入口。
  function showTrialTip(seconds, lineName = '') {
    const tip = $('#trial-tip')
    if (!tip) return
    const size = formatSeconds(seconds)
    const prefix = lineName ? `「${lineName}」` : '当前线路'
    $('#trial-text').textContent =
      `${prefix}只拿到${size ? ` ${size}` : ''}试看。该片在平台上多半是「付费 / 云影院」内容，` +
      '免费解析线路没有购买权限；VIP 会员影片一般可以完整播放，单片付费影片需要在平台购买，或登录会员后在官网页面观看。'
    tip.hidden = false
    state.trialTipFor = state.currentVideoUrl
  }

  function hideTrialTip() {
    const tip = $('#trial-tip')
    if (tip) tip.hidden = true
    state.trialTipFor = ''
  }

  function openOfficialPage() {
    const url = state.currentVideoUrl || normalizeUrlText($('#url-input').value)
    if (!isHttpUrl(url)) {
      toast('还没有可打开的链接', 'warn')
      return
    }
    const key = detectPlatform(url)
    if (key) {
      // 关掉自动解析，避免刚打开官网又被送回解析页
      state.browserAutoParse = false
      const box = $('#browser-auto')
      if (box) box.checked = false
      openBrowser(key, { url })
      toast('已打开平台官网页面；登录会员后可直接观看完整版', 'ok', 5600)
    } else {
      window.desktop.openExternal(url)
    }
  }

  // 网页解析线路没法提前拿到时长，播放后再量一次；只提示，不打断正在播放的画面。
  async function detectWebviewTrial(token, lineName) {
    const started = Date.now()
    while (Date.now() - started < 12000) {
      if (token !== state.runToken || state.browserOpen) return
      let snapshot = null
      try {
        snapshot = await window.desktop.playerState()
      } catch {
        /* 忽略 */
      }
      const duration = Number(snapshot?.video?.d) || 0
      if (duration > 0) {
        if (duration <= 600 && !state.series && state.currentVideoUrl !== state.trialTipFor) {
          showTrialTip(duration, lineName)
        }
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 1800))
    }
  }

  const updateBadge = () => {
    const url = normalizeUrlText($('#url-input').value)
    const platform = platformInfo(detectPlatform(url))
    const badge = $('#platform-badge')
    badge.textContent = platform ? platform.name : '未识别'
    badge.classList.toggle('known', Boolean(platform))
    if (platform) badge.style.setProperty('--brand', platform.color)
    else badge.style.removeProperty('--brand')
  }

  // ---------------------------------------------------------------------------
  // 主窗口内置浏览器（平台网页不再另开窗口）
  // ---------------------------------------------------------------------------

  function detectVideoPlatform(rawUrl) {
    let parsed
    try {
      parsed = new URL(String(rawUrl || ''))
    } catch {
      return null
    }
    const host = parsed.hostname.toLowerCase()
    const pathname = parsed.pathname
    if (
      (host === 'iqiyi.com' || host.endsWith('.iqiyi.com')) &&
      (/^\/v_[A-Za-z0-9]+\.html$/.test(pathname) || /^\/a_[A-Za-z0-9]+\.html$/.test(pathname))
    ) {
      return 'iqiyi'
    }
    if (host === 'v.qq.com' || host.endsWith('.v.qq.com')) {
      const parts = pathname.split('/').filter(Boolean)
      const last = parts[parts.length - 1] || ''
      if (parts[0] === 'x' && /\.html$/.test(last)) {
        if (parts[1] === 'cover' && parts.length >= 4) return 'qq'
        if (parts[1] === 'page' && parts.length >= 3) return 'qq'
      }
    }
    if ((host === 'youku.com' || host.endsWith('.youku.com')) && /^\/v_show\/id_[A-Za-z0-9=]+\.html$/.test(pathname)) {
      return 'youku'
    }
    if ((host === 'mgtv.com' || host.endsWith('.mgtv.com')) && /^\/b\/\d+\/\d+\.html$/.test(pathname)) {
      return 'mgtv'
    }
    return null
  }

  function browserMeta(key) {
    return (
      PLATFORMS.find((item) => item.key === key) ||
      SHORT_PLATFORMS.find((item) => item.key === key) ||
      MUSIC_PLATFORMS.find((item) => item.key === key) ||
      null
    )
  }

  function webviewTitle(webview) {
    try {
      return cleanTitle(webview.getTitle())
    } catch {
      return ''
    }
  }

  function ensureBrowser(key) {
    const existing = state.browsers.get(key)
    if (existing) return existing
    const meta = browserMeta(key)
    if (!meta) return null
    const webview = document.createElement('webview')
    webview.className = 'browser-webview'
    webview.setAttribute('partition', meta.partition || `persist:platform-${key}`)
    webview.setAttribute('webpreferences', 'contextIsolation=yes, nodeIntegration=no')
    webview.setAttribute('allowpopups', '')
    webview.src = meta.home
    webview.style.display = 'none'
    $('#browser-viewport').appendChild(webview)

    const record = { key, webview, lastAuto: '', timer: null, scrollY: 0 }
    state.browsers.set(key, record)

    webview.addEventListener('did-start-loading', () => {
      if (state.browserKey === key) setStatus(`正在加载 ${meta.name}…`)
    })
    webview.addEventListener('did-stop-loading', () => refreshBrowser(key))
    webview.addEventListener('did-navigate', () => refreshBrowser(key))
    webview.addEventListener('did-navigate-in-page', () => refreshBrowser(key))
    webview.addEventListener('page-title-updated', () => {
      if (state.browserKey === key) refreshBrowser(key)
    })
    webview.addEventListener('did-fail-load', (event) => {
      if (!event.isMainFrame || event.errorCode === -3) return
      if (state.browserKey !== key) return
      toast(`${meta.name} 页面加载失败：${event.errorDescription || event.errorCode}`, 'error')
    })
    renderBrowserTabs()
    return record
  }

  // ---------------------------------------------------------------------------
  // 内置浏览器：标签栏 / 滚动位置 / 按平台记忆自动解析
  // ---------------------------------------------------------------------------

  function loadAutoMap() {
    try {
      const raw = JSON.parse(localStorage.getItem('csp.browserAutoByPlatform') || '{}')
      return raw && typeof raw === 'object' ? raw : {}
    } catch {
      return {}
    }
  }

  function autoParseEnabled(key) {
    return loadAutoMap()[key] !== false
  }

  function setAutoParseEnabled(key, value) {
    if (!key) return
    const map = loadAutoMap()
    map[key] = Boolean(value)
    try {
      localStorage.setItem('csp.browserAutoByPlatform', JSON.stringify(map))
    } catch {
      /* 忽略 */
    }
    state.browserAutoParse = Boolean(value)
  }

  function renderBrowserTabs() {
    const box = $('#browser-tabs')
    if (!box) return
    box.innerHTML = ''
    for (const [key, record] of state.browsers) {
      const meta = browserMeta(key)
      if (!meta) continue
      const tab = document.createElement('div')
      tab.className = 'browser-tab'
      if (state.browserKey === key && state.browserOpen) tab.classList.add('active')
      tab.title = (() => {
        try {
          return record.webview.getURL() || meta.home
        } catch {
          return meta.home
        }
      })()
      tab.innerHTML = `<img src="${meta.icon}" alt="" /><span>${escapeHtml(meta.name)}</span><button class="tab-close" title="关闭这个标签页">×</button>`
      tab.addEventListener('click', () => openBrowser(key))
      tab.querySelector('.tab-close').addEventListener('click', (event) => {
        event.stopPropagation()
        closeBrowserTab(key)
      })
      box.appendChild(tab)
    }
  }

  function closeBrowserTab(key) {
    const record = state.browsers.get(key)
    if (!record) return
    try {
      record.webview.remove()
    } catch {
      /* 忽略 */
    }
    state.browsers.delete(key)
    if (state.browserKey === key) {
      const next = [...state.browsers.keys()][0]
      if (next) openBrowser(next)
      else hideBrowser({ mute: false })
    }
    renderBrowserTabs()
    toast(`已关闭 ${browserMeta(key)?.name || '标签页'}`)
  }

  function saveBrowserScroll(record) {
    if (!record) return
    try {
      record.webview
        .executeJavaScript('window.scrollY || document.documentElement.scrollTop || 0')
        .then((value) => {
          record.scrollY = Number(value) || 0
        })
        .catch(() => {})
    } catch {
      /* 忽略 */
    }
  }

  function restoreBrowserScroll(record) {
    if (!record || !record.scrollY) return
    const target = record.scrollY
    setTimeout(() => {
      try {
        record.webview.executeJavaScript(`window.scrollTo(0, ${Number(target) || 0})`).catch(() => {})
      } catch {
        /* 忽略 */
      }
    }, 320)
  }

  function refreshBrowser(key) {
    if (state.browserKey !== key || !state.browserOpen) return
    const record = state.browsers.get(key)
    if (!record) return
    const meta = browserMeta(key)
    let url = ''
    try {
      url = record.webview.getURL() || ''
    } catch {
      /* 忽略 */
    }
    if (url && document.activeElement !== $('#browser-address')) $('#browser-address').value = url
    $('#browser-icon').src = meta.icon
    $('#browser-name').textContent = meta.name
    try {
      $('#browser-back').disabled = !record.webview.canGoBack()
      $('#browser-forward').disabled = !record.webview.canGoForward()
    } catch {
      /* 忽略 */
    }
    const videoPlatform = detectBrowserVideo(url)
    const badge = $('#browser-badge')
    badge.classList.toggle('video', Boolean(videoPlatform))
    badge.textContent = videoPlatform ? `视频页 · ${browserMeta(videoPlatform)?.name || ''} · 可解析` : '浏览中'
    if (videoPlatform && autoParseEnabled(key)) scheduleBrowserParse(record, url)
    renderBrowserTabs()
  }

  function scheduleBrowserParse(record, url) {
    if (!url || record.lastAuto === url) return
    if (!autoParseEnabled(record.key)) return
    record.lastAuto = url
    clearTimeout(record.timer)
    record.timer = setTimeout(() => {
      if (!state.browserOpen || state.browserKey !== record.key) return
      const current = (() => {
        try {
          return record.webview.getURL()
        } catch {
          return ''
        }
      })()
      if (!detectBrowserVideo(current)) return
      const title = webviewTitle(record.webview)
      hideBrowser({ mute: true })
      if (detectShortVideoUrl(current)) {
        resolveShortFromUrl(current, { auto: true })
        toast('已自动送到短视频解析', 'ok', 5000)
        return
      }
      startParse({ url: current, title, episode: episodeOf(title) })
      toast('已自动解析本集；播放器下方可以直接切换选集', 'ok', 5000)
      collectSeriesHint(record).then((hint) => requestSeries(current, { title, hint }))
    }, 1000)
  }

  function openBrowser(key, { url = '', query = '', background = false } = {}) {
    const record = ensureBrowser(key)
    if (!record) return
    const meta = browserMeta(key)
    const target = url || (query ? SEARCH_URLS[key]?.(query) || '' : '')
    if (target) {
      try {
        record.webview.src = target
      } catch {
        /* 忽略 */
      }
    }
    if (background) return
    pausePlaybackForPlatformSwitch()
    if (state.browserOpen && state.browserKey && state.browserKey !== key) {
      saveBrowserScroll(state.browsers.get(state.browserKey))
    }
    state.browserKey = key
    state.browserOpen = true
    updateLayoutMode()
    for (const [itemKey, item] of state.browsers) {
      item.webview.style.display = itemKey === key ? 'flex' : 'none'
      if (itemKey !== key) {
        try {
          item.webview.setAudioMuted(true)
        } catch {
          /* 忽略 */
        }
      }
    }
    try {
      record.webview.setAudioMuted(false)
    } catch {
      /* 忽略 */
    }
    document.body.classList.add('browser-open')
    $('#browser-panel').hidden = false
    if (state.mode === 'short') {
      // 和长视频一致：保留顶部平台卡片，只把下面的解析区 / 工作区换成内置浏览器
      $('#short-panel').hidden = false
      const shortRow = document.querySelector('.short-parse-row')
      const shortWorkspace = document.querySelector('.short-workspace')
      if (shortRow) shortRow.hidden = true
      if (shortWorkspace) shortWorkspace.hidden = true
    } else {
      document.querySelector('.parse-row').hidden = true
      document.querySelector('.workspace').hidden = true
    }
    $$('.platform-card, .short-platform-card').forEach((card) =>
      card.classList.toggle('active', card.dataset.platform === key),
    )
    $('#browser-icon').src = meta.icon
    $('#browser-name').textContent = meta.name
    $('#browser-badge').textContent = '浏览中'
    $('#browser-badge').classList.remove('video')
    if (!target) {
      try {
        if (!record.webview.getURL()) record.webview.src = meta.home
      } catch {
        /* 忽略 */
      }
    }
    setStatus(`正在浏览 ${meta.name}`)
    $('#browser-auto').checked = autoParseEnabled(key)
    state.browserAutoParse = $('#browser-auto').checked
    renderBrowserTabs()
    restoreBrowserScroll(record)
    refreshBrowser(key)
  }

  function hideBrowser({ mute = true } = {}) {
    if (!state.browserOpen) return
    saveBrowserScroll(state.browsers.get(state.browserKey))
    state.browserOpen = false
    updateLayoutMode()
    document.body.classList.remove('browser-open')
    $('#browser-panel').hidden = true
    if (state.mode === 'short') {
      $('#short-panel').hidden = false
      const shortRow = document.querySelector('.short-parse-row')
      const shortWorkspace = document.querySelector('.short-workspace')
      if (shortRow) shortRow.hidden = false
      if (shortWorkspace) shortWorkspace.hidden = false
    } else {
      document.querySelector('.parse-row').hidden = false
      document.querySelector('.workspace').hidden = false
    }
    $$('.platform-card, .short-platform-card').forEach((card) => card.classList.remove('active'))
    // 打开平台浏览器时把解析页静音了；从浏览器回来要恢复，否则再播没声音
    if ($('#view-webview') && !$('#view-webview').hidden) setParseViewMuted(false)
    renderBrowserTabs()
    for (const record of state.browsers.values()) {
      if (!mute) continue
      try {
        record.webview.setAudioMuted(true)
      } catch {
        /* 忽略 */
      }
    }
    // 刚从平台窗口出来：刷新一次登录状态，用户登录后卡片会立即变成「已登录」
    refreshAuthStatus()
  }

  function currentBrowserUrl() {
    const record = state.browsers.get(state.browserKey)
    try {
      return record ? record.webview.getURL() || '' : ''
    } catch {
      return ''
    }
  }

  function currentBrowserTitle() {
    const record = state.browsers.get(state.browserKey)
    return record ? webviewTitle(record.webview) : ''
  }

  // ---------------------------------------------------------------------------
  // 选集（播放器下方）
  // ---------------------------------------------------------------------------

  const SERIES_STORE_KEY = 'csp.series.v1'
  const SERIES_STORE_MAX = 12
  const SERIES_MAX_EPISODES = 400

  function sameVideoUrl(a, b) {
    try {
      const left = new URL(String(a || ''))
      const right = new URL(String(b || ''))
      // 同一集的链接可能带不同的跟踪参数，按 host + pathname 判断
      return left.hostname.toLowerCase() === right.hostname.toLowerCase() && left.pathname === right.pathname
    } catch {
      return false
    }
  }

  function loadSeriesStore() {
    try {
      const raw = JSON.parse(localStorage.getItem(SERIES_STORE_KEY) || '{}')
      return raw && typeof raw === 'object' ? raw : {}
    } catch {
      return {}
    }
  }

  function writeSeriesStore(store) {
    try {
      localStorage.setItem(SERIES_STORE_KEY, JSON.stringify(store))
    } catch {
      /* 存储满/禁用时忽略 */
    }
  }

  function findSavedSeries(url) {
    if (!url) return null
    const store = loadSeriesStore()
    for (const series of Object.values(store)) {
      if (!series || !Array.isArray(series.episodes)) continue
      if (series.episodes.some((episode) => sameVideoUrl(episode.url, url))) return series
    }
    return null
  }

  function saveSeries(series) {
    if (!series || !Array.isArray(series.episodes) || !series.episodes.length) return
    const key = series.seriesKey || `${series.platform}:${series.title || series.url || Date.now()}`
    const store = loadSeriesStore()
    store[key] = {
      seriesKey: key,
      platform: series.platform || '',
      title: series.title || '',
      url: series.url || '',
      source: series.source || '',
      at: Date.now(),
      episodes: series.episodes.slice(0, SERIES_MAX_EPISODES),
    }
    const entries = Object.entries(store).sort((left, right) => Number(right[1]?.at || 0) - Number(left[1]?.at || 0))
    writeSeriesStore(Object.fromEntries(entries.slice(0, SERIES_STORE_MAX)))
  }

  function seriesCurrentIndex(series, url) {
    if (!series || !Array.isArray(series.episodes)) return -1
    return series.episodes.findIndex((episode) => sameVideoUrl(episode.url, url))
  }

  function updateEpisodeBarShell() {
    const bar = $('#episode-bar')
    const series = state.series
    if (!series && !state.seriesLoading) {
      bar.hidden = true
      return
    }
    bar.hidden = false
    bar.classList.toggle('collapsed', state.seriesCollapsed)
    $('#episode-toggle').textContent = state.seriesCollapsed ? '展开' : '收起'
    $('#episode-order').textContent = state.seriesOrder === 'asc' ? '倒序' : '正序'
    $('#episode-auto-next').checked = state.autoNext
    if (!series) {
      $('#episode-series-name').textContent = '正在获取选集…'
      $('#episode-count').textContent = ''
      $('#episode-tip').textContent = ''
      $('#episode-list').innerHTML = '<span class="episode-loading">正在向平台获取分集列表…</span>'
      return
    }
    const platform = platformInfo(series.platform)
    $('#episode-series-name').textContent = series.title || `${platform?.name || ''} 选集`
    $('#episode-count').textContent = `${series.episodes.length} 集`
    $('#episode-tip').textContent =
      seriesCurrentIndex(series, state.currentVideoUrl) >= 0
        ? '点任意一集直接切换，不用回平台页'
        : '点任意一集开始播放'
  }

  function renderEpisodeBar() {
    updateEpisodeBarShell()
    const series = state.series
    const list = $('#episode-list')
    if (!series) return
    const currentIndex = seriesCurrentIndex(series, state.currentVideoUrl)
    const ordered = state.seriesOrder === 'asc' ? series.episodes : [...series.episodes].reverse()
    list.innerHTML = ''
    for (const episode of ordered) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'episode-item'
      const label = episode.label || `第${episode.index || ''}集`
      if (episode.disabled) {
        button.classList.add('disabled')
        button.disabled = true
      }
      if (sameVideoUrl(episode.url, state.currentVideoUrl)) button.classList.add('active')
      const tip = [episode.title || label, episode.subtitle].filter(Boolean).join(' · ')
      button.title = episode.disabled ? `${tip}（还没有更新）` : tip
      button.innerHTML = `<span>${escapeHtml(label)}</span>`
      button.addEventListener('click', () => switchEpisode(episode))
      list.appendChild(button)
    }
    const active = list.querySelector('.episode-item.active')
    if (active) {
      // 横向列表居中当前集，不滚动整个页面
      list.scrollLeft = Math.max(0, active.offsetLeft - list.clientWidth / 2 + active.clientWidth / 2)
    } else if (currentIndex < 0) {
      list.scrollLeft = 0
    }
  }

  function setSeries(series, { render = true } = {}) {
    state.series = series && Array.isArray(series.episodes) && series.episodes.length ? series : null
    // 平台页标题有时要等页面渲染完才有；拿到选集后顺手把「剧名 + 集数」补进舞台标题和历史
    if (state.series && state.currentVideoUrl) {
      const index = seriesCurrentIndex(state.series, state.currentVideoUrl)
      const episode = index >= 0 ? state.series.episodes[index] : null
      if (episode) {
        const base =
          state.currentTitle && !episodeOf(state.currentTitle)
            ? state.currentTitle
            : state.currentTitle || state.series.title || ''
        const title = episodeOf(base) ? base : `${base} ${episode.label || ''}`.trim()
        if (!state.currentEpisode) state.currentEpisode = episode.label || ''
        if (title && title !== state.currentTitle) {
          state.currentTitle = title
          const lineName = currentLine()?.name || ''
          $('#stage-title-text').textContent = lineName ? `${title} · ${lineName}` : title
          window.desktop
            .updateHistory({ url: state.currentVideoUrl, title, episode: episode.label || '' })
            .then((history) => {
              state.config.history = history
              renderHistory()
            })
            .catch(() => {})
        }
      }
    }
    if (render) renderEpisodeBar()
  }

  function clearSeries() {
    state.series = null
    state.seriesLoading = false
    renderEpisodeBar()
  }

  function switchEpisode(episode) {
    if (!episode || !episode.url) return
    if (episode.disabled) {
      toast('这一集还没有更新，等更新后再看', 'warn', 4200)
      return
    }
    if (sameVideoUrl(episode.url, state.currentVideoUrl) && state.lastResult) {
      toast('已经是这一集了')
      return
    }
    const series = state.series
    const label = episode.label || `第${episode.index || ''}集`
    const title = series?.title ? `${series.title} ${label}` : episode.title || label
    $('#url-input').value = episode.url
    updateBadge()
    toast(`切换到 ${label}`)
    startParse({
      url: episode.url,
      lineId: state.currentLineId,
      title,
      episode: label,
      series,
    })
  }

  function seriesNav(delta) {
    const series = state.series
    if (!series || !series.episodes.length) {
      toast('还没有获取到选集列表', 'warn')
      return
    }
    const index = seriesCurrentIndex(series, state.currentVideoUrl)
    const step = delta > 0 ? 1 : -1
    const start = index < 0 ? (step > 0 ? -1 : series.episodes.length) : index
    let target = null
    for (let i = start + step; i >= 0 && i < series.episodes.length; i += step) {
      if (!series.episodes[i].disabled) {
        target = series.episodes[i]
        break
      }
    }
    if (!target) {
      toast(delta > 0 ? '后面没有可播放的集了' : '前面没有可播放的集了', 'warn')
      return
    }
    switchEpisode(target)
  }

  async function collectSeriesHint(record) {
    const hint = {}
    if (!record) return hint
    try {
      const title = webviewTitle(record.webview)
      if (title) hint.title = title
    } catch {
      /* 忽略 */
    }
    if (record.key === 'iqiyi') {
      try {
        hint.tvid = await record.webview.executeJavaScript(
          `(() => {
            const status = window.playbackPageStageStatus || {}
            if (status._tvid) return String(status._tvid)
            if (status.playInfo && status.playInfo.tvid) return String(status.playInfo.tvid)
            const m = document.documentElement.innerHTML.match(/"tvid"\\s*:\\s*"?(\\d{6,})/)
            return m ? m[1] : ''
          })()`,
          true,
        )
      } catch {
        /* 页面里拿不到就交给主进程开隐藏页兜底 */
      }
    }
    return hint
  }

  async function requestSeries(url, { title = '', hint = {}, silent = false, force = false } = {}) {
    if (!url || !isHttpUrl(url)) return null
    const saved = force ? null : findSavedSeries(url)
    if (saved) {
      if (state.currentVideoUrl === url && (!state.series || state.series.seriesKey !== saved.seriesKey)) {
        setSeries(saved)
      }
      return saved
    }
    if (state.seriesPending.has(url)) return state.seriesPending.get(url)
    const task = (async () => {
      state.seriesLoading = true
      updateEpisodeBarShell()
      try {
        const result = await window.desktop.resolveSeries({ url, hint: { ...hint, title: hint.title || title } })
        if (!result?.ok) {
          if (!silent) toast(`获取选集失败：${result?.error || '未知原因'}`, 'warn', 5200)
          return null
        }
        saveSeries(result)
        if (state.currentVideoUrl === url) setSeries(result)
        return result
      } catch (error) {
        if (!silent) toast(`获取选集失败：${String(error?.message || error)}`, 'warn', 5200)
        return null
      } finally {
        state.seriesLoading = false
        state.seriesPending.delete(url)
        updateEpisodeBarShell()
      }
    })()
    state.seriesPending.set(url, task)
    return task
  }


  // ---------------------------------------------------------------------------
  // 播放区
  // ---------------------------------------------------------------------------

  function updateLayoutMode() {
    // 播放时让整个页面滚动：顶部的平台入口 / 链接栏会跟着滚走，
    // 不再固定占着高度把视频挡住。
    const playing = !$('#view-video').hidden || !$('#view-webview').hidden
    const enabled = playing && !state.browserOpen && !state.fullscreen
    document.body.classList.toggle('page-scroll', enabled)
    updateShortScroll()
  }

  // 短视频出结果后同样整页滚动，避免视频区域出现自己的滚动条
  function updateShortScroll() {
    const resultVisible =
      state.mode === 'short' && Boolean(state.shortResult) && !$('#short-result').hidden
    document.body.classList.toggle(
      'short-scroll',
      resultVisible && !state.browserOpen && !state.fullscreen,
    )
  }

  function activePlayerView() {
    if (!$('#view-video').hidden) return 'video'
    if (!$('#view-webview').hidden) return 'webview'
    return ''
  }

  function isTypingTarget(target) {
    if (!target) return false
    const tag = String(target.tagName || '').toUpperCase()
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true
  }

  // 点「全屏」按钮后焦点会留在按钮上：这时按空格会再次触发这个按钮（表现为退出全屏），
  // 方向键也完全没反应。进全屏后主动把焦点从工具栏移走，交给播放器快捷键处理。
  function releaseToolbarFocus() {
    const active = document.activeElement
    if (!active || isTypingTarget(active)) return
    if (active === $('#video') || active === $('#parse-view')) return
    try {
      active.blur()
    } catch {
      /* 忽略 */
    }
  }

  function setView(name) {
    for (const id of ['empty', 'loading', 'error', 'video', 'webview']) {
      $(`#view-${id}`).hidden = id !== name
    }
    // 只有真正在播放时才给播放区留大高度；空/错/加载态不需要撑高
    $('#stage').classList.toggle('stage-playing', name === 'video' || name === 'webview')
    if (name === 'webview') {
      // 上次切走时可能把解析页静音了，重新播放时必须放回去
      setParseViewMuted(false)
      startPlayerPolling()
    } else {
      stopPlayerPolling()
    }
    updateLayoutMode()
  }

  // ---------------------------------------------------------------------------
  // 全屏（窗口铺满屏幕 + 影院模式隐藏工具栏）
  // ---------------------------------------------------------------------------

  function applyCinema(on) {
    state.fullscreen = Boolean(on)
    document.body.classList.toggle('cinema', state.fullscreen)
    updateLayoutMode()
    $('#btn-fullscreen').textContent = state.fullscreen ? '退出全屏' : '全屏'
    $('#btn-fullscreen').title = state.fullscreen ? '退出全屏（Esc / F11）' : '全屏（F11）'
    if (state.fullscreen) {
      setTimeout(releaseToolbarFocus, 50)
      setTimeout(releaseToolbarFocus, 320)
      if (!state.fullscreenHinted) {
        state.fullscreenHinted = true
        toast('空格 暂停/播放 · ← → 快退/快进 10 秒 · ↑ ↓ 音量 · Esc 退出全屏', 'info', 5600)
      }
    } else if (document.activeElement && document.activeElement.id === 'btn-fullscreen') {
      releaseToolbarFocus()
    }
  }

  async function toggleFullscreen() {
    const next = !state.fullscreen
    applyCinema(next)
    try {
      await window.desktop.setFullscreen(next)
    } catch {
      /* 忽略 */
    }
  }

  function setParseViewMuted(muted) {
    try {
      const view = $('#parse-view')
      if (view && typeof view.setAudioMuted === 'function') view.setAudioMuted(Boolean(muted))
    } catch {
      /* 忽略 */
    }
  }

  // 离开播放画面（切平台 / 切模式）时先暂停，别让视频在后台继续出声。
  // 内置播放器直接 pause；网页解析线路的 <video> 在 webview（可能还有 iframe）里，
  // 交给主进程按 frame 找到播放器再暂停。
  function pauseLongPlayback({ mute = false } = {}) {
    const video = $('#video')
    try {
      if (video && !video.paused) video.pause()
    } catch {
      /* 忽略 */
    }
    if ($('#view-webview') && !$('#view-webview').hidden) {
      controlWebviewPlayer('pause')
      if (mute) setParseViewMuted(true)
    }
  }

  // 点平台卡片打开内置浏览器前，先把正在播的视频 / 短视频暂停
  function pausePlaybackForPlatformSwitch() {
    if (state.mode === 'short') {
      try {
        const shortVideo = $('#short-video')
        if (shortVideo && !shortVideo.paused) shortVideo.pause()
      } catch {
        /* 忽略 */
      }
      return
    }
    pauseLongPlayback({ mute: true })
  }

  function stopPlayback({ keepWebview = false } = {}) {
    if (state.hls) {
      try {
        state.hls.destroy()
      } catch {
        /* 忽略 */
      }
      state.hls = null
    }
    const video = $('#video')
    try {
      video.pause()
      video.removeAttribute('src')
      video.load()
    } catch {
      /* 忽略 */
    }
    if (!keepWebview) {
      pauseLongPlayback({ mute: true })
      try {
        $('#parse-view').stop()
      } catch {
        /* 忽略 */
      }
    }
    $('#live-dot').classList.remove('playing')
    state.webviewPlaying = false
    window.desktop.setPlaying(false).catch(() => {})
  }

  function showLoading(title, detail) {
    setView('loading')
    $('#loading-title').textContent = title
    $('#loading-detail').textContent = detail || '首次加载可能稍慢，长时间无画面请点击「换线路」。'
    $('#live-dot').classList.remove('playing')
  }

  // 第三方解析平台 22:30 之后基本都会停止工作（用户反馈 22:30–23:00 起解析失败）。
  // 失败页直接给一句提示，不用用户自己猜是不是链接问题。
  function isNightParseWindow() {
    const now = new Date()
    const minutes = now.getHours() * 60 + now.getMinutes()
    return minutes >= 22 * 60 + 30 || minutes < 6 * 60
  }

  function updateNightTip() {
    const tip = $('#error-night')
    if (!tip) return
    tip.hidden = !isNightParseWindow()
  }

  function showError(title, detail) {
    state.lastError = `${title}${detail ? `：${String(detail).slice(0, 240)}` : ''}`
    state.errorCount = (Number(state.errorCount) || 0) + 1
    setView('error')
    $('#error-title').textContent = title
    $('#error-detail').textContent = detail
    updateNightTip()
    $('#live-dot').classList.remove('playing')
    setStatus(`解析失败：${title}`)
    setDownloadButton()
    updateNativeButton()
  }

  // 反馈时附带的现场信息：线路、URL、最近一次报错，作者一眼能定位
  function diagnostics() {
    const view = document.querySelector('.stage-view:not([hidden])')?.id || ''
    const line = (state.config?.lines || []).find((item) => item.id === state.currentLineId)
    return {
      version: state.info?.version || '',
      mode: state.mode,
      view,
      ua: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      lineId: state.currentLineId || '',
      lineName: line?.name || '',
      url: state.currentVideoUrl || '',
      title: state.currentTitle || '',
      episode: state.currentEpisode || '',
      lastError: state.lastError || '',
      errorCount: state.errorCount || 0,
      at: new Date().toISOString(),
    }
  }

  function loadWebview(url) {
    return new Promise((resolve) => {
      const webview = $('#parse-view')
      let settled = false
      const finish = (ok, error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (state.webviewPending && state.webviewPending.finish === finish) state.webviewPending = null
        resolve({ ok, error })
      }
      const timer = setTimeout(() => finish(false, '页面加载超时'), 45000)
      state.webviewPending = { finish }
      setView('loading')
      $('#loading-title').textContent = '正在加载解析页面…'
      $('#loading-detail').textContent = '解析页通常需要几秒钟，如果一直白屏请点击「换线路」。'
      try {
        const current = webview.getAttribute('src') || ''
        if (current && current === url) webview.reload()
        else webview.src = url
      } catch (error) {
        finish(false, String(error?.message || error))
        return
      }
      // 如果页面在 12 秒内没有任何加载事件，也提醒用户，但不直接判失败
      setTimeout(() => {
        if (!settled) $('#loading-detail').textContent = '页面仍在加载，可以再等等，或点击「换线路」。'
      }, 12000)
    })
  }

  function applyResumeAndProgress(video) {
    const resume = Number(state.resumeAt) || 0
    const seek = () => {
      if (resume > 5 && Number.isFinite(video.duration) && resume < video.duration - 5) {
        try {
          video.currentTime = resume
          toast(`已从上次观看位置继续（${Math.floor(resume / 60)} 分 ${Math.floor(resume % 60)} 秒）`, 'ok')
        } catch {
          /* 忽略 */
        }
      }
      state.resumeAt = 0
    }
    video.addEventListener('loadedmetadata', seek, { once: true })
    let lastSaved = 0
    const save = () => {
      if (!state.currentVideoUrl || !Number.isFinite(video.currentTime)) return
      if (!Number.isFinite(video.duration) || video.duration < 5) return
      const now = Date.now()
      if (now - lastSaved < 8000) return
      lastSaved = now
      window.desktop
        .updateHistory({ url: state.currentVideoUrl, progress: video.currentTime, duration: video.duration })
        .then((history) => {
          state.config.history = history
          renderHistory()
        })
        .catch(() => {})
    }
    video.ontimeupdate = save
    video.onpause = save
  }

  // ---------------------------------------------------------------------------
  // 播放器偏好：倍速 / 音量 / 画中画 / 防休眠 / 系统媒体键
  // ---------------------------------------------------------------------------
  function updateSpeedLabel() {
    const rate = Number(state.playerPrefs?.rate) || 1
    const label = $('#pe-speed')
    if (label) label.textContent = `${Number.isInteger(rate) ? rate.toFixed(1) : String(rate)}×`
  }

  function renderSpeedMenu() {
    const menu = $('#pe-speed-menu')
    if (!menu) return
    const current = Number(state.playerPrefs?.rate) || 1
    menu.innerHTML = [0.75, 1, 1.25, 1.5, 1.75, 2]
      .map(
        (rate) =>
          `<button type="button" data-rate="${rate}" class="${Math.abs(rate - current) < 0.01 ? 'active' : ''}">${rate}×</button>`,
      )
      .join('')
  }

  function applyPlayerPrefs(video = $('#video')) {
    if (!video) return
    const prefs = state.playerPrefs || {}
    try {
      video.playbackRate = Math.min(2, Math.max(0.5, Number(prefs.rate) || 1))
    } catch {
      /* 个别流不支持改倍速 */
    }
    try {
      const volume = Number(prefs.volume)
      video.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1
      video.muted = Boolean(prefs.muted)
    } catch {
      /* 忽略 */
    }
    updateSpeedLabel()
  }

  function setPlaybackRate(rate) {
    const next = Math.min(2, Math.max(0.5, Number(rate) || 1))
    state.playerPrefs = { ...(state.playerPrefs || {}), rate: next }
    const video = $('#video')
    try {
      video.playbackRate = next
    } catch {
      /* 忽略 */
    }
    window.desktop.savePlayerPrefs({ rate: next }).catch(() => {})
    updateSpeedLabel()
    renderSpeedMenu()
    toast(`播放速度 ${next}×`, 'ok', 1600)
  }

  async function togglePictureInPicture() {
    const video = $('#video')
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture()
      } else if (video.requestPictureInPicture) {
        await video.requestPictureInPicture()
      } else {
        toast('当前视频还不能画中画，等画面出来后再试', 'warn')
      }
    } catch (error) {
      toast(`画中画打开失败：${String(error?.message || error).slice(0, 60)}`, 'warn')
    }
  }

  function seekBy(seconds) {
    const video = $('#video')
    if (!video || !Number.isFinite(video.duration)) return
    video.currentTime = Math.min(video.duration - 1, Math.max(0, video.currentTime + seconds))
    pushRemoteState()
  }

  function toggleVideoPlayback() {
    const video = $('#video')
    if ($('#view-video').hidden) return
    if (video.paused) video.play().catch(() => {})
    else video.pause()
    pushRemoteState()
  }

  // 投屏页 / 手机遥控 / 系统媒体键共用一个入口
  function handleRemoteCommand({ action, value } = {}) {
    const video = $('#video')
    if (action === 'next') {
      seriesNav(1)
      return
    }
    if (action === 'prev') {
      seriesNav(-1)
      return
    }
    if (action === 'fullscreen') {
      toggleFullscreen()
      return
    }
    if (action === 'stop') {
      stopPlayback()
      return
    }
    if ($('#view-video').hidden) return
    if (action === 'toggle') toggleVideoPlayback()
    else if (action === 'play') video.play().catch(() => {})
    else if (action === 'pause') video.pause()
    else if (action === 'back') seekBy(-10)
    else if (action === 'forward') seekBy(10)
    else if (action === 'seek') {
      const target = Number(value)
      if (Number.isFinite(target)) video.currentTime = Math.min(video.duration || target, Math.max(0, target))
    }
  }

  // 手机遥控 / 投屏页读取的状态；每 2 秒推一次，电脑端换了视频电视端也能跟着换源
  function pushRemoteState() {
    try {
      const video = $('#video')
      const inVideoView = !$('#view-video').hidden
      const title = cleanTitle(state.currentTitle) || state.currentTitle || ''
      const playing = !video.paused || Boolean(state.webviewPlaying)
      window.desktop.setPlaying(playing).catch(() => {})
      window.desktop
        .remoteState({
          title: [title, state.currentEpisode].filter(Boolean).join(' ').slice(0, 120),
          playing,
          position: inVideoView ? Number(video.currentTime) || 0 : 0,
          duration: inVideoView ? Number(video.duration) || 0 : 0,
          canPrev: Boolean(state.series),
          canNext: Boolean(state.series),
        })
        .catch(() => {})
    } catch {
      /* 忽略 */
    }
  }

  // 每部剧上次成功的线路：下次直接从这条线路开始
  function lineMemoryKeys(url, title) {
    const keys = []
    const platform = detectPlatform(url) || ''
    try {
      const parsed = new URL(url)
      const path = `${parsed.pathname}${parsed.search}`
      let id = ''
      if (platform === 'mgtv') id = (path.match(/\/b\/(\d+)/) || [])[1] || ''
      else if (platform === 'qq') id = (path.match(/\/cover\/([A-Za-z0-9]+)/) || [])[1] || ''
      else if (platform === 'youku') id = (path.match(/id_([A-Za-z0-9=]+)/) || [])[1] || ''
      else if (platform === 'iqiyi') id = (path.match(/\/a_([A-Za-z0-9]+)/) || [])[1] || ''
      if (id) keys.push(`id:${platform}:${id}`)
    } catch {
      /* 非法地址 */
    }
    const base = cleanTitle(title)
    if (base) keys.push(`t:${platform}:${base}`)
    return keys
  }

  function playStream(result) {
    stopPlayback()
    setView('video')
    const video = $('#video')
    applyPlayerPrefs(video)
    const isHls = /\.m3u8([?#]|$)/i.test(result.original || result.playUrl)
    if (isHls && window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        // 打包后 Chromium 的 blob worker 偶尔起不来，导致清单一直不解析；
        // 关掉 worker 用主线程解析，代价很小，但播放稳定得多。
        enableWorker: false,
        lowLatencyMode: false,
        backBufferLength: 30,
        // 腾讯 / 芒果的原生播放列表在部分网络下要几十秒才回来，HLS.js 默认 10 秒就放弃，
        // 这里放宽到 90 秒，避免「已经解析成功却一直黑屏」。
        manifestLoadingTimeOut: 90000,
        levelLoadingTimeOut: 90000,
        fragLoadingTimeOut: 60000,
        manifestLoadingMaxRetry: 2,
        levelLoadingMaxRetry: 2,
        fragLoadingMaxRetry: 3,
      })
      state.hls = hls
      hls.on(window.Hls.Events.ERROR, (_event, data) => {
        if (!data || !data.fatal) return
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          toast('视频流加载失败，正在重试…', 'warn')
          try {
            hls.startLoad()
          } catch {
            showError('视频流断开', '取流失败，请「换线路」或稍后重试。')
          }
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR) {
          try {
            hls.recoverMediaError()
          } catch {
            showError('视频解码失败', '浏览器内核无法解码该视频流，可以试试「换线路」。')
          }
        } else {
          showError('视频流无法播放', `${data.details || '未知错误'}，请「换线路」重试。`)
        }
      })
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {})
        $('#live-dot').classList.add('playing')
      })
      hls.attachMedia(video)
      hls.loadSource(result.playUrl)
    } else {
      video.src = result.playUrl
      video.play().catch(() => {})
    }
    $('#live-dot').classList.add('playing')
    video.onerror = () => {
      showError('视频播放失败', '视频流无法被浏览器内核播放，点击「换线路」试试其它解析接口。')
    }
    video.onended = () => {
      if (!state.autoNext) return
      if (state.series && seriesCurrentIndex(state.series, state.currentVideoUrl) < state.series.episodes.length - 1) {
        toast('本集播完，自动播放下一集', 'ok')
        seriesNav(1)
      }
    }
    applyResumeAndProgress(video)
    recastIfNeeded()
  }

  // ---------------------------------------------------------------------------
  // 播放快捷键 / 网页解析页的进度与自动连播
  // ---------------------------------------------------------------------------

  function adjustNativeVideo(action) {
    const video = $('#video')
    if (!video) return false
    try {
      if (action === 'toggle') {
        if (video.paused || video.ended) video.play().catch(() => {})
        else video.pause()
      } else if (action === 'back') {
        video.currentTime = Math.max(0, (Number(video.currentTime) || 0) - 10)
      } else if (action === 'forward') {
        const duration = Number(video.duration)
        const target = (Number(video.currentTime) || 0) + 10
        video.currentTime = Number.isFinite(duration) && duration > 0 ? Math.min(duration - 0.5, target) : target
      } else if (action === 'volume-up') {
        video.muted = false
        video.volume = Math.min(1, (Number(video.volume) || 0) + 0.1)
        setStatus(`音量 ${Math.round(video.volume * 100)}%`)
      } else if (action === 'volume-down') {
        video.muted = false
        video.volume = Math.max(0, (Number(video.volume) || 1) - 0.1)
        setStatus(`音量 ${Math.round(video.volume * 100)}%`)
      } else if (action === 'mute') {
        video.muted = !video.muted
        setStatus(video.muted ? '已静音' : '已取消静音')
      } else {
        return false
      }
      return true
    } catch {
      return false
    }
  }

  function controlWebviewPlayer(action) {
    return window.desktop.playerCommand({ action }).catch(() => null)
  }

  // 网页解析线路把播放器放在 webview 里：焦点在页面里时由主进程拦截按键，
  // 焦点不在页面里时（比如刚点完「全屏」）由这里转发。
  function onPlayerKeydown(event) {
    if (event.defaultPrevented) return
    if (event.ctrlKey || event.altKey || event.metaKey) return
    if (state.browserOpen) return
    if (!$('#modal').hidden || !$('#search-modal').hidden) return
    if (document.querySelector('#guide-modal') && !$('#guide-modal').hidden) return
    if (document.querySelector('#changelog-modal') && !$('#changelog-modal').hidden) return
    if (isTypingTarget(event.target)) return
    const key = event.key
    if (key === 'Escape' || key === 'F11' || key === 'F5' || key === 'Tab') return
    const view = activePlayerView()
    if (!view) return
    let action = ''
    if (view === 'video' && (key === '>' || (event.shiftKey && key === '.'))) {
      event.preventDefault()
      setPlaybackRate((Number(state.playerPrefs?.rate) || 1) + 0.25)
      return
    }
    if (view === 'video' && (key === '<' || (event.shiftKey && key === ','))) {
      event.preventDefault()
      setPlaybackRate((Number(state.playerPrefs?.rate) || 1) - 0.25)
      return
    }
    if (key === ' ' || key === 'Spacebar' || event.code === 'Space') action = 'toggle'
    else if (key === 'ArrowLeft') action = 'back'
    else if (key === 'ArrowRight') action = 'forward'
    else if (key === 'ArrowUp') action = 'volume-up'
    else if (key === 'ArrowDown') action = 'volume-down'
    else if (key === 'm' || key === 'M') action = 'mute'
    else return
    if (view === 'video') {
      // 焦点在 <video> 上时 Chromium 原生控件自己会处理这些键，别重复执行
      if (document.activeElement === $('#video')) return
      event.preventDefault()
      adjustNativeVideo(action)
      return
    }
    if (document.activeElement === $('#parse-view')) return
    event.preventDefault()
    controlWebviewPlayer(action)
  }

  function stopPlayerPolling() {
    if (!state.playerPollTimer) return
    clearInterval(state.playerPollTimer)
    state.playerPollTimer = null
  }

  function startPlayerPolling() {
    if (state.playerPollTimer) return
    state.playerPollTimer = setInterval(pollWebviewPlayer, 2500)
    setTimeout(pollWebviewPlayer, 800)
  }

  // 网页解析页的进度和「播完自动下一集」都要靠轮询拿：解析页不受我们控制，
  // 没法直接监听它的 video；主进程会在每一层 iframe 里装一个很小的桥。
  async function pollWebviewPlayer() {
    if (state.playerPollBusy) return
    if (state.browserOpen || $('#view-webview').hidden || !state.currentVideoUrl) return
    state.playerPollBusy = true
    let payload = null
    try {
      payload = await window.desktop.playerState()
    } catch {
      state.playerPollBusy = false
      return
    }
    state.playerPollBusy = false
    const video = payload?.video
    state.webviewPlaying = Boolean(video && !video.paused)
    if (!video || !(video.d > 5)) return
    const now = Date.now()
    if (now - state.lastWebviewSave > 8000 && video.t > 3 && (!video.paused || Math.abs(video.t - state.lastWebviewProgress) > 1)) {
      state.lastWebviewSave = now
      state.lastWebviewProgress = video.t
      window.desktop
        .updateHistory({ url: state.currentVideoUrl, progress: video.t, duration: video.d })
        .then((history) => {
          state.config.history = history
          renderHistory()
        })
        .catch(() => {})
    }
    if (!video.ended || !state.autoNext) return
    if (state.autoNextHandledFor === state.currentVideoUrl) return
    const series = state.series
    if (!series || !Array.isArray(series.episodes) || !series.episodes.length) return
    const index = seriesCurrentIndex(series, state.currentVideoUrl)
    if (index < 0 || index >= series.episodes.length - 1) return
    state.autoNextHandledFor = state.currentVideoUrl
    toast('本集播放完毕，自动播放下一集', 'ok')
    // 如果解析页自己正处在网页全屏，先退出来再换集，否则新一集会卡在全屏层里
    try {
      if (document.fullscreenElement) document.exitFullscreen()?.catch?.(() => {})
    } catch {
      /* 忽略 */
    }
    controlWebviewPlayer('ack-ended')
    seriesNav(1)
  }

  // ---------------------------------------------------------------------------
  // 下载（离线观看）
  // ---------------------------------------------------------------------------

  function setDownloadButton() {
    updateCastButton()
    const button = $('#btn-download')
    if (!button) return
    if (state.downloadRunning) {
      button.disabled = false
      button.textContent = `下载 ${state.downloadPercent || 0}%`
      button.title = '点击取消下载'
      return
    }
    const streamReady = state.lastResult?.kind === 'stream'
    button.textContent = '下载'
    button.disabled = !streamReady
    button.title = streamReady ? '下载本集（HLS 会合并成一个文件）' : '当前是网页解析线路，拿不到真实流地址，无法下载'
  }

  async function toggleDownload() {
    if (state.downloadRunning && state.downloadId) {
      await window.desktop.cancelDownload(state.downloadId)
      return
    }
    if (state.lastResult?.kind !== 'stream') {
      toast('当前是网页解析线路（第三方解析页），拿不到真实流地址，无法下载；可换到接口/芒果原生线路再试', 'warn', 5200)
      return
    }
    const title =
      state.currentTitle ||
      (state.series?.title ? `${state.series.title} ${state.currentEpisode || ''}`.trim() : '') ||
      ''
    const result = await window.desktop.downloadCurrent({ title })
    if (result?.exists) {
      const name = String(result.savedPath || '').split(/[\\/]/).pop()
      toast(`之前已经下载过${name ? `：${name}` : ''}，已跳过`, 'ok', 5200)
      setDownloadButton()
      return
    }
    if (!result?.ok) {
      toast(`下载失败：${result?.error || '未知原因'}`, 'error', 5200)
      return
    }
    if (state.finishedDownloads.has(result.id)) {
      // 任务可能在 IPC 返回之前就已经失败/完成（例如目录没权限）
      setDownloadButton()
      return
    }
    state.downloadId = result.id
    state.downloadRunning = true
    state.downloadPercent = 0
    setDownloadButton()
    toast('开始下载，进度会显示在「下载」按钮上，点击按钮可取消', 'ok', 4200)
  }

  function onDownloadState(update) {
    if (!update) return
    // 短视频下载有自己的队列，不要混进长视频的「下载」按钮
    if (update.id && state.shortQueue.some((item) => item.id === update.id)) {
      applyShortDownloadState(update)
      return
    }
    if (state.shortActiveDownload && update.id === state.shortActiveDownload) {
      return
    }
    if (state.downloadId && update.id !== state.downloadId && update.status === 'running') return
    if (update.id && !state.downloadId && update.status === 'running') state.downloadId = update.id
    if (update.id !== state.downloadId) return
    if (update.status === 'running') {
      state.downloadRunning = true
      state.downloadPercent = Number(update.percent) || 0
      setDownloadButton()
      return
    }
    state.downloadRunning = false
    state.downloadPercent = 0
    state.finishedDownloads.set(update.id, update.status)
    if (state.finishedDownloads.size > 30) {
      const first = state.finishedDownloads.keys().next().value
      state.finishedDownloads.delete(first)
    }
    setDownloadButton()
    if (update.status === 'done') {
      toast(`已下载：${update.savedPath}`, 'ok', 9000)
    } else if (update.status === 'cancelled') {
      toast('已取消下载')
    } else if (update.status === 'failed') {
      toast(`下载失败：${update.error || '未知原因'}`, 'error', 6000)
    }
    state.downloadId = ''
  }

  // ---------------------------------------------------------------------------
  // 投屏（DLNA 电视 / 局域网大屏播放页）
  // ---------------------------------------------------------------------------

  const CAST_DEVICE_ICON =
    '<svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">' +
    '<rect x="3" y="5" width="18" height="12" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7" />' +
    '<path d="M9 20h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />' +
    '<path d="M10.5 9.4l4.2 2.6-4.2 2.6V9.4Z" fill="currentColor" /></svg>'

  const CAST_STATE_TEXT = {
    PLAYING: '正在播放',
    PAUSED_PLAYBACK: '已暂停',
    STOPPED: '已停止',
    TRANSITIONING: '正在切换',
    NO_MEDIA_PRESENT: '设备没有开始播放',
  }

  /** 当前正在播放的画面：投屏只能推本地代理地址（电视自己拉不到平台直链）。 */
  function currentCastSource() {
    if (state.mode === 'short') {
      const quality = currentShortQuality()
      // B 站 DASH 是音视频分离的两路，DLNA 直接推一路会没声音；这种档位不提供投屏。
      if (!quality || quality.format === 'dash') return null
      const url = quality?.playUrl || quality?.url
      if (!url) return null
      const original = quality?.originalUrl || quality?.url || ''
      return {
        url,
        title: state.shortResult?.title || '短视频',
        mime: /\.m3u8([?#]|$)/i.test(original) ? 'hls' : 'mp4',
      }
    }
    const result = state.lastResult
    if (!result || result.kind !== 'stream' || !result.playUrl) return null
    return {
      url: result.playUrl,
      title: state.currentTitle || result.title || '视频',
      mime: /\.m3u8([?#]|$)/i.test(result.original || result.playUrl) ? 'hls' : 'mp4',
    }
  }

  function castClock(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0))
    const hours = Math.floor(total / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    const rest = total % 60
    const pad = (value) => String(value).padStart(2, '0')
    return hours > 0 ? `${hours}:${pad(minutes)}:${pad(rest)}` : `${pad(minutes)}:${pad(rest)}`
  }

  function updateCastButton() {
    const button = $('#btn-cast')
    if (!button) return
    const source = currentCastSource()
    const pageMode = state.lastResult?.kind === 'page'
    const ready = Boolean(source) || pageMode
    const label = $('#cast-btn-label')
    if (label) label.textContent = state.cast.casting ? '投屏中' : '投屏'
    button.classList.toggle('active', Boolean(state.cast.casting))
    // 没有可投屏的流时不真禁用，保留点击以便弹提示说明原因（网页解析线路可以先抓流 / 扫码）。
    button.classList.toggle('is-disabled', !state.cast.casting && !ready)
    button.classList.toggle('ready', ready && !state.cast.casting)
    button.disabled = false
    button.title = state.cast.casting
      ? '正在投屏到电视 / 大屏，点击查看或停止'
      : source
        ? '投屏到电视 / 手机 / 平板'
        : pageMode
          ? '网页解析线路：先在网页里播放一下，再点投屏抓真实流；也可以扫码在手机浏览器打开'
          : '当前没有可投屏的视频，先解析播放再点投屏'
  }

  function renderCast() {
    const cast = state.cast
    const status = $('#cast-scan-status')
    if (status) {
      status.textContent = cast.sniffing
        ? '正在从网页里抓取真实播放地址…（通常 3–10 秒）'
        : cast.scanning
          ? '正在搜索局域网设备…（大约 3 秒）'
          : cast.error
            ? cast.error
            : cast.pageOnly
              ? '当前是网页解析线路：手机可扫码打开；电视 DLNA 需要先在网页里播放一下，再点投屏抓真实流'
              : cast.devices.length
                ? `找到 ${cast.devices.length} 个设备，点一下开始投屏`
                : '没有找到设备：确认电视已打开「投屏 / DLNA」，或直接用下面的浏览器地址'
    }
    const scanButton = $('#cast-scan')
    if (scanButton) {
      scanButton.disabled = cast.scanning
      scanButton.textContent = cast.scanning ? '搜索中…' : '搜索设备'
    }
    const list = $('#cast-devices')
    if (list) {
      if (!cast.devices.length) {
        list.innerHTML = `<li class="cast-empty">${
          cast.scanning
            ? '正在查找同一网络里的电视…'
            : '还没有发现设备。电视需要和电脑在同一个 Wi-Fi 下，并打开电视上的投屏 / DLNA 接收；也可以在电视浏览器里打开下面的地址。'
        }</li>`
      } else {
        list.innerHTML = cast.devices
          .map((device) => {
            const active = device.id === cast.deviceId
            const sub = [device.manufacturer, device.model].filter(Boolean).join(' · ') || device.host || 'DLNA 设备'
            return `
              <li>
                <button class="cast-device${active ? ' active' : ''}" data-id="${escapeHtml(device.id)}" ${
                  cast.busy || cast.scanning || cast.pageOnly ? 'disabled' : ''
                }>
                  <span class="cast-device-icon">${CAST_DEVICE_ICON}</span>
                  <span class="cast-device-main">
                    <span class="cast-device-name">${escapeHtml(device.name || '投屏设备')}</span>
                    <span class="cast-device-sub">${escapeHtml(sub)}</span>
                  </span>
                  <span class="cast-device-go">${active ? '投屏中' : '投屏'}</span>
                </button>
              </li>`
          })
          .join('')
      }
    }
    const activeBox = $('#cast-active')
    if (activeBox) {
      activeBox.hidden = !cast.casting
      if (cast.casting) {
        $('#cast-active-name').textContent = cast.deviceName || '投屏设备'
        $('#cast-active-state').textContent = CAST_STATE_TEXT[cast.transportState] || '投屏中'
        const percent = cast.duration > 0 ? Math.max(0, Math.min(100, (cast.position / cast.duration) * 100)) : 0
        $('#cast-progress-bar').style.width = `${percent.toFixed(1)}%`
        $('#cast-time-now').textContent = castClock(cast.position)
        $('#cast-time-total').textContent = cast.duration > 0 ? castClock(cast.duration) : '--:--'
        const playing = cast.transportState === 'PLAYING' || cast.transportState === 'TRANSITIONING'
        $('#cast-toggle').textContent = playing ? '暂停' : '继续'
        const note = $('#cast-note')
        note.hidden = !cast.error
        note.textContent = cast.error || ''
      }
    }
    updateCastButton()
  }

  function applyCastState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return
    const cast = state.cast
    cast.casting = Boolean(snapshot.casting)
    if (cast.casting) cast.pageOnly = false
    const device = snapshot.device || null
    cast.deviceId = device?.id || (cast.casting ? cast.deviceId : '')
    cast.deviceName = device?.name || ''
    cast.transportState = snapshot.transportState || cast.transportState
    cast.position = Number(snapshot.position) || 0
    cast.duration = Number(snapshot.duration) || 0
    cast.error = snapshot.note || ''
    cast.scanning = Boolean(snapshot.scanning)
    if (Array.isArray(snapshot.devices)) cast.devices = snapshot.devices
    renderCast()
  }

  async function loadCastPage(source) {
    const input = $('#cast-url')
    const hint = $('#cast-hint')
    const qr = $('#cast-qr')
    const qrRow = $('#cast-qr-row')
    try {
      const page = await window.desktop.castPage({ url: source.url, mime: source.mime, title: source.title })
      if (page?.ok) {
        state.cast.pageUrl = page.pageUrl
        if (input) input.value = page.pageUrl
        if (qr) {
          if (page.qrDataUrl) {
            qr.src = page.qrDataUrl
            qr.hidden = false
            if (qrRow) qrRow.hidden = false
          } else {
            qr.hidden = true
            qr.removeAttribute('src')
            if (qrRow) qrRow.hidden = true
          }
        }
        return
      }
      state.cast.pageUrl = ''
      if (input) input.value = ''
      if (qr) {
        qr.hidden = true
        qr.removeAttribute('src')
      }
      if (qrRow) qrRow.hidden = true
      if (hint && page?.error) hint.textContent = page.error
    } catch {
      /* 地址生成失败不影响设备投屏 */
    }
  }

  async function loadPageQr(pageUrl) {
    const input = $('#cast-url')
    const hint = $('#cast-hint')
    const qr = $('#cast-qr')
    const qrRow = $('#cast-qr-row')
    if (input) input.value = pageUrl || ''
    if (hint) {
      hint.textContent =
        '当前是网页解析线路：手机扫码可以直接在浏览器里播放这个解析页；电视 DLNA 投屏需要先在网页里播放一下，再点投屏抓真实流。'
    }
    if (!pageUrl) return
    try {
      const result = await window.desktop.castQr({ url: pageUrl })
      if (result?.ok && qr) {
        qr.src = result.qrDataUrl
        qr.hidden = false
        if (qrRow) qrRow.hidden = false
      }
    } catch {
      /* 二维码失败不影响复制地址 */
    }
  }

  async function openCastModal() {
    let source = currentCastSource()
    const pageMode = state.lastResult?.kind === 'page'
    if (!source && !state.cast.casting && pageMode) {
      state.cast.pageOnly = false
      state.cast.source = null
      state.cast.sniffing = true
      $('#cast-modal').hidden = false
      renderCast()
      let sniffed = null
      try {
        sniffed = await window.desktop.castSniff({ title: state.currentTitle })
      } catch {
        sniffed = null
      }
      state.cast.sniffing = false
      if (sniffed?.ok) {
        source = {
          url: sniffed.url,
          title: sniffed.title || state.currentTitle,
          mime: sniffed.mime || 'mp4',
          original: sniffed.original,
        }
        state.cast.source = source
      } else {
        state.cast.pageOnly = true
        state.cast.pageUrl = state.lastResult?.url || ''
        renderCast()
        await loadPageQr(state.cast.pageUrl)
        toast(sniffed?.error || '还没有抓到真实流；可以先用手机扫码打开当前解析页', 'warn', 6500)
        return
      }
    }
    if (!source && !state.cast.casting) {
      toast('先解析出一个能播放的视频，再点投屏；网页解析线路拿不到真实流地址，不能投屏。换到出 m3u8/mp4 的线路再试。', 'warn', 6200)
      return
    }
    if (source) state.cast.source = source
    state.cast.pageOnly = false
    $('#cast-modal').hidden = false
    $('#cast-url').value = state.cast.pageUrl || ''
    renderCast()
    if (source) loadCastPage(source)
    if (!state.cast.casting && !state.cast.devices.length) scanCast()
  }

  function closeCastModal() {
    $('#cast-modal').hidden = true
  }

  async function scanCast(userTriggered = false) {
    if (state.cast.scanning) return
    state.cast.scanning = true
    state.cast.error = ''
    renderCast()
    try {
      const result = await window.desktop.castScan()
      state.cast.devices = Array.isArray(result?.devices) ? result.devices : []
      state.cast.error = result?.ok ? '' : result?.error || '搜索设备失败'
      if (userTriggered && !state.cast.devices.length) {
        toast('没有找到可投屏设备：确认电视和电脑在同一个 Wi-Fi，并打开电视的投屏 / DLNA 接收', 'warn', 6200)
      }
    } catch (error) {
      state.cast.error = String(error?.message || error)
      if (userTriggered) toast(`搜索设备失败：${state.cast.error}`, 'error', 5200)
    } finally {
      state.cast.scanning = false
      renderCast()
    }
  }

  async function castTo(deviceId, { silent = false } = {}) {
    if (state.cast.busy) return
    const source = currentCastSource() || state.cast.source
    if (!source) {
      if (!silent) toast('当前没有可投屏的视频', 'warn')
      return
    }
    state.cast.source = source
    const video = state.mode === 'short' ? $('#short-video') : $('#video')
    const position = Number(video?.currentTime) || 0
    state.cast.busy = true
    renderCast()
    try {
      const result = await window.desktop.castStart({
        url: source.url,
        title: source.title,
        mime: source.mime,
        position: silent ? 0 : position,
        deviceId: String(deviceId || state.cast.deviceId || ''),
      })
      if (!result?.ok) {
        state.cast.error = result?.error || '投屏失败'
        if (!silent) toast(state.cast.error, 'warn', 6000)
        return
      }
      state.cast.casting = true
      state.cast.deviceId = result.device?.id || ''
      state.cast.deviceName = result.device?.name || ''
      state.cast.transportState = 'PLAYING'
      state.cast.position = silent ? 0 : position
      state.cast.error = ''
      state.cast.pageOnly = false
      // 投屏成功就把本机暂停，避免电视和电脑同时出声
      try {
        video?.pause()
      } catch {
        /* 忽略 */
      }
      if (!silent) {
        toast(`已投屏到「${result.device?.name || '电视'}」，电脑这边已暂停`, 'ok', 5200)
        loadCastPage(source)
      }
    } catch (error) {
      state.cast.error = String(error?.message || error)
      if (!silent) toast(`投屏失败：${state.cast.error}`, 'error', 6000)
    } finally {
      state.cast.busy = false
      renderCast()
    }
  }

  async function toggleCastPlayback() {
    if (!state.cast.casting) return
    try {
      const result = await window.desktop.castControl({ action: 'toggle' })
      if (!result?.ok) {
        toast(result?.error || '控制电视失败', 'warn', 5200)
        return
      }
      if (result.state) applyCastState(result.state)
    } catch (error) {
      toast(`控制电视失败：${String(error?.message || error)}`, 'warn', 5200)
    }
  }

  async function seekCast(delta) {
    if (!state.cast.casting) return
    const target = Math.max(0, (Number(state.cast.position) || 0) + Number(delta || 0))
    try {
      const result = await window.desktop.castControl({ action: 'seek', seconds: target })
      if (!result?.ok) {
        toast(result?.error || '电视快进失败', 'warn', 5200)
        return
      }
      state.cast.position = target
      renderCast()
    } catch (error) {
      toast(`电视快进失败：${String(error?.message || error)}`, 'warn', 5200)
    }
  }

  async function stopCast() {
    try {
      await window.desktop.castStop()
    } catch {
      /* 忽略 */
    }
    state.cast.casting = false
    state.cast.deviceId = ''
    state.cast.deviceName = ''
    state.cast.transportState = ''
    state.cast.position = 0
    state.cast.duration = 0
    state.cast.error = ''
    state.cast.pageOnly = false
    renderCast()
    toast('已停止投屏', 'ok')
  }

  /** 换集 / 换清晰度后把新画面重新推到同一个电视上。 */
  function recastIfNeeded() {
    if (!state.cast.casting) return
    const source = currentCastSource()
    if (!source) return
    state.cast.source = source
    setTimeout(() => castTo(state.cast.deviceId, { silent: true }), 1200)
  }

  // ---------------------------------------------------------------------------
  // 短视频（独立界面：解析 → 选清晰度 → 下载 mp4 / 短剧全集）
  // ---------------------------------------------------------------------------

  function hexToRgba(hex, alpha = 0.16) {
    const value = String(hex || '').replace('#', '')
    if (value.length !== 6) return `rgba(255,255,255,${alpha})`
    const red = parseInt(value.slice(0, 2), 16)
    const green = parseInt(value.slice(2, 4), 16)
    const blue = parseInt(value.slice(4, 6), 16)
    return `rgba(${red}, ${green}, ${blue}, ${alpha})`
  }

  function renderShortPlatforms() {
    const grid = $('#short-platform-grid')
    if (!grid) return
    grid.innerHTML = SHORT_PLATFORMS.map(
      (platform) => `
        <div class="short-platform-card" data-platform="${platform.key}" style="--brand:${platform.color};--brand-soft:${hexToRgba(platform.color)}">
          <button class="card-main" data-action="open">
            <img class="logo" src="${platform.icon}" alt="" />
            <span class="platform-meta"><b>${escapeHtml(platform.name)}</b></span>
            <em class="login-chip" data-auth="${platform.key}">未检测</em>
            <span class="card-go">进入</span>
          </button>
          <button class="card-ext" data-action="browser" title="用系统浏览器打开">↗</button>
        </div>`,
    ).join('')
    renderAuthBadges()
  }

  function updateShortBadge() {
    const badge = $('#short-platform-badge')
    if (!badge) return
    const platform = shortPlatformInfo(detectShortPlatform(normalizeUrlText($('#short-url-input').value)))
    badge.textContent = platform ? platform.name : '未识别'
    badge.classList.toggle('known', Boolean(platform))
    if (platform) badge.style.setProperty('--brand', platform.color)
    else badge.style.removeProperty('--brand')
  }

  // ---------------------------------------------------------------------------
  // 登录状态 / 特殊限制提示
  // ---------------------------------------------------------------------------

  async function refreshAuthStatus() {
    try {
      state.authStatus = (await window.desktop.authStatus([])) || {}
    } catch {
      return
    }
    renderAuthBadges()
    if (!$('#auth-modal').hidden) renderAuthLists()
  }

  // 音乐平台的登录状态由音乐模块维护（Cookie 存在 config.json），
  // 这里合并进来，让「登录与限制」里的音乐一行也能显示已登录 / 去登录置灰。
  async function refreshMusicAuthStatus() {
    try {
      const list = await window.desktop.musicPlatforms()
      for (const platform of list || []) {
        if (!platform?.key) continue
        state.authStatus[platform.key] = { loggedIn: Boolean(platform.loggedIn) }
      }
    } catch {
      /* 音乐状态拿不到就按未登录显示 */
    }
  }

  function renderAuthBadges() {
    $$('.login-chip').forEach((chip) => {
      const key = chip.dataset.auth
      const status = state.authStatus[key]
      if (!status) {
        chip.hidden = true
        return
      }
      chip.hidden = false
      const stateText = status.loggedIn === null || status.loggedIn === undefined
        ? '未知'
        : status.loggedIn
          ? '已登录'
          : '未登录'
      chip.textContent = stateText
      chip.classList.toggle('on', status.loggedIn === true)
      chip.classList.toggle('off', status.loggedIn === false)
      chip.title = status.loggedIn === true
        ? '检测到该平台的登录信息'
        : status.loggedIn === false
          ? '未检测到登录信息；需要高清 / 会员内容时，点平台卡片登录后再解析'
          : '该平台没有可靠的登录检测方式，需要会员内容时请先登录'
    })
  }

  // 弹窗里不再单独放「已登录 / 未登录」：已登录时「去登录」直接置灰不可点
  function authRowHtml(key, name, note) {
    const meta = browserMeta(key)
    const loggedIn = state.authStatus[key]?.loggedIn === true
    return `<div class="auth-row" style="--brand:${meta?.color || '#37e08b'}">
      <img class="auth-logo" src="${meta?.icon || 'assets/app-icon.png'}" alt="" />
      <div class="auth-row-main"><b>${escapeHtml(name)}</b><span>${escapeHtml(note)}</span></div>
      <button class="ghost-sm auth-login-btn" data-login="${key}"${loggedIn ? ' disabled' : ''} title="${loggedIn ? '已检测到登录状态，无需重复登录' : '在内置窗口打开平台并登录'}">去登录</button>
    </div>`
  }

  function renderAuthLists() {
    const longBox = $('#auth-long-list')
    const shortBox = $('#auth-short-list')
    const musicBox = $('#auth-music-list')
    if (longBox) {
      longBox.innerHTML = PLATFORMS.map((platform) =>
        authRowHtml(platform.key, LOGIN_NOTES[platform.key].name, LOGIN_NOTES[platform.key].note),
      ).join('')
    }
    if (shortBox) {
      shortBox.innerHTML = SHORT_PLATFORMS.map((platform) =>
        authRowHtml(platform.key, LOGIN_NOTES[platform.key].name, LOGIN_NOTES[platform.key].note),
      ).join('')
    }
    if (musicBox) {
      musicBox.innerHTML = MUSIC_PLATFORMS.map((platform) => authRowHtml(platform.key, platform.name, platform.note)).join('')
    }
  }

  async function openAuthModal() {
    await refreshAuthStatus()
    await refreshMusicAuthStatus()
    renderAuthLists()
    $('#auth-modal').hidden = false
  }

  function closeAuthModal() {
    $('#auth-modal').hidden = true
  }

  // 解析前提醒一次：用户至少知道这次可能拿不到高清 / 完整内容
  function warnIfNeedsLogin(key, mode) {
    if (!key) return
    const status = state.authStatus[key]
    if (!status || status.loggedIn !== false) return
    const token = `${mode}:${key}`
    if (state.loginHinted.has(token)) return
    state.loginHinted.add(token)
    const text = LOGIN_WARNINGS[mode]?.[key]
    if (text) toast(text, 'warn', 7000)
  }

  function switchMode(mode, { force = false } = {}) {
    const next = mode === 'short' || mode === 'music' ? mode : 'long'
    if (state.mode === next && !force) return
    state.mode = next
    try {
      localStorage.setItem('csp.mode', next)
    } catch {
      /* 忽略 */
    }
    if (state.browserOpen) hideBrowser({ mute: true })
    document.body.classList.toggle('mode-short', next === 'short')
    document.body.classList.toggle('mode-music', next === 'music')
    document.body.classList.toggle('music-scroll', next === 'music')
    $$('.long-only').forEach((node) => {
      node.hidden = next !== 'long'
    })
    $('#short-panel').hidden = next !== 'short'
    $('#music-panel').hidden = next !== 'music'
    $$('#mode-switch button').forEach((button) => {
      const active = button.dataset.mode === next
      button.classList.toggle('active', active)
      button.setAttribute('aria-selected', String(active))
    })
    // 短视频 / 音乐没有解析线路，设置里隐藏「解析线路」页签，避免误以为要配线路
    const linesTab = $('#modal-tabs button[data-tab="lines"]')
    if (linesTab) {
      linesTab.hidden = next !== 'long'
      if (next !== 'long' && linesTab.classList.contains('active')) switchTab('play')
    }
    if (next === 'short') {
      stopPlayback()
      window.MusicUI?.pause()
      updateShortBadge()
      $('#status-hint').textContent = 'Enter 解析 / 点平台卡片登录 / 右侧队列与历史'
      setStatus('短视频模式 · 支持抖音 / B站 / AcFun / 红果短剧 / 快手')
    } else if (next === 'music') {
      stopPlayback()
      try {
        $('#short-video').pause()
      } catch {
        /* 忽略 */
      }
      window.MusicUI?.show()
      $('#status-hint').textContent = '搜索歌曲 / 双击播放 / 右侧收藏与下载'
      setStatus('音乐模式 · 酷我 / 酷狗 / QQ音乐 / 网易云 / 汽水音乐')
    } else {
      window.MusicUI?.pause()
      const video = $('#short-video')
      try {
        video.pause()
      } catch {
        /* 忽略 */
      }
      // 切回长视频时，网页线路的播放器可能在上次离开时被静音
      setParseViewMuted(false)
      updateBadge()
      $('#status-hint').textContent = 'Enter 解析 / F11 全屏 / Ctrl+Shift+V 粘贴解析'
      setStatus(`就绪 · 共 ${(state.config?.lines || []).filter((line) => line.enabled).length} 条可用线路`)
    }
    refreshAuthStatus()
    updateLayoutMode()
  }

  function renderShortStage(name) {
    state.shortStage = name
    const batchOpen = Boolean(state.shortBatch.open)
    for (const id of ['empty', 'loading', 'error', 'result']) {
      const node = $(`#short-${id}`)
      if (node) node.hidden = batchOpen || id !== name
    }
    const batch = $('#short-batch')
    if (batch) batch.hidden = !batchOpen
    $('#short-panel')?.classList.toggle('has-result', name === 'result' && !batchOpen)
    // 「重新解析」挪到解析栏、和「解析视频」并排；只有解析出结果后才出现
    const reparse = $('#short-reparse')
    if (reparse) reparse.hidden = batchOpen || name !== 'result'
    const toggle = $('#short-batch-toggle')
    if (toggle) {
      toggle.classList.toggle('active', batchOpen)
      toggle.textContent = batchOpen ? '返回解析' : '批量下载'
    }
    updateShortScroll()
  }

  function currentShortQuality() {
    const result = state.shortResult
    if (!result) return null
    const list = result.qualities || []
    return list[state.shortQualityIndex] || list[0] || null
  }

  function shortMetaText(result) {
    const bits = []
    if (result.platformName) bits.push(result.platformName)
    if (result.author) bits.push(result.author)
    if (result.duration) bits.push(formatSeconds(result.duration))
    if (result.episodes && result.episodes.length > 1) bits.push(`共 ${result.episodes.length} 集`)
    return bits.join(' · ')
  }

  function renderShortResult() {
    const result = state.shortResult
    if (!result) return
    renderShortStage('result')
    $('#short-title').textContent = result.title || '未命名视频'
    $('#short-meta').textContent = shortMetaText(result) || '短视频'
    const cover = $('#short-cover')
    const image = $('#short-cover-img')
    if (result.cover) {
      image.src = result.cover
      cover.hidden = false
    } else {
      image.removeAttribute('src')
      cover.hidden = true
    }
    const select = $('#short-quality')
    select.innerHTML = ''
    const qualities = result.qualities || []
    qualities.forEach((quality, index) => {
      const option = document.createElement('option')
      const size = Number(quality.size) > 0 ? ` · ${(Number(quality.size) / 1024 / 1024).toFixed(1)} MB` : ''
      option.value = String(index)
      option.textContent = `${quality.label || quality.quality || '默认'}${size}`
      select.appendChild(option)
    })
    select.value = String(Math.min(state.shortQualityIndex, Math.max(0, qualities.length - 1)))
    $('#short-download').disabled = !qualities.length
    $('#short-play').disabled = !qualities.length
    // B 站 Cookie 过期时接口会明确返回未登录，这里把卡片状态一起纠正
    if (result.platformKey === 'bilibili' && result.login === false && result.cookie) {
      state.authStatus.bilibili = { ...(state.authStatus.bilibili || {}), loggedIn: false }
      renderAuthBadges()
    }
    const noteText = result.note || ''
    $('#short-note').textContent = noteText
    $('#short-note').hidden = !noteText
    playShortQuality()
    renderShortSeries()
    renderShortQueue()
  }

  let dashPreviewHinted = false
  function playShortQuality() {
    const quality = currentShortQuality()
    const video = $('#short-video')
    if (!quality || !video) return
    let chosen = quality
    if (quality.format === 'dash') {
      // DASH 档位是音视频分离流，只能下载时合并；在线预览退回最好的 MP4 档
      chosen =
        (state.shortResult?.qualities || []).find(
          (item) => item.format !== 'dash' && (item.playUrl || item.url),
        ) || null
      if (!chosen) {
        toast('这个清晰度只支持下载，当前没有可预览的 MP4 档位', 'warn', 4600)
        return
      }
      if (!dashPreviewHinted) {
        dashPreviewHinted = true
        toast(
          `预览使用 ${chosen.label || 'MP4 档位'}；下载会保存选中的 ${quality.label || '更高清晰度'}`,
          'ok',
          5200,
        )
      }
    }
    const target = chosen.playUrl || chosen.url
    if (!target) return
    try {
      video.src = target
      video.load()
      video.play().catch(() => {})
      $('#short-cover').hidden = true
    } catch {
      /* 忽略 */
    }
    recastIfNeeded()
  }

  function renderShortSeries() {
    const result = state.shortResult
    const box = $('#short-series')
    const list = $('#short-episodes')
    if (!result || !Array.isArray(result.episodes) || result.episodes.length <= 1) {
      box.hidden = true
      list.innerHTML = ''
      return
    }
    box.hidden = false
    const total = result.total || result.episodes.length
    $('#short-series-title').textContent = result.seriesTitle || result.title || '短剧全集'
    $('#short-series-count').textContent =
      `${result.episodes.length} 集` + (total > result.episodes.length ? ` / 共 ${total} 集` : '')
    list.innerHTML = result.episodes
      .map((episode, index) => {
        const selected = state.shortSelected.has(index)
        const label = episode.label || `第${index + 1}集`
        const extra = episode.title && episode.title !== label ? episode.title : ''
        return `
          <button class="short-episode${selected ? ' on' : ''}" data-index="${index}" title="${escapeHtml(episode.title || '')}">
            <span class="ep-check">${selected ? '✓' : ''}</span>
            <span class="ep-label">${escapeHtml(label)}</span>
            ${extra ? `<span class="ep-title">${escapeHtml(extra)}</span>` : ''}
          </button>`
      })
      .join('')
  }

  function toggleShortEpisode(index) {
    if (!Number.isInteger(index)) return
    if (state.shortSelected.has(index)) state.shortSelected.delete(index)
    else state.shortSelected.add(index)
    renderShortSeries()
  }

  function selectAllShortEpisodes(flag) {
    const result = state.shortResult
    if (!result?.episodes) return
    state.shortSelected = flag ? new Set(result.episodes.map((_, index) => index)) : new Set()
    renderShortSeries()
  }

  function shortQueueStatusText(item) {
    if (item.status === 'running') return `下载中 ${Number(item.percent) || 0}%`
    if (item.status === 'done') return item.existed ? '已存在，跳过' : '已完成'
    if (item.status === 'failed') return `失败${item.error ? `：${item.error}` : ''}`
    if (item.status === 'cancelled') return '已取消'
    if (item.status === 'interrupted') return '已中断'
    return '等待中'
  }

  function shortQueueItemId(item) {
    return item.id || item.key || ''
  }

  // 下载记录要能跨重启：状态一变就写进 config.json（进度不写，省得频繁落盘）
  function shortDownloadRecord(item) {
    return {
      id: shortQueueItemId(item),
      title: item.title,
      platform: item.platform,
      format: 'mp4',
      status: item.status,
      percent: Number(item.percent) || 0,
      savedPath: item.savedPath || '',
      error: item.error || '',
      existed: Boolean(item.existed),
      own: Boolean(item.own),
      at: item.at || Date.now(),
    }
  }

  function saveShortDownloadRecord(item) {
    if (!item) return
    const id = shortQueueItemId(item)
    if (!id) return
    if (!item.id) item.id = id
    try {
      const pending = window.desktop.shortDownloadRecord?.(shortDownloadRecord(item))
      if (pending?.catch) pending.catch(() => {})
    } catch {
      /* 记录失败不影响下载 */
    }
  }

  // ---------------- 短视频批量下载（收藏夹 / 稍后再看 / UP主合集 / 抖音合集） ----------------

  function formatShortViews(value) {
    const count = Number(value) || 0
    if (count >= 100000000) return `${(count / 100000000).toFixed(1)}亿`
    if (count >= 10000) return `${(count / 10000).toFixed(1)}万`
    return count > 0 ? String(count) : ''
  }

  function shortBatchItemMeta(item) {
    const bits = []
    if (item.author) bits.push(item.author)
    if (item.duration) bits.push(formatSeconds(item.duration))
    const views = formatShortViews(item.views)
    if (views) bits.push(`${views}播放`)
    return bits.join(' · ') || '短视频'
  }

  function openShortBatch(tab = '') {
    const batch = state.shortBatch
    batch.open = true
    if (state.mode !== 'short') switchMode('short')
    if (state.browserOpen) hideBrowser({ mute: true })
    if (tab) batch.tab = tab
    renderShortStage(state.shortStage || 'empty')
    renderShortBatch()
    if (batch.tab === 'fav' && !batch.overview && !batch.loading) loadShortBatchOverview()
    updateShortScroll()
  }

  function closeShortBatch() {
    const batch = state.shortBatch
    if (!batch.open) return
    batch.open = false
    renderShortStage(state.shortResult ? 'result' : 'empty')
  }

  function setShortBatchTab(tab) {
    const batch = state.shortBatch
    const next = ['fav', 'space', 'link'].includes(tab) ? tab : 'fav'
    batch.tab = next
    if (batch.source) {
      batch.source = null
      batch.list = null
      batch.itemsError = ''
      batch.itemsLoading = false
      batch.selected = new Set()
      batch.itemState = new Map()
      batch.itemError = new Map()
      batch.resolve = { running: false, done: 0, total: 0, failed: 0, current: '' }
    }
    renderShortBatch()
    if (next === 'fav' && !batch.overview && !batch.loading) loadShortBatchOverview()
    updateShortScroll()
  }

  function renderShortBatch() {
    const batch = state.shortBatch
    const view = $('#short-batch-view')
    if (!view || !batch.open) return
    $$('.short-batch-tab').forEach((button) => {
      const active = button.dataset.btab === batch.tab
      button.classList.toggle('active', active)
      button.setAttribute('aria-selected', String(active))
    })
    if (batch.source) {
      renderShortBatchItems(view)
      return
    }
    if (batch.tab === 'fav') renderShortBatchFav(view)
    else if (batch.tab === 'space') renderShortBatchSpace(view)
    else renderShortBatchLink(view)
  }

  function renderShortBatchFav(view) {
    const batch = state.shortBatch
    if (batch.loading) {
      view.innerHTML = '<div class="batch-loading"><div class="spinner"></div><span>正在读取 B 站账号的收藏夹…</span></div>'
      return
    }
    const ov = batch.overview
    if (batch.error || !ov || !ov.ok) {
      const notLoggedIn = ov && ov.loggedIn === false
      const message = batch.error || ov?.error || '读取 B 站账号信息失败'
      view.innerHTML = `
        <div class="batch-hero">
          <h3>${notLoggedIn ? '先登录 B 站账号' : '读取收藏夹失败'}</h3>
          <p>${escapeHtml(message)}</p>
          <div class="batch-hero-actions">
            <button class="primary-sm" data-baction="open-login">打开 B 站登录</button>
            <button class="ghost-sm" data-baction="refresh-overview">登录后刷新</button>
          </div>
          <p class="batch-tip">登录只在内置窗口里进行；登录完成后回到这里点「登录后刷新」，就能看到账号里的收藏夹和稍后再看。</p>
        </div>
      `
      return
    }
    const folders = Array.isArray(ov.folders) ? ov.folders : []
    const followed = Array.isArray(ov.followed) ? ov.followed : []
    const folderRow = (folder, tag = '', group = 'created') => {
      const meta = [`${Number(folder.count) || 0} 个视频`]
      if (folder.private) meta.push('私密')
      if (folder.owner) meta.push(`UP主 ${folder.owner}`)
      return `
        <button class="batch-folder" data-baction="open-source" data-platform="bilibili" data-type="fav" data-group="${group}" data-id="${escapeHtml(folder.id)}" data-mid="${escapeHtml(ov.mid)}" data-title="${escapeHtml(folder.title)}">
          <span class="batch-folder-cover">${folder.cover ? `<img src="${escapeHtml(folder.cover)}" referrerpolicy="no-referrer" loading="lazy" alt="" />` : '收藏'}</span>
          <span class="batch-folder-main"><b>${escapeHtml(folder.title)}</b><small>${escapeHtml(meta.join(' · '))}</small></span>
          ${tag ? `<span class="batch-folder-tag">${tag}</span>` : ''}
          <span class="batch-folder-go">批量下载 ›</span>
        </button>
      `
    }
    view.innerHTML = `
      <div class="batch-user">
        ${ov.face ? `<img src="${escapeHtml(ov.face)}" referrerpolicy="no-referrer" alt="" />` : `<span class="batch-user-face">${escapeHtml((ov.uname || 'B').slice(0, 1))}</span>`}
        <div class="batch-user-main"><b>${escapeHtml(ov.uname || 'B 站账号')}</b><small>UID ${escapeHtml(ov.mid)}${ov.vip ? ' · 大会员' : ''}</small></div>
        <button class="mini-btn" data-baction="refresh-overview">刷新</button>
      </div>
      ${ov.warning ? `<div class="batch-notice warn"><span>${escapeHtml(ov.warning)}</span></div>` : ''}
      <div class="batch-section-title">我创建的收藏夹 <small>${folders.length} 个</small></div>
      <div class="short-batch-list">
        ${folders.length ? folders.map((folder) => folderRow(folder)).join('') : '<p class="batch-tip">账号里还没有创建的收藏夹。</p>'}
      </div>
      ${
        followed.length
          ? `<div class="batch-section-title">我收藏的收藏夹 <small>${followed.length} 个</small></div>
             <div class="short-batch-list">${followed.map((folder) => folderRow(folder, '收藏', 'collected')).join('')}</div>`
          : ''
      }
      <div class="batch-section-title">其他</div>
      <div class="short-batch-list">
        <button class="batch-folder" data-baction="open-source" data-platform="bilibili" data-type="toview" data-group="toview" data-id="toview" data-mid="${escapeHtml(ov.mid)}" data-title="稍后再看">
          <span class="batch-folder-cover">稍后</span>
          <span class="batch-folder-main"><b>稍后再看</b><small>${Number(ov.toviewCount) || 0} 个视频</small></span>
          <span class="batch-folder-go">批量下载 ›</span>
        </button>
      </div>
      <p class="batch-tip">点任意收藏夹或稍后再看，会列出里面的全部视频并默认全选，可以取消勾选后加入下载队列；下载时会自动放进以收藏夹 / 合集命名的文件夹。</p>
    `
  }

  function renderShortBatchSpace(view) {
    const batch = state.shortBatch
    const form = `
      <div class="batch-form">
        <input id="short-batch-space-input" type="text" spellcheck="false" autocomplete="off" placeholder="粘贴 UP 主空间链接或 UID，例如 space.bilibili.com/546195 或 546195" value="${escapeHtml(batch.spaceInput || '')}" />
        <button class="primary-sm" data-baction="space-load" ${batch.spaceLoading ? 'disabled' : ''}>${batch.spaceLoading ? '读取中…' : '读取合集'}</button>
      </div>
      <p class="batch-tip">会列出这位 UP 主的「合集」「系列」和全部投稿，可以整组勾选后批量下载。</p>
    `
    if (batch.spaceLoading && !batch.space) {
      view.innerHTML = form + '<div class="batch-loading"><div class="spinner"></div><span>正在读取 UP 主的合集和系列…</span></div>'
      return
    }
    if (batch.spaceError) {
      view.innerHTML = form + `<div class="batch-notice"><span>${escapeHtml(batch.spaceError)}</span></div>`
      return
    }
    const space = batch.space
    if (!space) {
      view.innerHTML =
        form +
        '<div class="batch-hero"><h3>按 UP 主批量下载</h3><p>粘贴 UP 主空间链接（space.bilibili.com/123456）或直接填 UID，读取 TA 的合集、系列和投稿。</p></div>'
      return
    }
    const row = (item, tag) => `
      <button class="batch-folder" data-baction="open-source" data-platform="bilibili" data-type="${item.type}" data-id="${escapeHtml(item.id)}" data-mid="${escapeHtml(item.mid || space.mid)}" data-title="${escapeHtml(item.title)}">
        <span class="batch-folder-cover">${item.cover ? `<img src="${escapeHtml(item.cover)}" referrerpolicy="no-referrer" loading="lazy" alt="" />` : tag}</span>
        <span class="batch-folder-main"><b>${escapeHtml(item.title)}</b><small>${Number(item.count) || 0} 个视频</small></span>
        <span class="batch-folder-tag">${tag}</span>
        <span class="batch-folder-go">批量下载 ›</span>
      </button>
    `
    const seasons = Array.isArray(space.seasons) ? space.seasons : []
    const series = Array.isArray(space.series) ? space.series : []
    view.innerHTML = `
      ${form}
      <div class="batch-user">
        ${space.face ? `<img src="${escapeHtml(space.face)}" referrerpolicy="no-referrer" alt="" />` : `<span class="batch-user-face">${escapeHtml((space.name || 'UP').slice(0, 1))}</span>`}
        <div class="batch-user-main"><b>${escapeHtml(space.name || `UP主 ${space.mid}`)}</b><small>UID ${escapeHtml(space.mid)}${space.fans ? ` · ${formatShortViews(space.fans)} 粉丝` : ''}</small></div>
      </div>
      <div class="batch-section-title">合集和系列 <small>${seasons.length + series.length} 个</small></div>
      <div class="short-batch-list">
        ${seasons.map((item) => row(item, '合集')).join('')}
        ${series.map((item) => row(item, '系列')).join('')}
        ${seasons.length + series.length ? '' : '<p class="batch-tip">这位 UP 主没有公开的合集或系列，可以直接下载全部投稿。</p>'}
      </div>
      <div class="batch-section-title">投稿</div>
      <div class="short-batch-list">
        <button class="batch-folder" data-baction="open-source" data-platform="bilibili" data-type="uploads" data-id="${escapeHtml(space.mid)}" data-mid="${escapeHtml(space.mid)}" data-title="${escapeHtml((space.name || 'UP主') + '的投稿')}">
          <span class="batch-folder-cover">投稿</span>
          <span class="batch-folder-main"><b>全部投稿</b><small>${Number(space.uploadsCount) > 0 ? `${space.uploadsCount} 个视频` : '按发布时间从新到旧列出'}</small></span>
          <span class="batch-folder-go">批量下载 ›</span>
        </button>
      </div>
    `
  }

  function renderShortBatchLink(view) {
    const batch = state.shortBatch
    const form = `
      <div class="batch-form">
        <input id="short-batch-link-input" type="text" spellcheck="false" autocomplete="off" placeholder="粘贴 B站收藏夹 / 合集 / UP主空间链接，或抖音合集 / 短剧链接" value="${escapeHtml(batch.linkInput || '')}" />
        <button class="primary-sm" data-baction="link-load" ${batch.linkLoading ? 'disabled' : ''}>${batch.linkLoading ? '读取中…' : '加载列表'}</button>
      </div>
      <p class="batch-tip">支持：B站收藏夹（space.bilibili.com/…/favlist?fid=…）、合集 / 系列（space.bilibili.com/…/lists/…）、UP 主空间、合集里的视频链接；抖音合集 / 短剧链接。粘贴后会自动列出全部视频。</p>
    `
    if (batch.linkLoading) {
      view.innerHTML = form + '<div class="batch-loading"><div class="spinner"></div><span>正在识别链接并读取列表…</span></div>'
      return
    }
    if (batch.linkError) {
      view.innerHTML = form + `<div class="batch-notice"><span>${escapeHtml(batch.linkError)}</span></div>`
      return
    }
    view.innerHTML =
      form +
      '<div class="batch-hero"><h3>粘贴链接批量下载</h3><p>把一个收藏夹、合集、UP 主空间或抖音合集链接粘到上面，点「加载列表」就能勾选批量下载。</p></div>'
  }

  function shortBatchSelectableItems() {
    const batch = state.shortBatch
    return (batch.list?.items || []).filter((item) => batch.itemState.get(item.key) !== 'queued')
  }

  function shortBatchSelectedItems() {
    const batch = state.shortBatch
    return shortBatchSelectableItems().filter((item) => batch.selected.has(item.key))
  }

  function shortBatchItemHtml(item) {
    const batch = state.shortBatch
    const status = batch.itemState.get(item.key) || ''
    const error = batch.itemError.get(item.key) || ''
    const queued = status === 'queued'
    const selected = queued || batch.selected.has(item.key)
    const stateText =
      status === 'queued' ? '已加入队列' : status === 'resolving' ? '解析中…' : status === 'failed' ? `失败：${error || '解析失败'}` : ''
    return `
      <div class="batch-item ${selected ? 'on' : ''} ${queued ? 'queued' : ''} ${status === 'failed' ? 'failed' : ''}" data-baction="toggle-item" data-key="${escapeHtml(item.key)}" title="${escapeHtml(item.title)}">
        <span class="ep-check">${selected ? '✓' : ''}</span>
        <span class="batch-cover">${item.cover ? `<img src="${escapeHtml(item.cover)}" referrerpolicy="no-referrer" loading="lazy" alt="" />` : '▶'}</span>
        <span class="batch-item-main"><b>${escapeHtml(item.title)}</b><small>${escapeHtml(shortBatchItemMeta(item))}</small></span>
        <span class="batch-item-state ${status}" title="${escapeHtml(error)}">${escapeHtml(stateText)}</span>
      </div>
    `
  }

  function renderShortBatchItems(view) {
    const batch = state.shortBatch
    const source = batch.source
    if (!source) return
    if (batch.itemsError && !batch.list) {
      view.innerHTML = `
        <div class="batch-items-head"><button class="mini-btn" data-baction="back">← 返回</button><div class="batch-items-title"><b>${escapeHtml(source.title || '读取失败')}</b><span>批量下载</span></div></div>
        <div class="batch-notice">
          <span>${escapeHtml(batch.itemsError)}</span>
          <span class="batch-notice-actions">
            ${source.platform === 'bilibili' ? '<button class="ghost-sm" data-baction="open-login">打开 B 站登录</button>' : ''}
            <button class="ghost-sm" data-baction="reload-list">重试</button>
          </span>
        </div>
      `
      return
    }
    if (!batch.list) {
      view.innerHTML = `
        <div class="batch-items-head"><button class="mini-btn" data-baction="back">← 返回</button><div class="batch-items-title"><b>正在读取列表…</b><span>${escapeHtml(source.title || '')}</span></div></div>
        <div class="batch-loading"><div class="spinner"></div><span>正在读取视频列表…</span></div>
      `
      return
    }
    const list = batch.list
    const items = list?.items || []
    const selected = shortBatchSelectedItems()
    const selectable = shortBatchSelectableItems()
    const run = batch.resolve
    const progress = run.running
      ? `正在解析 ${run.done}/${run.total}${run.current ? ` · ${run.current}` : ''}`
      : run.total
        ? run.failed
          ? `已加入 ${run.total - run.failed} 个，${run.failed} 个失败（可重新开始重试）`
          : `已全部加入下载队列（${run.total} 个）`
        : ''
    view.innerHTML = `
      <div class="batch-items-head">
        <button class="mini-btn" data-baction="back">← 返回</button>
        <div class="batch-items-title">
          <b>${escapeHtml(list.title || source.title || '批量下载')}</b>
          <span>已加载 ${items.length} / 共 ${Number(list.total) || items.length} 个视频${list.invalid ? ` · 已跳过 ${list.invalid} 个失效视频` : ''}</span>
        </div>
      </div>
      ${list.warning ? `<div class="batch-notice warn"><span>${escapeHtml(list.warning)}</span></div>` : ''}
      <div class="batch-toolbar">
        <button class="mini-btn" data-baction="select-all">全选</button>
        <button class="mini-btn" data-baction="select-none">全不选</button>
        <span class="batch-count" id="short-batch-count">已选 ${selected.length} / ${selectable.length}</span>
        <span class="batch-progress" id="short-batch-progress">${escapeHtml(progress)}</span>
        <button class="primary-sm" id="short-batch-start" data-baction="start-download" ${selected.length && !run.running ? '' : 'disabled'}>开始批量下载${selected.length ? `（${selected.length}）` : ''}</button>
      </div>
      <div class="batch-items" id="short-batch-items">${items.map((item) => shortBatchItemHtml(item)).join('')}</div>
      ${
        list.hasMore
          ? `<div class="batch-more"><button class="ghost-sm" data-baction="load-more" ${batch.itemsLoading ? 'disabled' : ''}>${batch.itemsLoading ? '正在加载…' : `加载更多（还剩约 ${Math.max(0, (Number(list.total) || items.length) - items.length)} 个）`}</button></div>`
          : ''
      }
    `
  }

  function updateShortBatchItemNode(item) {
    const batch = state.shortBatch
    const node = Array.from(document.querySelectorAll('#short-batch-items .batch-item')).find(
      (element) => element.dataset.key === item.key,
    )
    if (!node) return
    const status = batch.itemState.get(item.key) || ''
    const error = batch.itemError.get(item.key) || ''
    const queued = status === 'queued'
    const selected = queued || batch.selected.has(item.key)
    node.classList.toggle('on', selected)
    node.classList.toggle('queued', queued)
    node.classList.toggle('failed', status === 'failed')
    const check = node.querySelector('.ep-check')
    if (check) check.textContent = selected ? '✓' : ''
    const stateNode = node.querySelector('.batch-item-state')
    if (stateNode) {
      stateNode.className = `batch-item-state ${status}`
      stateNode.textContent =
        status === 'queued' ? '已加入队列' : status === 'resolving' ? '解析中…' : status === 'failed' ? `失败：${error || '解析失败'}` : ''
      stateNode.title = error
    }
  }

  function updateShortBatchCount() {
    const batch = state.shortBatch
    const selected = shortBatchSelectedItems()
    const selectable = shortBatchSelectableItems()
    const count = $('#short-batch-count')
    if (count) count.textContent = `已选 ${selected.length} / ${selectable.length}`
    const button = $('#short-batch-start')
    if (button) {
      button.disabled = !selected.length || batch.resolve.running
      button.textContent = `开始批量下载${selected.length ? `（${selected.length}）` : ''}`
    }
  }

  function updateShortBatchProgress() {
    const progress = $('#short-batch-progress')
    if (!progress) return
    const run = state.shortBatch.resolve
    if (run.running) progress.textContent = `正在解析 ${run.done}/${run.total}${run.current ? ` · ${run.current}` : ''}`
    else if (run.total) {
      progress.textContent = run.failed
        ? `已加入 ${run.total - run.failed} 个，${run.failed} 个失败（可重新开始重试）`
        : `已全部加入下载队列（${run.total} 个）`
    } else progress.textContent = ''
  }

  function toggleShortBatchItem(key) {
    const batch = state.shortBatch
    const item = batch.list?.items?.find((entry) => entry.key === key)
    if (!item) return
    if (batch.itemState.get(key) === 'queued') {
      toast('这条已经加入下载队列了')
      return
    }
    if (batch.selected.has(key)) batch.selected.delete(key)
    else batch.selected.add(key)
    updateShortBatchItemNode(item)
    updateShortBatchCount()
  }

  async function loadShortBatchOverview() {
    const batch = state.shortBatch
    batch.loading = true
    batch.error = ''
    renderShortBatch()
    let result = null
    try {
      result = await window.desktop.shortBatchOverview({ platform: 'bilibili' })
    } catch (error) {
      result = { ok: false, error: String(error?.message || error) }
    }
    batch.loading = false
    batch.overview = result || { ok: false, error: '读取失败' }
    renderShortBatch()
  }

  async function loadShortBatchSpace() {
    const batch = state.shortBatch
    const input = ($('#short-batch-space-input')?.value ?? batch.spaceInput ?? '').trim()
    batch.spaceInput = input
    if (!input) {
      toast('先粘贴 UP 主空间链接或 UID', 'warn')
      return
    }
    batch.spaceLoading = true
    batch.spaceError = ''
    batch.space = null
    renderShortBatch()
    let result = null
    try {
      result = await window.desktop.shortBatchSpace({ input })
    } catch (error) {
      result = { ok: false, error: String(error?.message || error) }
    }
    batch.spaceLoading = false
    if (!result?.ok) {
      batch.spaceError = result?.error || '读取 UP 主信息失败'
      renderShortBatch()
      return
    }
    batch.space = result
    renderShortBatch()
  }

  async function loadShortBatchLink() {
    const batch = state.shortBatch
    const input = ($('#short-batch-link-input')?.value ?? batch.linkInput ?? '').trim()
    batch.linkInput = input
    if (!input) {
      toast('先粘贴要批量下载的链接', 'warn')
      return
    }
    batch.linkLoading = true
    batch.linkError = ''
    renderShortBatch()
    let result = null
    try {
      result = await window.desktop.shortBatchParseUrl({ url: input })
    } catch (error) {
      result = { ok: false, error: String(error?.message || error) }
    }
    batch.linkLoading = false
    if (!result?.ok) {
      batch.linkError = result?.error || '解析链接失败'
      renderShortBatch()
      return
    }
    if (result.kind === 'space') {
      batch.tab = 'space'
      batch.spaceInput = result.mid
      batch.space = null
      batch.spaceError = ''
      renderShortBatch()
      loadShortBatchSpace()
      return
    }
    if (result.kind === 'source') {
      openShortBatchSource(result.source, { keepTab: true })
      return
    }
    if (result.kind === 'resolved' && result.result) {
      const resolved = result.result
      const episodes = Array.isArray(resolved.episodes) ? resolved.episodes : []
      if (!episodes.length) {
        batch.linkError = '没有可批量下载的分集'
        renderShortBatch()
        return
      }
      const items = episodes.map((episode, index) => ({
        key: `ep-${index}-${String(episode.bvid || index).replace(/[^0-9A-Za-z_-]/g, '')}`,
        platform: resolved.platformKey || resolved.platform || 'short',
        platformName: resolved.platformName || '短视频',
        title: episode.title || episode.label || `第${index + 1}集`,
        author: resolved.author || '',
        cover: episode.cover || resolved.cover || '',
        duration: 0,
        views: 0,
        url: episode.url || resolved.pageUrl || '',
        qualities: episode.qualities || [],
      }))
      batch.source = { platform: resolved.platformKey || resolved.platform || 'short', type: 'resolved', title: resolved.seriesTitle || resolved.title || '合集' }
      batch.list = {
        platformName: resolved.platformName || '短视频',
        title: resolved.seriesTitle || resolved.title || '合集',
        total: items.length,
        items,
        hasMore: false,
        invalid: 0,
        warning: '',
      }
      batch.selected = new Set(items.map((item) => item.key))
      batch.itemState = new Map()
      batch.itemError = new Map()
      batch.itemsError = ''
      batch.resolve = { running: false, done: 0, total: 0, failed: 0, current: '' }
      renderShortBatch()
      return
    }
    batch.linkError = '没有识别出这个链接里的合集 / 收藏夹信息'
    renderShortBatch()
  }

  function openShortBatchSource(source, options = {}) {
    const batch = state.shortBatch
    batch.source = { ...source }
    batch.list = null
    batch.itemsError = ''
    batch.itemsLoading = false
    batch.selected = new Set()
    batch.itemState = new Map()
    batch.itemError = new Map()
    batch.resolve = { running: false, done: 0, total: 0, failed: 0, current: '' }
    if (!options.keepTab) batch.tab = source.platform === 'douyin' ? 'link' : ['season', 'series', 'uploads'].includes(source.type) ? 'space' : 'fav'
    renderShortBatch()
    loadShortBatchList({ reset: true, page: 1 })
  }

  function backFromShortBatchSource() {
    const batch = state.shortBatch
    batch.source = null
    batch.list = null
    batch.itemsError = ''
    batch.itemsLoading = false
    batch.selected = new Set()
    batch.itemState = new Map()
    batch.itemError = new Map()
    batch.resolve = { running: false, done: 0, total: 0, failed: 0, current: '' }
    batch.loadToken = (batch.loadToken || 0) + 1
    renderShortBatch()
    if (batch.tab === 'fav' && !batch.overview && !batch.loading) loadShortBatchOverview()
  }

  async function loadShortBatchList({ reset = false, page = 1 } = {}) {
    const batch = state.shortBatch
    const source = batch.source
    if (!source) return
    if (batch.itemsLoading && !reset) return
    const token = (batch.loadToken || 0) + 1
    batch.loadToken = token
    batch.itemsLoading = true
    if (reset) {
      batch.itemsError = ''
      batch.list = null
      batch.selected = new Set()
      batch.itemState = new Map()
      batch.itemError = new Map()
    }
    renderShortBatch()
    let result = null
    try {
      result = await window.desktop.shortBatchList({ source, page })
    } catch (error) {
      result = { ok: false, error: String(error?.message || error) }
    }
    if (batch.loadToken !== token || batch.source !== source) return
    batch.itemsLoading = false
    if (!result?.ok) {
      batch.itemsError = result?.error || '读取列表失败'
      renderShortBatch()
      return
    }
    const prevItems = reset ? [] : batch.list?.items || []
    const existingKeys = new Set(prevItems.map((item) => item.key))
    const incoming = (result.items || []).filter((item) => !existingKeys.has(item.key))
    const merged = [...prevItems, ...incoming]
    const previous = reset ? null : batch.list
    batch.list = {
      platformName: result.platformName || previous?.platformName || (source.platform === 'douyin' ? '抖音' : '哔哩哔哩'),
      title: result.sourceTitle || previous?.title || source.title || '批量下载',
      total: Math.max(Number(result.total) || 0, merged.length),
      page: Number(result.page) || page,
      hasMore: Boolean(result.hasMore),
      invalid: (previous?.invalid || 0) + (Number(result.invalid) || 0),
      warning: result.warning || '',
      items: merged,
    }
    if (reset) {
      batch.selected = new Set(merged.map((item) => item.key))
      batch.resolve = { running: false, done: 0, total: 0, failed: 0, current: '' }
    } else {
      for (const item of incoming) batch.selected.add(item.key)
    }
    batch.itemsError = ''
    renderShortBatch()
  }

  async function resolveShortBatchDownload(item) {
    if (Array.isArray(item.qualities) && item.qualities.length) {
      const payload = shortDownloadPayload(item.qualities[0])
      if (!payload.url && !payload.dash) return { ok: false, error: '没有可下载的地址' }
      return {
        ok: true,
        url: payload.url,
        dash: payload.dash,
        referer: item.platform === 'douyin' ? 'https://www.douyin.com/' : '',
        cookie: '',
      }
    }
    const platformKey = item.platform || ''
    if (platformKey === 'douyin') return { ok: false, error: '该集没有返回直链（可能需要登录/付费）' }
    let result = null
    if (platformKey === 'bilibili') {
      try {
        result = await window.desktop.shortBatchResolve({ platform: 'bilibili', bvid: item.bvid, aid: item.aid })
      } catch (error) {
        result = { ok: false, error: String(error?.message || error) }
      }
      if (!result?.ok || !result.qualities?.length) return { ok: false, error: result?.error || 'B 站解析失败' }
    } else {
      if (!isHttpUrl(item.url)) return { ok: false, error: '缺少视频链接' }
      try {
        result = await window.desktop.shortResolve({ url: item.url })
      } catch (error) {
        result = { ok: false, error: String(error?.message || error) }
      }
      const quality = result?.qualities?.[0] || result?.episodes?.find((episode) => episode.qualities?.length)?.qualities?.[0]
      if (!result?.ok || !quality) return { ok: false, error: result?.error || '没有拿到清晰度' }
      result = { ...result, qualities: [quality] }
    }
    const payload = shortDownloadPayload(result.qualities[0])
    if (!payload.url && !payload.dash) return { ok: false, error: '没有可下载的地址' }
    return {
      ok: true,
      url: payload.url,
      dash: payload.dash,
      referer: result.referer || (platformKey === 'bilibili' ? 'https://www.bilibili.com/' : ''),
      cookie: result.cookie || '',
    }
  }

  async function startShortBatchDownload() {
    const batch = state.shortBatch
    const list = batch.list
    const source = batch.source
    if (!list || !source || batch.resolve.running) return
    const pending = shortBatchSelectedItems().filter((item) => batch.itemState.get(item.key) !== 'queued')
    if (!pending.length) {
      toast('选中的视频已经全部加入下载队列了', 'ok')
      return
    }
    const run = { running: true, done: 0, total: pending.length, failed: 0, current: '' }
    batch.resolve = run
    const itemState = batch.itemState
    const itemError = batch.itemError
    const subdir = String(list.title || source.title || '批量下载').trim() || '批量下载'
    const platformName = list.platformName || (source.platform === 'douyin' ? '抖音' : '哔哩哔哩')
    let added = 0
    let failed = 0
    let cursor = 0
    updateShortBatchProgress()
    updateShortBatchCount()
    const refreshItem = (item) => {
      if (batch.list !== list) return
      updateShortBatchItemNode(item)
      if (batch.resolve === run) updateShortBatchProgress()
    }
    const worker = async () => {
      for (;;) {
        const index = cursor
        cursor += 1
        if (index >= pending.length) return
        const item = pending[index]
        itemState.set(item.key, 'resolving')
        itemError.delete(item.key)
        run.current = item.title || ''
        refreshItem(item)
        const payload = await resolveShortBatchDownload(item)
        if (!payload.ok) {
          itemState.set(item.key, 'failed')
          itemError.set(item.key, payload.error || '解析失败')
          failed += 1
          run.failed += 1
          run.done += 1
          refreshItem(item)
          continue
        }
        const queued = enqueueShortDownload({
          title: item.title || '视频',
          url: payload.url,
          dash: payload.dash,
          referer: payload.referer,
          cookie: payload.cookie,
          subdir,
          platform: platformName,
        })
        if (queued) {
          itemState.set(item.key, 'queued')
          itemError.delete(item.key)
          added += 1
          processShortQueue()
        } else {
          itemState.set(item.key, 'failed')
          itemError.set(item.key, '加入下载队列失败')
          failed += 1
          run.failed += 1
        }
        run.done += 1
        refreshItem(item)
      }
    }
    try {
      await Promise.all([worker(), worker(), worker()])
    } finally {
      run.running = false
      run.current = ''
      if (batch.resolve === run) {
        updateShortBatchProgress()
        updateShortBatchCount()
      }
      if (batch.list === list && batch.open) renderShortBatch()
      toast(
        added ? `已加入 ${added} 个下载任务${failed ? `，${failed} 个失败` : ''}` : `没有加入下载任务${failed ? `（${failed} 个解析失败）` : ''}`,
        added ? 'ok' : 'warn',
        5000,
      )
    }
  }

  function onShortBatchClick(event) {
    const tabButton = event.target.closest('[data-btab]')
    if (tabButton) {
      setShortBatchTab(tabButton.dataset.btab)
      return
    }
    const actionButton = event.target.closest('[data-baction]')
    if (!actionButton) return
    const action = actionButton.dataset.baction
    const batch = state.shortBatch
    if (action === 'refresh-overview') loadShortBatchOverview()
    else if (action === 'open-login') {
      openBrowser('bilibili')
      toast('已打开 B 站：登录后回到这里点「登录后刷新」', 'ok', 5000)
    } else if (action === 'space-load') loadShortBatchSpace()
    else if (action === 'link-load') loadShortBatchLink()
    else if (action === 'open-source') {
      openShortBatchSource({
        platform: actionButton.dataset.platform || 'bilibili',
        platformName: actionButton.dataset.platform === 'douyin' ? '抖音' : '哔哩哔哩',
        type: actionButton.dataset.type || 'fav',
        id: actionButton.dataset.id || '',
        mid: actionButton.dataset.mid || actionButton.dataset.id || '',
        title: actionButton.dataset.title || '',
      })
    } else if (action === 'back') backFromShortBatchSource()
    else if (action === 'reload-list') loadShortBatchList({ reset: true, page: 1 })
    else if (action === 'load-more') loadShortBatchList({ reset: false, page: (Number(batch.list?.page) || 1) + 1 })
    else if (action === 'select-all') {
      batch.selected = new Set(shortBatchSelectableItems().map((item) => item.key))
      renderShortBatch()
    } else if (action === 'select-none') {
      batch.selected = new Set()
      renderShortBatch()
    } else if (action === 'start-download') startShortBatchDownload()
    else if (action === 'toggle-item') {
      const row = event.target.closest('.batch-item')
      if (row) toggleShortBatchItem(row.dataset.key)
    }
  }

  function onShortBatchInput(event) {
    const target = event.target
    if (target.id === 'short-batch-space-input') state.shortBatch.spaceInput = target.value
    else if (target.id === 'short-batch-link-input') state.shortBatch.linkInput = target.value
  }

  function onShortBatchKeydown(event) {
    if (event.key !== 'Enter') return
    if (event.target.id === 'short-batch-space-input') {
      event.preventDefault()
      loadShortBatchSpace()
    } else if (event.target.id === 'short-batch-link-input') {
      event.preventDefault()
      loadShortBatchLink()
    }
  }

  function renderShortQueue() {
    const list = $('#short-queue-list')
    if (!list) return
    if (!state.shortQueue.length) {
      list.innerHTML = '<li class="short-queue-empty">还没有下载任务</li>'
      $('#short-queue-legend').textContent = ''
      return
    }
    list.innerHTML = state.shortQueue
      .map((item) => {
        const label = shortQueueStatusText(item)
        const id = shortQueueItemId(item)
        const busy = item.status === 'queued' || item.status === 'running'
        return `<li class="short-queue-item ${item.status}" data-id="${escapeHtml(id)}" title="${escapeHtml(item.savedPath || '')}">
          <span class="q-name">${escapeHtml(item.title)}</span>
          <span class="q-state">${escapeHtml(label)}</span>
          ${item.savedPath ? '<button class="q-btn" data-qaction="reveal" title="在文件夹中显示">↗</button>' : ''}
          ${busy ? '' : '<button class="q-btn danger" data-qaction="remove" title="删除记录并删除文件">×</button>'}
        </li>`
      })
      .join('')
    const done = state.shortQueue.filter((item) => item.status === 'done').length
    const failed = state.shortQueue.filter((item) => item.status === 'failed').length
    $('#short-queue-legend').textContent = `${done}/${state.shortQueue.length}${failed ? ` · 失败 ${failed}` : ''}`
  }

  async function removeShortDownloadRecord(item) {
    if (!item) return
    const id = shortQueueItemId(item)
    if (!id) return
    if (item.savedPath && !window.confirm(`删除这条下载记录？\n\n${item.title}\n\n对应文件会一起删除：\n${item.savedPath}`)) return
    let result = null
    try {
      result = await window.desktop.shortDownloadRemove(id)
    } catch (error) {
      toast(`删除失败：${String(error?.message || error)}`, 'error')
      return
    }
    if (!result?.ok) {
      toast(`${result?.error || '删除失败'}（记录已保留，可关掉占用该文件的程序后重试，或在文件夹里手动删除）`, 'error', 8000)
      return
    }
    state.shortQueue = state.shortQueue.filter((entry) => shortQueueItemId(entry) !== id)
    renderShortQueue()
    toast(result.removedFile ? '已删除记录和文件' : '已删除下载记录', 'ok')
  }

  async function clearShortDownloadRecords() {
    const finished = state.shortQueue.filter((item) => item.status !== 'queued' && item.status !== 'running')
    if (!finished.length) {
      toast('没有可清空的记录（下载中的任务要等它下完）', 'warn')
      return
    }
    const withFiles = finished.filter((item) => item.savedPath).length
    const tip = withFiles
      ? `清空 ${finished.length} 条下载记录？\n\n其中 ${withFiles} 条对应的视频文件会一起删除，正在下载的任务不受影响。`
      : `清空 ${finished.length} 条下载记录？`
    if (!window.confirm(tip)) return
    let result = null
    try {
      result = await window.desktop.shortDownloadClear('finished')
    } catch (error) {
      toast(`清空失败：${String(error?.message || error)}`, 'error')
      return
    }
    if (!result?.ok) {
      toast(result?.error || '清空失败', 'error')
      return
    }
    const removed = new Set(finished.map((item) => shortQueueItemId(item)))
    state.shortQueue = state.shortQueue.filter((item) => !removed.has(shortQueueItemId(item)))
    renderShortQueue()
    toast(result.removedFiles ? `已清空记录，删除 ${result.removedFiles} 个文件` : '已清空下载记录', 'ok')
  }

  function renderShortHistory() {
    const list = $('#short-history-list')
    if (!list) return
    const items = Array.isArray(state.shortHistory) ? state.shortHistory : []
    $('#short-history-legend').textContent = items.length ? `${items.length} 条` : ''
    if (!items.length) {
      list.innerHTML = '<li class="short-queue-empty">还没有解析过短视频</li>'
      return
    }
    list.innerHTML = items
      .map((item) => {
        const platform = shortPlatformInfo(item.platform)
        const cover = item.cover ? `<img class="short-history-cover" src="${escapeHtml(item.cover)}" alt="" loading="lazy" />` : '<span class="short-history-cover ph">▶</span>'
        const meta = [platform?.name || item.platformName, item.author, item.duration ? formatSeconds(item.duration) : '']
          .filter(Boolean)
          .join(' · ')
        return `<li class="short-history-item" data-url="${escapeHtml(item.url)}" title="${escapeHtml(item.url)}">
          ${cover}
          <span class="short-history-main">
            <b>${escapeHtml(item.title || '未命名视频')}</b>
            <small>${escapeHtml(meta || '短视频')} · ${timeAgo(item.at)}</small>
          </span>
          <button class="short-history-del" title="删除这条记录">×</button>
        </li>`
      })
      .join('')
  }

  async function rememberShortHistory(result, url) {
    if (!result?.ok || !url) return
    try {
      state.shortHistory = await window.desktop.shortHistoryAdd({
        url,
        platform: result.platformKey || detectShortPlatform(url) || '',
        platformName: result.platformName || shortPlatformInfo(result.platformKey)?.name || '',
        title: result.title || '',
        author: result.author || '',
        cover: result.cover || '',
        duration: Number(result.duration) || 0,
      })
      renderShortHistory()
    } catch {
      /* 历史记录失败不影响解析 */
    }
  }

  function enqueueShortDownload(item) {
    if (!item?.url) return false
    const id = item.id || `short-${Date.now()}-${state.shortQueue.length}-${Math.random().toString(16).slice(2, 6)}`
    const entry = {
      key: `q-${Date.now()}-${state.shortQueue.length}`,
      title: item.title || '短视频',
      url: item.url,
      dash: item.dash || null,
      referer: item.referer || '',
      cookie: item.cookie || '',
      subdir: item.subdir || '',
      platform: item.platform || '短视频',
      status: 'queued',
      percent: 0,
      id,
      at: Date.now(),
      error: '',
      savedPath: '',
    }
    state.shortQueue.push(entry)
    saveShortDownloadRecord(entry)
    renderShortQueue()
    return true
  }

  function pushShortDownloadFailure({ title, subdir = '', platform = '', error = '' }) {
    const item = {
      key: `q-${Date.now()}-${state.shortQueue.length}`,
      title,
      url: '',
      dash: null,
      referer: '',
      cookie: '',
      subdir,
      platform,
      status: 'failed',
      percent: 0,
      id: `short-${Date.now()}-${state.shortQueue.length}-${Math.random().toString(16).slice(2, 6)}`,
      at: Date.now(),
      error,
      savedPath: '',
    }
    state.shortQueue.push(item)
    saveShortDownloadRecord(item)
    renderShortQueue()
    return item
  }

  function applyShortDownloadState(update) {
    if (!update?.id) return false
    const item = state.shortQueue.find((entry) => entry.id === update.id)
    if (!item) return false
    item.status = update.status
    item.percent = Number(update.percent) || item.percent
    if (update.savedPath) item.savedPath = update.savedPath
    if (update.error) item.error = update.error
    if (update.status !== 'running') saveShortDownloadRecord(item)
    renderShortQueue()
    if (update.status !== 'running') {
      const waiter = state.shortWaiters.get(update.id)
      if (waiter) {
        state.shortWaiters.delete(update.id)
        waiter()
      } else {
        state.shortFinished.set(update.id, update.status)
      }
    }
    return true
  }

  function waitForShortDownload(id) {
    if (state.shortFinished.has(id)) return Promise.resolve()
    return new Promise((resolve) => {
      state.shortWaiters.set(id, resolve)
    })
  }

  async function processShortQueue() {
    if (state.shortQueueRunning) return
    state.shortQueueRunning = true
    let skipped = 0
    try {
      for (;;) {
        const item = state.shortQueue.find((entry) => entry.status === 'queued')
        if (!item) break
        item.status = 'running'
        item.percent = 0
        renderShortQueue()
        let response = null
        try {
          response = await window.desktop.shortDownload({
            id: item.id,
            url: item.url,
            dash: item.dash || null,
            referer: item.referer,
            cookie: item.cookie,
            title: item.title,
            subdir: item.subdir,
            platform: item.platform,
          })
        } catch (error) {
          response = { ok: false, error: String(error?.message || error) }
        }
        if (response?.exists) {
          // 同名文件已经下过，直接跳过，不再生成「标题 (1).mp4」
          item.status = 'done'
          item.existed = true
          item.savedPath = response.savedPath || ''
          skipped += 1
          saveShortDownloadRecord(item)
          renderShortQueue()
          continue
        }
        if (!response?.ok) {
          item.status = 'failed'
          item.error = response?.error || '启动下载失败'
          saveShortDownloadRecord(item)
          renderShortQueue()
          continue
        }
        item.id = response.id || item.id
        saveShortDownloadRecord(item)
        state.shortActiveDownload = item.id
        let snapshot = null
        try {
          snapshot = await window.desktop.downloadSnapshot(response.id)
        } catch {
          snapshot = null
        }
        if (snapshot && snapshot.status !== 'running') applyShortDownloadState(snapshot)
        else await waitForShortDownload(response.id)
        state.shortActiveDownload = ''
      }
    } finally {
      state.shortQueueRunning = false
      renderShortQueue()
      if (skipped > 0) toast(`有 ${skipped} 个文件之前已经下载过，已跳过`, 'ok', 4600)
    }
  }

  // DASH 清晰度没有单文件地址：把 videoUrl + audioUrl 交给主进程下载后合并
  function shortDownloadPayload(quality) {
    if (!quality) return { url: '', dash: null }
    if (quality.format === 'dash') {
      return {
        url: quality.videoUrl || '',
        dash: { videoUrl: quality.videoUrl, audioUrl: quality.audioUrl },
      }
    }
    return { url: quality.originalUrl || quality.url || '', dash: null }
  }

  function downloadShortCurrent() {
    const result = state.shortResult
    const quality = currentShortQuality()
    if (!result || !quality) {
      toast('没有可下载的清晰度', 'warn')
      return
    }
    const payload = shortDownloadPayload(quality)
    if (!payload.url && !payload.dash) {
      toast('没有可下载的地址', 'warn')
      return
    }
    const isSeries = Array.isArray(result.episodes) && result.episodes.length > 1
    const subdir = isSeries ? result.seriesTitle || result.title || '' : ''
    const currentIndex = Number.isInteger(result.currentIndex) ? result.currentIndex : 0
    const episode = result.episodes?.[currentIndex] || result.episodes?.[0]
    enqueueShortDownload({
      title: isSeries ? `${result.seriesTitle || result.title} ${episode?.label || ''}`.trim() : result.title,
      url: payload.url,
      dash: payload.dash,
      referer: result.referer,
      cookie: result.cookie,
      subdir,
      platform: result.platformName,
    })
    toast(isSeries ? '已加入下载队列，保存到剧名文件夹' : '已加入下载队列', 'ok')
    processShortQueue()
  }

  async function downloadShortSeries() {
    const result = state.shortResult
    if (!result?.episodes?.length) return
    const indexes = [...state.shortSelected].sort((left, right) => left - right)
    if (!indexes.length) {
      toast('先勾选要下载的分集', 'warn')
      return
    }
    const subdir = result.seriesTitle || result.title || '短剧'
    let added = 0
    for (const index of indexes) {
      const episode = result.episodes[index]
      if (!episode) continue
      let quality = (episode.qualities || [])[0]
      let referer = result.referer
      let cookie = result.cookie
      if (!quality && (result.platformKey === 'douyin' || result.platform === 'douyin')) {
        // 抖音合集里没拿到直链的集数（付费 / 风控 / 已下架）不要再按单集解析，
        // 否则会重新解析成整部合集，拿错成第一集的清晰度。
        pushShortDownloadFailure({
          title: `${subdir} ${episode.label || `第${index + 1}集`}`,
          subdir,
          platform: result.platformName,
          error: '该集没有返回直链（可能需要登录/付费）',
        })
        continue
      }
      if (!quality) {
        setStatus(`正在解析 ${episode.label || `第${index + 1}集`}…`)
        let single = null
        try {
          single = await window.desktop.shortResolve({ url: episode.url })
        } catch {
          single = null
        }
        if (single?.ok && single.qualities?.length) {
          quality = single.qualities[0]
          referer = single.referer || referer
          cookie = single.cookie || cookie
        }
      }
      if (!quality) {
        pushShortDownloadFailure({
          title: `${subdir} ${episode.label || `第${index + 1}集`}`,
          subdir,
          platform: result.platformName,
          error: '没有拿到清晰度',
        })
        continue
      }
      const payload = shortDownloadPayload(quality)
      enqueueShortDownload({
        title: `${subdir} ${episode.label || `第${index + 1}集`}`.trim(),
        url: payload.url,
        dash: payload.dash,
        referer,
        cookie,
        subdir,
        platform: result.platformName,
      })
      added += 1
    }
    setStatus(`已加入 ${added} 集下载任务`)
    toast(
      added ? `已加入 ${added} 集，开始下载到「${subdir}」文件夹` : '没有可下载的分集',
      added ? 'ok' : 'warn',
    )
    renderShortQueue()
    processShortQueue()
  }

  async function resolveShortFromUrl(url, { auto = false } = {}) {
    const target = normalizeUrlText(url)
    if (!isHttpUrl(target)) {
      toast('请先粘贴完整的短视频链接', 'warn')
      return
    }
    const key = detectShortPlatform(target)
    if (!key) {
      toast('未识别的短视频平台，支持抖音 / B站 / AcFun / 红果短剧 / 快手', 'warn')
      return
    }
    if (state.mode !== 'short') switchMode('short')
    if (state.browserOpen) hideBrowser({ mute: true })
    if (state.shortBatch.open) closeShortBatch()
    warnIfNeedsLogin(key, 'short')
    $('#short-url-input').value = target
    updateShortBadge()
    state.shortBusy = true
    state.shortResult = null
    state.shortSelected = new Set()
    renderShortStage('loading')
    $('#short-loading-title').textContent = `正在解析${shortPlatformInfo(key)?.name || '短视频'}…`
    $('#short-loading-detail').textContent =
      key === 'kuaishou' ? '快手需要打开隐藏窗口抓取播放地址，通常 10–25 秒。' : '部分平台需要隐藏窗口兜底，通常 3–20 秒。'
    setStatus('正在解析短视频…')
    let result = null
    try {
      result = await window.desktop.shortResolve({ url: target })
    } catch (error) {
      result = { ok: false, error: String(error?.message || error) }
    }
    state.shortBusy = false
    if (!result?.ok) {
      const message = result?.error || '没有拿到可下载地址'
      renderShortStage('error')
      $('#short-error-detail').textContent =
        `${message}\n\n可以先点平台卡片进入原平台页面，登录后再回来重试。`
      setStatus(`短视频解析失败：${message}`)
      toast(message, 'error', 6000)
      return
    }
    state.shortResult = result
    state.shortQualityIndex = 0
    state.shortSelected = new Set((result.episodes || []).map((_, index) => index))
    renderShortResult()
    rememberShortHistory(result, target)
    setStatus(`解析成功：${result.title}`)
    if (!auto) toast(`已解析：${result.title}`, 'ok', 4200)
  }

  function resolveShortVideo() {
    return resolveShortFromUrl($('#short-url-input').value, { auto: false })
  }

  // ---------------------------------------------------------------------------
  // 平台原生解析（按 yt-dlp 的官方接口流程）
  // ---------------------------------------------------------------------------

  function nativeLineFor(url) {
    const platform = detectPlatform(url)
    if (!platform) return null
    const natives = (state.config?.lines || []).filter((line) => line.kind === 'native')
    return natives.find((line) => line.platform === platform) || null
  }

  function updateNativeButton() {
    const button = $('#btn-native')
    if (!button) return
    const line = nativeLineFor(state.currentVideoUrl)
    // 只有在「线路管理」里启用了原生解析线路才显示按钮，避免普通用户误点
    button.hidden = !line || line.enabled === false
    button.disabled = !line || state.running
    button.title = line
      ? `用「${line.name}」直接调用平台官方接口（按 yt-dlp 流程）；免费内容可用，会员 / DRM 内容会自动失败`
      : ''
  }

  async function tryNative() {
    const line = nativeLineFor(state.currentVideoUrl)
    if (!line) {
      toast('这个平台还没有原生解析线路', 'warn')
      return
    }
    toast('正在调用平台官方接口解析，通常需要 2–10 秒…', 'ok', 4200)
    startParse({
      url: state.currentVideoUrl,
      lineId: line.id,
      chain: false,
      title: state.currentTitle,
      series: state.series,
    })
  }

  // ---------------------------------------------------------------------------
  // 解析
  // ---------------------------------------------------------------------------

  function enabledLines() {
    const lines = state.config?.lines || []
    return lines.filter((line) => line.enabled)
  }

  function currentLine() {
    const lines = state.config?.lines || []
    return lines.find((line) => line.id === state.currentLineId) || enabledLines()[0] || lines[0] || null
  }

  function parseChain(primaryId, videoUrl) {
    const all = enabledLines().filter((line) => !unsupportedNative(line))
    if (!all.length) return []
    const platformKey = detectPlatform(videoUrl)
    const fitting = platformKey ? all.filter((line) => lineFitsPlatform(line, platformKey)) : all
    const enabled = fitting.length ? fitting : all
    const isDead = (line) => state.lineHealth[line.id]?.ok === false
    // 体检失效的线路不删除，只排到最后：接口可能只是临时抽风，真到那一步还会再试。
    const ordered = [...enabled.filter((line) => !isDead(line)), ...enabled.filter(isDead)]
    // 只有芒果TV 默认用平台原生解析；腾讯视频的原生解析作为「备用」，
    // 不抢在 789 等第三方线路前面，第三方线路都失败后才会被尝试。
    const nativePlatforms = new Set(['mgtv'])
    const platformNative =
      platformKey && nativePlatforms.has(platformKey)
        ? ordered.find((line) => line.platform === platformKey && (line.kind === 'mgtv' || line.kind === 'native'))
        : null
    // 爱奇艺 / 腾讯视频 / 优酷：第三方解析站的音轨普遍被二次压到 64~70kbps，
    // 优先走资源站（实测 128kbps），匹配不到再按原顺序回落到网页线路。
    const cmsPlatforms = new Set(['iqiyi', 'qq', 'youku'])
    const cmsLine =
      platformKey && cmsPlatforms.has(platformKey) ? ordered.find((line) => line.kind === 'cms' && !isDead(line)) : null
    // 默认线路被设成资源站时，其他平台（搜狐等）不要跟着走资源站，按普通线路顺序来
    const preferred = ordered.find((line) => line.id === primaryId)
    // 上次这部剧在哪个线路上成功过：优先从它开始，避免每集都从头试错
    let rememberedLine = null
    for (const key of lineMemoryKeys(videoUrl, state.currentTitle)) {
      const remembered = state.config?.lineMemory?.[key]?.lineId
      if (!remembered) continue
      const hit = ordered.find((line) => line.id === remembered && !isDead(line))
      if (hit) {
        rememberedLine = hit
        break
      }
    }
    // 线路优先级（固定，不随观看历史漂移）：
    // 芒果TV 原生解析 → 白得资源站 → 这部剧上次成功的线路 → 默认线路 → 其余第三方线路。
    // v1.6.0 把「上次成功的线路」提到了最前面，结果某部剧在 789 上成功过一次后，
    // 之后每集都跳过资源站，1080P + 128kbps 的音轨又退回 64~70kbps（折月亮 就是这种情况）。
    const primary =
      platformNative ||
      cmsLine ||
      rememberedLine ||
      (preferred && preferred.kind !== 'cms' ? preferred : null) ||
      ordered.find((line) => line.kind !== 'cms') ||
      ordered[0]
    const chain = [primary, ...ordered.filter((line) => line.id !== primary.id)]
    return state.config?.autoFallback === false ? [primary] : chain
  }

  function clearRunWatchdog() {
    if (state.runWatchdog) clearTimeout(state.runWatchdog)
    state.runWatchdog = null
    $('#btn-parse').classList.remove('busy')
  }

  async function startParse({ lineId, url, chain = true, resume = 0, title = '', episode = '', series } = {}) {
    if (state.browserOpen) hideBrowser({ mute: true })
    // 换集 / 换线路前先退出视频自己的网页全屏，避免新画面被全屏层盖住
    try {
      if (document.fullscreenElement) document.exitFullscreen()?.catch?.(() => {})
    } catch {
      /* 忽略 */
    }
    if (state.running) {
      state.runToken += 1
      stopPlayback()
    }
    state.resumeAt = Number(resume) || 0
    state.autoNextHandledFor = ''
    state.lastWebviewSave = 0
    state.lastWebviewProgress = 0
    state.currentTitle = cleanTitle(title)
    state.currentEpisode = episode || episodeOf(state.currentTitle)
    const videoUrl = normalizeUrlText(url || $('#url-input').value)
    if (!isHttpUrl(videoUrl)) {
      toast('请先粘贴完整的视频链接（http/https）', 'warn')
      $('#url-input').focus()
      return
    }
    // 切集时把已知选集带过来；手动换链接则用缓存里对应的那一份。
    state.series = series || findSavedSeries(videoUrl) || null
    renderEpisodeBar()
    const platform = platformInfo(detectPlatform(videoUrl))
    if (!platform) toast('未识别的平台，仍会尝试用线路解析', 'warn')
    // 手动点某条线路时先检查平台是否匹配，避免把芒果原生线路用在腾讯链接上白跑并记一条错误
    if (!chain && lineId) {
      const requested = (state.config.lines || []).find((item) => item.id === lineId)
      const currentPlatform = platformInfo(detectPlatform(videoUrl))
      if (requested && !lineFitsPlatform(requested, currentPlatform?.key || null)) {
        toast(
          `「${requested.name}」只适用于${platformInfo(requested.platform)?.name || '对应平台'}链接，当前是${currentPlatform?.name || '其他平台'}链接`,
          'warn',
        )
        return
      }
      if (requested && unsupportedNative(requested)) {
        toast(`「${requested.name}」已失效，请换用其他线路`, 'warn')
        return
      }
    }
    // 789 等网页线路不需要平台登录，不再弹「爱奇艺未登录 / 需要登录会员」这类误导提示（2026-11-20 用户要求）

    const lines = chain ? parseChain(lineId || state.currentLineId, videoUrl) : (state.config.lines.filter((l) => l.id === lineId))
    if (!lines.length) {
      toast('没有启用的解析线路，请先到「线路管理」里启用或添加', 'error')
      return
    }

    const token = ++state.runToken
    state.running = true
    stopPlayback()
    hideTrialTip()
    state.lastResult = null
    setDownloadButton()
    updateNativeButton()
    state.currentVideoUrl = videoUrl
    $('#source-url').textContent = videoUrl
    $('#source-url').title = videoUrl
    $('#stage-title-text').textContent = platform ? `${platform.name} · 准备解析` : '准备解析'
    $('#btn-parse').classList.add('busy')
    const failures = []
    const runStartedAt = Date.now()
    // 只拿到试看的线路先记下来：优先继续试下一条，所有线路都不行时再播放最长的那条试看。
    let bestTrial = null
    let reported = false
    // 使用统计只在整条换线链跑完后上报一次：资源站没有冷门视频是常态，后面第三方线路
    // 能播就不该算解析失败；只有所有线路都失败时才记一条错误。
    const reportParse = (ok, { line = currentLine(), errorCode = '', title = '' } = {}) => {
      if (reported) return
      reported = true
      window.desktop
        .reportParse({
          result: ok ? 'ok' : 'fail',
          platform: platform?.name || '',
          lineName: line?.name || '',
          lineKind: line?.kind || '',
          durationMs: Date.now() - runStartedAt,
          title: cleanTitle(title || state.currentTitle || '') || '',
          errorCode: String(errorCode || ''),
          url: videoUrl,
        })
        .catch(() => {})
    }
    clearRunWatchdog()
    state.runWatchdog = setTimeout(() => {
      if (token !== state.runToken) return
      state.running = false
      clearRunWatchdog()
      reportParse(false, { errorCode: '解析超时：线路 90 秒没有响应' })
      showError('解析超时', '线路长时间没有响应，可能网络或解析接口卡住了。可以点「重新解析」或「换线路」。')
    }, 90000)
    setStatus('正在解析…')

    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      if (token !== state.runToken) return
      if (index > 0) {
        toast(`「${lines[index - 1].name}」不可用，自动换到「${line.name}」`, 'warn')
      }
      state.currentLineId = line.id
      $('#stage-line').textContent = line.name
      $('#line-select').value = line.id
      renderLineList()
      showLoading(`正在通过「${line.name}」解析…`, '线路首次加载可能需要几秒，请稍候。')

      let result = null
      try {
        result = await window.desktop.parse({ url: videoUrl, lineId: line.id, title: state.currentTitle || '', episode: state.currentEpisode || '' })
      } catch (error) {
        result = { ok: false, error: String(error?.message || error) }
      }
      if (token !== state.runToken) return

      if (!result || !result.ok) {
        const errorText = String(result?.error || '未知错误')
        failures.push(`${line.name}：${errorText}`)
        // 芒果TV 原生线路的失败通常是地区限制 / 未登录会员，继续换第三方线路
        // 只会得到一个空播放器，不如直接把真实原因告诉用户。
        if (line.platform === 'mgtv' && /地区限制|版权限制|会员|登录|地域/i.test(errorText)) {
          state.running = false
          clearRunWatchdog()
          reportParse(false, { line, errorCode: errorText })
          showError(
            '芒果TV 无法解析',
            `${errorText}\n\n芒果TV 当前把本机网络判定为境外/地区受限。请使用中国大陆网络，或先切换到国内线路后再试；` +
              'VIP 内容请先在芒果TV 内置窗口登录会员，再回到主界面解析。',
          )
          return
        }
        continue
      }

      state.lastResult = result
      if (result.kind === 'stream') {
        const seconds = Number(result.duration) || 0
        // 已知选集的情况下不按短时长判试看，避免误伤 3~5 分钟的短动漫 / 短视频；
        // 电影 / 单片没有选集，时长明显短于正片时基本就是平台试看流。
        const looksTrial = result.trial === true || (seconds > 0 && seconds <= 600 && !state.series)
        if (looksTrial) {
          failures.push(`${line.name}：只有 ${formatSeconds(seconds) || '短暂'} 试看`)
          if (!bestTrial || seconds > bestTrial.seconds) bestTrial = { result, line, seconds }
          // 还有线路就继续换，别让用户以为整部电影只有几分钟
          if (index < lines.length - 1) continue
        }
        playStream(result)
        reportParse(true, { line, title: result.title || '' })
        onParseSuccess(line)
        if (looksTrial) showTrialTip(seconds, line.name)
        return
      }

      const loaded = await loadWebview(result.url)
      if (token !== state.runToken) return
      if (!loaded.ok) {
        failures.push(`${line.name}：${loaded.error || '页面加载失败'}`)
        continue
      }
      setView('webview')
      $('#live-dot').classList.add('playing')
      reportParse(true, { line })
      onParseSuccess(line)
      detectWebviewTrial(token, line.name)
      return
    }

    // 最后兜底：只有芒果TV 需要「平台原生解析」。
    // 腾讯视频的原生解析已经作为普通线路排在换线链末尾（启用时），不在这里重复尝试。
    if (chain && platform && platform.key === 'mgtv') {
      const nativeId = `builtin-${platform.key}-native`
      const nativeLine = (state.config.lines || []).find((item) => item.id === nativeId && item.enabled !== false)
      const alreadyTried = lines.some((item) => item.id === nativeId)
      if (nativeLine && !alreadyTried) {
        showLoading('正在用平台官方接口解析…', '网页线路都没成功，正在尝试平台原生解析；登录会员后效果更好。')
        let nativeResult = null
        try {
          nativeResult = await window.desktop.parse({ url: videoUrl, lineId: nativeId })
        } catch {
          /* 原生解析失败就走后面的报错 */
        }
        if (token !== state.runToken) return
        if (nativeResult?.ok && nativeResult.kind === 'stream') {
          const seconds = Number(nativeResult.duration) || 0
          const looksTrial = nativeResult.trial === true || (seconds > 0 && seconds <= 600 && !state.series)
          if (!looksTrial) {
            state.lastResult = nativeResult
            playStream(nativeResult)
            reportParse(true, { line: nativeLine, title: nativeResult.title || '' })
            onParseSuccess(nativeLine)
            hideTrialTip()
            toast('网页线路失败，已改用平台原生解析', 'ok', 5200)
            return
          }
          failures.push(`${nativeLine.name}：只有 ${formatSeconds(seconds) || '短暂'} 试看`)
          if (!bestTrial || seconds > bestTrial.seconds) bestTrial = { result: nativeResult, line: nativeLine, seconds }
        } else if (nativeResult?.error) {
          failures.push(`${nativeLine.name}：${nativeResult.error}`)
        }
      }
    }

    // 所有线路都没有正片：如果拿到过试看，播放最长的那条并明确提示；
    // 否则才显示解析失败。这样用户至少能看试看，也知道为什么只有几分钟。
    if (bestTrial) {
      state.running = false
      clearRunWatchdog()
      state.lastResult = bestTrial.result
      playStream(bestTrial.result)
      reportParse(true, { line: bestTrial.line, title: bestTrial.result.title || '' })
      onParseSuccess(bestTrial.line)
      showTrialTip(bestTrial.seconds, bestTrial.line.name)
      toast('所有线路都只拿到试看；换线或登录会员后可在官网看完整版', 'warn', 6500)
      return
    }

    state.running = false
    clearRunWatchdog()
    reportParse(false, {
      errorCode: failures.length ? `全部 ${failures.length} 条线路失败｜${failures[0]}` : '所有线路都没能解析成功',
    })
    showError(
      '所有线路都没能解析成功',
      `已按顺序尝试 ${failures.length} 条线路：\n${failures.slice(0, 4).join('\n')}\n\n` +
        '「付费 / 云影院」影片免费线路只能拿到试看；短剧、漫剧等新类别接口也可能暂不支持。' +
        '可以点「官网观看」，登录会员后直接在平台页面看完整版。',
    )
  }

  async function onParseSuccess(line) {
    state.currentLineId = line.id
    $('#stage-line').textContent = line.name
    const platformName = platformInfo(detectPlatform(state.currentVideoUrl))?.name || '视频'
    const knownTitle = cleanTitle(state.currentTitle) || cleanTitle(state.lastResult?.title)
    const title = knownTitle
    const episode = state.currentEpisode || episodeOf(title)
    state.currentTitle = title
    state.currentEpisode = episode
    $('#stage-title-text').textContent = title ? `${title} · ${line.name}` : `${platformName} · 正在播放`
    setStatus(`解析成功：${line.name}`)
    setDownloadButton()
    updateNativeButton()
    state.lineStatus[line.id] = { ok: true, ms: null, note: '上次解析成功' }
    renderLineList()
    // 记住这部剧这次成功的线路：下一集直接从它开始
    const memoryKeys = lineMemoryKeys(state.currentVideoUrl, title)
    if (memoryKeys.length) {
      const memory = { ...(state.config.lineMemory || {}) }
      for (const key of memoryKeys) memory[key] = { lineId: line.id, at: Date.now() }
      state.config.lineMemory = memory
      for (const key of memoryKeys) window.desktop.rememberLine({ key, lineId: line.id }).catch(() => {})
    }
    clearRunWatchdog()
    state.running = false
    try {
      const history = await window.desktop.addHistory({
        url: state.currentVideoUrl,
        lineId: line.id,
        lineName: line.name,
        title,
        episode,
      })
      state.config.history = history
      renderHistory()
    } catch {
      /* 历史记录失败无关紧要 */
    }
    // 观看历史封面：解析成功时顺手抓一次平台海报，抓到就写回历史，卡片左图右文更好认
    window.desktop
      .pageCover(state.currentVideoUrl, title)
      .then((cover) => {
        if (!cover) return null
        return window.desktop.updateHistory({ url: state.currentVideoUrl, cover }).then((history) => {
          state.config.history = history
          renderHistory()
        })
      })
      .catch(() => {})
    // 手动粘贴的链接没有页面标题：后台补一次，拿到后回填到观看历史
    if (!title) {
      const targetUrl = state.currentVideoUrl
      window.desktop
        .pageTitle(targetUrl)
        .then((raw) => {
          const cleaned = cleanTitle(raw)
          if (!cleaned) return
          const ep = episodeOf(cleaned)
          return window.desktop.updateHistory({ url: targetUrl, title: cleaned, episode: ep }).then((history) => {
            state.config.history = history
            renderHistory()
            // 爱奇艺等平台的封面需要剧名：标题补全后再抓一次
            window.desktop
              .pageCover(targetUrl, cleaned)
              .then((cover) => {
                if (!cover) return null
                return window.desktop.updateHistory({ url: targetUrl, cover }).then((next) => {
                  state.config.history = next
                  renderHistory()
                })
              })
              .catch(() => {})
            if (state.currentVideoUrl === targetUrl) {
              state.currentTitle = cleaned
              state.currentEpisode = ep
              $('#stage-title-text').textContent = `${cleaned} · ${state.currentLineId === line.id ? line.name : ''}`
            }
          })
        })
        .catch(() => {})
    }
    // 记住默认线路
    if (state.config.defaultLineId !== line.id) {
      state.config.defaultLineId = line.id
      window.desktop.saveLines(state.config.lines, line.id).catch(() => {})
    }
    // 选集条：已有同一部剧的列表就直接高亮当前集；没有就在后台向平台要一份。
    if (state.series && state.series.episodes.some((item) => sameVideoUrl(item.url, state.currentVideoUrl))) {
      renderEpisodeBar()
    } else if (state.series) {
      state.series = null
      renderEpisodeBar()
    }
    if (!state.series) {
      requestSeries(state.currentVideoUrl, { title, silent: true })
    }
  }

  async function nextLine() {
    const platformKey = state.currentVideoUrl ? detectPlatform(state.currentVideoUrl) : null
    const candidates = enabledLines().filter((line) => !unsupportedNative(line))
    const fitting = platformKey ? candidates.filter((line) => lineFitsPlatform(line, platformKey)) : candidates
    const enabled = fitting.length ? fitting : candidates
    if (!enabled.length) {
      toast('没有启用的线路', 'warn')
      return
    }
    const index = enabled.findIndex((line) => line.id === state.currentLineId)
    const next = enabled[(index + 1) % enabled.length]
    toast(`切换到线路「${next.name}」`)
    if (!state.currentVideoUrl) {
      state.currentLineId = next.id
      $('#line-select').value = next.id
      renderLineList()
      return
    }
    await startParse({ lineId: next.id, url: state.currentVideoUrl, chain: false })
  }

  // ---------------------------------------------------------------------------
  // 渲染
  // ---------------------------------------------------------------------------

  function renderLineSelect() {
    const select = $('#line-select')
    const lines = state.config.lines || []
    const enabled = lines.filter((line) => line.enabled)
    select.innerHTML = ''
    if (!enabled.length) {
      const option = document.createElement('option')
      option.textContent = '没有启用线路'
      select.appendChild(option)
      return
    }
    for (const line of enabled) {
      const option = document.createElement('option')
      option.value = line.id
      option.textContent = line.platform
        ? `${line.name} · ${platformInfo(line.platform)?.name || line.platform}`
        : line.name
      select.appendChild(option)
    }
    const target = enabled.find((line) => line.id === state.currentLineId) || enabled[0]
    state.currentLineId = target.id
    select.value = target.id
    $('#stage-line').textContent = target.name
  }

  function renderLineList() {
    const list = $('#line-list')
    const scrollTop = list.scrollTop
    const lines = state.config?.lines || []
    list.innerHTML = ''
    if (!lines.length) {
      list.innerHTML = '<li class="empty-row">还没有线路，点击「线路管理」添加。</li>'
      return
    }
    $('#btn-toggle-dead')?.classList.toggle('active', state.hideDeadLines)
    let hidden = 0
    for (const line of lines) {
      const status = state.lineStatus[line.id]
      const dead = Boolean(status && status.ok === false)
      if (state.hideDeadLines && dead && line.id !== state.currentLineId) {
        hidden += 1
        continue
      }
      const item = document.createElement('li')
      item.className = 'line-item'
      if (line.id === state.currentLineId) item.classList.add('active')
      if (!line.enabled) item.classList.add('disabled')
      if (dead) item.classList.add('dead')
      item.dataset.id = line.id
      item.innerHTML = `
        <span class="line-state ${status ? (status.ok ? 'ok' : 'fail') : ''}"></span>
        <span class="line-name" title="${escapeHtml(`${line.url || ''}${status?.note ? `\n${status.note}` : ''}`)}">${escapeHtml(line.name)}</span>
        <span class="line-ms">${status ? (status.ok ? `${status.ms || ''} ms` : '失效') : ''}</span>
        <button class="line-play ${line.enabled ? '' : 'enable'}" title="${line.enabled ? '用这条线路解析' : '启用这条线路'}">${
          line.enabled ? icons.play : '启用'
        }</button>
      `
      item.addEventListener('click', () => {
        if (!line.enabled) {
          enableLine(line)
          return
        }
        state.currentLineId = line.id
        $('#line-select').value = line.id
        $('#stage-line').textContent = line.name
        renderLineList()
        window.desktop.saveLines(state.config.lines, line.id).catch(() => {})
      })
      item.querySelector('.line-play').addEventListener('click', (event) => {
        event.stopPropagation()
        if (!line.enabled) {
          enableLine(line)
          return
        }
        if (!state.currentVideoUrl) {
          toast('先粘贴一个视频链接再选择线路', 'warn')
          return
        }
        startParse({ lineId: line.id, url: state.currentVideoUrl, chain: false })
      })
      list.appendChild(item)
    }
    if (hidden) {
      const note = document.createElement('li')
      note.className = 'empty-row'
      note.textContent = `已隐藏 ${hidden} 条体检失效的线路（点「隐藏失效」可恢复显示）`
      list.appendChild(note)
    }
    list.scrollTop = scrollTop
  }

  async function runLineHealthCheck({ silent = true } = {}) {
    if (state.lineHealthRunning) return
    state.lineHealthRunning = true
    const button = $('#btn-test-all')
    if (!silent) {
      button.disabled = true
      button.textContent = '测速中'
      setStatus('正在体检线路…')
    }
    try {
      const result = await window.desktop.testLines({
        url: state.currentVideoUrl || '',
        platformSamples: true,
        ids: (state.config.lines || []).filter((line) => line.enabled).map((line) => line.id),
      })
      const now = Date.now()
      const merged = { ...state.lineHealth }
      let okCount = 0
      let failCount = 0
      for (const [id, status] of Object.entries(result || {})) {
        if (!status) continue
        if (/仅用于/.test(String(status.note || ''))) continue
        merged[id] = {
          ok: Boolean(status.ok),
          ms: Number(status.ms) || 0,
          note: String(status.note || '').slice(0, 120),
          at: now,
        }
        if (status.ok) okCount += 1
        else failCount += 1
      }
      state.lineHealth = merged
      for (const [id, health] of Object.entries(merged)) {
        state.lineStatus[id] = { ok: health.ok, ms: health.ms, note: health.note, at: health.at }
      }
      renderLineList()
      state.config = await window.desktop.saveSettings({ lineHealth: merged })
      if (state.mode === 'long') setStatus(`线路体检完成：${okCount} 条可用${failCount ? `，${failCount} 条失效` : ''}`)
      if (!silent) {
        toast(`测速完成：${okCount} 条可用${failCount ? `，${failCount} 条失效` : ''}`, failCount ? 'warn' : 'ok')
      }
    } catch (error) {
      if (!silent) toast(`测速失败：${String(error?.message || error)}`, 'error')
    } finally {
      state.lineHealthRunning = false
      if (!silent) {
        button.disabled = false
        button.textContent = '测速'
      }
    }
  }

  function historyPlatformInfo(item) {
    const byUrl = platformInfo(detectPlatform(item.url))
    if (byUrl) return byUrl
    const key = String(item.platform || '')
    return PLATFORMS.find((platform) => platform.key === key || platform.name === key) || null
  }

  function createHistoryItem(item) {
    const platform = historyPlatformInfo(item)
    const title = cleanTitle(item.title) || ''
    const episode = item.episode || episodeOf(title)
    const percent =
      item.duration > 5 ? Math.max(0, Math.min(100, Math.round((item.progress / item.duration) * 100))) : 0
    const resumable = percent >= 1 && percent < 96
    const li = document.createElement('li')
    li.className = 'history-item'
    if (resumable) li.classList.add('resumable')
    const fallbackName = platform?.name || '视频'
    const initial = platform?.short || (platform?.name || '视').slice(0, 1)
    const cover = String(item.cover || '')
    li.innerHTML = `
      ${
        cover
          ? `<img class="history-cover" src="${escapeHtml(cover)}" alt="" loading="lazy" />`
          : `<span class="history-cover ph" style="--brand:${platform?.color || '#37e08b'}">${escapeHtml(initial)}</span>`
      }
      <div class="history-body">
        <div class="history-top">
          <span class="history-title" title="${escapeHtml(item.url)}">${escapeHtml(
            title || `${fallbackName} · 未命名视频`,
          )}</span>
          <span class="history-time">${timeAgo(item.at)}</span>
        </div>
        <div class="history-meta">
          ${platform ? `<span class="history-platform" style="color:${platform.color}">${escapeHtml(platform.name)}</span>` : ''}
          ${episode ? `<span class="history-episode">${escapeHtml(episode)}</span>` : ''}
          <span class="history-line">${escapeHtml(item.lineName || '')}</span>
          ${resumable ? '<span class="history-resume">继续</span>' : ''}
          ${percent ? `<span class="history-percent">已看 ${percent}%</span>` : ''}
        </div>
        ${percent ? `<div class="history-progress"><i style="width:${percent}%"></i></div>` : ''}
        ${title ? '' : `<div class="history-url" title="${escapeHtml(item.url)}">${escapeHtml(item.url)}</div>`}
      </div>
      <button class="history-del" title="删除这部作品的记录">×</button>
    `
    // 平台海报可能拒绝外链或被 CDN 拦截：加载失败就退回平台色占位图，不留破图
    const coverImage = li.querySelector('img.history-cover')
    if (coverImage) {
      coverImage.addEventListener('error', () => {
        const placeholder = document.createElement('span')
        placeholder.className = 'history-cover ph'
        placeholder.style.setProperty('--brand', platform?.color || '#37e08b')
        placeholder.textContent = initial
        coverImage.replaceWith(placeholder)
      })
    }
    li.addEventListener('click', () => {
      $('#url-input').value = item.url
      updateBadge()
      state.currentLineId = item.lineId || state.currentLineId
      startParse({
        url: item.url,
        lineId: item.lineId,
        resume: item.progress || 0,
        title: [title, episode].filter(Boolean).join(' '),
        episode,
        series: findSavedSeries(item.url),
      })
    })
    li.querySelector('.history-del').addEventListener('click', async (event) => {
      event.stopPropagation()
      try {
        state.config.history = await window.desktop.removeHistory(item.url)
        renderHistory()
      } catch {
        /* 忽略 */
      }
    })
    return li
  }

  function renderHistory() {
    const list = $('#history-list')
    if (!list) return
    const scrollTop = list.scrollTop
    const history = state.config?.history || []
    const mode = state.historySort || 'recent'
    const query = String(state.historyQuery || '').trim().toLowerCase()
    const filtered = history.filter((item) => {
      if (!query) return true
      const platform = platformInfo(detectPlatform(item.url))
      const haystack = [item.title, item.episode, item.platform, platform?.name, item.lineName, item.url]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return haystack.includes(query)
    })
    list.innerHTML = ''
    const legend = $('#history-legend')
    if (legend) legend.textContent = history.length ? `${filtered.length}/${history.length} 部` : ''
    if ($('#history-sort')) $('#history-sort').value = mode
    if (!history.length) {
      list.innerHTML =
        '<li class="empty-row">还没有观看记录。每部剧只记一条：最近看到第几集、看到百分之多少，点一下就能接着看。</li>'
      return
    }
    if (!filtered.length) {
      list.innerHTML = '<li class="empty-row">没有匹配的历史记录，换个关键词试试。</li>'
      return
    }

    if (mode === 'grouped') {
      // 一部剧只有一条记录，分组按平台更有用
      const groups = new Map()
      for (const item of filtered) {
        const platform = historyPlatformInfo(item)
        const key = platform?.key || 'other'
        if (!groups.has(key)) groups.set(key, { key, name: platform?.name || '其它平台', platform, items: [] })
        groups.get(key).items.push(item)
      }
      const ordered = [...groups.values()].sort(
        (left, right) => Math.max(...right.items.map((item) => item.at || 0)) - Math.max(...left.items.map((item) => item.at || 0)),
      )
      for (const group of ordered) {
        const li = document.createElement('li')
        li.className = 'history-group'
        if (state.historyCollapsed.has(group.key)) li.classList.add('collapsed')
        group.items.sort((left, right) => (right.at || 0) - (left.at || 0))
        const head = document.createElement('div')
        head.className = 'history-group-head'
        head.innerHTML = `<b title="${escapeHtml(group.name)}">${escapeHtml(group.name)}</b><span>${group.items.length} 部</span>`
        head.addEventListener('click', () => {
          if (state.historyCollapsed.has(group.key)) state.historyCollapsed.delete(group.key)
          else state.historyCollapsed.add(group.key)
          localStorage.setItem('csp.historyCollapsed', JSON.stringify([...state.historyCollapsed]))
          renderHistory()
        })
        const box = document.createElement('div')
        box.className = 'history-group-items'
        for (const item of group.items) box.appendChild(createHistoryItem(item))
        li.appendChild(head)
        li.appendChild(box)
        list.appendChild(li)
      }
    } else {
      const items = [...filtered]
      if (mode === 'continue') {
        const isResumable = (item) => {
          const percent = item.duration > 5 ? (item.progress / item.duration) * 100 : 0
          return percent >= 1 && percent < 96
        }
        items.sort((left, right) => {
          const leftResume = isResumable(left) ? 1 : 0
          const rightResume = isResumable(right) ? 1 : 0
          if (leftResume !== rightResume) return rightResume - leftResume
          return (right.at || 0) - (left.at || 0)
        })
      }
      for (const item of items) list.appendChild(createHistoryItem(item))
    }
    list.scrollTop = scrollTop
  }

  // 旧版本只存了网址；启动后在后台补一次标题和封面，最多 4 条，避免拖慢启动
  async function backfillHistoryCovers() {
    const history = state.config?.history || []
    const missing = history.filter((item) => !item.cover).slice(0, 12)
    for (const item of missing) {
      try {
        const cover = await window.desktop.pageCover(item.url, item.title)
        if (!cover) continue
        state.config.history = await window.desktop.updateHistory({ url: item.url, cover })
        renderHistory()
      } catch {
        /* 忽略 */
      }
    }
  }

  async function backfillHistoryTitles() {
    const history = state.config?.history || []
    const missing = history.filter((item) => !cleanTitle(item.title)).slice(0, 4)
    for (const item of missing) {
      try {
        const raw = await window.desktop.pageTitle(item.url)
        const title = cleanTitle(raw)
        if (!title) continue
        state.config.history = await window.desktop.updateHistory({
          url: item.url,
          title,
          episode: episodeOf(title),
        })
        renderHistory()
      } catch {
        /* 忽略 */
      }
    }
  }

  function renderUpdateState(update) {
    if (!update) return
    const pill = $('#update-pill')
    pill.className = `pill-btn ${update.status || 'idle'}`
    const version = state.info?.version || update.currentVersion || ''
    $('#update-text').textContent =
      update.status === 'downloading' ? `更新 ${update.percent || 0}%` : `v${version}`
    const statusNode = $('#update-status')
    if (statusNode) {
      let text = update.message || '等待检查'
      if (update.status === 'downloaded') text += '，可点击「重启安装」'
      if (update.feed) {
        try {
          text += `\n当前源：${new URL(update.feed).host}`
        } catch {
          /* 忽略 */
        }
      }
      statusNode.textContent = text
    }
    const installButton = $('#btn-install-update')
    if (installButton) installButton.hidden = update.status !== 'downloaded'
  }

  // ---------------------------------------------------------------------------
  // 弹窗 / 线路编辑
  // ---------------------------------------------------------------------------

  function openModal(tab = 'lines') {
    $('#modal').hidden = false
    switchTab(tab)
    if (tab === 'lines') {
      state.draftLines = (state.config.lines || []).map((line) => ({ ...line }))
      renderLineEditor()
    }
    $('#modal-close').focus()
  }

  function closeModal() {
    $('#modal').hidden = true
  }

  // ---------------------------------------------------------------------------
  // 图文教程
  // ---------------------------------------------------------------------------

  function openGuide(section = 'intro', mode = 'image') {
    const modal = $('#guide-modal')
    if (!modal) return
    modal.hidden = false
    setGuideMode(mode)
    if (mode === 'video') {
      if (!state.guideVideoId) selectGuideVideo('00', { autoplay: false })
    } else {
      setGuideSection(section)
      setTimeout(() => setGuideSection(section), 40)
    }
    try {
      $('#guide-close').focus()
    } catch {
      /* 忽略 */
    }
  }

  function closeGuide() {
    const modal = $('#guide-modal')
    if (!modal) return
    modal.hidden = true
    pauseGuideVideo()
  }

  // 图文 / 视频两个页签：同一套弹窗，左侧目录各自独立
  function setGuideMode(mode) {
    const next = mode === 'video' ? 'video' : 'image'
    state.guideMode = next
    const imagePane = $('#guide-image-pane')
    const videoPane = $('#guide-video-pane')
    if (imagePane) imagePane.hidden = next !== 'image'
    if (videoPane) videoPane.hidden = next !== 'video'
    $$('#guide-mode-switch button').forEach((button) => {
      button.classList.toggle('active', button.dataset.guideMode === next)
    })
    if (next !== 'video') pauseGuideVideo()
    else if (!state.guideVideoId) selectGuideVideo('00', { autoplay: false })
  }

  function pauseGuideVideo() {
    const video = $('#guide-video')
    if (!video) return
    try {
      video.pause()
    } catch {
      /* 忽略 */
    }
  }

  function selectGuideVideo(id, { autoplay = true } = {}) {
    const nav = $('#guide-video-nav')
    const video = $('#guide-video')
    if (!nav || !video) return
    const button = nav.querySelector(`button[data-video="${id}"]`) || nav.querySelector('button[data-video]')
    if (!button) return
    state.guideVideoId = button.dataset.video
    const file = button.dataset.file || ''
    const poster = button.dataset.poster || ''
    const posterBox = $('#guide-video-poster')
    const posterImage = $('#guide-video-poster-img')
    if (posterImage && poster) posterImage.setAttribute('src', `assets/video-guide/${poster}`)
    if (posterBox) posterBox.hidden = false
    if (file) {
      const src = `assets/video-guide/${file}`
      if (video.getAttribute('src') !== src) {
        video.setAttribute('src', src)
        video.setAttribute('poster', `assets/video-guide/${poster}`)
        video.load()
      }
      video.currentTime = 0
    }
    nav.querySelectorAll('button[data-video]').forEach((item) => {
      item.classList.toggle('active', item === button)
    })
    const title = $('#guide-video-title')
    if (title) title.textContent = button.dataset.title || ''
    const meta = $('#guide-video-desc')
    if (meta) {
      meta.textContent = `第 ${Number(button.dataset.video) + 1} / ${nav.querySelectorAll('button[data-video]').length} 节 · ${button.dataset.duration || ''} · ${button.dataset.desc || ''}`
    }
    const imageButton = $('#guide-video-to-image')
    if (imageButton) {
      imageButton.dataset.guide = button.dataset.guide || ''
      imageButton.hidden = !button.dataset.guide
    }
    const prev = $('#guide-video-prev')
    const next = $('#guide-video-next')
    const index = Number(button.dataset.video)
    if (prev) prev.disabled = index <= 0
    if (next) next.disabled = index >= nav.querySelectorAll('button[data-video]').length - 1
    if (autoplay) video.play().catch(() => {})
  }

  function stepGuideVideo(delta) {
    const nav = $('#guide-video-nav')
    if (!nav) return
    const buttons = Array.from(nav.querySelectorAll('button[data-video]'))
    const index = buttons.findIndex((item) => item.dataset.video === state.guideVideoId)
    const target = buttons[index + delta]
    if (target) selectGuideVideo(target.dataset.video)
  }

  // ---------------------------------------------------------------------------
  // 更新日志
  // ---------------------------------------------------------------------------

  function changelogData() {
    return Array.isArray(window.APP_CHANGELOG) ? window.APP_CHANGELOG : []
  }

  function openChangelog(version = '', options = {}) {
    const modal = $('#changelog-modal')
    if (!modal) return
    renderChangelog(version, options)
    modal.hidden = false
    try {
      $('#changelog-close').focus()
    } catch {
      /* 忽略 */
    }
  }

  function closeChangelog() {
    const modal = $('#changelog-modal')
    if (!modal) return
    modal.hidden = true
  }

  // 每次升级后第一次进入自动弹一次本次更新内容；弹过就把版本号记进配置，之后只从设置里看
  function maybeShowWhatsNew() {
    const version = String(state.info?.version || '')
    if (!version) return
    if (state.info?.smoke || state.info?.skipWhatsNew) return
    const seen = String(state.config?.lastSeenVersion || '')
    if (seen === version) return
    // 先落盘再弹，用户看完不关、直接关窗口也不会下一轮又弹
    Promise.resolve(window.desktop.saveSettings({ lastSeenVersion: version }))
      .then((config) => {
        if (config) state.config = config
      })
      .catch(() => {})
    const entry = changelogData().find(
      (item) => item.version === version && Array.isArray(item.items) && item.items.length,
    )
    if (!entry) return
    const banner = seen ? `已更新到 v${version} · 这一版改了这些` : `第一次打开 v${version} · 这是这一版的内容`
    setTimeout(() => openChangelog(version, { banner }), 700)
  }

  function renderChangelog(version, options = {}) {
    const data = changelogData()
    const nav = $('#changelog-nav')
    const content = $('#changelog-content')
    if (!nav || !content) return
    if (!data.length) {
      nav.innerHTML = ''
      content.innerHTML = '<div class="empty-row">暂无更新日志</div>'
      return
    }
    const currentVersion = String(state.info?.version || '')
    const selected =
      data.find((entry) => version && entry.version === version) ||
      data.find((entry) => entry.version === currentVersion) ||
      data[0]
    nav.innerHTML = data
      .map(
        (entry) =>
          `<button data-version="${escapeHtml(entry.version)}" class="${entry === selected ? 'active' : ''}">v${escapeHtml(entry.version)}${
            entry === data[0] ? '<em>最新</em>' : ''
          }</button>`,
      )
      .join('')
    const banner = String(options.banner || '')
    content.innerHTML = `
      ${banner ? `<div class="changelog-fresh">${escapeHtml(banner)}</div>` : ''}
      <div class="changelog-version">
        <h3>v${escapeHtml(selected.version)}${selected === data[0] ? '<em>最新版本</em>' : ''}</h3>
        <p class="changelog-title">${selected.title}</p>
        <ul>${selected.items.map((item) => `<li>${item}</li>`).join('')}</ul>
      </div>
      <div class="changelog-tip">更新日志会随每个版本同步更新。升级不会清空设置、观看历史和下载目录；需要旧版本时可以在 GitHub Releases 里找到。</div>
    `
    content.scrollTop = 0
  }

  function setGuideSection(id) {
    const content = $('#guide-content')
    const target = document.getElementById(`guide-${id}`)
    if (!content || !target) return
    const top = target.getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop
    content.scrollTo({ top: Math.max(0, top - 4), behavior: 'smooth' })
    $$('#guide-nav button[data-guide]').forEach((button) => {
      button.classList.toggle('active', button.dataset.guide === id)
    })
  }

  function syncGuideNav() {
    const content = $('#guide-content')
    if (!content) return
    const sections = $$('#guide-content .guide-section')
    if (!sections.length) return
    const marker = content.scrollTop + 48
    let current = sections[0].id.replace(/^guide-/, '')
    for (const section of sections) {
      const top = section.getBoundingClientRect().top - content.getBoundingClientRect().top + content.scrollTop
      if (top <= marker) current = section.id.replace(/^guide-/, '')
    }
    $$('#guide-nav button[data-guide]').forEach((button) => {
      button.classList.toggle('active', button.dataset.guide === current)
    })
  }

  function switchTab(tab) {
    $$('#modal-tabs button').forEach((button) => {
      button.classList.toggle('active', button.dataset.tab === tab)
    })
    $$('.tab-pane').forEach((pane) => {
      pane.hidden = pane.dataset.pane !== tab
    })
    if (tab === 'update') {
      window.desktop.getUpdateState().then(renderUpdateState).catch(() => {})
      $('#set-auto-update').checked = state.config.autoUpdate !== false
    }
    if (tab === 'play') {
      $('#set-auto-fallback').checked = state.config.autoFallback !== false
      $('#set-close-tray').checked = state.config.closeToTray === true
      $('#set-auto-line-test').checked = state.config.autoLineTest !== false
    }
    if (tab === 'about') {
      $('#about-version').textContent = state.info?.version || '-'
    }
  }

  const LINE_KINDS = [
    { value: 'page', label: '网页' },
    { value: 'api', label: '接口' },
    { value: 'cms', label: '资源站' },
    { value: 'mgtv', label: '芒果内置' },
    { value: 'native', label: '原生解析' },
    { value: 'direct', label: '直连' },
  ]

  function renderLineEditor() {
    const editor = $('#line-editor')
    editor.innerHTML = ''
    const lines = state.draftLines || []
    if (!lines.length) {
      editor.innerHTML = '<div class="empty-row">还没有线路，点「新增线路」添加。</div>'
      return
    }
    lines.forEach((line, index) => {
      const row = document.createElement('div')
      row.className = 'line-row'
      row.dataset.index = String(index)
      row.innerHTML = `
        <input type="checkbox" class="line-enabled" ${line.enabled !== false ? 'checked' : ''} title="启用" />
        <input type="text" class="line-name" value="${escapeHtml(line.name || '')}" placeholder="线路名称" maxlength="40" />
        <select class="line-kind">
          ${LINE_KINDS.map((kind) => `<option value="${kind.value}" ${line.kind === kind.value ? 'selected' : ''}>${kind.label}</option>`).join('')}
        </select>
        <input type="text" class="line-url" value="${escapeHtml(line.url || '')}" placeholder="https://jx.example.com/?url={url}" spellcheck="false" ${['direct', 'mgtv', 'native'].includes(line.kind) ? 'disabled' : ''} />
        <button class="row-btn line-test" title="用示例链接测一下">测试</button>
        <button class="row-btn line-del" title="删除">删除</button>
        <div class="row-note">${escapeHtml(line.note || '')}</div>
      `
      row.querySelector('.line-kind').addEventListener('change', (event) => {
        const kind = event.target.value
        const urlInput = row.querySelector('.line-url')
        if (['direct', 'mgtv', 'native'].includes(kind)) {
          urlInput.value = kind === 'direct' ? 'direct://video' : kind === 'mgtv' ? 'mgtv://auto' : 'native://auto'
          urlInput.disabled = true
        } else {
          urlInput.disabled = false
          if (['direct://video', 'mgtv://auto', 'native://auto'].includes(urlInput.value)) urlInput.value = ''
        }
      })
      row.querySelector('.line-del').addEventListener('click', () => {
        state.draftLines.splice(index, 1)
        renderLineEditor()
      })
      row.querySelector('.line-test').addEventListener('click', async (event) => {
        const button = event.currentTarget
        button.textContent = '测试中'
        button.disabled = true
        try {
          const result = await window.desktop.testLines({
            url: state.currentVideoUrl || '',
            draft: collectEditorLine(row),
          })
          const status = result?.draft
          if (status) {
            row.querySelector('.row-note').textContent = `${status.ok ? '可用' : '不可用'}：${status.note || ''}${
              status.ms ? `（${status.ms} ms）` : ''
            }`
          } else {
            row.querySelector('.row-note').textContent = '没有测试结果'
          }
        } catch (error) {
          row.querySelector('.row-note').textContent = `测试失败：${String(error?.message || error)}`
        } finally {
          button.textContent = '测试'
          button.disabled = false
        }
      })
      editor.appendChild(row)
    })
  }

  function collectEditorLine(row) {
    const index = Number(row.dataset.index)
    const line = state.draftLines[index] || {}
    line.enabled = row.querySelector('.line-enabled').checked
    line.name = row.querySelector('.line-name').value.trim()
    line.kind = row.querySelector('.line-kind').value
    line.url = row.querySelector('.line-url').value.trim()
    if (line.kind === 'direct' && !line.url) line.url = 'direct://video'
    if (line.kind === 'mgtv' && !line.url) line.url = 'mgtv://auto'
    if (line.kind === 'native' && !line.url) line.url = 'native://auto'
    if (line.kind === 'native' && !line.platform) {
      const name = `${line.name || ''} ${line.note || ''}`
      const pairs = [
        ['爱奇艺', 'iqiyi'],
        ['腾讯|qq', 'qq'],
        ['优酷|youku', 'youku'],
        ['芒果|mgtv', 'mgtv'],
      ]
      const hit = pairs.find(([pattern]) => new RegExp(pattern, 'i').test(name))
      line.platform = hit ? hit[1] : ''
    }
    return line
  }

  function collectEditorLines() {
    const rows = $$('#line-editor .line-row')
    return rows.map((row, index) => {
      const line = collectEditorLine(row)
      return {
        ...line,
        id: line.id || state.draftLines[index]?.id || `line-${Date.now()}-${index}`,
      }
    })
  }

  async function saveDraftLines({ silent = false } = {}) {
    const lines = collectEditorLines()
    const invalid = lines.find((line) => !line.name || (line.kind !== 'direct' && !line.url))
    if (invalid) {
      toast('每条线路都需要名称和地址', 'warn')
      return null
    }
    try {
      const config = await window.desktop.saveLines(lines, state.currentLineId || lines[0]?.id)
      state.config = config
      state.draftLines = config.lines.map((line) => ({ ...line }))
      renderLineSelect()
      renderLineList()
      if (!silent) {
        renderLineEditor()
        toast('线路已保存', 'ok')
      }
      return config
    } catch (error) {
      toast(`保存失败：${String(error?.message || error)}`, 'error')
      return null
    }
  }

  // ---------------------------------------------------------------------------
  // 找剧 / 跨平台搜索
  // ---------------------------------------------------------------------------

  function openSearchModal() {
    $('#search-modal').hidden = false
    setTimeout(() => $('#search-input').focus(), 30)
  }

  function closeSearchModal() {
    $('#search-modal').hidden = true
  }

  const SEARCH_LINK_PATTERNS = {
    iqiyi: /^https?:\/\/(www\.)?iqiyi\.com\/(v_|a_)[A-Za-z0-9]+\.html/i,
    qq: /^https?:\/\/v\.qq\.com\/x\/(cover|page)\//i,
    youku: /^https?:\/\/v\.youku\.com\/v_show\/id_[A-Za-z0-9=]+\.html/i,
    mgtv: /^https?:\/\/(www\.)?mgtv\.com\/b\/\d+\//i,
  }

  const SEARCH_PAGE_MATCH = {
    iqiyi: /iqiyi\.com\/(so\/|search)/i,
    qq: /v\.qq\.com\/x\/search/i,
    youku: /(so\.youku\.com\/search|search\.youku\.com)/i,
    mgtv: /so\.mgtv\.com\/so/i,
  }

  function searchScrapeScript(key) {
    return `(() => {
      const pattern = ${SEARCH_LINK_PATTERNS[key] || '/a^/'}
      const out = []
      const seen = new Set()
      const normalize = (href) => {
        try {
          const url = new URL(href, location.href)
          if (/redirect\\.html/i.test(url.pathname)) {
            const inner = url.searchParams.get('url')
            if (inner) return new URL(inner).href
          }
          return url.href
        } catch (error) {
          return ''
        }
      }
      const pickTitle = (anchor) => {
        const card = anchor.closest('li,[class*=item],[class*=card],[class*=result],[class*=Item]') || anchor
        const titleNode = card.querySelector('h1,h2,h3,[class*=title],[class*=Title],[class*=name],[class*=Name]')
        let text = (titleNode && titleNode.innerText || anchor.innerText || anchor.getAttribute('title') || '').replace(/\\s+/g, ' ').trim()
        if (!text) {
          const lines = String(card.innerText || '').split('\\n').map((line) => line.trim()).filter(Boolean)
          text = lines.find((line) => line.length >= 2 && line.length <= 40 && !/^(\\d{4}|\\d+集全|更新至|VIP|会员|预告|花絮|详细|立即播放)/.test(line)) || lines[0] || ''
        }
        return text.replace(/^(更新至|全|共)\\s*\\d+\\s*(集|期|话)?\\s*/, '').trim().slice(0, 60)
      }
      for (const anchor of document.querySelectorAll('a[href]')) {
        const href = normalize(anchor.href)
        if (!href || !pattern.test(href)) continue
        const clean = href.split('#')[0]
        const base = clean.split('?')[0]
        if (seen.has(base)) continue
        seen.add(base)
        const title = pickTitle(anchor)
        if (!title) continue
        out.push({ url: clean, title, base })
        if (out.length >= 12) break
      }
      return { results: out, title: document.title, text: String(document.body ? document.body.innerText : '').slice(0, 200) }
    })()`
  }

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  async function scrapeSearchPlatform(key, query) {
    const record = ensureBrowser(key)
    const meta = browserMeta(key)
    if (!record) return { key, results: [], error: '无法初始化平台页面' }
    const target = SEARCH_URLS[key]?.(query) || ''
    if (!target) return { key, results: [], error: '这个平台暂不支持搜索' }
    let previous = ''
    try {
      previous = record.webview.getURL() || ''
    } catch {
      /* 忽略 */
    }
    let value = null
    try {
      record.webview.src = target
      // 等真正跳到搜索页（平台可能先加载首页并重定向），再给渲染留一点时间
      const matcher = SEARCH_PAGE_MATCH[key]
      const started = Date.now()
      while (Date.now() - started < 12000) {
        let current = ''
        try {
          current = record.webview.getURL() || ''
        } catch {
          /* 忽略 */
        }
        if (current && matcher && matcher.test(current)) break
        await sleep(300)
      }
      await sleep(5000)
      try {
        value = await record.webview.executeJavaScript(searchScrapeScript(key), true)
      } catch {
        value = null
      }
    } catch {
      /* 忽略 */
    }
    // 抓完结果后把平台页面还原，避免用户下次点卡片时莫名其妙停在搜索页
    const active = state.browserOpen && state.browserKey === key
    if (!active && previous && !/^about:blank/i.test(previous)) {
      try {
        record.webview.src = previous
      } catch {
        /* 忽略 */
      }
    }
    let results = Array.isArray(value?.results) ? value.results : []
    let error = ''
    const normalizedQuery = String(query || '').replace(/\s+/g, '')
    if (normalizedQuery && results.length) {
      const relevant = results.filter((item) => {
        const title = String(item.title || '').replace(/\s+/g, '')
        if (!title) return false
        return title.includes(normalizedQuery) || normalizedQuery.includes(title.slice(0, Math.min(4, title.length)))
      })
      if (relevant.length) results = relevant
      else {
        results = []
        error = `没有找到与「${query}」相关的${meta?.name || ''}条目`
      }
    }
    if (!results.length && !error) {
      const text = `${value?.title || ''} ${value?.text || ''}`
      if (/验证|安全验证|captcha|滑动|机器人/i.test(text)) error = '平台要求人机验证，请点「打开平台页」手动搜索'
      else if (/登录|登录后查看/i.test(text)) error = '平台要求登录，请先在平台页登录'
      else error = '没有抓到结果，可能页面结构变了'
    }
    return { key, name: meta?.name || key, queries: { query, pageUrl: target }, results, error }
  }

  function renderSearchResults(groups, query) {
    const box = $('#search-results')
    box.hidden = false
    box.innerHTML = ''
    for (const group of groups) {
      const wrap = document.createElement('div')
      wrap.className = 'search-group'
      const head = document.createElement('div')
      head.className = 'search-group-head'
      const meta = browserMeta(group.key)
      head.innerHTML = `<img src="${meta?.icon || 'assets/app-icon.png'}" alt="" /><b>${escapeHtml(group.name)}</b><span>${
        group.error ? '未获取到' : `${group.results.length} 条`
      }</span>`
      const openButton = document.createElement('button')
      openButton.className = 'search-open-page'
      openButton.textContent = '打开平台页'
      openButton.addEventListener('click', () => {
        closeSearchModal()
        openBrowser(group.key, { url: group.queries.pageUrl })
      })
      head.appendChild(openButton)
      wrap.appendChild(head)
      const items = document.createElement('div')
      items.className = 'search-group-items'
      if (group.error) {
        const error = document.createElement('div')
        error.className = 'search-error'
        error.textContent = group.error
        items.appendChild(error)
      }
      for (const result of group.results) {
        const button = document.createElement('button')
        button.className = 'search-result'
        button.title = result.url
        const isEpisode = Boolean(detectVideoPlatform(result.url))
        button.innerHTML = `${escapeHtml(result.title)}<small>${isEpisode ? '单集 · 点击直接解析' : '剧集页 · 点击打开选集'}</small>`
        button.addEventListener('click', () => {
          closeSearchModal()
          if (isEpisode) {
            $('#url-input').value = result.url
            updateBadge()
            startParse({ url: result.url, title: result.title, episode: episodeOf(result.title) })
            toast(`正在解析「${result.title}」`, 'ok')
          } else {
            openBrowser(group.key, { url: result.url })
            toast('已打开剧集页，点「选集」里的任意一集即可播放', 'ok', 5000)
          }
        })
        items.appendChild(button)
      }
      wrap.appendChild(items)
      box.appendChild(wrap)
    }
    $('#search-status').hidden = false
    const total = groups.reduce((sum, group) => sum + group.results.length, 0)
    $('#search-status').textContent = total
      ? `共找到 ${total} 条结果 · 点击结果直接播放或打开剧集页`
      : '没有聚合结果，可以点各平台标题右侧的「打开平台页」手动搜索'
  }

  async function submitSearch() {
    const query = $('#search-input').value.trim()
    if (!query) {
      toast('先输入想看的剧名', 'warn')
      $('#search-input').focus()
      return
    }
    const picked = $$('#platform-picks .pick')
      .filter((item) => item.querySelector('input').checked)
      .map((item) => item.dataset.platform)
    if (!picked.length) {
      toast('至少选择一个平台', 'warn')
      return
    }
    const button = $('#search-submit')
    button.disabled = true
    button.textContent = '搜索中…'
    $('#search-results').hidden = true
    $('#search-results').innerHTML = ''
    $('#search-status').hidden = false
    $('#search-status').textContent = `正在 ${picked.map((key) => browserMeta(key)?.name || key).join('、')} 搜索「${query}」…`
    try {
      const groups = []
      const queue = picked.slice()
      const worker = async () => {
        while (queue.length) {
          const key = queue.shift()
          if (!key) return
          try {
            groups.push(await scrapeSearchPlatform(key, query))
          } catch (error) {
            groups.push({ key, name: browserMeta(key)?.name || key, results: [], error: String(error?.message || error) })
          }
        }
      }
      await Promise.all([worker(), worker()])
      groups.sort((left, right) => picked.indexOf(left.key) - picked.indexOf(right.key))
      renderSearchResults(groups, query)
    } catch (error) {
      toast(`聚合搜索失败：${String(error?.message || error)}`, 'error')
    } finally {
      button.disabled = false
      button.textContent = '聚合搜索'
    }
  }

  async function enableLine(line) {
    try {
      const lines = state.config.lines.map((item) =>
        item.id === line.id ? { ...item, enabled: true } : item,
      )
      state.config = await window.desktop.saveLines(lines, line.id)
      state.currentLineId = line.id
      renderLineSelect()
      renderLineList()
      toast(`已启用线路「${line.name}」`, 'ok')
    } catch (error) {
      toast(`启用失败：${String(error?.message || error)}`, 'error')
    }
  }

  // ---------------------------------------------------------------------------
  // 事件绑定
  // ---------------------------------------------------------------------------

  function bindEvents() {
    $('#url-input').addEventListener('input', updateBadge)
    $('#url-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        startParse({ lineId: $('#line-select').value, url: $('#url-input').value })
      }
    })

    $('#btn-parse').addEventListener('click', () => {
      startParse({ lineId: $('#line-select').value, url: $('#url-input').value })
    })

    $('#btn-paste').addEventListener('click', async () => {
      try {
        const text = await window.desktop.readClipboard()
        const url = normalizeUrlText(text)
        if (!url) {
          toast('剪贴板里没有链接', 'warn')
          return
        }
        $('#url-input').value = url
        updateBadge()
        toast('已粘贴剪贴板链接')
        $('#url-input').focus()
      } catch {
        toast('读取剪贴板失败', 'error')
      }
    })

    $('#btn-clear').addEventListener('click', () => {
      $('#url-input').value = ''
      updateBadge()
      $('#url-input').focus()
    })

    $('#line-select').addEventListener('change', (event) => {
      state.currentLineId = event.target.value
      const line = currentLine()
      if (line) $('#stage-line').textContent = line.name
      renderLineList()
      window.desktop.saveLines(state.config.lines, state.currentLineId).catch(() => {})
    })

    // 平台快捷入口
    $$('.platform-card').forEach((card) => {
      const key = card.dataset.platform
      card.querySelector('.card-main').addEventListener('click', () => {
        openBrowser(key)
      })
      card.querySelector('.card-ext').addEventListener('click', () => {
        window.desktop.openPlatformSite(key)
      })
    })

    // ---------------- 短视频 ----------------
    $('#mode-switch').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-mode]')
      if (!button) return
      switchMode(button.dataset.mode)
    })

    $('#short-platform-grid').addEventListener('click', (event) => {
      const card = event.target.closest('.short-platform-card')
      if (!card) return
      if (event.target.closest('.card-ext')) {
        window.desktop.openPlatformSite(card.dataset.platform)
        return
      }
      openBrowser(card.dataset.platform)
    })

    $('#short-url-input').addEventListener('input', updateShortBadge)
    $('#short-url-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        resolveShortVideo()
      }
    })
    $('#short-parse-btn').addEventListener('click', () => resolveShortVideo())
    $('#short-paste').addEventListener('click', async () => {
      try {
        const text = await window.desktop.readClipboard()
        const url = normalizeUrlText(text)
        if (!url) {
          toast('剪贴板里没有链接', 'warn')
          return
        }
        $('#short-url-input').value = url
        updateShortBadge()
        toast('已粘贴剪贴板链接')
        $('#short-url-input').focus()
      } catch {
        toast('读取剪贴板失败', 'error')
      }
    })
    $('#short-clear').addEventListener('click', () => {
      $('#short-url-input').value = ''
      updateShortBadge()
      $('#short-url-input').focus()
    })

    // 播放器按视频原始宽高比铺开：横屏铺满整行，竖屏按高度居中，不留大片黑边
    const shortVideo = $('#short-video')
    shortVideo.addEventListener('loadedmetadata', () => {
      const ratio = shortVideo.videoWidth / shortVideo.videoHeight
      if (!Number.isFinite(ratio) || ratio <= 0) return
      $('#short-player')?.style.setProperty('--ratio', String(ratio))
    })

    $('#short-quality').addEventListener('change', (event) => {
      state.shortQualityIndex = Math.max(0, Number(event.target.value) || 0)
      playShortQuality()
    })
    $('#short-play').addEventListener('click', () => playShortQuality())
    $('#short-download').addEventListener('click', () => downloadShortCurrent())
    $('#short-open').addEventListener('click', () => {
      const url = state.shortResult?.pageUrl || normalizeUrlText($('#short-url-input').value)
      if (!isHttpUrl(url)) return
      const key = detectShortPlatform(url)
      if (key) openBrowser(key, { url })
      else window.desktop.openExternal(url)
    })
    $('#short-reparse').addEventListener('click', () => resolveShortVideo())
    // 批量下载面板（收藏夹 / 稍后再看 / UP主合集 / 抖音合集）
    $('#short-batch-toggle').addEventListener('click', () => {
      if (state.shortBatch.open) closeShortBatch()
      else openShortBatch()
    })
    $('#short-batch-close').addEventListener('click', () => closeShortBatch())
    $('#short-batch').addEventListener('click', onShortBatchClick)
    $('#short-batch').addEventListener('input', onShortBatchInput)
    $('#short-batch').addEventListener('keydown', onShortBatchKeydown)
    $('#short-error-retry').addEventListener('click', () => resolveShortVideo())
    $('#short-error-open').addEventListener('click', () => {
      const url = normalizeUrlText($('#short-url-input').value)
      const key = detectShortPlatform(url)
      if (key) openBrowser(key, { url })
      else toast('还没有可打开的链接', 'warn')
    })

    $('#short-select-all').addEventListener('click', () => selectAllShortEpisodes(true))
    $('#short-select-none').addEventListener('click', () => selectAllShortEpisodes(false))
    $('#short-download-all').addEventListener('click', () => downloadShortSeries())
    $('#short-episodes').addEventListener('click', (event) => {
      const item = event.target.closest('.short-episode')
      if (!item) return
      toggleShortEpisode(Number(item.dataset.index))
    })

    $('#short-queue-clear').addEventListener('click', () => clearShortDownloadRecords())
    $('#short-queue-list').addEventListener('click', async (event) => {
      const button = event.target.closest('[data-qaction]')
      const row = event.target.closest('.short-queue-item')
      if (!button || !row) return
      const id = row.dataset.id
      const item = state.shortQueue.find((entry) => shortQueueItemId(entry) === id)
      if (!item) return
      event.stopPropagation()
      if (button.dataset.qaction === 'reveal') {
        const shown = item.savedPath ? await window.desktop.revealFile(item.savedPath) : false
        if (!shown) toast('文件已经不在下载目录里了', 'warn')
        return
      }
      if (button.dataset.qaction === 'remove') await removeShortDownloadRecord(item)
      return
    })
    $('#short-open-folder').addEventListener('click', () => window.desktop.openDownloadFolder())

    $('#short-history-list').addEventListener('click', async (event) => {
      const item = event.target.closest('.short-history-item')
      if (!item) return
      if (event.target.closest('.short-history-del')) {
        state.shortHistory = await window.desktop.shortHistoryRemove(item.dataset.url)
        renderShortHistory()
        toast('已删除这条短视频记录')
        return
      }
      $('#short-url-input').value = item.dataset.url
      updateShortBadge()
      resolveShortVideo()
    })
    $('#short-history-clear').addEventListener('click', async () => {
      if (!state.shortHistory.length) return
      state.shortHistory = await window.desktop.shortHistoryClear()
      renderShortHistory()
      toast('已清空短视频历史')
    })

    // 登录与限制说明
    $('#btn-auth').addEventListener('click', () => openAuthModal())
    $('#auth-close').addEventListener('click', () => closeAuthModal())
    $('#auth-modal').addEventListener('click', (event) => {
      const loginButton = event.target.closest('[data-login]')
      if (loginButton) {
        const key = loginButton.dataset.login
        const musicPlatform = MUSIC_PLATFORMS.find((item) => item.key === key)
        closeAuthModal()
        if (musicPlatform) {
          switchMode('music')
          // 汽水网页版不支持登录，音乐后台会给出对应提示
          window.MusicUI?.login(key)
          return
        }
        openBrowser(key)
        toast(`已打开${browserMeta(key)?.name || '平台'}：登录后回到界面，状态会自动更新`, 'ok', 5000)
        return
      }
      if (event.target === $('#auth-modal')) closeAuthModal()
    })
    // 主窗口内置浏览器工具栏
    $('#browser-back').addEventListener('click', () => {
      try {
        state.browsers.get(state.browserKey)?.webview.goBack()
      } catch {
        /* 忽略 */
      }
    })
    $('#browser-forward').addEventListener('click', () => {
      try {
        state.browsers.get(state.browserKey)?.webview.goForward()
      } catch {
        /* 忽略 */
      }
    })
    $('#browser-reload').addEventListener('click', () => {
      try {
        state.browsers.get(state.browserKey)?.webview.reload()
      } catch {
        /* 忽略 */
      }
    })
    $('#browser-home').addEventListener('click', () => {
      const meta = browserMeta(state.browserKey)
      if (!meta) return
      try {
        state.browsers.get(state.browserKey)?.webview.loadURL(meta.home)?.catch?.(() => {})
      } catch {
        /* 忽略 */
      }
    })
    $('#browser-address').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      let text = $('#browser-address').value.trim()
      if (!text) return
      if (!/^https?:\/\//i.test(text)) text = `https://${text}`
      try {
        state.browsers.get(state.browserKey)?.webview.loadURL(text)?.catch?.(() => {})
      } catch {
        /* 忽略 */
      }
    })
    $('#browser-auto').addEventListener('change', (event) => {
      const value = event.target.checked
      setAutoParseEnabled(state.browserKey, value)
      toast(
        `${browserMeta(state.browserKey)?.name || '当前平台'}：${value ? '已开启点集自动解析' : '已关闭自动解析'}`,
      )
    })
    $('#browser-copy').addEventListener('click', async () => {
      const url = currentBrowserUrl()
      if (!detectBrowserVideo(url)) {
        toast('请先点开具体某一集，再复制链接', 'warn')
        return
      }
      await window.desktop.copyText(url)
      toast('已复制本集链接', 'ok')
    })
    $('#browser-parse').addEventListener('click', () => {
      const url = currentBrowserUrl()
      if (!url) {
        toast('页面还没加载出来', 'warn')
        return
      }
      const title = currentBrowserTitle()
      const record = state.browsers.get(state.browserKey)
      hideBrowser({ mute: true })
      if (detectShortVideoUrl(url)) {
        resolveShortFromUrl(url, { auto: false })
        return
      }
      if (detectShortPlatform(url)) {
        toast('请先点开具体视频 / 短剧详情页，再点「解析本集」', 'warn')
        return
      }
      startParse({ url, title, episode: episodeOf(title) })
      collectSeriesHint(record).then((hint) => requestSeries(url, { title, hint }))
    })
    $('#browser-external').addEventListener('click', () => {
      const url = currentBrowserUrl()
      if (url) window.desktop.openExternal(url)
    })
    $('#browser-close').addEventListener('click', () => hideBrowser())

    // 舞台工具
    $('#btn-reload').addEventListener('click', () => {
      if (state.lastResult?.kind === 'stream') {
        playStream(state.lastResult)
      } else {
        try {
          $('#parse-view').reload()
        } catch {
          /* 忽略 */
        }
      }
    })

    $('#btn-next-line').addEventListener('click', () => nextLine())
    $('#trial-next').addEventListener('click', () => {
      hideTrialTip()
      nextLine()
    })
    $('#trial-official').addEventListener('click', () => openOfficialPage())
    $('#trial-close').addEventListener('click', () => hideTrialTip())
    $('#btn-native').addEventListener('click', () => tryNative())
    $('#btn-download').addEventListener('click', () => toggleDownload())
    $('#btn-open-downloads').addEventListener('click', () => window.desktop.openDownloadFolder())
    $('#btn-open-web').addEventListener('click', () => {
      const target = state.currentVideoUrl || $('#url-input').value
      if (isHttpUrl(target)) window.desktop.openExternal(target)
      else toast('还没有可打开的链接', 'warn')
    })
    $('#btn-fullscreen').addEventListener('click', () => toggleFullscreen())

    // 投屏（电视 / 大屏）
    $('#btn-cast').addEventListener('click', () => openCastModal())
    $('#short-cast').addEventListener('click', () => openCastModal())
    $('#cast-close').addEventListener('click', () => closeCastModal())
    $('#cast-modal').addEventListener('click', (event) => {
      if (event.target === $('#cast-modal')) closeCastModal()
    })
    $('#cast-scan').addEventListener('click', () => scanCast(true))
    $('#cast-devices').addEventListener('click', (event) => {
      const item = event.target.closest('.cast-device')
      if (!item || item.disabled) return
      castTo(item.dataset.id)
    })
    $('#cast-toggle').addEventListener('click', () => toggleCastPlayback())
    $('#cast-back').addEventListener('click', () => seekCast(-10))
    $('#cast-forward').addEventListener('click', () => seekCast(10))
    $('#cast-stop').addEventListener('click', () => stopCast())
    $('#cast-copy-url').addEventListener('click', async () => {
      const value = $('#cast-url').value
      if (!value) {
        toast('还没有可复制的地址', 'warn')
        return
      }
      await window.desktop.copyText(value)
      toast('大屏播放地址已复制，去电视 / 平板的浏览器里打开', 'ok', 4600)
    })

    // 选集条
    $('#episode-prev').addEventListener('click', () => seriesNav(-1))
    $('#episode-next').addEventListener('click', () => seriesNav(1))
    $('#episode-order').addEventListener('click', () => {
      state.seriesOrder = state.seriesOrder === 'asc' ? 'desc' : 'asc'
      localStorage.setItem('csp.episodeOrder', state.seriesOrder)
      renderEpisodeBar()
    })
    $('#episode-toggle').addEventListener('click', () => {
      state.seriesCollapsed = !state.seriesCollapsed
      localStorage.setItem('csp.episodeCollapsed', state.seriesCollapsed ? '1' : '0')
      renderEpisodeBar()
    })
    $('#episode-auto-next').addEventListener('change', (event) => {
      state.autoNext = event.target.checked
      localStorage.setItem('csp.autoNext', state.autoNext ? '1' : '0')
      toast(state.autoNext ? '已开启：本集播完自动下一集' : '已关闭自动连播')
    })
    // 找剧：跨平台搜索
    $('#btn-search').addEventListener('click', openSearchModal)
    $('#search-close').addEventListener('click', closeSearchModal)
    $('#search-modal').addEventListener('click', (event) => {
      if (event.target === $('#search-modal')) closeSearchModal()
    })
    $('#search-submit').addEventListener('click', submitSearch)
    $('#search-input').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') submitSearch()
    })
    $$('.quick-searches button').forEach((button) => {
      button.addEventListener('click', () => {
        $('#search-input').value = button.dataset.q || ''
        submitSearch()
      })
    })

    $('#btn-copy-source').addEventListener('click', async () => {
      const target = state.currentVideoUrl || $('#url-input').value
      if (!target) {
        toast('还没有链接', 'warn')
        return
      }
      await window.desktop.copyText(target)
      toast('链接已复制', 'ok')
    })

    $('#btn-reparse').addEventListener('click', () => {
      startParse({ lineId: state.currentLineId, url: state.currentVideoUrl || $('#url-input').value })
    })

    // 错误态按钮
    $('#btn-error-retry').addEventListener('click', () => {
      startParse({ lineId: state.currentLineId, url: state.currentVideoUrl || $('#url-input').value, chain: false })
    })
    $('#btn-error-next').addEventListener('click', () => nextLine())
    $('#btn-error-official').addEventListener('click', () => openOfficialPage())
    $('#btn-error-lines').addEventListener('click', () => openModal('lines'))

    // 侧栏
    $('#btn-test-all').addEventListener('click', () => runLineHealthCheck({ silent: false }))
    $('#btn-toggle-dead').addEventListener('click', () => {
      state.hideDeadLines = !state.hideDeadLines
      localStorage.setItem('csp.hideDeadLines', state.hideDeadLines ? '1' : '0')
      renderLineList()
      toast(state.hideDeadLines ? '已隐藏体检失效的线路' : '已显示全部线路')
    })

    $('#btn-clear-history').addEventListener('click', async () => {
      state.config.history = await window.desktop.clearHistory()
      renderHistory()
      toast('已清空解析记录')
    })

    $('#history-sort').addEventListener('change', (event) => {
      state.historySort = ['recent', 'continue', 'grouped'].includes(event.target.value) ? event.target.value : 'recent'
      localStorage.setItem('csp.historySort', state.historySort)
      renderHistory()
    })
    $('#history-search-input').addEventListener('input', (event) => {
      state.historyQuery = event.target.value
      $('#history-search-clear').hidden = !event.target.value
      renderHistory()
    })
    $('#history-search-clear').addEventListener('click', () => {
      state.historyQuery = ''
      $('#history-search-input').value = ''
      $('#history-search-clear').hidden = true
      renderHistory()
    })

    // 弹窗
    $('#btn-lines').addEventListener('click', () => openModal('lines'))
    $('#btn-settings').addEventListener('click', () => {
      state.draftLines = (state.config.lines || []).map((line) => ({ ...line }))
      openModal('play')
    })
    $('#modal-close').addEventListener('click', closeModal)
    $('#modal').addEventListener('click', (event) => {
      if (event.target === $('#modal')) closeModal()
    })
    $('#modal-tabs').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-tab]')
      if (!button) return
      switchTab(button.dataset.tab)
      if (button.dataset.tab === 'lines') renderLineEditor()
    })

    // 线路编辑
    $('#btn-add-line').addEventListener('click', () => {
      if (!state.draftLines) state.draftLines = (state.config.lines || []).map((line) => ({ ...line }))
      state.draftLines.push({
        id: `line-${Date.now()}`,
        name: '新线路',
        kind: 'page',
        url: '',
        enabled: true,
        builtin: false,
        note: '',
      })
      renderLineEditor()
      const rows = $$('#line-editor .line-row')
      rows[rows.length - 1]?.querySelector('.line-name')?.focus()
    })

    $('#btn-save-lines').addEventListener('click', () => saveDraftLines())

    $('#btn-reset-lines').addEventListener('click', async () => {
      try {
        const config = await window.desktop.resetLines()
        state.config = config
        state.draftLines = config.lines.map((line) => ({ ...line }))
        renderLineEditor()
        renderLineSelect()
        renderLineList()
        toast('已恢复内置线路', 'ok')
      } catch (error) {
        toast(`恢复失败：${String(error?.message || error)}`, 'error')
      }
    })

    $('#btn-online-lines').addEventListener('click', async (event) => {
      const button = event.currentTarget
      button.disabled = true
      button.textContent = '更新中'
      try {
        const result = await window.desktop.updateLinesOnline()
        if (!result.ok) {
          toast('在线线路清单获取失败，请检查网络', 'error')
          return
        }
        state.config = result.config
        state.draftLines = result.config.lines.map((line) => ({ ...line }))
        renderLineEditor()
        renderLineSelect()
        renderLineList()
        toast(`已更新 ${result.applied} 条内置线路`, 'ok')
      } catch (error) {
        toast(`更新失败：${String(error?.message || error)}`, 'error')
      } finally {
        button.disabled = false
        button.textContent = '在线更新线路'
      }
    })

    // 清理体检失效的线路
    $('#btn-clean-lines').addEventListener('click', async () => {
      const dead = (state.config.lines || []).filter((line) => state.lineHealth[line.id]?.ok === false)
      if (!dead.length) {
        toast('还没有体检失效的线路，先点侧栏「测速」或等启动体检完成', 'warn')
        return
      }
      const names = dead.map((line) => line.name).join('、')
      if (!window.confirm(`确定删除 ${dead.length} 条体检失效的线路吗？\n\n${names}\n\n删错了可以点「恢复内置线路」，自己添加的线路需要重新添加。`)) return
      const keep = (state.config.lines || []).filter((line) => state.lineHealth[line.id]?.ok !== false)
      if (!keep.length) {
        toast('全部线路都被标记失效了，已保留最后一条，请先测速确认', 'warn')
        return
      }
      try {
        state.config = await window.desktop.saveLines(keep, keep.some((line) => line.id === state.currentLineId) ? state.currentLineId : keep[0].id)
        state.draftLines = state.config.lines.map((line) => ({ ...line }))
        renderLineSelect()
        renderLineList()
        renderLineEditor()
        toast(`已清理 ${dead.length} 条失效线路`, 'ok')
      } catch (error) {
        toast(`清理失败：${String(error?.message || error)}`, 'error')
      }
    })

    // 播放设置
    $('#set-auto-fallback').addEventListener('change', async (event) => {
      state.config = await window.desktop.saveSettings({ autoFallback: event.target.checked })
      toast(event.target.checked ? '已开启自动换线路' : '已关闭自动换线路')
    })
    $('#set-close-tray').addEventListener('change', async (event) => {
      state.config = await window.desktop.saveSettings({ closeToTray: event.target.checked })
      toast(event.target.checked ? '关闭窗口将最小化到托盘' : '关闭窗口将退出程序')
    })
    $('#set-auto-line-test').addEventListener('change', async (event) => {
      state.config = await window.desktop.saveSettings({ autoLineTest: event.target.checked })
      toast(event.target.checked ? '已开启启动时线路体检' : '已关闭启动时线路体检')
      if (event.target.checked) runLineHealthCheck({ silent: true })
    })
    $('#set-auto-update').addEventListener('change', async (event) => {
      state.config = await window.desktop.saveSettings({ autoUpdate: event.target.checked })
      toast(event.target.checked ? '已开启启动时自动检查更新' : '已关闭自动检查更新')
    })

    // 更新
    $('#btn-check-update').addEventListener('click', async () => {
      const button = $('#btn-check-update')
      button.disabled = true
      button.textContent = '检查中…'
      try {
        const update = await window.desktop.checkUpdate()
        renderUpdateState(update)
      } finally {
        button.disabled = false
        button.textContent = '立即检查更新'
      }
    })
    $('#btn-install-update').addEventListener('click', () => window.desktop.installUpdate())
    $('#update-pill').addEventListener('click', async () => {
      const update = await window.desktop.checkUpdate()
      renderUpdateState(update)
      openModal('update')
    })

    // 关于
    // 关于 / 图文教程
    $('#btn-guide').addEventListener('click', () => openGuide('intro'))
    $('#btn-empty-guide').addEventListener('click', () => openGuide('intro'))
    $('#btn-about-guide').addEventListener('click', () => {
      closeModal()
      openGuide('intro')
    })
    $('#guide-close').addEventListener('click', closeGuide)
    $('#guide-modal').addEventListener('click', (event) => {
      if (event.target === event.currentTarget) closeGuide()
    })
    $('#guide-nav').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-guide]')
      if (!button) return
      setGuideSection(button.dataset.guide)
    })
    $('#guide-content').addEventListener('scroll', () => {
      if (state.guideNavTimer) return
      state.guideNavTimer = requestAnimationFrame(() => {
        state.guideNavTimer = 0
        syncGuideNav()
      })
    })
    $('#guide-mode-switch').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-guide-mode]')
      if (!button) return
      setGuideMode(button.dataset.guideMode)
    })
    $('#guide-video-nav').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-video]')
      if (button) selectGuideVideo(button.dataset.video)
    })
    $('#guide-video-poster').addEventListener('click', () => {
      $('#guide-video').play().catch(() => {})
    })
    $('#guide-video').addEventListener('play', () => {
      const poster = $('#guide-video-poster')
      if (poster) poster.hidden = true
    })
    $('#guide-video-prev').addEventListener('click', () => stepGuideVideo(-1))
    $('#guide-video-next').addEventListener('click', () => stepGuideVideo(1))
    $('#guide-video-to-image').addEventListener('click', (event) => {
      const target = event.currentTarget.dataset.guide
      if (!target) return
      setGuideMode('image')
      setTimeout(() => setGuideSection(target), 30)
    })

    // 更新日志
    $('#btn-open-changelog').addEventListener('click', () => {
      closeModal()
      openChangelog()
    })
    $('#changelog-close').addEventListener('click', closeChangelog)
    $('#changelog-modal').addEventListener('click', (event) => {
      if (event.target === event.currentTarget) closeChangelog()
    })
    $('#changelog-nav').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-version]')
      if (button) renderChangelog(button.dataset.version)
    })

    $('#btn-open-repo').addEventListener('click', () => window.desktop.openExternal(state.info?.repo || 'https://github.com/fjz-hosts/changshipin-jiexi'))
    $('#btn-open-userdata').addEventListener('click', () => window.desktop.openUserData())
    $('#btn-open-logs').addEventListener('click', () => window.desktop.openLogs())
    $('#btn-create-shortcut').addEventListener('click', async () => {
      const result = await window.desktop.createShortcut()
      if (result?.ok) toast('已在桌面重新创建快捷方式', 'ok')
      else toast(`创建失败：${result?.error || '未知错误'}`, 'error')
    })

    // -------------------------------------------------------------------------
    // 数据备份 / 跨设备同步 / 下载任务（可续传）/ 便携模式提示
    // -------------------------------------------------------------------------
    const TASK_STATUS_TEXT = {
      running: '下载中',
      done: '已完成',
      interrupted: '已中断',
      failed: '失败',
      paused: '已暂停',
    }

    async function renderDownloadTasks() {
      const box = $('#download-task-list')
      if (!box) return
      let tasks = []
      try {
        tasks = (await window.desktop.downloadTasks()) || []
      } catch {
        tasks = []
      }
      if (!tasks.length) {
        box.innerHTML = '<div class="settings-note" style="margin:0">没有未完成的下载。下载长视频时如果中断，这里可以点「续传」接着下。</div>'
        return
      }
      box.innerHTML = tasks
        .map((task) => {
          const bits = [
            TASK_STATUS_TEXT[task.status] || task.status,
            task.percent ? `${Math.round(task.percent)}%` : '',
            task.lineName || '',
          ].filter(Boolean)
          return `<div class="task-row" data-id="${escapeHtml(task.id)}">
            <div class="task-row-main">
              <div class="task-row-title" title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</div>
              <div class="task-row-meta">${escapeHtml(bits.join(' · '))}${task.error ? ` · ${escapeHtml(task.error)}` : ''}</div>
            </div>
            <button class="ghost-sm" data-act="resume">续传</button>
            <button class="ghost-sm" data-act="remove">移除</button>
          </div>`
        })
        .join('')
    }

    $('#download-task-list')?.addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-act]')
      if (!button) return
      const row = button.closest('.task-row')
      const id = row?.dataset.id
      if (!id) return
      button.disabled = true
      try {
        if (button.dataset.act === 'resume') {
          const result = await window.desktop.downloadTaskResume(id)
          if (result?.ok) toast('已开始续传，进度可在下载按钮上看到', 'ok')
          else if (result?.exists) toast('文件已存在，任务已移出列表', 'ok')
          else toast(`续传失败：${result?.error || '未知原因'}`, 'error', 5000)
        } else {
          await window.desktop.downloadTaskRemove(id)
        }
      } finally {
        renderDownloadTasks()
      }
    })

    $('#btn-resume-all')?.addEventListener('click', async () => {
      const tasks = (await window.desktop.downloadTasks()) || []
      let started = 0
      for (const task of tasks) {
        if (task.status === 'done') continue
        const result = await window.desktop.downloadTaskResume(task.id)
        if (result?.ok) started += 1
      }
      toast(started ? `已开始续传 ${started} 个任务` : '没有可续传的任务', started ? 'ok' : 'warn')
      renderDownloadTasks()
    })

    $('#btn-clear-tasks')?.addEventListener('click', async () => {
      const tasks = (await window.desktop.downloadTasks()) || []
      for (const task of tasks) {
        if (task.status === 'running') continue
        await window.desktop.downloadTaskRemove(task.id)
      }
      toast('已清理未完成任务', 'ok')
      renderDownloadTasks()
    })

    $('#btn-export-config')?.addEventListener('click', async () => {
      const result = await window.desktop.exportConfig()
      if (result?.ok) toast(`配置已导出到 ${result.path}`, 'ok', 5200)
      else if (!result?.canceled) toast(`导出失败：${result?.error || '未知原因'}`, 'error')
    })

    $('#btn-import-config')?.addEventListener('click', async () => {
      const result = await window.desktop.importConfig()
      if (result?.ok) {
        toast('配置已导入，重启后全部生效', 'ok', 5200)
        setTimeout(() => window.location.reload(), 1200)
      } else if (!result?.canceled) {
        toast(`导入失败：${result?.error || '未知原因'}`, 'error', 5200)
      }
    })

    async function refreshSyncNote() {
      const note = $('#sync-note')
      if (!note) return
      const stateInfo = await window.desktop.syncState().catch(() => null)
      if (!stateInfo || stateInfo.enabled === false) {
        note.textContent = '登录后会自动同步观看历史、追剧和设置到其他设备；未登录时只保存在本机。'
        return
      }
      const at = stateInfo.at ? new Date(stateInfo.at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''
      note.textContent = [
        at ? `上次同步 ${at}` : '还没同步过',
        stateInfo.error ? `（${stateInfo.error}）` : '',
        stateInfo.pending ? '有改动等待同步' : '',
      ]
        .filter(Boolean)
        .join(' ')
    }

    $('#btn-sync-now')?.addEventListener('click', async () => {
      const button = $('#btn-sync-now')
      button.disabled = true
      const result = await window.desktop.syncNow().catch((error) => ({ ok: false, error: String(error?.message || error) }))
      button.disabled = false
      if (result?.ok) toast('同步完成', 'ok')
      else toast(`同步失败：${result?.error || result?.reason || '请先登录'}`, 'warn', 5000)
      refreshSyncNote()
    })

    window.desktop
      .appMode?.()
      .then((mode) => {
        const note = $('#app-mode-note')
        if (!note || !mode) return
        note.textContent = mode.portable
          ? `便携模式：配置、缓存和下载记录都保存在 ${mode.userDataDir}，换电脑拷贝整个文件夹即可。`
          : `当前为安装模式，数据保存在 ${mode.userDataDir}。把 portable.json 放到程序目录可切换为便携模式。`
      })
      .catch(() => {})

    renderDownloadTasks()
    refreshSyncNote()
    setInterval(refreshSyncNote, 60000)

    // 手机遥控点通知 / 托盘「打开追剧」时回到对应剧集
    window.desktop.onFollowOpen?.(({ url } = {}) => {
      if (url) startParse({ lineId: $('#line-select').value, url })
    })

    // 工具栏快捷键 & 主进程菜单事件
    document.addEventListener('keydown', (event) => {
      // 播放器自己处于网页全屏时，Esc 先退出视频全屏（不直接退出软件影院模式）
      if (event.key === 'Escape' && document.fullscreenElement) {
        event.preventDefault()
        try {
          document.exitFullscreen()?.catch?.(() => {})
        } catch {
          /* 忽略 */
        }
        return
      }
      if (event.key === 'Escape') {
        const changelog = document.querySelector('#changelog-modal')
        if (changelog && !changelog.hidden) {
          event.preventDefault()
          closeChangelog()
          return
        }
        const guide = document.querySelector('#guide-modal')
        if (guide && !guide.hidden) {
          event.preventDefault()
          closeGuide()
          return
        }
      }
      if (state.browserOpen) {
        if (event.altKey && event.key === 'ArrowLeft') {
          event.preventDefault()
          $('#browser-back').click()
          return
        }
        if (event.altKey && event.key === 'ArrowRight') {
          event.preventDefault()
          $('#browser-forward').click()
          return
        }
        if (event.key === 'F5') {
          event.preventDefault()
          $('#browser-reload').click()
          return
        }
        if (event.key === 'Escape') {
          hideBrowser()
          return
        }
      }
      if (event.key !== 'Escape') return
      if (!$('#cast-modal').hidden) {
        event.preventDefault()
        closeCastModal()
        return
      }
      if (!$('#auth-modal').hidden) {
        event.preventDefault()
        closeAuthModal()
        return
      }
      if (!$('#search-modal').hidden) {
        closeSearchModal()
        return
      }
      if (!$('#modal').hidden) {
        closeModal()
        return
      }
      if (state.fullscreen) toggleFullscreen()
    })

    // 播放器快捷键：空格暂停/播放、←/→ 快退快进、↑/↓ 音量、M 静音。
    // 全屏后焦点常常不在播放器上，这里兜底；网页解析线路会转发给主进程处理。
    document.addEventListener('keydown', onPlayerKeydown)

    // 选集快捷键：Ctrl+← / Ctrl+→ 切上一集/下一集，[ ] 同样可用
    document.addEventListener('keydown', (event) => {
      if (!state.series || state.browserOpen) return
      if (!$('#modal').hidden || !$('#search-modal').hidden) return
      const target = event.target
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return
      const next = (event.ctrlKey && event.key === 'ArrowRight') || (!event.ctrlKey && event.key === ']')
      const prev = (event.ctrlKey && event.key === 'ArrowLeft') || (!event.ctrlKey && event.key === '[')
      if (!next && !prev) return
      event.preventDefault()
      seriesNav(next ? 1 : -1)
    })

    // 播放器浮层：倍速菜单 / 画中画 / 追剧
    $('#pe-speed')?.addEventListener('click', (event) => {
      event.stopPropagation()
      renderSpeedMenu()
      const menu = $('#pe-speed-menu')
      if (menu) menu.hidden = !menu.hidden
    })
    $('#pe-speed-menu')?.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-rate]')
      if (!btn) return
      event.stopPropagation()
      $('#pe-speed-menu').hidden = true
      setPlaybackRate(btn.dataset.rate)
    })
    document.addEventListener('click', () => {
      const menu = $('#pe-speed-menu')
      if (menu) menu.hidden = true
    })
    $('#pe-pip')?.addEventListener('click', (event) => {
      event.stopPropagation()
      togglePictureInPicture()
    })
    $('#pe-follow')?.addEventListener('click', (event) => {
      event.stopPropagation()
      window.FollowsUI?.toggleCurrent?.()
    })

    // 播放状态同步：防休眠、系统媒体键、手机遥控页面
    let prefsSaveTimer = 0
    const videoEl = $('#video')
    if (videoEl) {
      const savePrefsSoon = () => {
        clearTimeout(prefsSaveTimer)
        prefsSaveTimer = setTimeout(() => {
          state.playerPrefs = { ...(state.playerPrefs || {}), volume: videoEl.volume, muted: videoEl.muted, rate: videoEl.playbackRate }
          window.desktop
            .savePlayerPrefs({ volume: videoEl.volume, muted: videoEl.muted, rate: videoEl.playbackRate })
            .catch(() => {})
        }, 700)
      }
      videoEl.addEventListener('play', () => {
        window.desktop.setPlaying(true).catch(() => {})
        pushRemoteState()
      })
      videoEl.addEventListener('pause', () => {
        window.desktop.setPlaying(false).catch(() => {})
        pushRemoteState()
        savePrefsSoon()
      })
      videoEl.addEventListener('ended', () => {
        window.desktop.setPlaying(false).catch(() => {})
        pushRemoteState()
      })
      videoEl.addEventListener('volumechange', savePrefsSoon)
      videoEl.addEventListener('ratechange', () => {
        state.playerPrefs = { ...(state.playerPrefs || {}), rate: videoEl.playbackRate }
        updateSpeedLabel()
        savePrefsSoon()
      })
      videoEl.addEventListener('loadedmetadata', () => applyPlayerPrefs(videoEl))
    }

    window.desktop.onPlayerMedia?.(({ command } = {}) => handleRemoteCommand({ action: command }))
    window.desktop.onPlayerRemote?.((payload = {}) => handleRemoteCommand(payload))

    // 手机遥控读的状态：常驻推送，页面一打开就能看到当前进度
    setInterval(pushRemoteState, 2000)

    window.desktop.onPasteParse(async () => {
      try {
        const url = normalizeUrlText(await window.desktop.readClipboard())
        if (!url) {
          toast('剪贴板里没有链接', 'warn')
          return
        }
        $('#url-input').value = url
        updateBadge()
        startParse({ lineId: $('#line-select').value, url })
      } catch {
        /* 忽略 */
      }
    })
    window.desktop.onNextLine(() => nextLine())
    window.desktop.onReload(() => {
      if (state.browserOpen) {
        try {
          state.browsers.get(state.browserKey)?.webview.reload()
        } catch {
          /* 忽略 */
        }
        return
      }
      $('#btn-reload').click()
    })
    window.desktop.onCloseBrowser?.(() => hideBrowser())
    window.desktop.onCloseBrowserTab?.((payload = {}) => {
      const key = payload.key || state.browserKey
      if (key && state.browsers.has(key)) closeBrowserTab(key)
    })
    window.desktop.onOpenExternal(() => $('#btn-open-web').click())
    window.desktop.onOpenBrowser?.((payload = {}) => {
      if (!payload || !payload.key) return
      openBrowser(payload.key, { query: payload.query || '', url: payload.url || '' })
    })

    window.desktop.onExternalParse((payload = {}) => {
      if (!payload.url) return
      if (window.MusicUI?.isMusicUrl?.(payload.url)) {
        switchMode('music')
        window.MusicUI.openLink(payload.url)
        return
      }
      if (detectShortPlatform(payload.url)) {
        $('#short-url-input').value = payload.url
        updateShortBadge()
        if (payload.auto !== false) resolveShortFromUrl(payload.url, { auto: true })
        else toast('已填入短视频链接，点击「解析视频」开始')
        return
      }
      $('#url-input').value = payload.url
      updateBadge()
      if (payload.auto !== false) {
        if (payload.focus === false) toast('平台窗口自动送来本集，正在解析…', 'ok')
        startParse({
          lineId: state.currentLineId,
          url: payload.url,
          title: payload.title || '',
          episode: payload.episode || '',
        })
      } else {
        toast('链接已填入，点击「解析播放」开始')
      }
    })
    window.desktop.onFullscreen((flag) => {
      applyCinema(flag)
    })
    window.desktop.onFullscreenToggle(() => {
      toggleFullscreen()
    })
    window.desktop.onUpdateState((update) => {
      renderUpdateState(update)
      if (update.status === 'downloaded') toast(`新版本 v${update.version || ''} 已下载，重启后生效`, 'ok', 6000)
    })
    window.desktop.onDownloadState?.(onDownloadState)
    window.desktop.onCastState?.((snapshot) => applyCastState(snapshot))

    // 拖拽链接
    const urlBox = $('#url-box')
    const stop = (event) => {
      event.preventDefault()
      event.stopPropagation()
    }
    ;['dragenter', 'dragover'].forEach((name) => {
      window.addEventListener(name, (event) => {
        stop(event)
        urlBox.classList.add('dragover')
      })
    })
    window.addEventListener('dragleave', (event) => {
      if (event.clientX <= 0 || event.clientY <= 0) urlBox.classList.remove('dragover')
    })
    window.addEventListener('drop', (event) => {
      stop(event)
      urlBox.classList.remove('dragover')
      const uri = event.dataTransfer?.getData('text/uri-list') || ''
      const text = uri || event.dataTransfer?.getData('text') || ''
      const url = normalizeUrlText(text.split('\n')[0])
      if (url) {
        $('#url-input').value = url
        updateBadge()
        toast('已填入拖入的链接')
      }
    })
  }

  function bindWebviewEvents() {
    const webview = $('#parse-view')
    // 解析页被广告脚本强制跳转时兜底拦一下（主进程还会按 URL 拦广告资源）
    const isAdHost = (rawUrl) => {
      try {
        const host = new URL(rawUrl).hostname.toLowerCase()
        return /(^|\.)(trafficmanager\.net|lifestyle|coupons)$/.test(host)
      } catch {
        return false
      }
    }
    webview.addEventListener('did-finish-load', () => {
      if (state.webviewPending) state.webviewPending.finish(true)
      if ($('#view-webview').hidden === false) setView('webview')
      // 解析站往页面里塞的全屏广告层（789 的 o.js 会插 id=gt*/gtq*/gf* 的遮罩），加载后清一次
      setTimeout(() => {
        try {
          webview
            .executeJavaScript(
              `(() => {
                document.querySelectorAll('[id^="gtq"],[id^="gt"],[id^="gf"]').forEach((el) => el.remove());
                return true;
              })()`,
              true,
            )
            .catch(() => {})
        } catch {
          /* 忽略 */
        }
      }, 1200)
    })
    webview.addEventListener('did-fail-load', (event) => {
      if (!event.isMainFrame || event.errorCode === -3) return
      if (state.webviewPending) {
        state.webviewPending.finish(false, event.errorDescription || `加载失败 ${event.errorCode}`)
      }
    })
    webview.addEventListener('will-navigate', (event) => {
      if (isAdHost(event.url)) {
        event.preventDefault()
        toast('解析页被广告劫持，已拦截；画面不出来就点「换线路」', 'warn', 5600)
        return
      }
      if (!state.webviewPending) showLoading('正在打开解析页面…', '解析页发生跳转，请稍候。')
    })
    webview.addEventListener('will-redirect', (event) => {
      if (isAdHost(event.url)) event.preventDefault()
    })
    webview.addEventListener('did-stop-loading', () => {
      if (state.webviewPending) return
      if (state.lastResult?.kind === 'page') setView('webview')
    })
    webview.addEventListener('render-process-gone', () => {
      toast('解析页内核退出，正在重载…', 'warn')
      try {
        webview.reload()
      } catch {
        /* 忽略 */
      }
    })
  }

  async function init() {
    try {
      state.info = await window.desktop.info()
      // 启动即登录：闸门通过后才继续加载业务数据；冒烟测试 / 本地联调可以跳过
      if (!state.info.smoke && !state.info.skipLogin) {
        const gate = await window.AccountUI?.ensure?.()
        if (gate && gate.ok === false) return
      }
      state.config = await window.desktop.getConfig()
      state.playerPrefs = { ...state.playerPrefs, ...(state.config.player || {}) }
      renderSpeedMenu()
      updateSpeedLabel()
      $('#version-text').textContent = `v${state.info.version}`
      $('#set-version').textContent = `v${state.info.version}`
      state.currentLineId = state.config.defaultLineId
      $('#browser-auto').checked = localStorage.getItem('csp.browserAuto') !== '0'
      state.browserAutoParse = $('#browser-auto').checked
      state.seriesOrder = localStorage.getItem('csp.episodeOrder') === 'desc' ? 'desc' : 'asc'
      state.seriesCollapsed = localStorage.getItem('csp.episodeCollapsed') === '1'
      state.autoNext = localStorage.getItem('csp.autoNext') !== '0'
      $('#episode-auto-next').checked = state.autoNext
      state.historySort = ['recent', 'continue', 'grouped'].includes(localStorage.getItem('csp.historySort'))
        ? localStorage.getItem('csp.historySort')
        : 'recent'
      try {
        const collapsed = JSON.parse(localStorage.getItem('csp.historyCollapsed') || '[]')
        state.historyCollapsed = new Set(Array.isArray(collapsed) ? collapsed.slice(0, 50) : [])
      } catch {
        state.historyCollapsed = new Set()
      }
      state.lineHealth = state.config.lineHealth && typeof state.config.lineHealth === 'object' ? state.config.lineHealth : {}
      for (const [id, health] of Object.entries(state.lineHealth)) {
        if (health && typeof health === 'object') {
          state.lineStatus[id] = { ok: Boolean(health.ok), ms: Number(health.ms) || 0, note: health.note || '', at: health.at || 0 }
        }
      }
      state.hideDeadLines = localStorage.getItem('csp.hideDeadLines') === '1'
      if (state.config.autoLineTest !== false) {
        setTimeout(() => runLineHealthCheck({ silent: true }), 8000)
      }
      bindEvents()
      bindWebviewEvents()
      renderLineSelect()
      renderLineList()
      renderHistory()
      renderShortPlatforms()
      // 下载记录跟配置走：退出重进还能看到，未下完的显示「已中断」
      state.shortQueue = Array.isArray(state.config.shortDownloads)
        ? state.config.shortDownloads.map((record) => ({
            key: record.id,
            id: record.id,
            title: record.title,
            platform: record.platform,
            status: record.status,
            percent: Number(record.percent) || 0,
            savedPath: record.savedPath || '',
            error: record.error || '',
            existed: Boolean(record.existed),
            at: record.at || 0,
            url: '',
            dash: null,
            referer: '',
            cookie: '',
            subdir: '',
          }))
        : []
      renderShortQueue()
      state.shortHistory = Array.isArray(state.config.shortHistory) ? state.config.shortHistory : []
      renderShortHistory()
      window.MusicUI?.init()
      const savedMode = localStorage.getItem('csp.mode')
      switchMode(savedMode === 'short' || savedMode === 'music' ? savedMode : 'long', { force: true })
      updateShortBadge()
      refreshAuthStatus()
      setDownloadButton()
      updateNativeButton()
      renderCast()
      backfillHistoryTitles()
      backfillHistoryCovers()
      renderUpdateState(await window.desktop.getUpdateState())
      if (state.config.lastUrl) {
        $('#url-input').value = state.config.lastUrl
        updateBadge()
      }
      const feedList = $('#feed-list')
      const updateState = await window.desktop.getUpdateState()
      feedList.innerHTML = (updateState.feeds || []).map((feed) => `<li>${escapeHtml(feed)}</li>`).join('')
      if (state.mode === 'long') setStatus(`就绪 · 共 ${state.config.lines.filter((line) => line.enabled).length} 条可用线路`)
      maybeShowWhatsNew()
    } catch (error) {
      console.error(error)
      setStatus('初始化失败')
      showError('程序初始化失败', String(error?.message || error))
      window.__app = APP_API
    }
  }

  // 完整 API 在脚本加载时就挂上，避免自动化 / 外部链接在 init 的异步步骤
  // （读取配置、检查登录、检查更新）完成之前拿到一个残缺的 window.__app。
  const APP_API = {
    detectPlatform,
    platformInfo,
    detectVideoPlatform,
    openBrowser,
    hideBrowser,
    getState: () => state,
    startParse,
    toggleFullscreen,
    showSeries: (series) => {
      if (series) saveSeries(series)
      setSeries(series)
    },
    getSeries: () => state.series,
    seriesNav,
    switchEpisode,
    requestSeries,
    setDownloadButton,
    updateNativeButton,
    switchMode,
    resolveShortFromUrl,
    renderShortQueue,
    renderShortResult,
    removeShortDownloadRecord,
    openShortBatch: (tab) => openShortBatch(tab),
    closeShortBatch: () => closeShortBatch(),
    getShortBatch: () => state.shortBatch,
    openChangelog,
    maybeShowWhatsNew,
    showError,
    toast,
    diagnostics,
    // 供全局搜索 / 片库 / 追剧等独立模块调用
    playUrl: (url, extra = {}) => startParse({ lineId: $('#line-select').value, url, ...extra }),
    openPlatformSearch: (query) => {
      openSearchModal()
      if (query) {
        $('#search-input').value = query
        submitSearch()
      }
    },
    isNightParseWindow,
    getShortResult: () => state.shortResult,
    openCast: openCastModal,
    castTo,
    getCastState: () => state.cast,
    currentCastSource,
    showCastDevices: (devices) => {
      state.cast.devices = Array.isArray(devices) ? devices : []
      renderCast()
    },
  }
  window.__app = APP_API
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }
})()
