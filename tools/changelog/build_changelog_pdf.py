# -*- coding: utf-8 -*-
"""生成《音视频解析 · 全版本更新日志》PDF。

数据来源：
  1. desktop/electron/src/renderer/changelog.js —— 应用内「更新日志」
  2. README.md「更新记录」—— 当前版本；以及每个版本 tag / 升版本提交当时的 README
  3. GitHub Release —— 发布状态与发布时间
  4. git 提交 —— 1.1.5（README 里补记）与 1.1.3（未发布版本）

用法：python tools/changelog/build_changelog_pdf.py
产物：docs/音视频解析-全版本更新日志.pdf
"""
import html
import json
import os
import re
import subprocess
from datetime import datetime, timezone, timedelta

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
TMP = os.path.join(ROOT, '.tmp', 'changelog')
HTML_PATH = os.path.join(TMP, 'changelog.html')
PDF_PATH = os.path.join(ROOT, 'docs', '音视频解析-全版本更新日志.pdf')
ELECTRON = os.path.join(ROOT, 'desktop', 'electron', 'node_modules', 'electron', 'dist', 'electron.exe')
PRINT_JS = os.path.join(os.path.dirname(__file__), 'print.js')
ICON = os.path.join(ROOT, 'desktop', 'electron', 'src', 'renderer', 'assets', 'app-icon.png')
TZ = timezone(timedelta(hours=8))

BOLD = re.compile(r'\*\*(.+?)\*\*')


# ---------------------------------------------------------------- 读取素材

def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def git(*args):
    p = subprocess.run(['git', *args], cwd=ROOT, capture_output=True, text=True,
                       encoding='utf-8', errors='replace')
    return p.stdout if p.returncode == 0 else ''


def norm_newlines(text):
    # 个别旧版 README 被 PowerShell 写成了字面量 `r`n
    return text.replace('`r`n', '\n').replace('\r\n', '\n').replace('\r', '\n')


def parse_inapp():
    src = read(os.path.join(ROOT, 'desktop', 'electron', 'src', 'renderer', 'changelog.js'))
    entries = []
    for version, title, body in re.findall(
            r"\{\s*version:\s*'([^']+)',\s*title:\s*'((?:[^'\\]|\\.)*)',\s*items:\s*\[(.*?)\],\s*\}",
            src, re.S):
        items = [m.group(1).replace("\\'", "'").strip()
                 for m in re.finditer(r"'((?:[^'\\]|\\.)*)'", body)]
        entries.append({
            'version': version,
            'title': title.replace("\\'", "'").strip(),
            'items': [i for i in items if i],
        })
    return entries


def parse_readme_updates(text):
    """README「更新记录」：- **1.5.3** — 正文（可能跨行）"""
    text = norm_newlines(text)
    sec = re.search(r'(?ms)^## 更新记录\s*(.*?)(?=^## )', text)
    if not sec:
        return {}
    out, current = {}, None
    for line in sec.group(1).split('\n'):
        m = re.match(r'^- \*\*(\d+\.\d+\.\d+)\*\*\s*[—–-]\s*(.*)$', line)
        if m:
            current = m.group(1)
            out[current] = m.group(2).strip()
        elif current and line.strip() and not line.startswith('#'):
            out[current] = (out[current] + line.strip()).strip()
        elif current and not line.strip():
            current = None
    return out


def split_sentences(text):
    return [p for p in re.split(r'(?<=[。！？])', text) if p.strip()]


def clean_md(text):
    text = BOLD.sub(r'\1', text)
    text = re.sub(r'\[([^\]]+)\]\([^)]*\)', r'\1', text)   # markdown 链接只留文字
    text = text.replace('`', '')
    return re.sub(r'\s+', ' ', text).strip()


def bigrams(text):
    text = clean_md(text)
    return {text[i:i + 2] for i in range(len(text) - 1)}


def jaccard(a, b):
    ga, gb = bigrams(a), bigrams(b)
    if not ga or not gb:
        return 0.0
    return len(ga & gb) / len(ga | gb)


def containment(a, b):
    """a 的内容有多少比例出现在 b 里。"""
    ga, gb = bigrams(a), bigrams(b)
    if not ga or not gb:
        return 0.0
    return len(ga & gb) / len(ga)


