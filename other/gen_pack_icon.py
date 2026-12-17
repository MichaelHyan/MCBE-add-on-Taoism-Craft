# -*- coding: utf-8 -*-
"""生成两个包的 pack_icon.png。

流程：
1. 读取 Taoism_B / Taoism_R 的 manifest.json 里 header.version（如 [6,0,0]）；
2. 把版本号画到 other/pack_icon.png（符箓底图）右下角（方块像素字、无衬底）；
3. 输出覆盖 Taoism_B/pack_icon.png 与 Taoism_R/pack_icon.png。

用法：python other/gen_pack_icon.py
"""
import json
import os

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE_ICON = os.path.join(ROOT, "other", "pack_icon.png")
PACK_DIRS = ["Taoism_B", "Taoism_R"]
OUT_SIZE = 256

FONT_CANDIDATES = [
    r"C:/Windows/Fonts/msyhbd.ttc",
    r"C:/Windows/Fonts/msyh.ttc",
    r"C:/Windows/Fonts/simhei.ttf",
    r"C:/Windows/Fonts/arialbd.ttf",
]

TEXT_FILL = (255, 226, 150, 255)
TEXT_STROKE = (24, 18, 14, 255)


def read_version(pack_dir):
    """取 manifest 的 header.version，返回形如 6.0.0 的字符串。"""
    path = os.path.join(ROOT, pack_dir, "manifest.json")
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    ver = data.get("header", {}).get("version", [0, 0, 0])
    if isinstance(ver, list):
        return ".".join(str(v) for v in ver)
    return str(ver)


def load_font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    print("警告：没找到可用字体，版本文字可能显示为方块")
    return ImageFont.load_default()


def render_pixel_text(text, target_h, small_size=11):
    """用小字号画文字，再整数倍 NEAREST 放大 -> 方块像素风。"""
    font = load_font(small_size)
    tmp = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)
    bbox = d.textbbox((0, 0), text, font=font, stroke_width=1)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]

    canvas = Image.new("RGBA", (w + 2, h + 2), (0, 0, 0, 0))
    cd = ImageDraw.Draw(canvas)
    cd.text((1 - bbox[0], 1 - bbox[1]), text, font=font,
            fill=TEXT_FILL, stroke_width=1, stroke_fill=TEXT_STROKE)

    scale = max(2, int(round(target_h / canvas.height)))
    return canvas.resize((canvas.width * scale, canvas.height * scale),
                         Image.NEAREST)


def build_icon(version, base_path=BASE_ICON, size=OUT_SIZE):
    """把 version 画到 base 图标右下角，返回 RGBA 图。"""
    base = Image.open(base_path).convert("RGBA")

    # 按有效内容裁剪后再等比放大，避免透明边浪费面积
    crop = base.crop(base.getbbox())
    target_h = int(size * 0.94)
    ratio = target_h / crop.height
    crop = crop.resize((max(1, int(crop.width * ratio)), target_h), Image.LANCZOS)

    icon = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    icon.alpha_composite(crop, ((size - crop.width) // 2, (size - target_h) // 2))

    # 右下角版本文字（无衬底，仅描边保证可读）
    txt = render_pixel_text(version, size * 0.20)
    margin_x, margin_y = int(size * 0.04), int(size * 0.04)
    icon.alpha_composite(txt, (size - txt.width - margin_x,
                               size - txt.height - margin_y))
    return icon


def main():
    if not os.path.exists(BASE_ICON):
        raise SystemExit("缺少底图：%s" % BASE_ICON)

    for pack_dir in PACK_DIRS:
        version = read_version(pack_dir)
        icon = build_icon(version)
        out_path = os.path.join(ROOT, pack_dir, "pack_icon.png")
        icon.save(out_path)
        print("[%s] v%s -> %s" % (pack_dir, version, out_path))


if __name__ == "__main__":
    main()