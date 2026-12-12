'use strict'

// 把 build_changelog_pdf.py 生成的 HTML 打印成 A4 PDF（带页眉页脚）。
// 用法：electron.exe tools/changelog/print.js <print.html> <out.pdf>

const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const args = process.argv.slice(1)
const htmlArg = args.find((item) => item.toLowerCase().endsWith('.html'))
const outArg = args.find((item) => item.toLowerCase().endsWith('.pdf'))
const htmlPath = path.resolve(htmlArg || path.join(__dirname, '..', '..', '.tmp', 'changelog', 'changelog.html'))
const outPath = path.resolve(outArg || path.join(__dirname, '..', '..', 'docs', '音视频解析-全版本更新日志.pdf'))

app.disableHardwareAcceleration()
app.commandLine.appendSwitch('disable-gpu')
app.commandLine.appendSwitch('no-sandbox')

const HEADER = `<div style="width:100%;padding:0 15mm;font-size:9.5px;color:#94a3a8;font-family:'Microsoft YaHei',sans-serif;display:flex;justify-content:space-between;letter-spacing:.4px;">
  <span>音视频解析 · 全版本更新日志</span><span>v1.0.0 – v1.5.3</span>
</div>`
const FOOTER = `<div style="width:100%;padding:0 15mm;font-size:9.5px;color:#94a3a8;font-family:'Microsoft YaHei',sans-serif;letter-spacing:.4px;">
  <span>第 <span class="pageNumber"></span> 页 / 共 <span class="totalPages"></span> 页</span>
</div>`

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    width: 1000,
    height: 1400,
    webPreferences: { offscreen: false, sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  try {
    await win.loadFile(htmlPath)
    await win.webContents.executeJavaScript(`(async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready
      await Promise.all(Array.from(document.images).map((img) => {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve(true)
        return new Promise((resolve) => {
          img.addEventListener('load', () => resolve(true), { once: true })
          img.addEventListener('error', () => resolve(false), { once: true })
          setTimeout(() => resolve(false), 8000)
        })
      }))
      return true
    })()`)
    await new Promise((resolve) => setTimeout(resolve, 400))
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: HEADER,
      footerTemplate: FOOTER,
      margins: { top: 0.55, bottom: 0.55, left: 0, right: 0 },
      generateDocumentOutline: true,
    })
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, pdf)
    console.log(`PDF written: ${outPath} (${pdf.length} bytes)`)
    app.exit(0)
  } catch (error) {
    console.error('printToPDF failed:', error)
    app.exit(1)
  }
})
