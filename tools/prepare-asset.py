#!/usr/bin/env python3
"""
写实棚拍实验器材透明抠图与 WebP/PNG 压缩工具（离线零网络，依赖 Pillow + 可选 cwebp）

用法:
  python3 tools/prepare-asset.py --in raw.png --out out.webp --mode opaque --max-size 520
  python3 tools/prepare-asset.py --in raw_glass.png --out out.webp --mode glass --max-size 440

模式说明:
  opaque : 实心不透明器材（土壤袋、黑纸板、鼠妇标本、解剖刀、落叶堆等）
           使用边缘连通泛洪去纯白底 + 柔和边缘抗锯齿羽化，完整保留主体内部浅色高光！
  glass  : 透明玻璃/半透器材（烧杯、培养皿、透明玻璃板）
           基于像素亮度/饱和度计算物理玻璃透明度，玻璃边缘高光与折射自然透出白底！
  rect   : 矩形满幅纹理素材（如铺满实验盒内的湿土层，不抠白底，仅裁边压缩）
"""
import argparse
import os
import subprocess
import sys
from collections import deque

try:
    from PIL import Image
except ImportError:
    pip_cmd = "python -m pip install pillow" if os.name == "nt" else "python3 -m pip install pillow"
    sys.stderr.write(
        "[环境未就绪] 缺少 Python 图像处理库 Pillow (PIL)，无法执行写实器材透明抠图。\n"
        "请先执行安装命令：\n"
        "  %s\n"
        "（安装后可运行 npm run doctor 检查全套环境是否就绪）\n" % pip_cmd
    )
    sys.exit(2)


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
            try:
                subprocess.run(["cwebp", "-q", str(quality), tmp_png, "-o", out_path], check=True)
            except FileNotFoundError:
                if os.path.exists(tmp_png):
                    os.remove(tmp_png)
                pip_cmd = "python -m pip install --upgrade pillow" if os.name == "nt" else "python3 -m pip install --upgrade pillow"
                sys.stderr.write(
                    "[环境未就绪] 当前 Pillow 未启用 WebP 编码且系统未安装 cwebp，无法导出 .webp 素材。\n"
                    "请任选以下一种方式修复：\n"
                    "  1) 升级 Pillow（自带 libwebp）：%s\n"
                    "  2) 安装系统 cwebp 工具：macOS 执行 brew install webp / Ubuntu 执行 sudo apt-get install -y webp\n" % pip_cmd
                )
                sys.exit(2)
            finally:
                if os.path.exists(tmp_png):
                    os.remove(tmp_png)
    else:
        img.save(out_path, format="PNG", optimize=True)


def main():
    parser = argparse.ArgumentParser(description="棚拍实验器材抠图与压缩工具")
    parser.add_argument("--in", dest="inp", required=True, help="原始图片路径")
    parser.add_argument("--out", dest="out", required=True, help="输出透明 WebP/PNG 路径")
    parser.add_argument("--mode", choices=["opaque", "glass", "rect"], default="opaque")
    parser.add_argument("--max-size", type=int, default=480, help="最大边像素（@2x 推荐 320-640）")
    parser.add_argument("--tol", type=int, default=24, help="纯白背景容差（默认 24）")
    parser.add_argument("--quality", type=int, default=86, help="WebP 压缩质量（默认 86）")
    args = parser.parse_args()

    img = Image.open(args.inp)
    if args.mode == "opaque":
        out_img = crop_to_content(remove_white_opaque(img, tol=args.tol), pad=6)
    elif args.mode == "glass":
        out_img = crop_to_content(remove_white_glass(img, tol=min(18, args.tol)), pad=6)
    else:
        out_img = img.convert("RGBA")

    w, h = out_img.size
    if max(w, h) > args.max_size:
        scale = args.max_size / float(max(w, h))
        nw = max(1, int(round(w * scale)))
        nh = max(1, int(round(h * scale)))
        out_img = out_img.resize((nw, nh), Image.Resampling.LANCZOS)

    save_output(out_img, args.out, quality=args.quality)
    kb = os.path.getsize(args.out) / 1024.0
    print(f"OK {args.out} ({out_img.size[0]}x{out_img.size[1]}, {kb:.1f} KB, mode={args.mode})")


if __name__ == "__main__":
    main()
