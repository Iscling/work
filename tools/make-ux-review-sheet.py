#!/usr/bin/env python3
"""
全流程 UX 与中间态视觉复核拼图板生成器（AC-3）
将 reports/<id>/shots/*.png（含 4 视口截图 + 全步骤/中间态/纠偏态/报告单截图）
自动拼成单张高清标注复核板 reports/<id>/ux-review-sheet.png。

用法:
  python3 tools/make-ux-review-sheet.py <experiment-id> [--shots-dir <dir>] [--out <output.png>] [--audit-json <runtime-audit.json>]
"""
import argparse
import json
import math
import os
import re
import sys

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    pip_cmd = "python -m pip install pillow" if os.name == "nt" else "python3 -m pip install pillow"
    sys.stderr.write(
        "[环境未就绪] 缺少 Python 图像处理库 Pillow (PIL)，无法生成全流程 UX 复核拼图板。\n"
        "请先执行安装命令：\n"
        "  %s\n"
        "（安装后可运行 npm run doctor 检查全套环境是否就绪）\n" % pip_cmd
    )
    sys.exit(2)

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_WIN_FONTS = os.path.join(os.environ.get('WINDIR', r'C:\Windows'), 'Fonts')

FONT_CANDIDATES = [
    # macOS
    '/System/Library/Fonts/Hiragino Sans GB.ttc',
    '/System/Library/Fonts/STHeiti Medium.ttc',
    '/System/Library/Fonts/PingFang.ttc',
    '/System/Library/Fonts/Arial Unicode.ttf',
    # Windows
    os.path.join(_WIN_FONTS, 'msyh.ttc'),
    os.path.join(_WIN_FONTS, 'msyhbd.ttc'),
    os.path.join(_WIN_FONTS, 'simhei.ttf'),
    os.path.join(_WIN_FONTS, 'simsun.ttc'),
    os.path.join(_WIN_FONTS, 'Deng.ttf'),
    # Linux
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
]


def load_font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


def natural_key(name):
    return [int(tok) if tok.isdigit() else tok.lower() for tok in re.split(r'(\d+)', name)]


def sort_shot_files(files):
    viewport_order = {
        '960x600-initial.png': 0,
        '960x600-collapsed.png': 1,
        '1280x800-wide.png': 2,
        '760x600-narrow.png': 3,
    }
    viewport_shots = []
    step_shots = []
    other_shots = []
    for f in files:
        low = f.lower()
        if low in viewport_order or re.match(r'^\d+_', low):
            viewport_shots.append(f)
        elif low.startswith('step') or low.startswith('task'):
            step_shots.append(f)
        else:
            other_shots.append(f)
    viewport_shots.sort(key=lambda x: (viewport_order.get(x.lower(), 99), natural_key(x)))
    step_shots.sort(key=natural_key)
    other_shots.sort(key=natural_key)
    return viewport_shots + step_shots + other_shots


def describe_shot(filename):
    base = os.path.splitext(filename)[0]
    low = base.lower()
    known = {
        '960x600-initial': ('视口基准', '960×600 默认基准态'),
        '960x600-collapsed': ('视口基准', '960×600 面板收起态'),
        '1280x800-wide': ('视口适配', '1280×800 高清宽屏视口'),
        '760x600-narrow': ('视口适配', '760×600 窄屏收起视口'),
        '1_960x600_default': ('视口基准', '960×600 默认态（基准视口）'),
        '2_960x600_collapsed': ('视口基准', '960×600 面板收起态'),
        '3_1280x800_hd': ('视口适配', '1280×800 高清学习机视口'),
        '4_1024x768_4to3': ('视口适配', '1024×768 4:3 兼容视口'),
    }
    if low in known:
        return known[low]
    if 'report' in low or 'summary' in low:
        return ('报告终态', base)
    if 'wrong' in low or 'error' in low or 'fail' in low:
        return ('试错纠偏', base)
    if 'acclimat' in low or 'wait' in low or 'mid' in low:
        return ('关键中间态', base)
    if low.startswith('step') or low.startswith('task'):
        return ('步骤过程态', base)
    return ('过程截图', base)


def badge_colors(tag):
    palette = {
        '视口基准': ((239, 246, 255), (59, 130, 246), (29, 78, 216)),
        '视口适配': ((240, 253, 250), (20, 184, 166), (15, 118, 110)),
        '关键中间态': ((255, 247, 237), (249, 115, 22), (194, 65, 12)),
        '试错纠偏': ((254, 242, 242), (239, 68, 68), (185, 28, 28)),
        '报告终态': ((240, 253, 244), (34, 197, 94), (21, 128, 61)),
        '步骤过程态': ((245, 243, 255), (139, 92, 246), (109, 40, 217)),
    }
    return palette.get(tag, ((241, 245, 249), (148, 163, 184), (51, 65, 85)))


