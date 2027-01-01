# 音视频解析 · 项目规则

本文件是**本项目的开发/发版约定**，优先级高于临时口头说明；新对话先读本文件。

## 1. 构建 / 发版：统一走 GitHub Actions

**不要在本机跑 NSIS 打包**（`desktop\build.ps1` / `release.ps1` 的本地打包部分）。
本机 electron-builder 在生成卸载器时会执行刚打出来的安装器，受系统安全软件 / SmartScreen / 临时目录注入影响，
会出现 `NSIS Error: Error writing temporary file`，导致安装包只留下 315KB 的坏 stub。
同一提交在 GitHub Actions 的干净 `windows-latest` 上可以正常构建并发布。

**手机端已移除**：不再构建 Android APK / iOS IPA，不再发布手机下载页或 `latest-mobile.json`。
不要恢复 `mobile/`、`docs/mobile/`、`release-all` 或任何手机端入口。

标准发版流程：

```powershell
cd F:\Desktop\长视频解析

# 1. 只改 desktop\electron\package.json 的 version
# 2. 提交并推送（GitHub git 通道不稳，失败重试 3–6 次）
git add -A
git commit -m "feat: vX.Y.Z <简要说明>"
git -c http.proxy= -c https.proxy= push origin main

# 3. 触发 Windows CI 构建 + 发布（workflow 文件：.github/workflows/release.yml）
gh workflow run release-windows --ref main -f version=X.Y.Z

# 4. 看进度 / 结果
gh run list --workflow release-windows --limit 3
gh run watch <run-id> --exit-status
gh release view vX.Y.Z --json tagName,assets --jq '{tag:.tagName,assets:[.assets[]|{name,size,state}]}'
```

CI 成功后 Release 只会包含：

```text
changshipin-Setup-X.Y.Z.exe
changshipin-Setup-X.Y.Z.exe.blockmap
latest.yml
```

### 下载安装包

需要隔离验证的包只放 `release\`，**不要执行安装，也不要覆盖正式版**。
首选 `node scripts\sync-releases.mjs`（见下一节，它支持断点续传 + sha512 校验，放 `releases\`）。

本机用 curl 走镜像已经不通了：DSH 沙箱里 curl 的 schannel 直接报 `SEC_E_NO_CREDENTIALS (0x8009030E)`，
`gh release download` 又不支持续传（实测 121MB 下到 18MB 被连接重置）。所以大文件一律走那个 Node 脚本。

```powershell
# 只下载到 releases\ 存档（推荐，可续传、校验 sha512）
node scripts\sync-releases.mjs
```

### 本机不要安装 / 覆盖正式版

**发版后不要在本机下载安装包、不要静默安装，也不要用 `robocopy` 覆盖 `D:\长视频解析\changshipin-jiexi`。**
用户会在下次双击启动时由客户端 `electron-updater` 自己检查、后台下载并提示安装；不需要 AI 代替用户更新本机正式版。

- 需要验证安装包时，只在隔离目录里跑：`release\win-unpacked`（`npx electron-builder --dir`）或独立虚拟机。
- 不要对 `D:\长视频解析\changshipin-jiexi` 做任何写入/删除/覆盖操作。
- 本机运行 smoke 时用独立配置目录和 `release\win-unpacked`，不要动正式安装目录。

```powershell
# 仅隔离验证示例（不要写 D:\长视频解析）
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$env:CHANGSPIN_USERDATA='F:\Desktop\长视频解析\.tmp\unpacked-smoke'
Start-Process -FilePath 'F:\Desktop\长视频解析\release\win-unpacked\音视频解析.exe' `
  -ArgumentList '--smoke-test','--no-sandbox','--disable-gpu' -Wait `
  -RedirectStandardOutput 'F:\Desktop\长视频解析\.tmp\unpacked-smoke.txt'
