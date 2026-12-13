'use strict'

/**
 * 自动更新：启动后静默检查一次，之后每 4 小时再查；发现新版本自动后台下载，
 * 下载完成提示「立即重启安装」。
 *
 * 更新包放在 GitHub Releases，国内直连 github.com 经常超时，所以这里按顺序
 * 尝试多个加速镜像，任意一个可用即可。所有源指向同一份 latest.yml。
 */

const { app, dialog, net } = require('electron')
const { autoUpdater } = require('electron-updater')
const { CancellationToken } = require('builder-util-runtime')

const REPO = 'fjz-hosts/changshipin-jiexi'
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
const STARTUP_DELAY_MS = 6000

// 探测参数：单个源最多拉 1MB 试速度，采样窗口 6 秒；硬超时 25 秒兜底。
const PROBE_RANGE_BYTES = 1024 * 1024
const PROBE_WINDOW_MS = 6000
const PROBE_HARD_TIMEOUT_MS = 25000
// 拉 latest.yml 清单的超时（镜像抽风时会一直挂着不返回）。
const CHECK_TIMEOUT_MS = 20000
// 下载停滞判定：30 秒窗口内新增字节少于 1.2MB（≈40KB/s）就认为这个源废了，切下一个。
// v1.6.0 之前只有「检查阶段换源」，下载阶段一旦绑到慢源（如 gh.monlor 25KB/s）会无声等上小时。
const STALL_WINDOW_MS = 30000
const STALL_MIN_BYTES = 1200 * 1024

// 顺序只作为探测前兜底：实际下载会先测速再排序。gh.monlor 历史上多次 502 / 极慢，降到最后。
const UPDATE_FEEDS = [
  `https://gh-proxy.com/https://github.com/${REPO}/releases/latest/download/`,
  `https://github.com/${REPO}/releases/latest/download/`,
  `https://ghfile.geekertao.top/https://github.com/${REPO}/releases/latest/download/`,
  `https://hk.gh-proxy.com/https://github.com/${REPO}/releases/latest/download/`,
  `https://gh.monlor.com/https://github.com/${REPO}/releases/latest/download/`,
]

// 给 Promise 加超时，避免镜像抽风时请求无限挂着。
function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

// electron-updater 内部会缓存上一次 checkForUpdates 的 Promise；
// 某次 check 超时后必须清掉，否则下一次换源会复用那个卡住的请求。
function resetCheckPromise() {
  try {
    if (autoUpdater.checkForUpdatesPromise) autoUpdater.checkForUpdatesPromise = null
  } catch {
    /* 内部字段不可写时忽略 */
  }
}

class UpdateManager {
  constructor(deps) {
    this.deps = deps
    this.timer = null
    this.manual = false
    this.switching = false
    this.feedIndex = 0
    this.started = false
    this.busy = false
    this._watchdog = null
    this._progressSamples = []
    this._downloadToken = null
    this._stalled = false
    this._activeFeed = UPDATE_FEEDS[0]
    this.state = { status: 'idle', version: null, percent: 0, message: '等待检查更新', feed: UPDATE_FEEDS[0], at: null }
  }

  snapshot() {
    return { ...this.state, currentVersion: app.getVersion(), feeds: UPDATE_FEEDS.slice() }
  }

  setState(patch) {
    this.state = { ...this.state, ...patch, at: new Date().toISOString() }
    try {
      this.deps.onState(this.snapshot())
    } catch {
      /* 窗口可能已关闭 */
    }
  }