def main():
    parser = argparse.ArgumentParser(description='生成全流程 UX 与中间态视觉复核拼图板')
    parser.add_argument('exp_id', help='实验 ID（对应 reports/<exp_id>/shots）')
    parser.add_argument('--shots-dir', default='', help='截图目录（默认 reports/<exp_id>/shots）')
    parser.add_argument('--out', default='', help='输出 PNG 路径（默认 reports/<exp_id>/ux-review-sheet.png）')
    parser.add_argument('--audit-json', default='', help='可选 runtime-audit.json 路径')
    parser.add_argument('--only', default='', help='可选逗号分隔的文件名白名单（仅拼装当次运行产生的截图）')
    args = parser.parse_args()

    shots_dir = os.path.abspath(args.shots_dir or os.path.join(ROOT_DIR, 'reports', args.exp_id, 'shots'))
    if not os.path.isdir(shots_dir):
        print('SKIP: 找不到截图目录 %s' % shots_dir)
        sys.exit(0)

    only_set = set(x.strip() for x in args.only.split(',') if x.strip()) if args.only else None
    png_files = sort_shot_files([
        f for f in os.listdir(shots_dir)
        if f.lower().endswith('.png')
        and os.path.isfile(os.path.join(shots_dir, f))
        and (only_set is None or f in only_set)
    ])
    if not png_files:
        print('SKIP: %s 中无 PNG 截图' % shots_dir)
        sys.exit(0)

    # 读取可选 content.json 标题
    title_name = args.exp_id
    content_path = os.path.join(ROOT_DIR, 'resources', args.exp_id, 'content.json')
    if os.path.isfile(content_path):
        try:
            with open(content_path, 'r', encoding='utf-8') as f:
                c = json.load(f)
            title_name = (c.get('meta') or {}).get('title') or args.exp_id
        except Exception:
            pass

    # 读取可选 runtime-audit.json 连续哨兵汇总
    audit_path = args.audit_json or os.path.join(ROOT_DIR, 'reports', args.exp_id, 'runtime-audit.json')
    audit_data = None
    if audit_path and os.path.isfile(audit_path):
        try:
            with open(audit_path, 'r', encoding='utf-8') as f:
                audit_data = json.load(f)
        except Exception:
            audit_data = None

    out_path = os.path.abspath(args.out or os.path.join(ROOT_DIR, 'reports', args.exp_id, 'ux-review-sheet.png'))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    cols = 3 if len(png_files) >= 7 else max(1, min(len(png_files), 2))
    rows = int(math.ceil(len(png_files) / float(cols)))

    card_w = 520
    preview_w = 496
    preview_h = 310  # 1.6:1 exact match for 960x600
    card_h = preview_h + 62
    gap = 20
    pad = 28
    header_h = 118
    footer_h = 42

    sheet_w = pad * 2 + cols * card_w + (cols - 1) * gap
    sheet_h = header_h + rows * card_h + (rows - 1) * gap + pad + footer_h

    canvas = Image.new('RGB', (sheet_w, sheet_h), (242, 248, 254))
    draw = ImageDraw.Draw(canvas)

    f_title = load_font(22)
    f_sub = load_font(13)
    f_badge = load_font(12)
    f_card_title = load_font(14)
    f_card_meta = load_font(11)

    # Header bar
    draw.rectangle([0, 0, sheet_w, header_h - 10], fill=(255, 255, 255))
    draw.line([0, header_h - 10, sheet_w, header_h - 10], fill=(214, 228, 245), width=1)

    header_title = '全流程 UX 与中间态视觉复核板 · %s (%s)' % (title_name, args.exp_id)
    draw.text((pad, 16), header_title, fill=(11, 18, 36), font=f_title)

    if audit_data:
        ux_v = len(audit_data.get('uxViolations') or [])
        br = audit_data.get('bridge') or {}
        br_v = len(br.get('violations') or [])
        frames = audit_data.get('framesScanned', 0)
        jitter = audit_data.get('maxSafeJitterPx', 0)
        tracks = br.get('trackTotal', 0)
        rc_str = '通过' if (br.get('reportCloseTested') and br.get('reportClosePass')) else ('未测' if not br.get('reportCloseTested') else '失败')
        sub_line = (
            '截图总数: %d 张  |  连续哨兵巡检: %d 帧  |  安全区最大抖动: %spx  |  '
            'UX违规: %d  |  全流程埋点: %d 条 (违规 %d / 报告页防误报414: %s)'
            % (len(png_files), frames, jitter, ux_v, tracks, br_v, rc_str)
        )
        all_ok = (ux_v == 0 and br_v == 0)
        pill_text = 'AUTO-AUDIT PASS' if all_ok else 'AUTO-AUDIT FAIL'
        pill_bg = (220, 252, 231) if all_ok else (254, 226, 226)
        pill_bd = (34, 197, 94) if all_ok else (239, 68, 68)
        pill_fg = (21, 128, 61) if all_ok else (185, 28, 28)
        pb = draw.textbbox((0, 0), pill_text, font=f_badge)
        pw_pill = (pb[2] - pb[0]) + 20
        draw.rounded_rectangle([sheet_w - pad - pw_pill, 18, sheet_w - pad, 42], radius=12, fill=pill_bg, outline=pill_bd)
        draw.text((sheet_w - pad - pw_pill + 10, 23), pill_text, fill=pill_fg, font=f_badge)
    else:
        sub_line = '截图总数: %d 张  |  覆盖 4 视口基线 + 全流程步骤/中间态/纠偏态/报告单' % len(png_files)

    draw.text((pad, 48), sub_line, fill=(71, 85, 105), font=f_sub)

    # Spec checklist strip (aligned with specs/task-experiment-design/SKILL.md)
    draw.rounded_rectangle([pad, 72, sheet_w - pad, 97], radius=6, fill=(239, 246, 255), outline=(147, 197, 253))
    draw.text(
        (pad + 10, 77),
        '设计规范复核重点（specs/task-experiment-design）：零标签/胶囊重叠 · 零安全区垂直抖动 · Toast单行居中距按钮≥12px · 器材与观察标注零裁切 · 任务栏纯净单活动卡',
        fill=(30, 64, 175),
        font=f_badge,
    )

    for idx, fname in enumerate(png_files):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (card_w + gap)
        y0 = header_h + r * (card_h + gap)
        x1 = x0 + card_w
        y1 = y0 + card_h

        draw.rounded_rectangle([x0, y0, x1, y1], radius=12, fill=(255, 255, 255), outline=(214, 226, 240), width=1)

        px0 = x0 + (card_w - preview_w) // 2
        py0 = y0 + 10
        draw.rectangle([px0, py0, px0 + preview_w, py0 + preview_h], fill=(248, 250, 252), outline=(226, 232, 240), width=1)

        fpath = os.path.join(shots_dir, fname)
        dim_str = ''
        try:
            im = Image.open(fpath).convert('RGB')
            iw, ih = im.size
            dim_str = '%d×%d' % (iw, ih)
            scale = min(preview_w / float(iw), preview_h / float(ih))
            tw = max(1, int(round(iw * scale)))
            th = max(1, int(round(ih * scale)))
            resized = im.resize((tw, th), Image.LANCZOS)
            ox = px0 + (preview_w - tw) // 2
            oy = py0 + (preview_h - th) // 2
            canvas.paste(resized, (ox, oy))
        except Exception as e:
            draw.text((px0 + 16, py0 + preview_h // 2 - 8), '截图读取失败: %s' % e, fill=(220, 38, 38), font=f_card_meta)

        tag, caption = describe_shot(fname)
        bg_c, bd_c, fg_c = badge_colors(tag)
        tb = draw.textbbox((0, 0), tag, font=f_badge)
        tw_tag = (tb[2] - tb[0]) + 14

        ty = py0 + preview_h + 10
        draw.rounded_rectangle([px0, ty, px0 + tw_tag, ty + 20], radius=6, fill=bg_c, outline=bd_c)
        draw.text((px0 + 7, ty + 3), tag, fill=fg_c, font=f_badge)

        title_x = px0 + tw_tag + 8
        draw.text((title_x, ty + 2), '#%d  %s' % (idx + 1, caption), fill=(15, 23, 42), font=f_card_title)
        draw.text((px0, ty + 24), '%s   ·   %s' % (fname, dim_str), fill=(100, 116, 139), font=f_card_meta)

    footer_y = sheet_h - footer_h + 10
    draw.text(
        (pad, footer_y),
        '由 tools/make-ux-review-sheet.py 自动拼装；配合 reports/%s/one-click-review.md 完成交付前一屏视觉终核' % args.exp_id,
        fill=(100, 116, 139),
        font=f_badge,
    )

    canvas.save(out_path, 'PNG', optimize=True)
    print('UX_REVIEW_SHEET=%s (shots=%d)' % (out_path, len(png_files)))
    sys.exit(0)


if __name__ == '__main__':
    main()
