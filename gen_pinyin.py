# -*- coding: utf-8 -*-
"""生成前端拼音检索表 pinyin_map.js

为什么要在前端做一份?
  搜索要支持拼音首字母/全拼(很多人习惯打 zjl 找周杰伦), 但打包后的 EXE
  不想再依赖 pypinyin 这么大的库, 所以把「汉字 -> 拼音」的表预生成成静态 JS。
  覆盖 GB2312 全部 6763 个汉字(日常用字 99.9%), 新扫描进来的歌也能直接拼音搜。

运行:  D:/Python/python.exe gen_pinyin.py
"""
import json, os
from pypinyin import lazy_pinyin

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "pinyin_map.js")


def build():
    table = {}
    # GB2312 一级(3755) + 二级(3008) 汉字
    for hi in range(0xB0, 0xF8):
        for lo in range(0xA1, 0xFF):
            try:
                ch = bytes([hi, lo]).decode("gb2312")
            except UnicodeDecodeError:
                continue
            py = lazy_pinyin(ch, errors=lambda x: [""])[0]
            if py and py.isascii() and py.isalpha():
                table[ch] = py
    # 数据里出现过但不在 GB2312 的字(生僻字/异体字)补一遍
    songs = json.load(open(os.path.join(HERE, "songs.json"), encoding="utf-8"))["songs"]
    extra = set()
    for s in songs:
        for k in ("t", "a", "al", "fa"):
            for ch in (s.get(k) or ""):
                if "\u4e00" <= ch <= "\u9fff" and ch not in table:
                    extra.add(ch)
    for ch in sorted(extra):
        py = lazy_pinyin(ch, errors=lambda x: [""])[0]
        if py and py.isascii() and py.isalpha():
            table[ch] = py
    print("汉字 %d 个(其中生僻补充 %d)" % (len(table), len(extra)))

    body = json.dumps(table, ensure_ascii=False, separators=(",", ":"))
    js = ("/* 拾音 · 拼音检索表 (自动生成, 勿手改) 见 gen_pinyin.py */\n"
          "window.PY_CHARS=" + body + ";\n")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(js)
    print("写出 %s  %.1f KB" % (OUT, os.path.getsize(OUT) / 1024))


if __name__ == "__main__":
    build()
