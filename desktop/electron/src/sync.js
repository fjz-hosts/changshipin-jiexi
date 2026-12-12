'use strict'

/**
 * 跨设备同步
 *
 * 服务端只存一份 JSON：观看进度、长/短视频历史、音乐收藏与播放记录、追剧订阅、
 * 线路记忆。客户端登录后拉一次、合并再推回去；之后有改动延迟 20 秒推一次。
 * 冲突按条目时间取新的，收藏取并集，不做整份覆盖，避免换设备后丢记录。
 */

const SYNC_INTERVAL_MS = 5 * 60 * 1000
const PUSH_DEBOUNCE_MS = 20 * 1000
const MAX_PAYLOAD = 400 * 1024

class SyncManager {
  constructor({ account, store, log }) {
    this.account = account
    this.store = store
    this.log = typeof log === 'function' ? log : () => {}
    this.running = false
    this.timer = null
    this.interval = null
    this.lastAt = 0
    this.lastError = ''
  }

  get enabled() {
    return Boolean(this.account?.token)
  }

  _payload() {
    const data = this.store.exportData()
    return {
      v: 1,
      at: Date.now(),
      history: data.history.slice(0, 40),
      shortHistory: data.shortHistory.slice(0, 60),
      musicHistory: data.musicHistory.slice(0, 60),
      musicFavorites: data.musicFavorites.slice(0, 60),
      follows: data.follows.slice(0, 100),
      lineMemory: data.lineMemory,
      player: data.player,
    }
  }

  async syncNow({ silent = true } = {}) {
    if (!this.enabled) return { ok: false, reason: 'offline' }
    if (this.running) return { ok: false, reason: 'busy' }
    this.running = true
    try {
      const remote = await this.account.request('/api/sync', { timeout: 12000 })
      if (remote?.data) this.store.mergeRemote(remote.data)
      const payload = this._payload()
      const size = Buffer.byteLength(JSON.stringify(payload), 'utf8')
      if (size > MAX_PAYLOAD) {
        // 超限时只保留最近的部分，宁可少同步也不能让接口 413
        payload.history = payload.history.slice(0, 20)
        payload.shortHistory = payload.shortHistory.slice(0, 30)
        payload.musicHistory = payload.musicHistory.slice(0, 30)
      }
      await this.account.request('/api/sync', { method: 'PUT', body: { data: payload }, timeout: 15000 })
      this.store.markSynced()
      this.lastAt = Date.now()
      this.lastError = ''
      this.log(`[同步] 完成：历史 ${payload.history.length} 条，订阅 ${payload.follows.length} 部`)
      return { ok: true, at: this.lastAt }
    } catch (error) {
      this.lastError = String(error?.message || error).slice(0, 160)
      if (!silent) this.log(`[同步] 失败：${this.lastError}`)
      return { ok: false, offline: Boolean(error?.network), error: this.lastError }
    } finally {
      this.running = false
    }
  }

  scheduleSoon() {
    if (!this.enabled) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => {
      this.timer = null
      this.syncNow().catch(() => {})
    }, PUSH_DEBOUNCE_MS)
    this.timer.unref?.()
  }

  start() {
    if (this.interval) return
    this.syncNow().catch(() => {})
    this.interval = setInterval(() => this.syncNow().catch(() => {}), SYNC_INTERVAL_MS)
    this.interval.unref?.()
  }

  state() {
    return {
      enabled: this.enabled,
      running: this.running,
      at: this.lastAt,
      pending: Boolean(this.timer),
      lastError: this.lastError,
      syncAt: this.store.get('syncAt') || 0,
    }
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer)
    if (this.interval) clearInterval(this.interval)
    this.timer = null
    this.interval = null
  }
}

module.exports = { SyncManager }