```

## 2. 发版后：最新安装包放进 `releases\`，旧版本清掉

**用户明确规则：每次项目更新 / 发版后，`releases\` 里只保留最新一版的安装包，之前版本的安装包一律删除。**
每次发版收尾都要做这一步，不需要用户再提醒。

CI 发布成功（`gh release view` 里三个 asset 都是 `uploaded`）后，在项目根目录执行：

```powershell
node scripts\sync-releases.mjs
```

脚本会自动完成：

1. 用 GitHub API 取最新 Release 版本（需要指定时 `--version X.Y.Z`，要 `v` 前缀可省）；
2. 走镜像 + Range 断点续传，下载 `changshipin-Setup-X.Y.Z.exe` 到 `releases\`，
   按 `latest.yml` 的 `sha512` / `size` 校验通过后才原子改名落地；
3. 同时留一份 `latest.yml`（核对版本、测更新源用）；
4. 删除 `releases\` 里更早版本的 `changshipin-Setup-*.exe`、`*.blockmap` 和 `.part` 残留，只留当前版本。

```powershell
# 只体检，不下载不删除；版本落后 / 有旧版本时退出码为 1
node scripts\sync-releases.mjs --check

# 只下载新版，不动旧文件（一般不用）
node scripts\sync-releases.mjs --no-cleanup
```

- `releases\` 里**只放最新安装包，不进 git**：单个 116MB 已超过 GitHub 100MB 文件上限，`.gitignore` 已忽略；只有 `releases\README.md` 会提交。
- 这里下载的包是**存档 / 发给用户**用的：**不要执行安装，不要覆盖 `D:\长视频解析\changshipin-jiexi`**（见下一节）。
- **大文件不要用 curl / gh 下载**：DSH 沙箱里 curl 的 schannel 报 `SEC_E_NO_CREDENTIALS (0x8009030E)`；
  `gh release download` 不支持断点续传（实测 121MB 下到 18MB 就被连接重置）。脚本用 Node `fetch` + `Range` 续传 + 多镜像就是这个原因。

## 3. 发版前测试

```powershell
# 无头自检（56 项）
powershell -ExecutionPolicy Bypass -File desktop\verify.ps1

