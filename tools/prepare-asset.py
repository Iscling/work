#!/usr/bin/env python3
"""
写实棚拍实验器材透明抠图、环拍序列帧合图、显微圆形视野裁剪与 WebP/PNG 压缩工具（离线零网络，依赖 Pillow + 可选 cwebp）

用法:
  python3 tools/prepare-asset.py --in raw.png --out out.webp --mode opaque --max-size 520
  python3 tools/prepare-asset.py --in raw_glass.png --out out.webp --mode glass --max-size 440
  python3 tools/prepare-asset.py --in frames_dir/ --out turntable.webp --mode turntable --frame-size 360
  python3 tools/prepare-asset.py --in raw_micro.jpg --out micro.webp --mode micro-fov --max-size 512

模式说明:
  opaque    : 实心不透明器材（土壤袋、黑纸板、鼠妇标本、解剖刀、落叶堆等）
              使用边缘连通泛洪去纯白底 + 柔和边缘抗锯齿羽化，完整保留主体内部浅色高光！
  glass     : 透明玻璃/半透器材（烧杯、培养皿、透明玻璃板）
              基于像素亮度/饱和度计算物理玻璃透明度，玻璃边缘高光与折射自然透出白底！
  rect      : 矩形满幅纹理素材（如铺满实验盒内的湿土层，不抠白底，仅裁边压缩）
  turntable : 多角度环拍序列帧（目录或逗号分隔文件列表）
              统一去白底、对齐全局包围盒中心与统一正方形帧尺寸（--frame-size，默认 360），
              打包为横向精灵条带 WebP/PNG，并同步输出 <out>.meta.json！
  micro-fov : 显微镜真实圆形视野（居中裁切为正方形 + 2px 抗锯齿羽化圆形透明遮罩，默认 --max-size 512）
"""
import argparse
import json
import math
import os
import re
import subprocess
import sys
from collections import deque
from PIL import Image

LANCZOS = getattr(Image, "Resampling", Image).LANCZOS
TURNTABLE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def is_bg_pixel(r, g, b, tol=22, sat_tol=18):
    hi = max(r, g, b)
    lo = min(r, g, b)
    return hi >= (255 - tol) and (hi - lo) <= sat_tol