  init() {
    if (this.started) return
    this.started = true

    // 关掉自动下载：探测完各源速度后由本模块自己调 downloadUpdate，
    // 这样才能在中途停滞时取消当前源、换下一个源续上。
    autoUpdater.autoDownload = false
    // 不自动安装：下载完成后必须由用户点「立即重启安装」，
    // 安装时显示正常的 NSIS 向导，避免静默卸载后安装失败导致程序消失。
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowPrerelease = false
    autoUpdater.disableWebInstaller = true
    // 加速镜像对多段 Range 支持不好，单连接整包下载最稳
    autoUpdater.disableDifferentialDownload = true

    autoUpdater.logger = {
      info: (message) => this.deps.log(`[更新] ${message}`),
      warn: (message) => this.deps.log(`[更新警告] ${message}`),
      error: (message) => this.deps.log(`[更新错误] ${message}`),
      debug: () => {},
    }

    autoUpdater.on('checking-for-update', () => {
      this.setState({ status: 'checking', message: '正在检查更新…' })
    })

    autoUpdater.on('update-available', (info) => {
      const version = info?.version || ''
      this.setState({
        status: 'available',
        version,
        percent: 0,
        message: `发现新版本 v${version}，正在选择最快的下载源…`,
      })
      this.deps.log(`[更新] 发现新版本 v${version}，后台静默下载`)
      this._progress(0)
    })

    autoUpdater.on('update-not-available', () => {
      this.setState({ status: 'none', message: '已经是最新版本' })
      this._progress(-1)
      if (this.manual) {
        this.manual = false
        this._dialog({
          type: 'info',
          title: '检查更新',
          message: `已经是最新版本 v${app.getVersion()}`,
          buttons: ['好'],
          noLink: true,
        })
      }
    })

    autoUpdater.on('download-progress', (progress) => {
      const percent = Math.max(0, Math.min(100, Math.round(progress?.percent || 0)))
      const mb = ((progress?.transferred || 0) / 1048576).toFixed(1)
      const now = Date.now()
      this._progressSamples.push({ at: now, transferred: progress?.transferred || 0 })
      // 只保留停滞窗口内的采样，用于判断当前速度是否掉到不可接受的程度
      const cutoff = now - STALL_WINDOW_MS
      while (this._progressSamples.length > 2 && this._progressSamples[0].at < cutoff) this._progressSamples.shift()
      this.setState({
        status: 'downloading',
        percent,
        message: `正在下载新版本… ${percent}%（${mb} MB）`,
      })
      this._progress(Math.max(0.01, percent / 100))
    })

    autoUpdater.on('update-downloaded', (info) => {
      this._progress(-1)
      this._stopWatchdog()
      this._stalled = false
      this.setState({
        status: 'downloaded',
        version: info?.version || this.state.version,
        percent: 100,
        message: `新版本 v${info?.version || ''} 已下载，重启后生效`,
      })
      this._promptInstall(info)
    })

    autoUpdater.on('error', (error) => {
      const message = String(error?.message || error || '未知错误')
      this.deps.log(`[更新] 检查/下载失败：${message}`)
      this._progress(-1)
      // 换源重试过程中的失败由 _detectAndDownload 自己兜住，这里不打扰用户
      if (this.switching || this.busy) return
      this._stopWatchdog()
      this.setState({ status: 'error', message })
      if (this.manual) {
        this.manual = false
        this._dialog({
          type: 'error',
          title: '检查更新失败',
          message: '暂时连不上更新服务器',
          detail: `${message}\n\n不影响正常使用；之后可以在「设置 → 更新」里重试。`,
          buttons: ['好'],
          noLink: true,
        })
      }
    })

    setTimeout(() => this.check({ manual: false }), STARTUP_DELAY_MS)
    this.timer = setInterval(() => this.check({ manual: false }), CHECK_INTERVAL_MS)
  }