# 界面回归（需要先启动开发版并开 9345 调试端口）
node tools\cdp-test8.mjs
node tools\cdp-test9.mjs
node tools\cdp-test10.mjs   # 下载记录：持久化 / 单条删除 / 清空（含删文件）
node tools\cdp-test11.mjs   # 切换平台 / 模式时暂停播放
```

## 4. 其它约定

- 不要在本机对测试安装执行卸载（会删正式版快捷方式）；验证安装包用 `release\win-unpacked` 或独立虚拟机。
- GitHub push 一律带 `-c http.proxy= -c https.proxy=` 绕过失效代理，失败重试。
- 不要用 PowerShell 5.1 无 BOM 写 `.ps1` / `使用说明.txt`；README 不带 BOM。
- 版本号只改 `desktop\electron\package.json` 的 `version`；CI 会按 workflow 输入的版本号重新设置。
- **发新版必须同步更新埋点版本白名单**：`server\src\telemetry-guard.js` 的 `OFFICIAL_VERSIONS` 里加上新版本号，再跑
  `node skills\trae-site-infra\scripts\deploy.mjs` 重新部署服务端；否则新版客户端的上报会被当成未知版本丢弃。
  临时可用环境变量 `TELEMETRY_EXTRA_VERSIONS=1.7.9,...` 追加，但不要把白名单做成“任意版本都放行”。
- **埋点防伪**（服务端，2027-01-01 上线，1.7.9 起加请求签名）：
  - 只接受 `OFFICIAL_VERSIONS` 里的版本；校验 installId（UUIDv4）/ os 标签 / Accept 头 / 事件时间戳（60 天内）/ 单批最多 100 条；
  - **1.7.9+ 必须带请求签名**：`X-Tm-Ts`（毫秒时间戳，±5 分钟）、`X-Tm-Nonce`（16 字节随机 hex，服务端缓存防重放）、`X-Tm-Sign = HMAC-SHA256(key, `${ts}.${nonce}.${rawBody}`)`；验签用 `express.json({ verify })` 保存的原始请求体；密钥 `TELEMETRY_SIGN_KEY` 放 `server/.env`，同时写入 GitHub Actions secret（`release.yml` 构建前注入 `desktop/electron/src/telemetry-sign-key.js`），仓库里只留占位值；
  - **不再设每日上报总量 / 每日下载量硬上限**（用户明确要求，避免误伤每天大量下载的正常用户）：已签名客户端只做分钟级 600 条 / 小时级 12000 条防脚本刷接口；老版本未签名客户端保留小时 1200 条 / 每日 20000 条的宽松上限，超限只丢该批、不拉黑；IP 级 每分钟 120 次请求、每小时 6000 条、每日 40000 条；
  - 明显伪造特征才拉黑：单批 launch > 5 条、同一批里同事件同时间戳重复 > 20 条；另外已清理的伪造设备 / IP 保留在 `telemetry_blocklist`，后台统计统一过滤。
- **画质补齐已撤掉（1.7.4 起，用户明确要求）**：`mediakit-cli` 的云端鉴权只接受豆包工作派发任务时注入的运行时环境变量，普通启动的客户端拿不到，界面只会一直显示未就绪。相关入口、`src\enhance.js`、单测、IPC / preload 接口和 `tools\cdp-test12.mjs` 都已删除，**不要再恢复画质补齐入口、mediakit-cli 桥接或本地 ffmpeg 放大**。安装包不内置 ffmpeg，也不依赖 mediakit-cli。
  旧版下载记录里的 `own` 标记（补齐成片）仍保留删除兼容：`short:download:remove` / `clear` 通过它允许删除下载目录外的自家成片，别删这段逻辑。
- 发版记录同步更新：`README.md` 的更新记录、`项目开发交接文档.md` 的版本历史/安装路径/Release 链接。
- **更新日志是应用内功能，必须同步**：每次发版在 `desktop/electron/src/renderer/changelog.js` 的 `window.APP_CHANGELOG` **最前面**加一条当前版本（版本号与 package.json 一致，写清楚具体改了什么），否则用户点「设置 → 关于 → 更新日志」看不到本次内容。README / 交接文档也要同步。
- **不要再加入手机端**：用户已明确不要手机版，也不再需要扫码下载。

## 5. 本机环境已知问题

- **沙箱里 git push / curl 会挂在 schannel 上**（`SEC_E_NO_CREDENTIALS (0x8009030E)`），GCM 凭据助手还会报
  `couldn't create signal pipe, Win32 error 5`。可用的绕过写法（已验证）：

  ```powershell
  $tok = (gh auth token)
  $b64 = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$tok"))
  $env:GIT_TERMINAL_PROMPT = '0'
  git -c http.proxy= -c https.proxy= -c http.sslBackend=openssl `
      -c "http.extraheader=AUTHORIZATION: basic $b64" push origin main
  ```

  读操作（`ls-remote`、`gh api`）加 `-c http.sslBackend=openssl` 就行，不用 token。
  大白话：**TLS 用 openssl 后端，认证用 gh 的 token，别依赖凭据助手**。

- `desktop\electron\node_modules\builder-util\out\util.js` 的 Windows 分支会把子进程环境替换成只剩 `__COMPAT_LAYER`，
  导致 NSIS 安装器没有 `TEMP`/`PATH`，报临时文件错误。该补丁只作为本地诊断，**不是发版依赖**；
  重装 node_modules 会丢，别再为它反复折腾本机打包，直接用 CI。
- 本机出现过 `2tX9W8.exe` / `XPSPLOG.dll` 反复崩溃、SmartScreen 卡住未签名安装器的情况；遇到就改用 CI 产物或隔离目录验证。

## 6. 界面改动必须同步更新图文教程（要详细，参考视频教程）

改界面（布局、按钮、平台卡片、弹窗、提示条、文案）之后，**同一版必须重新生成「使用教程 · 图文版」的截图和 PDF**，
不能只改代码。用户明确要求过这一条：界面已经改了、教程里还是旧界面，算没做完。

**教程的详细程度以 18 分钟视频教程为准**（用户 2026-11 明确要求）：16 节、49 张图，
每一句解说词都要在图文里出现，每个按钮 / 每个注意事项都要有对应截图。新增功能时同样补图、补文字，
不要退回「一章一张截图」的简版。

视频教程现在也内嵌在「使用教程」里（图文 / 视频两个页签，15 个章节点播）。改视频后要跑
`python tools\guide\split_video.py` 重新切节并更新 `assets/video-guide/manifest.json`，再按下面 6 步重出教程；
`build_guide.py` 会自动读取 manifest 生成视频页签。

```powershell
cd F:\Desktop\长视频解析

