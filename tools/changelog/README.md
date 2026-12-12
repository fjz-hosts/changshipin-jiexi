# 全版本更新日志 PDF

把项目所有版本的更新日志汇总成一本 A4 PDF，产物在 `docs/音视频解析-全版本更新日志.pdf`。

```powershell
python tools\changelog\build_changelog_pdf.py
```

脚本会：

1. 从 `desktop/electron/src/renderer/changelog.js`（应用内更新日志）取版本标题；
2. 从 `README.md` 的「更新记录」取正文：当前 README + 每个版本发布当时的 README（`git show vX:README.md`）；
3. 用 `gh release list` 取发布状态与时间（取不到时退化为「打过 tag 就算发布」）；
4. 用 git 提交补齐没进 README 的版本（v1.1.5 补记、v1.1.3 未发布）；
5. 生成 `.tmp/changelog/changelog.html`，再调 `tools/changelog/print.js`（Electron `printToPDF`）输出 A4 PDF。

## 说明

- 版本按新→旧排列，索引里的版本号可点击跳转；页眉页脚用 Chromium 的 header/footer 模板。
- 全部 47 个版本号都会收录：46 个 GitHub Release + 1 个未发布的 v1.1.3（正文里标注「未发布」）。
- 日期统一换算成北京时间（UTC+8）。v1.0.11、v1.3.5 这类 UTC 晚上发的版本，在本地会显示为第二天。
- 本机 Electron 在 DSH 沙箱里必须带 `--no-sandbox` 才能启动，脚本已自动加上并清掉 `ELECTRON_RUN_AS_NODE`。
- 某个版本的 README 说明写串了（v1.1.4 沿用了 v1.1.3 的文案），脚本按仓库实际改动单独修正，见 `build_changelog_pdf.py` 里的 `1.1.4` 分支。
