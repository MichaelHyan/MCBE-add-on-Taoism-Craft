#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generate_all.py —— 统一生成入口，一次跑完全部生成脚本

跑哪些（按顺序，后者可能依赖前者的产出）
    1. gen_readme_texture.py    other/readme_modify.md -> other/readme_modify_texture.md
    2. gen_guide_data.py        other/readme_modify_texture.md -> Taoism_B/scripts/guide_data.js
    3. gen_guide_interact.py    Taoism_B/lines/guide_interact.md -> Taoism_B/entities/guide.json
    4. gen_rec_data.py          Taoism_B/lines/rec_list.md (+rec_exchange.md) -> Taoism_B/scripts/rec_data.js
    5. gen_welcome_book.py      templet.mcstructure -> wb_book.json + welcome_book.mcstructure
    6. gen_storage_names.py     Taoism_R/texts/zh_CN.lang -> Taoism_B/scripts/storage_names.js
    7. gen_pack_icon.py         manifest 版本 -> Taoism_B / Taoism_R 的 pack_icon.png

为什么按这个顺序
    gen_guide_data.py 默认数据源是 gen_readme_texture.py 的产出，
    必须先跑前者，否则读到的还是旧的 md。

用法
    python other/generate_all.py            # 全部跑一遍
    python other/generate_all.py --list     # 只列出将执行的脚本，不运行
    python other/generate_all.py -k guide   # 只跑名字含 guide 的

约定
    每个脚本都是独立子进程执行，一个失败即中止并打印其输出。
    不打包、不写 dist，只更新模组内容里的生成产物。
"""

import os
import subprocess
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# (脚本文件名, 一句话说明)  顺序即执行顺序
STEPS = [
    ("gen_readme_texture.py", "生成 readme 特殊备份（合成表图换资源包贴图）"),
    ("gen_guide_data.py", "解析 md 生成 guide_data.js"),
    ("gen_guide_interact.py", "生成 guide.json 交互项与 say 事件"),
    ("gen_rec_data.py", "解析 md 生成 rec_data.js"),
    ("gen_welcome_book.py", "生成欢迎书 loot 表与结构"),
    ("gen_storage_names.py", "从语言文件生成 storage_names.js"),
    ("gen_pack_icon.py", "读 manifest 版本生成两个包的 pack_icon.png"),
]


def log(msg):
    try:
        print(msg)
    except UnicodeEncodeError:
        try:
            enc = sys.stdout.encoding or "utf-8"
            print(str(msg).encode(enc, "replace").decode(enc, "replace"))
        except Exception:
            pass


def run_step(name):
    path = os.path.join(BASE, "other", name)
    if not os.path.isfile(path):
        return False, "找不到脚本：" + path

    r = subprocess.run(
        [sys.executable, path],
        cwd=BASE,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    out = ((r.stdout or "") + (r.stderr or "")).replace("\ufffd", "")
    return r.returncode == 0, out


def main(argv):
    want_list = "--list" in argv
    keyword = ""
    if "-k" in argv:
        i = argv.index("-k")
        if i + 1 < len(argv):
            keyword = argv[i + 1].strip().lower()

    steps = STEPS
    if keyword:
        steps = [s for s in STEPS if keyword in s[0].lower()]
        if not steps:
            log("[fail] 没有匹配 \"%s\" 的脚本" % keyword)
            return 1

    if want_list:
        log("将执行 %d 个脚本：" % len(steps))
        for name, desc in steps:
            log("  %-24s %s" % (name, desc))
        return 0

    total = len(steps)
    failed = []

    for idx, (name, desc) in enumerate(steps, 1):
        log("")
        log("[%d/%d] %s —— %s" % (idx, total, name, desc))
        ok, out = run_step(name)

        for line in out.split("\n"):
            line = line.rstrip()
            if line.strip():
                log("    " + line)

        if not ok:
            log("[fail] %s 执行失败，已中止" % name)
            failed.append(name)
            break
        log("    [ok]")

    log("")
    if failed:
        log("==== 生成中止：%s ====" % ", ".join(failed))
        return 1

    log("==== 全部完成（%d 个脚本）====" % total)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))