# 1. 没有演示视频 / 演示音频时先生成（需要 ffmpeg 和 Pillow）
python tools\guide\make_poster.py

# 2. 真实启动开发版抓图（长视频 + 短视频 + 音乐 + 弹窗 + 教程自身），
#    输出 .tmp\guide\raw\*.png 和 .tmp\guide\shots.json
python tools\guide\capture_full.py
#    教程页面自己改过之后，那三张图要单独补（否则截到的是旧教程）
python tools\guide\capture_full.py g-guide

# 3. 加红框 / 编号，写回 desktop\electron\src\renderer\assets\guide\guide-*.webp
python tools\guide\annotate.py

# 4. 生成应用内教程正文（改 tools\guide\guide_content.py，再重写 index.html 的 guide-modal）
python tools\guide\build_guide.py

# 5. 重新导出 docs\长视频解析-图文使用教程.pdf
python tools\guide\make_pdf.py

# 6. 自检（含「图文教程：入口 / 章节 / 配图加载」）
powershell -ExecutionPolicy Bypass -File desktop\verify.ps1
```

- **正文只有一个来源**：`tools\guide\guide_content.py`（15 节，每节的 lead / figures / points / tips / faq）。
  改文案改这个文件，然后跑 `build_guide.py`，**不要手改 index.html 里的 guide 区块**（会被覆盖）。
- 截图清单在 `tools\guide\capture_full.py`：每张图 = 一段状态脚本 + `boxes`（红框和编号）+ 可选 `crop` / `width`。
  新增一张图：加一个 `snap(...)` 调用（`key` / `name` / `boxes` / `crop`），然后在 `guide_content.py` 里引用
  `name` 对应的 webp；`annotate.py` 会按 `shots.json` 里的 `name` 生成 `guide-XX-*.webp`。
- 图里的编号 ①②③ 是 `boxes` 里的 label，figcaption 里的编号必须和它一一对应；界面元素挪了位置就同时改 box 和文案。
- `capture_full.py` 用 `.tmp\guide\userdata` 和本地 `poster.mp4` / `short-poster.mp4` / `demo.mp3` 演示，不碰正式安装目录；
  短视频、投屏、音乐、找剧都是注入的演示数据，不联网（内置浏览器那张除外，它会真的打开芒果TV首页）。
- **不要给教程图片加 `loading="lazy"`**：`verify.ps1` 会检查 49 张图是否全部解码，lazy 会让它判失败。
- 教程截图会带 `CHANGSPIN_SKIP_LOGIN=1` 启动（见 `tools/guide/capture.py` 的 `launch()`），
  否则登录闸门会挡住主界面；登录页那张图是在截图会话里临时取消 `#account-gate` 的 hidden 后拍的。
- `desktop\verify.ps1` 的「图文教程：入口 / 章节 / 配图加载」一项会核对 `sections` / `navs` / `images` / `loaded`；
  截图或正文没更新，这一项就会挂，别发版。


