"""把一张 2×2 的黑白毛笔素材图切成四个透明底的小图，给界面当蒙版用。

用法：
    python tools/cut_ui_sheet.py 素材图.png 输出目录 左上名 右上名 左下名 右下名

例子（项目里现有的八个素材就是这样切出来的）：
    python tools/cut_ui_sheet.py prototype/public/art/ui/ui-a.png prototype/public/art/ui blot blade seal heart
    python tools/cut_ui_sheet.py prototype/public/art/ui/ui-b.png prototype/public/art/ui enso splat stroke slash

要求素材图是纯白底、纯黑墨，四个图形各占一个象限且互不接触。需要 Pillow：pip install pillow
"""
import os
import sys

from PIL import Image


def cut(sheet: str, out_dir: str, names: list[str]) -> None:
    os.makedirs(out_dir, exist_ok=True)
    im = Image.open(sheet).convert("L")
    w, h = im.size
    quads = [(0, 0, w // 2, h // 2), (w // 2, 0, w, h // 2), (0, h // 2, w // 2, h), (w // 2, h // 2, w, h)]
    for name, box in zip(names, quads):
        q = im.crop(box)
        # 亮度转成透明度：白色变透明，黑色变不透明，中间的灰度拉开对比
        alpha = q.point(lambda v: 255 if v < 60 else 0 if v > 225 else int((225 - v) * 255 / 165))
        bbox = alpha.point(lambda v: 255 if v > 24 else 0).getbbox()
        if bbox is None:
            print(f"{name}: 这个象限是空的，跳过")
            continue
        alpha = alpha.crop(bbox)
        pad = 6
        out = Image.new("RGBA", (alpha.width + pad * 2, alpha.height + pad * 2), (0, 0, 0, 0))
        black = Image.new("RGBA", alpha.size, (0, 0, 0, 255))
        black.putalpha(alpha)
        out.paste(black, (pad, pad))
        if max(out.size) > 640:
            r = 640 / max(out.size)
            out = out.resize((round(out.width * r), round(out.height * r)), Image.LANCZOS)
        path = os.path.join(out_dir, name + ".png")
        out.save(path, optimize=True)
        print(f"{name}: {out.size[0]}x{out.size[1]} -> {path}")


if __name__ == "__main__":
    if len(sys.argv) != 7:
        print(__doc__)
        sys.exit(1)
    cut(sys.argv[1], sys.argv[2], sys.argv[3:7])
