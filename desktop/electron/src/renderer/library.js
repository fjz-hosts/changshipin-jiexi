/* 本地片库：扫描已下载的文件夹，直接播放本地文件（含同名字幕、续播进度） */
;(() => {
  const state = { items: [], roots: [], current: null, filter: '', saveTimer: 0 }

  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text != null) node.textContent = text
    return node
  }

  function fmtSize(bytes) {
    const size = Number(bytes) || 0
    if (size > 1024 ** 3) return `${(size / 1024 ** 3).toFixed(2)} GB`
    if (size > 1024 ** 2) return `${(size / 1024 ** 2).toFixed(0)} MB`
    return `${Math.max(1, Math.round(size / 1024))} KB`
  }

  function fmtDuration(seconds) {
    const total = Math.round(Number(seconds) || 0)
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const s = total % 60
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
  }

  function srtToVtt(text) {
    return `WEBVTT\n\n${String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r+/g, '')
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
      .trim()}`
  }

  function ensureDom() {
    if (document.getElementById('library-overlay')) return
    const overlay = el('div', 'csp-overlay')
    overlay.id = 'library-overlay'
    overlay.hidden = true
    overlay.innerHTML = `
      <div class="csp-modal" role="dialog" aria-modal="true" aria-label="本地片库">
        <header class="csp-modal-head">
          <h2>本地片库</h2>
          <span id="lib-count" class="lib-item-meta"></span>
          <span class="spacer"></span>
          <button class="ghost-sm" id="lib-add-root" type="button">添加文件夹</button>
          <button class="ghost-sm" id="lib-refresh" type="button">刷新</button>
          <button class="icon-btn csp-close" id="lib-close" type="button" title="关闭">✕</button>
        </header>
        <div class="csp-modal-body">
          <aside class="lib-side" id="lib-side"></aside>
          <div class="lib-player">
            <video id="lib-video" controls playsinline preload="metadata"></video>
            <div class="lib-subtitle" id="lib-subtitle"></div>
          </div>
        </div>
        <footer class="lib-actions">
          <span class="lib-item-meta" id="lib-current-name">未选择文件</span>
          <span class="spacer"></span>
          <button class="ghost-sm" id="lib-reveal" type="button" disabled>在文件夹中显示</button>
          <button class="ghost-sm" id="lib-delete" type="button" disabled>删除文件</button>
        </footer>
      </div>`
    document.body.appendChild(overlay)

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close()
    })
    overlay.querySelector('#lib-close').addEventListener('click', close)
    overlay.querySelector('#lib-add-root').addEventListener('click', async () => {
      const result = await window.desktop.libraryAddRoot()
      if (result?.ok) {
        state.roots = Array.isArray(result.roots) ? result.roots : state.roots
        await refresh()
      }
    })
    overlay.querySelector('#lib-refresh').addEventListener('click', refresh)
    overlay.querySelector('#lib-reveal').addEventListener('click', () => {
      if (state.current) window.desktop.libraryReveal(state.current.path)
    })
    overlay.querySelector('#lib-delete').addEventListener('click', removeCurrent)
    overlay.querySelector('#lib-side').addEventListener('click', onSideClick)

    const video = overlay.querySelector('#lib-video')
    video.addEventListener('loadedmetadata', onLoaded)
    video.addEventListener('timeupdate', onTimeUpdate)
    video.addEventListener('ended', () => saveProgress(true))
  }

  async function refresh() {
    let result = null
    try {
      result = await window.desktop.libraryList()
    } catch (error) {
      window.__app?.toast?.(`读取片库失败：${String(error?.message || error)}`, 'warn')
      return
    }
    state.items = Array.isArray(result?.items) ? result.items : []
    state.roots = Array.isArray(result?.roots) ? result.roots : state.roots
    renderSide()
    const count = document.getElementById('lib-count')
    if (count) {
      count.textContent = state.items.length ? `${state.items.length} 个视频${result?.errors?.length ? ' · 部分目录不可读' : ''}` : ''
    }
  }

  function renderSide() {
    const side = document.getElementById('lib-side')
    if (!side) return
    side.innerHTML = ''
    const keyword = state.filter.trim().toLowerCase()
    const items = keyword ? state.items.filter((item) => item.name.toLowerCase().includes(keyword)) : state.items
    if (!state.roots.length) {
      side.appendChild(
        el('div', 'csp-empty', '还没有片库目录。\n点右上角「添加文件夹」，把下载目录加进来。'),
      )
      return
    }
    if (!items.length) {
      side.appendChild(el('div', 'csp-empty', keyword ? '没有匹配的文件' : '片库里还没有视频文件'))
      return
    }
    for (const item of items) {
      const row = el('button', `lib-item${state.current?.path === item.path ? ' active' : ''}`)
      row.type = 'button'
      row.dataset.path = item.path
      row.title = item.path
      const main = el('div', 'lib-item-main')
      main.appendChild(el('div', 'lib-item-name', item.name))
      const bits = [fmtSize(item.size), stopProgressText(item)]
      if (item.subtitle) bits.push('字幕')
      main.appendChild(el('div', 'lib-item-meta', bits.filter(Boolean).join(' · ')))
      row.appendChild(main)
      side.appendChild(row)
    }
  }

  function stopProgressText(item) {
    const progress = item.progress
    if (!progress || !progress.t) return ''
    return `看到 ${fmtDuration(progress.t)}`
  }

  function onSideClick(event) {
    const row = event.target.closest('.lib-item')
    if (!row) return
    openFile(row.dataset.path)
  }

  async function openFile(filePath) {
    ensureDom()
    document.getElementById('library-overlay').hidden = false
    let item = state.items.find((entry) => entry.path === filePath)
    if (!item) {
      await refresh()
      item = state.items.find((entry) => entry.path === filePath)
    }
    if (!item) return
    state.current = item
    const overlay = document.getElementById('library-overlay')
    overlay.hidden = false
    overlay.querySelectorAll('.lib-item').forEach((row) => row.classList.toggle('active', row.dataset.path === item.path))
    const nameEl = document.getElementById('lib-current-name')
    if (nameEl) nameEl.textContent = item.name
    document.getElementById('lib-reveal').disabled = false
    document.getElementById('lib-delete').disabled = false
    const video = document.getElementById('lib-video')
    video.src = item.url
    try {
      await video.play()
    } catch {
      /* 自动播放被拦截时，用户手动点播放 */
    }
    loadSubtitle(item)
    saveProgress(true)
  }

  async function loadSubtitle(item) {
    const badge = document.getElementById('lib-subtitle')
    if (badge) badge.textContent = ''
    if (!item.subtitle) return
    try {
      const result = await window.desktop.librarySubtitle(item.path)
      if (!result?.ok || !result.found || !result.text) return
      const video = document.getElementById('lib-video')
      video.querySelectorAll('track').forEach((track) => track.remove())
      const body = result.kind === 'vtt' ? result.text : srtToVtt(result.text)
      const blob = new Blob([body], { type: 'text/vtt;charset=utf-8' })
      const track = document.createElement('track')
      track.kind = 'subtitles'
      track.label = '中文字幕'
      track.srclang = 'zh'
      track.default = true
      track.src = URL.createObjectURL(blob)
      video.appendChild(track)
      track.addEventListener('load', () => {
        try {
          video.textTracks[0].mode = 'showing'
        } catch {
          /* 忽略 */
        }
      })
      if (badge) badge.textContent = '已加载字幕'
      setTimeout(() => {
        if (badge) badge.textContent = ''
      }, 3000)
    } catch (error) {
      if (badge) badge.textContent = `字幕加载失败：${String(error?.message || error).slice(0, 40)}`
    }
  }

  async function onLoaded() {
    const video = document.getElementById('lib-video')
    const item = state.current
    if (!video || !item) return
    let progress = null
    try {
      progress = await window.desktop.libraryProgressGet(item.path)
    } catch {
      progress = null
    }
    const at = Number(progress?.t) || 0
    if (at > 5 && (!video.duration || at < video.duration - 15)) {
      video.currentTime = at
      window.__app?.toast?.(`已从 ${fmtDuration(at)} 继续播放`, 'ok', 2200)
    }
  }

  function onTimeUpdate() {
    const video = document.getElementById('lib-video')
    if (!video || !state.current || !video.duration) return
    if (Date.now() - state.lastSave < 5000) return
    state.lastSave = Date.now()
    saveProgress(false)
  }

  function saveProgress(final = false) {
    const video = document.getElementById('lib-video')
    const item = state.current
    if (!video || !item || !video.duration) return
    clearTimeout(state.saveTimer)
    const payload = { file: item.path, t: video.currentTime, duration: video.duration }
    const send = () => window.desktop.libraryProgressSave(payload).catch(() => {})
    if (final) send()
    else state.saveTimer = setTimeout(send, 1200)
  }

  async function removeCurrent() {
    const item = state.current
    if (!item) return
    const ok = window.confirm(`确定删除 ${item.name}？\n如果同目录下有同名字幕，会一起删除，且不进回收站。`)
    if (!ok) return
    try {
      const result = await window.desktop.libraryDelete(item.path)
      if (!result?.ok) throw new Error(result?.error || '删除失败')
      window.__app?.toast?.('已删除', 'ok')
      closePlayer()
      await refresh()
    } catch (error) {
      window.__app?.toast?.(`删除失败：${String(error?.message || error)}（可关闭占用该文件的程序后重试，或用「在文件夹显示」手动删除）`, 'warn', 8000)
    }
  }

  function closePlayer() {
    const video = document.getElementById('lib-video')
    if (video) {
      saveProgress(true)
      video.pause()
      video.removeAttribute('src')
      video.querySelectorAll('track').forEach((track) => track.remove())
      video.load()
    }
    state.current = null
    const nameEl = document.getElementById('lib-current-name')
    if (nameEl) nameEl.textContent = '未选择文件'
    const reveal = document.getElementById('lib-reveal')
    const del = document.getElementById('lib-delete')
    if (reveal) reveal.disabled = true
    if (del) del.disabled = true
    document.querySelectorAll('#lib-side .lib-item.active').forEach((row) => row.classList.remove('active'))
  }

  async function open() {
    ensureDom()
    const overlay = document.getElementById('library-overlay')
    overlay.hidden = false
    await refresh()
  }

  function close() {
    const overlay = document.getElementById('library-overlay')
    if (overlay) overlay.hidden = true
    const video = document.getElementById('lib-video')
    if (video) {
      saveProgress(true)
      video.pause()
    }
  }

  window.LibraryUI = { open, close, refresh, openFile }

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('btn-library')
    if (button) button.addEventListener('click', open)
    document.addEventListener('keydown', (event) => {
      const overlay = document.getElementById('library-overlay')
      if (!overlay || overlay.hidden) return
      if (event.key === 'Escape') {
        event.stopPropagation()
        close()
      }
    })
  })
})()