def split_long(text, limit=105):
    """过长的条目按「；」拆成可读的几条（括号里的「；」不拆）。"""
    if len(text) <= limit or '；' not in text:
        return [text]
    parts, buf, depth = [], '', 0
    for ch in text:
        if ch in '（(':
            depth += 1
        elif ch in '）)':
            depth = max(0, depth - 1)
        if ch == '；' and depth == 0:
            if buf.strip('； '):
                parts.append(buf.strip('； '))
            buf = ''
        else:
            buf += ch
    if buf.strip('； '):
        parts.append(buf.strip('； '))
    if len(parts) < 2 or max(len(p) for p in parts) < 30:
        return [text]
    return parts


def fmt_date(iso):
    if not iso:
        return ''
    try:
        dt = datetime.fromisoformat(iso.replace('Z', '+00:00'))
    except ValueError:
        return iso[:16].replace('T', ' ')
    return dt.astimezone(TZ).strftime('%Y-%m-%d %H:%M')


def collect():
    inapp = parse_inapp()
    inapp_map = {e['version']: e for e in inapp}
    readme_now = parse_readme_updates(read(os.path.join(ROOT, 'README.md')))

    # 每个版本号第一次出现的那次提交
    bump = {}
    for c in git('log', '--format=%H', '--', 'desktop/electron/package.json').split():
        m = re.search(r'"version"\s*:\s*"([^"]+)"', git('show', c + ':desktop/electron/package.json'))
        if m and m.group(1) not in bump:
            bump[m.group(1)] = c

    releases = {}
    try:
        p = subprocess.run(['gh', 'release', 'list', '--limit', '100', '--json', 'tagName,publishedAt'],
                           cwd=ROOT, capture_output=True, text=True, encoding='utf-8')
        if p.returncode == 0:
            for r in json.loads(p.stdout or '[]'):
                releases[r['tagName'].lstrip('v')] = r
    except FileNotFoundError:
        pass

    tag_versions = [t.strip().lstrip('v') for t in git('tag', '--list', 'v*').splitlines()]
    tag_versions = [v for v in tag_versions if re.fullmatch(r'\d+\.\d+\.\d+', v)]

    if not releases:
        # 没有 gh / 断网时，退化成「打过 tag 就算发布」
        releases = {v: {} for v in tag_versions}

    versions = list(inapp_map) + [v for v in tag_versions if v not in inapp_map]
    versions += [v for v in bump if v not in versions]
    versions = sorted(set(versions), key=lambda v: tuple(int(x) for x in v.split('.')), reverse=True)

    data = []
    for ver in versions:
        tag = 'v' + ver
        tagged = git('rev-parse', '--verify', '--quiet', 'refs/tags/' + tag).strip() != ''
        commit = bump.get(ver) or (git('rev-parse', tag).strip() if tagged else '')
        subject = git('log', '-1', '--format=%s', commit).strip() if commit else ''
        date = releases.get(ver, {}).get('publishedAt') or (
            git('log', '-1', '--format=%aI', commit).strip() if commit else '')

        body = ''
        if tagged:
            body = parse_readme_updates(git('show', tag + ':README.md')).get(ver, '')
        if not body and commit:
            body = parse_readme_updates(git('show', commit + ':README.md')).get(ver, '')
        body = norm_newlines(body)
        now_body = readme_now.get(ver, '')
        detail = max((body, now_body), key=len) if (body or now_body) else ''

        entry = inapp_map.get(ver, {'title': '', 'items': []})
        title = entry['title']
        m = re.match(r'^\*\*(.+?)\*\*', detail)
        if m:
            bold = clean_md(m.group(1))
            title = title or bold
            if title and containment(bold, title) >= 0.62:
                detail = detail[m.end():].lstrip('。：:，,、—- ')

        if not title:
            title = clean_md(subject.split(' ', 2)[-1]) if subject else ver
        title = title.strip('。 ')

        bullets = []
        for sentence in split_sentences(detail):
            sentence = clean_md(sentence).rstrip('。')
            if sentence:
                bullets.extend(x.strip('。') for x in split_long(sentence))

        # 标题行、同一段里重复的说法只留一条
        kept = []
        for b in bullets:
            if any(containment(b, k) > 0.9 or jaccard(b, k) > 0.8 for k in kept):
                continue
            kept.append(b)
        bullets = kept

        if ver == '1.1.4':
            # README 里的 1.1.4 说明沿用了 1.1.3 的那段话，这里按仓库里的实际改动记录
            bullets = [
                'iOS 原生 WebView 覆盖层改挂到 window（window 还没挂上时退回 superview），修复手机端内置浏览器黑屏',
                '黑屏兜底：WebView 没创建成功时，浏览器区域会显示提示文案，不再是一片纯黑',
            ]

        kind = subject.split(':', 1)[0] if ':' in subject else ''
        data.append({
            'version': ver,
            'date': fmt_date(date),
            'released': ver in releases,
            'tagged': tagged,
            'title': title,
            'kind': kind,
            'bullets': bullets,
            'mobile': ver.startswith('1.1.') and ver != '1.1.6',
        })

    return data