  async check({ manual = false } = {}) {
    if (!this.started) return this.snapshot()
    this.manual = manual
    if (!app.isPackaged) {
      this.manual = false
      if (manual) {
        this._dialog({
          type: 'info',
          title: '检查更新',
          message: '开发模式下不检查更新',
          detail: '打包安装后的程序会在启动时自动检查更新。',
          buttons: ['好'],
          noLink: true,
        })
      }
      return this.snapshot()
    }
    if (this.state.status === 'downloading') {
      this.manual = false
      if (manual) {
        this._dialog({
          type: 'info',
          title: '正在下载更新',
          message: `新版本 v${this.state.version || ''} 正在下载：${this.state.percent || 0}%`,
          detail: '下载完成后会提示重启安装，期间可以正常使用。',
          buttons: ['好'],
          noLink: true,
        })
      }
      return this.snapshot()
    }
    if (this.state.status === 'downloaded') {
      this.manual = false
      if (manual) this._promptInstall({ version: this.state.version })
      return this.snapshot()
    }
    if (this.busy) {
      this.manual = false
      if (manual) {
        this._dialog({
          type: 'info',
          title: '正在更新',
          message: '正在准备新版本',
          detail: '正在挑选下载源并下载，完成后会提示重启安装。',
          buttons: ['好'],
          noLink: true,
        })
      }
      return this.snapshot()
    }
    this.busy = true
    try {
      await this._detectAndDownload()
    } catch (error) {
      this.deps.log(`[更新] 更新失败：${error?.message || error}`)
      this._stopWatchdog()
      if (this.state.status !== 'downloaded') {
        this.setState({ status: 'error', message: String(error?.message || error) })
        if (this.manual) {
          this.manual = false
          this._dialog({
            type: 'error',
            title: '更新失败',
            message: '暂时无法完成更新',
            detail: `${error?.message || error}\n\n不影响正常使用；可以稍后在「设置 → 更新」里重试。`,
            buttons: ['好'],
            noLink: true,
          })
        }
      }
    } finally {
      this.busy = false
    }
    return this.snapshot()
  }

  /**
   * 更新主流程：
   * 1) 按顺序试各源拉 latest.yml，拿到目标版本和安装包文件名；
   * 2) 对每个源实际拉一小段安装包测速，按速度排序；
   * 3) 从最快的源开始下载，中途速度掉到不可接受就取消、换下一个源重试。
   */
  async _detectAndDownload() {
    const found = await this._resolveUpdateInfo()
    if (!found) return
    const { version, fileName } = found
    this.setState({ status: 'checking', version, message: '正在检测各下载源速度…' })
    const ranked = await this._probeFeeds(fileName)
    if (!ranked.length) throw new Error('所有更新源都不可用')
    this.deps.log(`[更新] 测速完成，优先使用：${ranked[0]}`)
    await this._downloadWithFallback(version, ranked)
  }

