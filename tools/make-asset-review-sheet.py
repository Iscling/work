#!/usr/bin/env python3
"""
AI 器材素材科学性复核拼图板生成器（落实教研审核红线 10）
用法: python3 tools/make-asset-review-sheet.py <experiment-id> [--out <output.png>]
"""
import argparse
import json
import math
import os
import sys

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    pip_cmd = "python -m pip install pillow" if os.name == "nt" else "python3 -m pip install pillow"
    sys.stderr.write(
        "[环境未就绪] 缺少 Python 图像处理库 Pillow (PIL)，无法生成红线 10 素材复核拼图板。\n"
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


def wrap_text(draw, text, font, max_width, max_lines=3):
    text = str(text or '').strip()
    if not text:
        return ['']
    lines = []
    cur = ''
    for ch in text:
        cand = cur + ch
        bbox = draw.textbbox((0, 0), cand, font=font)
        if bbox[2] - bbox[0] <= max_width or not cur:
            cur = cand
        else:
            lines.append(cur)
            cur = ch
            if len(lines) >= max_lines - 1:
                break
    if cur:
        lines.append(cur)
    # Truncate last line if overflow
    if len(lines) == max_lines:
        last = lines[-1]
        if len(''.join(lines)) < len(text):
            while last:
                cand = last + '…'
                bbox = draw.textbbox((0, 0), cand, font=font)
                if bbox[2] - bbox[0] <= max_width:
                    lines[-1] = cand
                    break
                last = last[:-1]
    return lines


def make_checkerboard(w, h, cell=12):
    bg = Image.new('RGB', (w, h), (244, 247, 251))
    draw = ImageDraw.Draw(bg)
    c1 = (246, 249, 253)
    c2 = (232, 238, 246)
    for y in range(0, h, cell):
        for x in range(0, w, cell):
            col = c1 if ((x // cell) + (y // cell)) % 2 == 0 else c2
            draw.rectangle([x, y, min(x + cell - 1, w - 1), min(y + cell - 1, h - 1)], fill=col)
    return bg


def main():
    parser = argparse.ArgumentParser(description='生成 AI 器材素材科学复核拼图板')
    parser.add_argument('exp_id', help='实验 ID（对应 resources/<exp_id>）')
    parser.add_argument('--out', default='', help='可选输出 PNG 路径')
    args = parser.parse_args()

    res_dir = os.path.join(ROOT_DIR, 'resources', args.exp_id)
    content_path = os.path.join(res_dir, 'content.json')
    if not os.path.exists(content_path):
        print('ERROR: 找不到 %s' % content_path, file=sys.stderr)
        sys.exit(2)

    with open(content_path, 'r', encoding='utf-8') as f:
        content = json.load(f)

    meta = content.get('meta') or {}
    assets_list = content.get('equipmentAssets') or []
    if meta.get('visualMode') == 'schematic-only' or not assets_list:
        print('SKIP: %s 为纯示意图模式或无写实器材清单，无需生成素材核验板' % args.exp_id)
        sys.exit(0)

    out_path = os.path.abspath(args.out or os.path.join(ROOT_DIR, 'reports', args.exp_id, 'assets-review-sheet.png'))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    cols = 3 if len(assets_list) >= 5 else max(1, min(len(assets_list), 2))
    rows = int(math.ceil(len(assets_list) / float(cols)))

    card_w = 420
    card_h = 340
    preview_h = 204
    gap = 20
    pad = 28
    header_h = 112
    footer_h = 44

    sheet_w = pad * 2 + cols * card_w + (cols - 1) * gap
    sheet_h = header_h + rows * card_h + (rows - 1) * gap + pad + footer_h

    canvas = Image.new('RGB', (sheet_w, sheet_h), (242, 248, 254))
    draw = ImageDraw.Draw(canvas)

    f_title = load_font(22)
    f_sub = load_font(13)
    f_badge = load_font(12)
    f_card_title = load_font(15)
    f_card_meta = load_font(12)
    f_spec = load_font(12)

    # Header bar
    draw.rectangle([0, 0, sheet_w, header_h - 10], fill=(255, 255, 255))
    draw.line([0, header_h - 10, sheet_w, header_h - 10], fill=(214, 228, 245), width=1)

    title_str = 'AI 器材素材科学复核拼图板 · %s (%s)' % (meta.get('title', args.exp_id), args.exp_id)
    draw.text((pad, 16), title_str, fill=(11, 18, 36), font=f_title)

    perspectives = sorted(set(str(a.get('perspective', '?')) for a in assets_list))
    grade_str = meta.get('gradeBand', '未标注学段')
    subj_str = meta.get('subject', '未标注学科')
    sub_str = '学科/学段: %s / %s   |   素材总数: %d 件   |   声明视角: %s' % (
        subj_str, grade_str, len(assets_list), ', '.join(perspectives)
    )
    draw.text((pad, 48), sub_str, fill=(71, 85, 105), font=f_sub)

    # Redline 10 alert strip
    draw.rounded_rectangle([pad, 70, sheet_w - pad, 95], radius=6, fill=(255, 247, 237), outline=(251, 146, 60))
    draw.text(
        (pad + 10, 75),
        '教研红线 10 核验项：器材形制与用途 / 棕色避光滴瓶与液位 / 生物取材部位 / 同框比例与光影 / 方向把手一致 / 零AI伪影与白边',
        fill=(154, 52, 18),
        font=f_badge,
    )

    assets_dir = os.path.join(res_dir, 'assets')
    missing = 0

    for idx, item in enumerate(assets_list):
        r = idx // cols
        c = idx % cols
        x0 = pad + c * (card_w + gap)
        y0 = header_h + r * (card_h + gap)
        x1 = x0 + card_w
        y1 = y0 + card_h

        # Card surface
        draw.rounded_rectangle([x0, y0, x1, y1], radius=12, fill=(255, 255, 255), outline=(214, 226, 240), width=1)

        # Checkerboard preview zone
        px0, py0 = x0 + 12, y0 + 12
        pw, ph = card_w - 24, preview_h
        checker = make_checkerboard(pw, ph, cell=12)
        canvas.paste(checker, (px0, py0))
        draw.rectangle([px0, py0, px0 + pw, py0 + ph], outline=(226, 232, 240), width=1)

        asset_name = item.get('asset', '')
        asset_path = os.path.join(assets_dir, asset_name)
        meta_line = ''
        if os.path.exists(asset_path):
            size_kb = os.path.getsize(asset_path) / 1024.0
            try:
                im = Image.open(asset_path).convert('RGBA')
                iw, ih = im.size
                scale = min((pw - 24) / float(iw), (ph - 24) / float(ih), 1.0)
                tw = max(1, int(round(iw * scale)))
                th = max(1, int(round(ih * scale)))
                resized = im.resize((tw, th), Image.LANCZOS)
                ox = px0 + (pw - tw) // 2
                oy = py0 + (ph - th) // 2
                canvas.paste(resized, (ox, oy), resized)
                meta_line = '%s  ·  %d×%d px  ·  %.1f KB' % (asset_name, iw, ih, size_kb)
            except Exception as e:
                missing += 1
                draw.text((px0 + 16, py0 + ph // 2 - 8), '图片读取失败: %s' % e, fill=(220, 38, 38), font=f_card_meta)
                meta_line = '%s  ·  读取失败' % asset_name
        else:
            missing += 1
            draw.text((px0 + 16, py0 + ph // 2 - 8), '缺失素材文件: %s' % asset_name, fill=(220, 38, 38), font=f_card_title)
            meta_line = '%s  ·  MISSING' % asset_name

        # Perspective badge in top-right of preview
        persp = str(item.get('perspective', '?'))
        p_bbox = draw.textbbox((0, 0), persp, font=f_badge)
        pb_w = (p_bbox[2] - p_bbox[0]) + 16
        pb_x0 = px0 + pw - pb_w - 8
        pb_y0 = py0 + 8
        draw.rounded_rectangle([pb_x0, pb_y0, pb_x0 + pb_w, pb_y0 + 22], radius=6, fill=(239, 246, 255), outline=(59, 130, 246))
        draw.text((pb_x0 + 8, pb_y0 + 4), persp, fill=(29, 78, 216), font=f_badge)

        # Text info below preview
        ty = py0 + ph + 12
        name_line = '#%d  %s' % (idx + 1, item.get('name', item.get('id', '')))
        wrapped_name = wrap_text(draw, name_line, f_card_title, card_w - 24, max_lines=1)
        draw.text((x0 + 12, ty), wrapped_name[0], fill=(15, 23, 42), font=f_card_title)

        draw.text((x0 + 12, ty + 23), meta_line, fill=(100, 116, 139), font=f_card_meta)

        spec_lines = wrap_text(draw, '形制规格：' + str(item.get('spec', '')), f_spec, card_w - 24, max_lines=3)
        for li, sline in enumerate(spec_lines):
            draw.text((x0 + 12, ty + 45 + li * 18), sline, fill=(51, 65, 85), font=f_spec)

    # Footer
    footer_y = sheet_h - footer_h + 10
    draw.text(
        (pad, footer_y),
        '棋盘格用于检查透明抠图与白边残留；复核通过前严禁直接上线（依据 specs/equipment-realism-standard.md & specs/pedagogy-and-qa-standard.md）',
        fill=(100, 116, 139),
        font=f_badge,
    )

    canvas.save(out_path, 'PNG', optimize=True)
    print('ASSET_REVIEW_SHEET=%s (assets=%d, missing=%d)' % (out_path, len(assets_list), missing))
    sys.exit(1 if missing > 0 else 0)


if __name__ == '__main__':
    main()