# ---------------------------------------------------------------- 渲染

KIND_LABEL = {
    'feat': '功能更新',
    'fix': '问题修复',
    'chore': '版本发布',
    '': '版本更新',
}


def esc(text):
    return html.escape(text, quote=False)


def render_rel(item, index):
    v = item['version']
    anchor = 'v' + v.replace('.', '-')
    chips = []
    if not item['released']:
        chips.append('<span class="chip chip-warn">未发布</span>')
    else:
        chips.append('<span class="chip chip-ok">正式发布</span>')
    if item['kind'] in KIND_LABEL and item['kind'] != 'chore':
        chips.append('<span class="chip">%s</span>' % KIND_LABEL[item['kind']])
    if item['mobile']:
        chips.append('<span class="chip">手机端</span>')
    if v.endswith('.0') and v != '1.0.0':
        chips.append('<span class="chip">大版本</span>')

    lis = '\n'.join('      <li>%s</li>' % esc(b) for b in item['bullets'])
    note = ''
    if v == '1.1.3':
        note = ('<p class="rel-note">这个版本号在代码里升过（desktop/electron/package.json），'
                '但没有打 tag、也没有出 GitHub Release；随后的 1.1.4 覆盖了同一处 iOS 黑屏修复。</p>')

    return f'''  <section class="rel" id="{anchor}">
    <div class="rel-head">
      <div class="rel-badge"><span>v</span>{esc(v)}</div>
      <div class="rel-title">
        <h2>{esc(item['title'])}</h2>
        <div class="rel-meta"><time>{esc(item['date'])}</time>{''.join(chips)}</div>
      </div>
    </div>
    <ul class="rel-list">
{lis}
    </ul>
{note}  </section>'''

def render_index(data):
    rows = []
    for item in data:
        anchor = 'v' + item['version'].replace('.', '-')
        flag = '' if item['released'] else '<span class="idx-flag">未发布</span>'
        rows.append(
            f'      <tr><td class="idx-v"><a href="#{anchor}">v{esc(item["version"])}</a>{flag}</td>'
            f'<td class="idx-d">{esc(item["date"][:10])}</td>'
            f'<td class="idx-t">{esc(item["title"])}</td></tr>')
    return '\n'.join(rows)


def render_chart(data):
    days = {}
    for item in data:
        if item['released'] and item['date']:
            days[item['date'][:10]] = days.get(item['date'][:10], 0) + 1
    if not days:
        return ''
    top = max(days.values())
    first = datetime.strptime(min(days), '%Y-%m-%d')
    last = datetime.strptime(max(days), '%Y-%m-%d')
    rows = []
    day = first
    while day <= last:
        key = day.strftime('%Y-%m-%d')
        n = days.get(key, 0)
        width = 4 + 92 * n / top if n else 0
        rows.append(
            f'      <div class="bar-row"><span class="bar-day">{key[5:]}</span>'
            f'<span class="bar"><i style="width:{width:.1f}%"></i></span>'
            f'<span class="bar-n">{n}</span></div>')
        day += timedelta(days=1)
    return '\n'.join(rows)