  async _resolveUpdateInfo() {
    let lastError = null
    for (let index = 0; index < UPDATE_FEEDS.length; index += 1) {
      const feed = UPDATE_FEEDS[index]
      this.feedIndex = index
      this.switching = true
      this.setState({ feed, status: 'checking', message: '正在检查更新…' })
      this.deps.log(`[更新] 使用更新源 ${index + 1}/${UPDATE_FEEDS.length}：${feed}`)
      try {
        autoUpdater.setFeedURL({ provider: 'generic', url: feed, useMultipleRangeRequest: false })
        const result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS, '获取更新清单超时')
        this.switching = false
        const info = result?.updateInfo
        if (!info) throw new Error('更新清单为空')
        if (info.version === app.getVersion()) {
          this.deps.log(`[更新] 已经是最新版本 v${info.version}`)
          return null
        }
        const fileName = info.files?.[0]?.url
        if (!fileName) throw new Error('更新清单里缺少安装包文件名')
        return { version: info.version, fileName }
      } catch (error) {
        lastError = error
        this.switching = false
        resetCheckPromise()
        this.deps.log(`[更新] 该源不可用，换下一个：${error?.message || error}`)
      }
    }
    throw lastError || new Error('所有更新源都不可用')
  }

  /** 并行给每个源传 1MB 探针，按实际收到的字节数（≈速度）排序 */
  async _probeFeeds(fileName) {
    const results = await Promise.all(UPDATE_FEEDS.map((feed) => this._probeFeed(feed, fileName)))
    for (const item of results) {
      const speed = item.costMs > 0 ? Math.round(item.bytes / (item.costMs / 1000) / 1024) : 0
      this.deps.log(
        item.ok
          ? `[更新] 源测速：${item.feed} → 可用，约 ${speed} KB/s`
          : `[更新] 源测速：${item.feed} → 不可用（${item.reason}）`,
      )
    }
    const usable = results.filter((item) => item.ok).sort((a, b) => b.bytes - a.bytes)
    const dead = results.filter((item) => !item.ok).map((item) => item.feed)
    return usable.map((item) => item.feed).concat(dead)
  }

  _probeFeed(feed, fileName) {
    const url = `${feed}${fileName}`
    return new Promise((resolve) => {
      const started = Date.now()
      let bytes = 0
      let settled = false
      let request = null
      let measureTimer = null
      let hardTimer = null
      const finish = (ok, reason) => {
        if (settled) return
        settled = true
        if (measureTimer) clearTimeout(measureTimer)
        if (hardTimer) clearTimeout(hardTimer)
        try {
          if (request) request.abort()
        } catch {
          /* 忽略 */
        }
        resolve({ feed, ok, bytes, costMs: Date.now() - started, reason })
      }
      hardTimer = setTimeout(() => finish(false, '探测超时'), PROBE_HARD_TIMEOUT_MS)
      try {
        request = net.request({ url, method: 'GET', redirect: 'follow' })
        request.setHeader('Range', `bytes=0-${PROBE_RANGE_BYTES - 1}`)
        request.setHeader('Cache-Control', 'no-cache')
        request.on('response', (response) => {
          const status = response.statusCode
          if (status >= 400) {
            finish(false, `HTTP ${status}`)
            return
          }
          response.on('data', (chunk) => {
            bytes += chunk.length
            if (bytes >= PROBE_RANGE_BYTES) finish(true)
          })
          response.on('end', () => finish(bytes > 0, bytes > 0 ? '' : '空响应'))
          response.on('error', (error) => finish(false, error?.message || '读取中断'))
        })
        request.on('error', (error) => finish(false, error?.message || '请求失败'))
        request.end()
        // 6 秒窗口到了就按已收到的字节数算速度，不必等满 1MB
        measureTimer = setTimeout(() => finish(bytes > 0, bytes > 0 ? '' : '没有数据'), PROBE_WINDOW_MS)
      } catch (error) {
        finish(false, error?.message || '无法发起请求')
      }
    })
  }

  async _downloadWithFallback(version, feeds) {
    let lastError = null
    for (let index = 0; index < feeds.length; index += 1) {
      const feed = feeds[index]
      this.deps.log(`[更新] 下载源 ${index + 1}/${feeds.length}：${feed}`)
      try {
        await this._downloadFromFeed(version, feed, index === feeds.length - 1)
        return
      } catch (error) {
        lastError = error
        this._stopWatchdog()
        this.deps.log(`[更新] 该源下载未完成（${error?.message || error}），换下一个`)
      }
    }
    throw lastError || new Error('所有更新源都无法完成下载')
  }

  async _downloadFromFeed(version, feed, isLastFeed) {
    this._activeFeed = feed
    this.feedIndex = UPDATE_FEEDS.indexOf(feed)
    this.setState({ feed })
    autoUpdater.setFeedURL({ provider: 'generic', url: feed, useMultipleRangeRequest: false })
    // 每个源都要重新拿一次清单，provider 才会指向这个源
    const result = await withTimeout(autoUpdater.checkForUpdates(), CHECK_TIMEOUT_MS, '获取更新清单超时')
    const info = result?.updateInfo
    if (!info) throw new Error('更新清单为空')
    if (info.version !== version) throw new Error(`清单版本不一致（${info.version}）`)

    const token = new CancellationToken()
    this._downloadToken = token
    this._stalled = false
    this._progressSamples = []
    this._downloadStartedAt = Date.now()
    this.setState({ status: 'downloading', version, percent: 0, message: '正在下载新版本… 0%' })
    this._startWatchdog(isLastFeed)
    try {
      await autoUpdater.downloadUpdate(token)
    } finally {
      this._stopWatchdog()
    }
    if (this._stalled) throw new Error('下载速度过低，换源')
    if (this.state.status !== 'downloaded') throw new Error('下载未完成')
  }

  _startWatchdog(isLastFeed) {
    this._stopWatchdog()
    this._watchdog = setInterval(() => {
      if (this.state.status !== 'downloading' || this._stalled) return
      const now = Date.now()
      const first = this._progressSamples[0]
      if (!first) {
        // 迟迟收不到任何数据（连接挂着不回包）
        if (now - (this._downloadStartedAt || now) > STALL_WINDOW_MS) {
          if (isLastFeed) {
            this.deps.log('[更新] 已是最后一个源，继续等待数据')
            return
          }
          this._markStalled('超过 30 秒没有收到任何数据')
        }
        return
      }
      if (now - first.at < STALL_WINDOW_MS) return
      const last = this._progressSamples[this._progressSamples.length - 1]
      if (last.transferred - first.transferred >= STALL_MIN_BYTES) return
      if (isLastFeed) {
        this.deps.log('[更新] 已是最后一个源，速度慢也继续下载')
        return
      }
      this._markStalled('30 秒内新增不足 1.2MB')
    }, 5000)
  }

  _markStalled(reason) {
    this._stalled = true
    this.deps.log(`[更新] 当前源太慢（${reason}），取消并切换下一个源`)
    try {
      this._downloadToken?.cancel()
    } catch {
      /* 忽略 */
    }
  }

  _stopWatchdog() {
    if (this._watchdog) {
      clearInterval(this._watchdog)
      this._watchdog = null
    }
  }

  install() {
    try {
      this.deps.beforeInstall?.()
    } catch {
      /* 清理失败也继续安装 */
    }
    this.deps.log(`[更新] 准备退出并安装 v${this.state.version || ''}`)
    // 原生对话框刚关闭时立刻 app.quit 偶尔会被吞掉（表现为点了「立即重启安装」没反应，
    // 重新打开后又要再点一次）。这里等 600ms 再拉起安装器，并给退出留一次兜底。
    setTimeout(() => {
      try {
        // isSilent=true：静默覆盖安装，不再弹出安装向导的下一步/目录选择；
        // NSIS 会沿用原安装目录，配置在 %APPDATA% 不受影响，安装脚本会重建快捷方式。
        // isForceRunAfter=true：装完自动拉起新版本。
        autoUpdater.quitAndInstall(true, true)
      } catch (error) {
        this.deps.log(`[更新] quitAndInstall 失败：${error?.message || error}`)
        return
      }
      // 兜底：安装器已经拉起但进程 8 秒还没退（首次安装被杀软/对话框卡住时会出现），
      // 强制退出，让等着的安装器继续，避免「点了立即重启没反应」。
      setTimeout(() => {
        try {
          this.deps.log('[更新] 退出超时，强制关闭进程以便安装器继续')
          app.exit(0)
        } catch {
          /* 忽略 */
        }
      }, 8000)
    }, 600)
  }

  dispose() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  _progress(value) {
    try {
      const window = this.deps.getWindow()
      if (window && !window.isDestroyed()) window.setProgressBar(value)
    } catch {
      /* 忽略 */
    }
  }

  _promptInstall(info) {
    const version = info?.version || this.state.version || ''
    const options = {
      type: 'info',
      title: '发现新版本',
      message: `音视频解析 v${version} 已下载完成`,
      detail: '点击「立即重启安装」后会在后台静默覆盖安装，不会弹出安装向导；配置、登录状态和桌面快捷方式都会保留，装完自动打开新版本。',
      buttons: ['立即重启安装', '稍后'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    }
    const window = this.deps.getWindow()
    const usable = window && !window.isDestroyed() ? window : null
    const show = usable ? dialog.showMessageBox(usable, options) : dialog.showMessageBox(options)
    show
      .then((result) => {
        if (result.response === 0) this.install()
      })
      .catch(() => {})
  }

  _dialog(options) {
    const window = this.deps.getWindow()
    const usable = window && !window.isDestroyed() ? window : null
    try {
      return usable ? dialog.showMessageBox(usable, options) : dialog.showMessageBox(options)
    } catch {
      return Promise.resolve()
    }
  }
}

module.exports = { UpdateManager, UPDATE_FEEDS }
