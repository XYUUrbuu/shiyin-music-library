# -*- coding: utf-8 -*-
"""生成应用图标 app.ico (深色唱片 + 音符)。"""
from PIL import Image, ImageDraw, ImageFont
import os, math

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app.ico")


def rounded(draw, box, r, fill):
    draw.rounded_rectangle(box, radius=r, fill=fill)


def make_icon(size=256):
    S = size * 8  # 超采样, 缩小后更平滑
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # 背景: 圆角方 + 渐变(手绘渐变)
    grad = Image.new("RGBA", (S, S))
    gp = grad.load()
    c1 = (124, 107, 255)
    c2 = (86, 156, 214)
    for y in range(S):
        t = y / max(1, S - 1)
        for_x = c1[0] + (c2[0] - c1[0]) * t
        for_y = c1[1] + (c2[1] - c1[1]) * t
        for_z = c1[2] + (c2[2] - c1[2]) * t
        for x in range(S):
            gp[x, y] = (int(for_x), int(for_y), int(for_z), 255)
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=int(S * 0.22), fill=255)
    im.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(im)

    # 唱片: 黑色圆盘 + 沟槽
    cx = cy = S / 2
    R = S * 0.345
    d.ellipse([cx - R, cy - R, cx + R, cy + R], fill=(24, 22, 34, 255))
    for i in range(1, 7):
        rr = R * (1 - i * 0.085)
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr],
                  outline=(66, 62, 88, 190), width=max(1, int(S * 0.006)))
    # 高光弧
    d.arc([cx - R, cy - R, cx + R, cy + R], start=205, end=290,
          fill=(255, 255, 255, 70), width=max(2, int(S * 0.016)))

    # 中心标签
    lr = R * 0.30
    d.ellipse([cx - lr, cy - lr, cx + lr, cy + lr], fill=(124, 107, 255, 255))
    # 中心孔
    hr = R * 0.075
    d.ellipse([cx - hr, cy - hr, cx + hr, cy + hr], fill=(24, 22, 34, 255))

    # 音符 (右上角, 浮在唱片边缘外)
    n = S * 0.072
    nx, ny = cx + R * 0.62, cy - R * 0.72
    # 符头 (旋转的椭圆)
    head = Image.new("RGBA", (int(n * 2.4), int(n * 2.4)), (0, 0, 0, 0))
    hd = ImageDraw.Draw(head)
    hd.ellipse([0, 0, int(n * 2.0), int(n * 1.25)], fill=(255, 255, 255, 255))
    head = head.rotate(-20, resample=Image.BICUBIC, expand=True)
    im.alpha_composite(head, (int(nx - n * 1.0), int(ny)))
    # 符干
    d.rectangle([nx + n * 0.90, ny - n * 0.34, nx + n * 1.04, ny + n * 0.55],
                fill=(255, 255, 255, 255))
    # 符尾
    d.arc([nx + n * 0.16, ny - n * 1.15, nx + n * 1.18, ny - n * 0.22],
          start=250, end=20, fill=(255, 255, 255, 255), width=max(2, int(S * 0.020)))

    return im.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    base = make_icon(256)
    sizes = [16, 24, 32, 48, 64, 128, 256]
    imgs = [base.resize((s, s), Image.LANCZOS) for s in sizes]
    imgs[-1].save(OUT, format="ICO", sizes=[(s, s) for s in sizes], append_images=imgs[:-1])
    print("已生成", OUT, os.path.getsize(OUT), "bytes")