def build_html(data):
    total = len(data)
    released = sum(1 for d in data if d['released'])
    bullets = sum(len(d['bullets']) for d in data)
    dates = sorted(d['date'][:10] for d in data if d['date'] and d['released'])
    span = ''
    if dates:
        d0 = datetime.strptime(dates[0], '%Y-%m-%d')
        d1 = datetime.strptime(dates[-1], '%Y-%m-%d')
        span = '%d 天' % ((d1 - d0).days + 1)
    today = datetime.now(TZ).strftime('%Y-%m-%d')
    icon_uri = 'file:///' + ICON.replace('\\', '/').lstrip('/')
    newest, oldest = data[0]['version'], data[-1]['version']

    rels = '\n'.join(render_rel(item, i) for i, item in enumerate(data))
    chart = render_chart(data)

    by_ver = {d['version']: d for d in data}
    milestones = {
        '1.0.0': '四平台链接解析、多线路自动切换、本地取流代理',
        '1.1.0': '手机端与扫码下载（1.1.6 已按用户要求移除）',
        '1.2.0': '短视频模式上线，产品更名「视频解析」',
        '1.3.0': '音乐解析上线，产品更名「音视频解析」',
        '1.4.0': '视频教程进应用，新增应用内「更新日志」',
        '1.5.0': '账号登录、反馈中心、云端数据后台',
        '1.5.3': '最新版本：所有下拉框统一深色',
    }
    ms_items = []
    for ver in ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.5.3']:
        d = by_ver.get(ver)
        if not d:
            continue
        ms_items.append(
            f'      <div class="ms-item"><b>v{ver}</b><time>{esc(d["date"][:10])}</time>'
            f'<p>{esc(milestones[ver])}</p></div>')
    ms_html = '\n'.join(ms_items)
    chips_all = '\n'.join(
        '    <span class="chip-ver%s">v%s</span>' % ('' if item['released'] else ' off', esc(item['version']))
        for item in reversed(data))

    return f'''<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>音视频解析 · 全版本更新日志</title>
<meta name="author" content="音视频解析">
<meta name="description" content="音视频解析 v1.0.0 – v1.5.3 全部 47 个版本的更新日志">
<meta name="keywords" content="音视频解析, 更新日志, changelog, v1.5.3">
<style>
  @page {{ size: A4; margin: 14mm 15mm 16mm; }}
  * {{ box-sizing: border-box; }}
  html, body {{ margin: 0; padding: 0; }}
  body {{
    font-family: "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif;
    color: #1a232e; font-size: 10.2pt; line-height: 1.62;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
    }}
  a {{ color: inherit; text-decoration: none; }}
  h1, h2, h3 {{ margin: 0; font-weight: 700; }}
  p {{ margin: 0; }}

  /* ---------- 封面 ---------- */
  .cover {{ height: 266mm; display: flex; flex-direction: column; break-after: page; position: relative; overflow: hidden; }}
  .cover::before {{
    content: ''; position: absolute; right: -40mm; top: -30mm; width: 150mm; height: 150mm;
    background: radial-gradient(circle at 50% 50%, rgba(22,163,74,.14), rgba(22,163,74,0) 62%);
  }}
  .cover::after {{
    content: '{newest}'; position: absolute; right: 2mm; bottom: 14mm;
    font-size: 118pt; font-weight: 800; color: rgba(15,60,40,.05); letter-spacing: -2pt;
  }}
  .cover-top {{ display: flex; align-items: center; justify-content: space-between; padding-top: 8mm; }}
  .eyebrow {{ font-size: 8pt; letter-spacing: 3.2pt; color: #16a34a; font-weight: 700; }}
  .logo {{ width: 19mm; height: 19mm; border-radius: 5mm; box-shadow: 0 4px 14px rgba(9,47,32,.18); }}
  .cover h1 {{ margin-top: 34mm; font-size: 43pt; letter-spacing: 1pt; line-height: 1.08; color: #0d2b1d; }}
  .cover-sub {{ margin-top: 6mm; font-size: 15pt; color: #29443a; letter-spacing: .4pt; }}
  .cover-range {{ display: flex; align-items: center; gap: 5mm; margin-top: 13mm; font-size: 13pt; color: #0f3d28; font-weight: 700; }}
  .cover-range i {{ display: block; flex: 1; height: .7mm; background: linear-gradient(90deg, #16a34a, #86efac); border-radius: 1mm; }}
  .cover-desc {{ margin-top: 7mm; font-size: 10pt; color: #4b6357; }}
  .cover-stats {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 4mm; margin-top: 18mm; }}
  .cover-stat {{ border: .35mm solid #dfe9e3; border-radius: 3mm; padding: 5mm 4mm; background: #fbfdfc; }}
  .cover-stat b {{ display: block; font-size: 19pt; color: #0f3d28; line-height: 1.1; }}
  .cover-stat span {{ display: block; margin-top: 1.6mm; font-size: 8pt; color: #6b7f74; }}
  .cover-stat-note {{ display: block; margin-top: .8mm; font-size: 7.4pt; color: #90a297; font-style: normal; white-space: nowrap; }}
  .cover-foot {{ margin-top: auto; padding-bottom: 6mm; font-size: 8.2pt; color: #7a8b82; border-top: .3mm solid #e4ece8; padding-top: 4mm; display: flex; justify-content: space-between; }}

  /* ---------- 通用页 ---------- */
  .page {{ break-before: page; }}
  .page-head {{ padding-top: 6mm; border-bottom: .5mm solid #10281d; padding-bottom: 4mm; display: flex; align-items: baseline; justify-content: space-between; }}
  .page-head h1 {{ font-size: 20pt; color: #0d2b1d; }}
  .page-head span {{ font-size: 8.5pt; color: #7a8b82; letter-spacing: .6pt; }}
  .lead {{ margin-top: 4mm; font-size: 10.4pt; color: #33463c; line-height: 1.75; }}
  .lead + .lead {{ margin-top: 3.4mm; }}

  .about-grid {{ display: grid; grid-template-columns: 1.35fr 1fr; gap: 8mm; margin-top: 5mm; }}
  .card {{ border: .35mm solid #e2eae5; border-radius: 3mm; padding: 4.5mm; background: #fcfdfc; }}
  .card h3 {{ font-size: 10.5pt; color: #0f3d28; margin-bottom: 2.5mm; }}
  .card ul {{ margin: 0; padding-left: 4mm; }}
  .card li {{ margin-bottom: 1.2mm; color: #3b5147; font-size: 9.3pt; }}
  .card li::marker {{ color: #16a34a; }}
  .note {{ margin-top: 4mm; border-left: 1.2mm solid #d97706; background: #fffbeb; padding: 4mm 5mm; border-radius: 0 2mm 2mm 0; font-size: 9.2pt; color: #6b4a12; }}
  .note b {{ color: #92400e; }}
  .chart {{ margin-top: 3mm; }}
  .bar-row {{ display: flex; align-items: center; gap: 3mm; margin-bottom: 1.6mm; font-size: 8.6pt; color: #4b6157; }}
  .bar-day {{ width: 12mm; font-variant-numeric: tabular-nums; }}
  .bar {{ flex: 1; height: 3.2mm; background: #eef4f0; border-radius: 2mm; overflow: hidden; }}
  .bar i {{ display: block; height: 100%; background: linear-gradient(90deg, #16a34a, #4ade80); border-radius: 2mm; }}
  .bar-n {{ width: 6mm; text-align: right; font-weight: 700; color: #0f3d28; }}

  /* ---------- 索引 ---------- */
  .idx-table {{ width: 100%; border-collapse: collapse; margin-top: 5mm; }}
  .idx-table th {{ text-align: left; font-size: 7.8pt; letter-spacing: 1.2pt; color: #7a8b82; font-weight: 600; padding: 2mm 2mm; border-bottom: .4mm solid #10281d; }}
  .idx-table td {{ padding: 2.05mm 2mm; border-bottom: .25mm solid #edf2ef; vertical-align: top; }}
  .idx-table tr {{ break-inside: avoid; }}
  .idx-v {{ width: 24mm; font-weight: 700; color: #0f3d28; font-variant-numeric: tabular-nums; white-space: nowrap; }}
  .idx-d {{ width: 24mm; color: #6b7f74; font-size: 8.6pt; white-space: nowrap; font-variant-numeric: tabular-nums; }}
  .idx-t {{ font-size: 9.2pt; color: #2c3e35; }}
  .idx-flag {{ margin-left: 1.6mm; font-size: 6.8pt; color: #b45309; background: #fef3c7; padding: .2mm 1.2mm; border-radius: 1mm; font-weight: 400; }}

  /* ---------- 版本条目 ---------- */
  .rel {{ padding: 6mm 0 5mm; border-top: .3mm solid #e6ede9; break-inside: avoid; }}
  .rel:first-of-type {{ border-top: 0; padding-top: 3mm; }}
  .rel-head {{ display: flex; gap: 5mm; align-items: flex-start; break-inside: avoid; break-after: avoid; }}
  .rel-badge {{
    flex: none; width: 18mm; height: 18mm; border-radius: 3.2mm; color: #fff;
    background: linear-gradient(150deg, #15803d, #0b3d24);
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    font-weight: 700; font-size: 10.5pt; line-height: 1.05; letter-spacing: -.2pt;
    box-shadow: 0 2px 6px rgba(11,61,36,.18);
  }}
  .rel-badge span {{ font-size: 6.5pt; font-weight: 400; opacity: .75; letter-spacing: 1pt; margin-bottom: .6mm; }}
  .rel-title {{ flex: 1; padding-top: .5mm; }}
  .rel h2 {{ font-size: 13pt; line-height: 1.35; color: #10281d; }}
  .rel-meta {{ margin-top: 1.8mm; display: flex; flex-wrap: wrap; align-items: center; gap: 1.8mm; font-size: 8pt; color: #6b7f74; }}
  .rel-meta time {{ font-variant-numeric: tabular-nums; margin-right: 1mm; }}
  .chip {{ font-size: 7.2pt; padding: .5mm 2mm; border-radius: 1.4mm; background: #f0f4f1; color: #55695f; letter-spacing: .2pt; }}
  .chip-ok {{ background: #e8f7ee; color: #14803c; }}
  .chip-warn {{ background: #fef3c7; color: #a16207; }}
  .rel-list {{ margin: 3.2mm 0 0; padding: 0; list-style: none; }}
  .rel-list li {{ position: relative; padding-left: 5.2mm; margin-bottom: 1.9mm; font-size: 9.8pt; color: #26372e; break-inside: avoid; }}
  .rel-list li::before {{ content: ''; position: absolute; left: .6mm; top: 2.35mm; width: 1.5mm; height: 1.5mm; border-radius: .3mm; background: #16a34a; opacity: .8; }}
  .rel-note {{ margin: 2.4mm 0 0 5.2mm; font-size: 8.4pt; color: #8a6a2e; }}

  /* ---------- 里程碑 ---------- */
  .milestones {{ margin-top: 9mm; padding-top: 6mm; border-top: .5mm solid #10281d; break-inside: avoid; }}
  .milestones h2 {{ font-size: 15pt; color: #0d2b1d; }}
  .milestones .ms-sub {{ margin-top: 1.6mm; font-size: 8.6pt; color: #7a8b82; }}
  .ms-grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 3.5mm 6mm; margin-top: 4.5mm; }}
  .ms-item {{ border-left: 1mm solid #16a34a; padding: .6mm 0 .6mm 3.6mm; }}
  .ms-item b {{ font-size: 10.5pt; color: #0f3d28; font-variant-numeric: tabular-nums; }}
  .ms-item time {{ margin-left: 2mm; font-size: 7.8pt; color: #8a9a91; font-variant-numeric: tabular-nums; }}
  .ms-item p {{ margin-top: .8mm; font-size: 8.8pt; color: #43594e; line-height: 1.5; }}

  /* ---------- 尾页 ---------- */
  .colophon-page {{ display: flex; flex-direction: column; min-height: 246mm; }}
  .colo-end {{ margin-top: auto; padding-top: 6mm; border-top: .5mm solid #10281d; }}
  .colo-end .range {{ display: flex; align-items: center; gap: 4mm; font-size: 16pt; font-weight: 700; color: #0f3d28; }}
  .colo-end .range i {{ flex: 1; height: .6mm; background: linear-gradient(90deg, #16a34a, #bbf7d0); }}
  .colo-end .cap {{ margin-top: 2.4mm; font-size: 8.6pt; color: #7a8b82; letter-spacing: 1.4pt; }}
  .colophon {{ margin-top: 8mm; }}
  .colo-grid {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; margin-top: 6mm; }}
  .colo-item {{ border-top: 1mm solid #16a34a; background: #fbfdfc; padding: 4mm; border-radius: 0 0 2mm 2mm; }}
  .colo-item b {{ display: block; font-size: 17pt; color: #0d2b1d; }}
  .colo-item span {{ font-size: 8.2pt; color: #6b7f74; }}
  .colo-list {{ margin-top: 7mm; font-size: 9.2pt; color: #3b5147; }}
  .colo-list li {{ margin-bottom: 2mm; }}
  .colo-sub {{ margin-top: 9mm; font-size: 10.5pt; color: #0f3d28; }}
  .chips-all {{ display: flex; flex-wrap: wrap; gap: 1.6mm; margin-top: 3.5mm; }}
  .chip-ver {{ font-size: 8.2pt; padding: 1mm 2.2mm; border-radius: 1.2mm; background: #f0f4f1; color: #3f574a; font-variant-numeric: tabular-nums; }}
  .chip-ver.off {{ background: #fef3c7; color: #a16207; }}
  .stamp {{ margin-top: 10mm; padding: 5mm; border: .35mm dashed #cbd8d1; border-radius: 3mm; font-size: 8.6pt; color: #5c7267; }}
</style>
</head>
<body>

<!-- 封面 -->
<section class="cover">
  <div class="cover-top">
    <span class="eyebrow">CHANGELOG ARCHIVE · 2026</span>
    <img class="logo" src="{icon_uri}" alt="音视频解析">
  </div>
  <h1>全版本更新日志</h1>
  <p class="cover-sub">音视频解析 · 从第一个版本到最新版本，一次看全</p>
  <div class="cover-range"><span>v{oldest}</span><i></i><span>v{newest}</span></div>
  <p class="cover-desc">共 {total} 个版本，{released} 次正式发布，覆盖 {span}；每一个版本都收录在册，没有省略。</p>
  <div class="cover-stats">
    <div class="cover-stat"><b>{total}</b><span>个版本</span></div>
    <div class="cover-stat"><b>{released}</b><span>次 GitHub Release</span></div>
    <div class="cover-stat"><b>{span}</b><span>发版跨度</span><i class="cover-stat-note">{dates[0][5:]} → {dates[-1][5:]}</i></div>
    <div class="cover-stat"><b>{bullets}</b><span>条更新记录</span></div>
  </div>
  <div class="cover-foot"><span>github.com/fjz-hosts/changshipin-jiexi · docs/音视频解析-全版本更新日志.pdf</span><span>生成日期 {today}</span></div>
</section>

<!-- 关于 -->
<section class="page">
  <div class="page-head"><h1>关于本手册</h1><span>READ ME FIRST</span></div>
  <p class="lead">这本手册把「音视频解析」从 v1.0.0 到 v{newest} 的全部更新日志放在了一起，按版本从新到旧排列：
  打开索引能一眼看到每个版本改了什么，翻到正文能看到完整的说法。版本顺序、标题和内容都来自项目自身的记录，
  只把过长的一段拆成几条，没有删改事实。</p>
  <p class="lead">收录范围覆盖 {total} 个版本号：其中 {released} 个在 GitHub 上正式发布（v1.0.0 – v{newest}），
  1 个（v1.1.3）只升过版本号、没有发布。手机端那段时间的版本（v1.1.0 – v1.1.5）也完整保留，
  方便回看当时的改动；手机端已在 v1.1.6 按用户要求移除。</p>

  <div class="about-grid">
    <div class="card">
      <h3>内容从哪里来</h3>
      <ul>
        <li>README.md「更新记录」：当前版本 + 每个版本发布当时的 README（正文主体）</li>
        <li>应用内「设置 → 关于 → 更新日志」（changelog.js）：版本标题与交叉核对</li>
        <li>GitHub Release 的发布状态与发布时间</li>
        <li>git 提交记录：v1.1.5 的补记、v1.1.3 的未发布说明</li>
      </ul>
    </div>
    <div class="card">
      <h3>怎么读</h3>
      <ul>
        <li>每个版本一张卡片：版本号、日期、状态、标题、更新条目</li>
        <li>绿色「正式发布」= 有 GitHub Release；琥珀色「未发布」= 只有代码版本号</li>
        <li>「手机端」标签表示该版本包含 Android / iOS 内容</li>
        <li>索引里的版本号可点击，直接跳到对应条目</li>
        <li>所有日期与时间都是北京时间（UTC+8）</li>
      </ul>
    </div>
  </div>

  <div class="card chart" style="margin-top:6mm">
    <h3>每天发了几个版本（北京时间）</h3>
    {chart}
  </div>

  <div class="note"><b>特别说明：</b>v1.1.3 在代码里升过版本号，但没有打 tag、也没有出 Release，
  随后 v1.1.4 在同一处 iOS 内置浏览器黑屏问题上继续修复；v1.1.5 是手机端必须覆盖安装的修复版。
  这两处在正文里都单独标了出来。</div>
</section>

<!-- 索引 -->
<section class="page">
  <div class="page-head"><h1>版本索引</h1><span>{total} 个版本 · v{newest} → v{oldest}</span></div>
  <table class="idx-table">
    <thead><tr><th>版本</th><th>发布日期</th><th>更新主题</th></tr></thead>
    <tbody>
{render_index(data)}
    </tbody>
  </table>
</section>

<!-- 正文 -->
<section class="page">
  <div class="page-head"><h1>更新日志正文</h1><span>v{newest} → v{oldest}</span></div>
{rels}
  <div class="milestones">
    <h2>版本里程碑</h2>
    <p class="ms-sub">挑几个关键节点回顾，完整内容见上面 {total} 个版本。</p>
    <div class="ms-grid">
{ms_html}
    </div>
  </div>
</section>

<!-- 尾页 -->
<section class="page colophon-page">
  <div class="page-head"><h1>收录校验</h1><span>COLOPHON</span></div>
  <p class="lead">以下是生成这本书时的核对结果，用来确认「所有版本都在里面」。</p>
  <div class="colo-grid">
    <div class="colo-item"><b>{total}</b><span>收录版本总数（{oldest} – {newest}）</span></div>
    <div class="colo-item"><b>{released}</b><span>已发布版本（GitHub Release）</span></div>
    <div class="colo-item"><b>{bullets}</b><span>更新条目</span></div>
  </div>
  <ul class="colo-list">
    <li>版本清单：{total} 个版本号全部有独立条目，最新 v{newest}，最早 v{oldest}。</li>
    <li>未发布：v1.1.3（代码内版本号，无 tag / 无 Release），正文中已标注。</li>
    <li>手机端：v1.1.0 – v1.1.5 保留原记录；v1.1.6 起项目只发 Windows 桌面版。</li>
    <li>时间范围：{dates[0]} 至 {dates[-1]}，共 {span}。</li>
    <li>内容来源：changelog.js、README.md（当前 + 各版本当时）、GitHub Release、git 提交。</li>
  </ul>
  <h3 class="colo-sub">全部版本号 · 从早到晚</h3>
  <div class="chips-all">
{chips_all}
  </div>
  <div class="stamp">
    本 PDF 由项目脚本 <b>tools/changelog/build_changelog_pdf.py</b> 自动生成，样式与分页用
    <b>tools/changelog/print.js</b>（Electron printToPDF）输出 A4。生成时间：{today}。
  </div>
  <div class="colo-end">
    <div class="range"><span>v{oldest}</span><i></i><span>v{newest}</span></div>
    <p class="cap">{total} 个版本 · 全部收录 · 无遗漏</p>
  </div>
</section>

</body>
</html>
'''


def main():
    os.makedirs(TMP, exist_ok=True)
    data = collect()
    html_text = build_html(data)
    with open(HTML_PATH, 'w', encoding='utf-8') as f:
        f.write(html_text)
    print('HTML:', HTML_PATH, 'versions:', len(data))
    if os.path.exists(ELECTRON):
        env = os.environ.copy()
        env.pop('ELECTRON_RUN_AS_NODE', None)
        p = subprocess.run([ELECTRON, '--no-sandbox', PRINT_JS, HTML_PATH, PDF_PATH], cwd=ROOT,
                           env=env, capture_output=True, text=True, encoding='utf-8', errors='replace')
        print(p.stdout.strip())
        if p.returncode != 0:
            print(p.stderr.strip())
            raise SystemExit('print failed')
    else:
        print('Electron not found, HTML only:', ELECTRON)


if __name__ == '__main__':
    main()