def remove_white_opaque(img, tol=26, feather=24):
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    visited = [[False] * w for _ in range(h)]
    q = deque()

    # 从四条外边界所有接近纯白的像素启动连通泛洪，避免误删物体内部白色高光/标签
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, a = px[x, y]
            if a == 0 or is_bg_pixel(r, g, b, tol=tol):
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y][x]:
                r, g, b, a = px[x, y]
                if a == 0 or is_bg_pixel(r, g, b, tol=tol):
                    visited[y][x] = True
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (255, 255, 255, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                r, g, b, a = px[nx, ny]
                if a == 0 or is_bg_pixel(r, g, b, tol=tol):
                    visited[ny][nx] = True
                    q.append((nx, ny))

    # 边缘 2px 去白边防光晕羽化（defringe）
    for _ in range(2):
        edge_updates = []
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                has_trans = (
                    px[x - 1, y][3] == 0 or px[x + 1, y][3] == 0 or
                    px[x, y - 1][3] == 0 or px[x, y + 1][3] == 0
                )
                if not has_trans:
                    continue
                hi = max(r, g, b)
                lo = min(r, g, b)
                sat = hi - lo
                luma = 0.299 * r + 0.587 * g + 0.114 * b
                if luma > (255 - tol - feather) and sat < 34:
                    # 按距离白底的远近平滑衰减透明度，并稍微还原前景色去白雾
                    ratio = max(0.0, min(1.0, (255.0 - luma) / float(tol + feather)))
                    new_a = int(a * (ratio ** 1.35))
                    if new_a < 18:
                        edge_updates.append((x, y, (r, g, b, 0)))
                    else:
                        # 轻微反解白底混合
                        inv = max(0.25, new_a / 255.0)
                        nr = max(0, min(255, int((r - 255 * (1.0 - inv)) / inv)))
                        ng = max(0, min(255, int((g - 255 * (1.0 - inv)) / inv)))
                        nb = max(0, min(255, int((b - 255 * (1.0 - inv)) / inv)))
                        edge_updates.append((x, y, (nr, ng, nb, new_a)))
        for x, y, val in edge_updates:
            px[x, y] = val

    return rgba


def remove_white_glass(img, tol=16):
    """玻璃器材专用抠图：先边缘泛洪去除外围纯白背景，再对内部极浅白区做半透保留玻璃通透感"""
    rgba = remove_white_opaque(img, tol=tol, feather=18)
    w, h = rgba.size
    px = rgba.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            hi = max(r, g, b)
            lo = min(r, g, b)
            sat = hi - lo
            luma = 0.299 * r + 0.587 * g + 0.114 * b
            # 玻璃内部纯亮区半透明化（保留玻璃反光与蓝色折射边，不完全变实心白）
            if luma > 224 and sat < 24:
                # 越接近纯白越透明，但最低保留 28/255 反光膜质感
                t = (255.0 - luma) / 31.0
                new_a = int(a * (0.14 + 0.86 * max(0.0, min(1.0, t))))
                px[x, y] = (r, g, b, max(24, min(255, new_a)))
    return rgba


def crop_to_content(rgba, pad=6):
    bbox = rgba.getbbox()
    if not bbox:
        return rgba
    x0, y0, x1, y1 = bbox
    w, h = rgba.size
    x0 = max(0, x0 - pad)
    y0 = max(0, y0 - pad)
    x1 = min(w, x1 + pad)
    y1 = min(h, y1 + pad)
    return rgba.crop((x0, y0, x1, y1))


def natural_sort_key(text):
    return [int(tok) if tok.isdigit() else tok.lower() for tok in re.split(r"(\d+)", text)]


def resolve_turntable_inputs(inp_arg):
    """解析 turntable 模式输入：支持目录扫描或逗号分隔文件列表"""
    if os.path.isdir(inp_arg):
        files = []
        for name in os.listdir(inp_arg):
            if name.startswith("."):
                continue
            ext = os.path.splitext(name)[1].lower()
            if ext in TURNTABLE_EXTS:
                full = os.path.join(inp_arg, name)
                if os.path.isfile(full):
                    files.append(full)
        files.sort(key=lambda p: natural_sort_key(os.path.basename(p)))
        return files

    parts = [p.strip() for p in inp_arg.split(",") if p.strip()]
    return parts


def build_turntable_strip(frame_paths, frame_size=360, tol=24):
    """将多角度帧统一去白底、按全局包围盒中心对齐并打包为横向精灵条带"""
    if not frame_paths:
        raise ValueError("turntable 模式未找到任何有效帧图片")

    cleaned = []
    bboxes = []
    orig_sizes = set()
    for path in frame_paths:
        if not os.path.isfile(path):
            raise FileNotFoundError(f"找不到序列帧文件: {path}")
        with Image.open(path) as im:
            rgba = remove_white_opaque(im, tol=tol)
            orig_sizes.add(rgba.size)
            cleaned.append(rgba)
            bboxes.append(rgba.getbbox())

    valid_bboxes = [b for b in bboxes if b is not None]
    tiles = []

    if len(orig_sizes) == 1 and valid_bboxes:
        # 所有帧分辨率一致：使用跨帧全局并集包围盒中心与尺寸，杜绝旋转时画面抖动/呼吸缩放
        ux0 = min(b[0] for b in valid_bboxes)
        uy0 = min(b[1] for b in valid_bboxes)
        ux1 = max(b[2] for b in valid_bboxes)
        uy1 = max(b[3] for b in valid_bboxes)
        uw = max(1, ux1 - ux0)
        uh = max(1, uy1 - uy0)
        ucx = (ux0 + ux1) / 2.0
        ucy = (uy0 + uy1) / 2.0
        side = max(1, int(math.ceil(max(uw, uh) * 1.06)))
        half = side / 2.0
        sx0 = int(round(ucx - half))
        sy0 = int(round(ucy - half))

        for rgba in cleaned:
            canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
            canvas.paste(rgba, (-sx0, -sy0))
            tile = canvas.resize((frame_size, frame_size), LANCZOS)
            tiles.append(tile)
    else:
        # 帧分辨率不一致：各自裁紧后按全局最大边统一缩放居中，保持比例一致
        cropped = [
            rgba.crop(bbox) if bbox else Image.new("RGBA", (1, 1), (0, 0, 0, 0))
            for rgba, bbox in zip(cleaned, bboxes)
        ]
        max_span = max(max(c.size[0], c.size[1]) for c in cropped)
        target_inner = max(1, int(round(frame_size * 0.94)))
        scale = target_inner / float(max(1, max_span))

        for c in cropped:
            nw = max(1, int(round(c.size[0] * scale)))
            nh = max(1, int(round(c.size[1] * scale)))
            resized = c.resize((nw, nh), LANCZOS)
            tile = Image.new("RGBA", (frame_size, frame_size), (0, 0, 0, 0))
            ox = (frame_size - nw) // 2
            oy = (frame_size - nh) // 2
            tile.paste(resized, (ox, oy), resized)
            tiles.append(tile)

    frame_count = len(tiles)
    strip = Image.new("RGBA", (frame_size * frame_count, frame_size), (0, 0, 0, 0))
    for idx, tile in enumerate(tiles):
        strip.paste(tile, (idx * frame_size, 0), tile)

    meta = {
        "frameCount": frame_count,
        "frameWidth": frame_size,
        "frameHeight": frame_size,
        "stripWidth": frame_size * frame_count,
        "stripHeight": frame_size,
        "mode": "turntable"
    }
    return strip, meta


def make_micro_fov(img, max_size=512, feather_px=2.0):
    """显微镜圆形视野裁切：居中裁正方形 + 2px 抗锯齿羽化圆形透明遮罩"""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    sq = rgba.crop((left, top, left + side, top + side))

    if side > max_size:
        sq = sq.resize((max_size, max_size), LANCZOS)

    size = sq.size[0]
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    outer_r = size / 2.0
    inner_r = max(0.0, outer_r - float(feather_px))

    # 生成抗锯齿平滑羽化圆形遮罩并叠加到现有 Alpha 通道
    src_alpha = sq.getchannel("A").tobytes()
    out_alpha = bytearray(size * size)
    idx = 0
    for y in range(size):
        dy = y - cy
        dy2 = dy * dy
        for x in range(size):
            dx = x - cx
            dist = math.sqrt(dx * dx + dy2)
            if dist <= inner_r:
                out_alpha[idx] = src_alpha[idx]
            elif dist >= outer_r:
                out_alpha[idx] = 0
            else:
                t = (outer_r - dist) / float(feather_px)
                smooth = t * t * (3.0 - 2.0 * t)
                out_alpha[idx] = int(round(src_alpha[idx] * smooth))
            idx += 1

    sq.putalpha(Image.frombytes("L", (size, size), bytes(out_alpha)))
    return sq


def save_output(img, out_path, quality=86):
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    ext = os.path.splitext(out_path)[1].lower()
    if ext == ".webp":
        # 优先使用 Pillow WebP（支持透明通道与高压缩率）
        try:
            img.save(out_path, format="WEBP", quality=quality, method=6)
            return
        except Exception:
            tmp_png = out_path + ".tmp.png"
            img.save(tmp_png, format="PNG", optimize=True)
            subprocess.run(["cwebp", "-q", str(quality), tmp_png, "-o", out_path], check=True)
            os.remove(tmp_png)
    else:
        img.save(out_path, format="PNG", optimize=True)


def main():
    parser = argparse.ArgumentParser(description="棚拍实验器材抠图、环拍精灵图、显微视野与压缩工具")
    parser.add_argument("--in", dest="inp", required=True, help="原始图片路径（turntable 模式支持目录或逗号分隔文件列表）")
    parser.add_argument("--out", dest="out", required=True, help="输出透明 WebP/PNG 路径")
    parser.add_argument(
        "--mode",
        choices=["opaque", "glass", "rect", "turntable", "micro-fov"],
        default="opaque"
    )
    parser.add_argument("--max-size", type=int, default=None, help="最大边像素（默认 480，micro-fov 模式默认 512）")
    parser.add_argument("--frame-size", type=int, default=360, help="turntable 模式单帧正方形边长（默认 360）")
    parser.add_argument("--tol", type=int, default=24, help="纯白背景容差（默认 24）")
    parser.add_argument("--quality", type=int, default=86, help="WebP 压缩质量（默认 86）")
    args = parser.parse_args()

    if args.mode == "turntable":
        frame_paths = resolve_turntable_inputs(args.inp)
        strip, meta = build_turntable_strip(frame_paths, frame_size=args.frame_size, tol=args.tol)
        save_output(strip, args.out, quality=args.quality)
        meta_path = args.out + ".meta.json"
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
            f.write("\n")
        kb = os.path.getsize(args.out) / 1024.0
        print(
            f"OK {args.out} ({strip.size[0]}x{strip.size[1]}, {meta['frameCount']} frames @ "
            f"{meta['frameWidth']}x{meta['frameHeight']}, {kb:.1f} KB, mode=turntable, meta={meta_path})"
        )
        return

    max_size = args.max_size if args.max_size is not None else (512 if args.mode == "micro-fov" else 480)

    img = Image.open(args.inp)
    if args.mode == "opaque":
        out_img = crop_to_content(remove_white_opaque(img, tol=args.tol), pad=6)
    elif args.mode == "glass":
        out_img = crop_to_content(remove_white_glass(img, tol=min(18, args.tol)), pad=6)
    elif args.mode == "micro-fov":
        out_img = make_micro_fov(img, max_size=max_size, feather_px=2.0)
    else:
        out_img = img.convert("RGBA")

    if args.mode != "micro-fov":
        w, h = out_img.size
        if max(w, h) > max_size:
            scale = max_size / float(max(w, h))
            nw = max(1, int(round(w * scale)))
            nh = max(1, int(round(h * scale)))
            out_img = out_img.resize((nw, nh), LANCZOS)

    save_output(out_img, args.out, quality=args.quality)
    kb = os.path.getsize(args.out) / 1024.0
    print(f"OK {args.out} ({out_img.size[0]}x{out_img.size[1]}, {kb:.1f} KB, mode={args.mode})")


if __name__ == "__main__":
    main()
