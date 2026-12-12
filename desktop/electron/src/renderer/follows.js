/* 追剧订阅：收藏正在追的剧，定时检查更新并提醒 */
;(() => {
  const state = { follows: [], busy: false }

  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }

  function fmtTime(at) {
    if (!at) return '还没检查过'
    const diff = Date.now() - at
    const minutes = Math.round(diff / 60000)
    if (minutes < 1) return '刚刚检查'
    if (minutes < 60) return `${minutes} 分钟前检查`
    const hours = Math.round(minutes / 60)
    if (hours < 24) return `${hours} 小时前检查`
    return `${Math.round(hours / 24)} 天前检查`
  }

  function ensureDom() {
    if (document.getElementById('follow-overlay')) return
    const overlay = el('div', 'csp-overlay')
    overlay.id = 'follow-overlay'
    overlay.hidden = true
    overlay.innerHTML = `
      <div class="csp-modal" role="dialog" aria-modal="true" aria-label="追剧订阅">
        <header class="csp-modal-head">
          <h2>追剧订阅</h2>
          <span class="lib-item-meta" id="follow-count"></span>
          <span class="spacer"></span>
          <button class="ghost-sm" id="follow-check-all" type="button">检查全部更新</button>
          <button class="icon-btn csp-close" id="follow-close" type="button" title="关闭">✕</button>
        </header>
        <div class="follow-list" id="follow-list"></div>
        <footer class="lib-actions">
          <span class="lib-item-meta">在播放页点「追剧」即可加入；每 6 小时自动检查一次，有新集时发系统通知。</span>
        </footer>
      </div>`
    document.body.appendChild(overlay)
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close()
    })
    overlay.querySelector('#follow-close').addEventListener('click', close)
    overlay.querySelector('#follow-check-all').addEventListener('click', () => checkAll({ force: true }))
    overlay.querySelector('#follow-list').addEventListener('click', onListClick)
  }

  async function load() {
    try {
      state.follows = (await window.desktop.followsList()) || []
    } catch {
      state.follows = []
    }
    render()
    renderBadge()
    return state.follows
  }

  function renderBadge() {
    const button = document.getElementById('btn-follows')
    if (!button) return
    const fresh = state.follows.reduce((sum, item) => sum + (Number(item.newCount) || 0), 0)
    button.textContent = fresh ? `追剧 ${fresh}` : '追剧'
    button.classList.toggle('has-new', fresh > 0)
  }

  function render() {
    const list = document.getElementById('follow-list')
    const count = document.getElementById('follow-count')
    if (!list) return
    if (count) count.textContent = state.follows.length ? `${state.follows.length} 部` : ''
    list.innerHTML = ''
    if (!state.follows.length) {
      list.appendChild(el('div', 'csp-empty', '还没有追的剧。\n解析任意剧集后，在播放器右上角点「追剧」。'))
      return
    }
    for (const item of state.follows) {
      const card = el('div', 'follow-card')
      if (item.cover) {
        const img = document.createElement('img')
        img.className = 'follow-cover'
        img.loading = 'lazy'
        img.alt = ''
        img.src = item.cover
        img.addEventListener('error', () => img.remove())
        card.appendChild(img)
      }
      const info = el('div', 'follow-info')
      info.appendChild(el('div', 'follow-title', item.title))
      const meta = [item.lastEpisode ? `最新 ${item.lastEpisode}` : '', fmtTime(item.lastCheckAt)].filter(Boolean).join(' · ')
      info.appendChild(el('div', 'follow-meta', meta))
      if (item.newCount > 0) info.appendChild(el('span', 'follow-badge', `新增 ${item.newCount} 集`))
      const actions = el('div', 'follow-actions')
      const play = el('button', 'ghost-sm', '打开')
      play.type = 'button'
      play.dataset.act = 'play'
      play.dataset.id = item.id
      const check = el('button', 'ghost-sm', '检查')
      check.type = 'button'
      check.dataset.act = 'check'
      check.dataset.id = item.id
      const remove = el('button', 'ghost-sm', '取消')
      remove.type = 'button'
      remove.dataset.act = 'remove'
      remove.dataset.id = item.id
      actions.append(play, check, remove)
      info.appendChild(actions)
      card.appendChild(info)
      list.appendChild(card)
    }
  }

  async function onListClick(event) {
    const button = event.target.closest('button[data-act]')
    if (!button) return
    const item = state.follows.find((entry) => entry.id === button.dataset.id)
    if (!item) return
    if (button.dataset.act === 'play') {
      close()
      window.__app?.playUrl?.(item.url)
    } else if (button.dataset.act === 'check') {
      await checkOne(item, { force: true })
      await load()
    } else if (button.dataset.act === 'remove') {
      await window.desktop.followsRemove(item.id)
      window.__app?.toast?.('已取消追剧', 'ok')
      await load()
    }
  }

  async function checkOne(item, { force = false, notify = true } = {}) {
    const staleAt = item.lastCheckAt || 0
    if (!force && Date.now() - staleAt < 6 * 3600 * 1000) return null
    const series = await window.__app?.requestSeries?.(item.url, { title: item.title, silent: true, force: true })
    if (!series || !Array.isArray(series.episodes) || !series.episodes.length) {
      await window.desktop.followsUpdate({ id: item.id, patch: { lastCheckAt: Date.now() } })
      return null
    }
    const total = series.total || series.episodes.length
    const last = series.episodes[series.episodes.length - 1]
    const label = last?.label || `第${total}集`
    const oldCount = Number(item.lastCount) || 0
    const isNew = total > oldCount
    await window.desktop.followsUpdate({
      id: item.id,
      patch: {
        lastCount: total,
        lastEpisode: label,
        lastCheckAt: Date.now(),
        newCount: isNew && oldCount > 0 ? total - oldCount : isNew && !oldCount ? 0 : 0,
      },
    })
    if (isNew && oldCount > 0 && notify) {
      window.desktop
        .notify({ title: `${item.title} 更新了`, body: `已更新到 ${label}，共 ${total} 集`, url: item.url })
        .catch(() => {})
    }
    return { total, label, isNew }
  }

  async function checkAll({ force = false } = {}) {
    if (state.busy) return
    if (!state.follows.length) await load()
    if (!state.follows.length) return
    state.busy = true
    const button = document.getElementById('follow-check-all')
    if (button) {
      button.disabled = true
      button.textContent = '检查中…'
    }
    try {
      for (const item of state.follows) {
        if (!force && Date.now() - (item.lastCheckAt || 0) < 6 * 3600 * 1000) continue
        await checkOne(item, { force })
      }
    } finally {
      state.busy = false
      if (button) {
        button.disabled = false
        button.textContent = '检查全部更新'
      }
      await load()
    }
  }

  async function toggleCurrent() {
    const app = window.__app?.getState?.()
    if (!app?.currentVideoUrl) {
      window.__app?.toast?.('先播放一集再追剧', 'warn')
      return null
    }
    const series = app.series
    const url = app.currentVideoUrl
    await load()
    const existing = state.follows.find(
      (item) => item.url === url || (item.seriesKey && series?.seriesKey && item.seriesKey === series.seriesKey),
    )
    if (existing) {
      await window.desktop.followsRemove(existing.id)
      window.__app?.toast?.('已取消追剧', 'ok')
      await load()
      return null
    }
    const total = Array.isArray(series?.episodes) ? series.episodes.length : 0
    const last = total ? series.episodes[total - 1] : null
    const result = await window.desktop.followsAdd({
      url,
      title: series?.title || app.currentTitle || '未命名剧集',
      platform: series?.platform || '',
      cover: series?.cover || '',
      seriesKey: series?.seriesKey || '',
      lastCount: total,
      lastEpisode: last?.label || '',
    })
    if (result?.ok) {
      window.__app?.toast?.(result.duplicate ? '已经在追剧列表里了' : '已加入追剧，更新后会提醒', 'ok')
      await load()
    } else {
      window.__app?.toast?.(`加入追剧失败：${result?.error || '未知原因'}`, 'warn')
    }
    return result
  }

  async function open() {
    ensureDom()
    const overlay = document.getElementById('follow-overlay')
    overlay.hidden = false
    await load()
    // 打开面板时顺手检查过期条目，但不强制刷新，避免每次都打接口
    checkAll({ force: false }).catch(() => {})
  }

  function close() {
    const overlay = document.getElementById('follow-overlay')
    if (overlay) overlay.hidden = true
  }

  window.FollowsUI = { open, close, load, toggleCurrent, checkAll, state }

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('btn-follows')
    if (button) button.addEventListener('click', open)
    load()
      .then(() => checkAll({ force: false }))
      .catch(() => {})
    setInterval(() => {
      load()
        .then(() => checkAll({ force: false }))
        .catch(() => {})
    }, 30 * 60 * 1000)
  })
})()
