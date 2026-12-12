/* 全局搜索 Ctrl+K：一处搜历史、追剧、本地片库，回车直接播放 */
;(() => {
  const state = { query: '', results: [], active: 0, library: null, follows: [] }

  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }

  function ensureDom() {
    if (document.getElementById('csp-search')) return
    const overlay = el('div', 'csp-overlay')
    overlay.id = 'csp-search'
    overlay.hidden = true
    overlay.innerHTML = `
      <div class="csp-modal" role="dialog" aria-modal="true" aria-label="全局搜索">
        <div class="search-box">
          <div class="search-input-row">
            <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true">
              <circle cx="10.5" cy="10.5" r="6.2" fill="none" stroke="currentColor" stroke-width="2" />
              <path d="M15.4 15.4 20 20" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <input class="search-input" id="csp-search-input" type="text" placeholder="搜历史、追剧、本地片库，或粘贴链接直接播放" spellcheck="false" autocomplete="off" />
            <span class="search-kbd">Esc</span>
          </div>
        </div>
        <div class="search-results" id="csp-search-results"></div>
        <footer class="lib-actions">
          <span class="lib-item-meta">↑ ↓ 选择 · Enter 打开 · Ctrl+K 随时唤起</span>
        </footer>
      </div>`
    document.body.appendChild(overlay)
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close()
    })
    const input = overlay.querySelector('#csp-search-input')
    input.addEventListener('input', () => {
      state.query = input.value
      render()
    })
    input.addEventListener('keydown', onKeydown)
    overlay.querySelector('#csp-search-results').addEventListener('click', (event) => {
      const row = event.target.closest('.search-row')
      if (row) run(Number(row.dataset.idx))
      const more = event.target.closest('[data-more]')
      if (more) openPlatform(more.dataset.more)
    })
  }

  async function loadSources() {
    const app = window.__app?.getState?.()
    const history = Array.isArray(app?.config?.history) ? app.config.history : []
    let follows = []
    try {
      follows = (await window.desktop.followsList()) || []
    } catch {
      follows = []
    }
    let library = null
    if (!state.library) {
      try {
        library = await window.desktop.libraryList()
        state.library = Array.isArray(library?.items) ? library.items : []
      } catch {
        state.library = []
      }
    }
    state.follows = follows
    return { history, follows, library: state.library }
  }

  function build(history, follows, library) {
    const query = state.query.trim().toLowerCase()
    const rows = []
    const hit = (text) => !query || String(text || '').toLowerCase().includes(query)
    for (const item of history) {
      if (rows.length >= 6) break
      if (!hit(item.title) && !hit(item.episode)) continue
      rows.push({ group: '观看历史', title: item.title || item.url, sub: item.episode || '', action: 'url', value: item.url })
    }
    for (const item of follows) {
      if (!hit(item.title)) continue
      rows.push({
        group: '追剧订阅',
        title: item.title,
        sub: [item.lastEpisode, item.newCount ? `新增 ${item.newCount} 集` : ''].filter(Boolean).join(' · '),
        action: 'url',
        value: item.url,
      })
    }
    for (const item of library) {
      if (!hit(item.name)) continue
      if (rows.filter((row) => row.group === '本地片库').length >= 8) break
      rows.push({ group: '本地片库', title: item.name, sub: item.path, action: 'file', value: item.path })
    }
    return rows
  }

  function render() {
    const box = document.getElementById('csp-search-results')
    if (!box) return
    const query = state.query.trim()
    const history = Array.isArray(window.__app?.getState?.()?.config?.history) ? window.__app.getState().config.history : []
    state.results = build(history, state.follows, state.library || [])
    state.active = Math.min(state.active, Math.max(0, state.results.length - 1))
    box.innerHTML = ''

    let group = ''
    state.results.forEach((row, index) => {
      if (row.group !== group) {
        group = row.group
        box.appendChild(el('div', 'search-group', group))
      }
      const node = el('button', `search-row${index === state.active ? ' active' : ''}`)
      node.type = 'button'
      node.dataset.idx = String(index)
      const main = el('div', 'search-row-main')
      main.appendChild(el('div', 'search-row-title', row.title))
      if (row.sub) main.appendChild(el('div', 'search-row-sub', row.sub))
      node.appendChild(main)
      node.appendChild(el('span', 'search-kbd', row.action === 'file' ? '本地' : '播放'))
      box.appendChild(node)
    })

    if (query) {
      box.appendChild(el('div', 'search-group', '全网搜索'))
      const more = el('button', 'search-row')
      more.type = 'button'
      more.dataset.more = query
      const main = el('div', 'search-row-main')
      main.appendChild(el('div', 'search-row-title', `在视频平台搜索「${query}」`))
      main.appendChild(el('div', 'search-row-sub', '爱奇艺 / 腾讯视频 / 优酷 / 芒果TV 聚合搜索'))
      more.appendChild(main)
      more.appendChild(el('span', 'search-kbd', 'Enter'))
      box.appendChild(more)
      if (/^https?:\/\//i.test(query)) {
        const direct = el('button', 'search-row')
        direct.type = 'button'
        direct.dataset.direct = query
        const main2 = el('div', 'search-row-main')
        main2.appendChild(el('div', 'search-row-title', '直接解析这个链接'))
        main2.appendChild(el('div', 'search-row-sub', query))
        direct.appendChild(main2)
        direct.appendChild(el('span', 'search-kbd', '解析'))
        direct.addEventListener('click', () => {
          close()
          window.__app?.playUrl?.(query)
        })
        box.appendChild(direct)
      }
    }

    if (!state.results.length && !query) {
      box.appendChild(el('div', 'csp-empty', '输入关键词开始搜索；也可以直接粘贴视频链接。'))
    } else if (!state.results.length && query) {
      box.appendChild(el('div', 'search-group', '本地没有匹配项，试试下面的全网搜索'))
    }
  }

  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      state.active = Math.min(state.results.length - 1, state.active + 1)
      render()
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      state.active = Math.max(0, state.active - 1)
      render()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const query = state.query.trim()
      if (state.results.length) run(state.active)
      else if (query) openPlatform(query)
    }
  }

  function run(index) {
    const row = state.results[index]
    if (!row) return
    close()
    if (row.action === 'file') window.LibraryUI?.openFile?.(row.value)
    else window.__app?.playUrl?.(row.value)
  }

  function openPlatform(query) {
    close()
    window.__app?.openPlatformSearch?.(query)
  }

  async function open() {
    ensureDom()
    const overlay = document.getElementById('csp-search')
    overlay.hidden = false
    state.active = 0
    render()
    const input = document.getElementById('csp-search-input')
    input.value = state.query
    setTimeout(() => input.focus(), 30)
    await loadSources()
    render()
  }

  function close() {
    const overlay = document.getElementById('csp-search')
    if (overlay) overlay.hidden = true
    state.query = ''
    state.active = 0
  }

  window.GlobalSearch = { open, close }

  document.addEventListener('DOMContentLoaded', () => {
    document.addEventListener('keydown', (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
      event.preventDefault()
      const overlay = document.getElementById('csp-search')
      if (overlay && !overlay.hidden) close()
      else open()
    })
    // 片库 / 追剧打开过之后数据可能变，允许外部刷新缓存
    window.GlobalSearch.refresh = () => {
      state.library = null
      loadSources().catch(() => {})
    }
  })
})()
