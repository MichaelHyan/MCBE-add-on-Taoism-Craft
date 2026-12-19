#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen_storage_names.py —— 生成 Taoism_B/scripts/storage_names.js

为什么需要这个文件
    JS 脚本读不到 .lang 文件。物品栏里的名字由引擎查 lang 显示，
    但脚本自建的界面（随身储物、附魔编辑器）只能靠自己带的常量表。
    storage_names.js 就是从 zh_CN.lang 抽出来的名字表。

抽取规则
    1. 只取 item.* 与 entity.* 的 name 键
    2. 值只取第一行（lang 里 \\n 是字面反斜杠+n）
    3. 剥离 § 颜色码
    4. 键名去掉 item. 前缀与 .name 后缀，得到 typeId

位置
    本脚本属于 other/ 下的生成工具，
    产出固定写到模组内容 Taoism_B/scripts/storage_names.js。

用法
    python other/gen_storage_names.py

何时需要重跑
    zh_CN.lang 增删改物品名之后。
"""

import io
import os
import re
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# other/ 的上一级才是项目根
BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANG = os.path.join(BASE, "Taoism_R", "texts", "zh_CN.lang")
OUT = os.path.join(BASE, "Taoism_B", "scripts", "storage_names.js")

# § 后面跟一个字符，是 Bedrock 颜色码
COLOR_RE = re.compile(r"\u00a7.")


def read_lang(path):
    if not os.path.isfile(path):
        raise SystemExit("[fail] 找不到 " + path)
    raw = open(path, "rb").read()
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as e:
        raise SystemExit("[fail] zh_CN.lang 不是合法 UTF-8: %s" % e)
    return text.replace("\r\n", "\n").replace("\r", "\n")


def first_line(value):
    """lang 里换行是字面 \\n（反斜杠+n），不是真实换行。"""
    s = value.replace("\\\\n", "\n")     # 先处理转义的 \\
    s = s.replace("\\n", "\n")           # 主用这个
    return s.split("\n")[0].strip()


def clean(value):
    s = first_line(value)
    s = COLOR_RE.sub("", s)
    return s.strip()


def parse(text):
    """返回 {typeId: 名字}"""
    names = {}
    for line in text.split("\n"):
        s = line.strip()
        if not s or s.startswith("#") or s.startswith("//"):
            continue
        if "=" not in s:
            continue
        key, value = s.split("=", 1)
        key = key.strip()

        # item.spawn_egg.entity.<实体id>.name -> <实体id>_spawn_egg
        # 自定义实体键带命名空间：item.spawn_egg.entity.entity:goose.name
        # 原版实体键不带：item.spawn_egg.entity.zombie.name
        m = re.match(r"^item\.spawn_egg\.entity\.(.+)\.name$", key)
        if m:
            raw_id = m.group(1)
            if ":" not in raw_id:
                raw_id = "minecraft:" + raw_id
            type_id = raw_id + "_spawn_egg"
            name = clean(value)
            if name:
                names[type_id] = name
            continue

        # item.items:xxx.name -> items:xxx
        m = re.match(r"^item\.([^.]+(?::[^.]+)?)\.name$", key)
        if m:
            type_id = m.group(1)
            if type_id.startswith("spawn_egg."):
                continue
            name = clean(value)
            if name:
                names[type_id] = name
            continue

        # item.items:xxx -> items:xxx（不带 .name 的写法）
        m = re.match(r"^item\.([a-z_]+:[a-zA-Z0-9_]+)$", key)
        if m and not key.startswith("item.spawn_egg"):
            type_id = m.group(1)
            name = clean(value)
            if name and type_id not in names:
                names[type_id] = name
            continue

        # entity.entity:xxx.name -> entity:xxx
        m = re.match(r"^entity\.([^.]+(?::[^.]+)?)\.name$", key)
        if m:
            type_id = m.group(1)
            name = clean(value)
            if name:
                names[type_id] = name
            continue

    return names


def emit(names):
    lines = []
    lines.append("// 由 Taoism_R/texts/zh_CN.lang 自动生成，勿手动改。")
    lines.append("// 只取名字第一行，已剥离颜色码；后续 lore 不在表里。")
    lines.append("// 重新生成：python other/gen_storage_names.py")
    lines.append("export const NAMES = {")
    for k in sorted(names):
        v = names[k].replace("\\", "\\\\").replace('"', '\\"')
        lines.append('  "%s": "%s",' % (k, v))
    lines.append("};")
    lines.append("")
    return "\n".join(lines)


def main():
    text = read_lang(LANG)
    names = parse(text)

    if not names:
        raise SystemExit("[fail] 未从 zh_CN.lang 解析出任何名字")

    content = emit(names)

    d = os.path.dirname(OUT)
    if d:
        os.makedirs(d, exist_ok=True)

    # 与项目惯例一致：CRLF
    with io.open(OUT, "w", encoding="utf-8", newline="") as f:
        f.write(content.replace("\n", "\r\n"))

    print("[ok] 生成 %s" % os.path.relpath(OUT, BASE).replace("\\", "/"))
    print("     条目数: %d" % len(names))

    # 关键项自检
    for k in ["items:pack_private", "items:pack_public", "items:guide", "items:sword_t", "items:talisman_k"]:
        print("     %-24s %s" % (k, names.get(k, "缺失")))

    # 未取到名字的物品，提示
    items_dir = os.path.join(BASE, "Taoism_B", "items")
    if os.path.isdir(items_dir):
        missing = []
        for fn in sorted(os.listdir(items_dir)):
            if not fn.endswith(".json"):
                continue
            try:
                import json
                j = json.load(io.open(os.path.join(items_dir, fn), encoding="utf-8"))
                ident = j["minecraft:item"]["description"]["identifier"]
            except Exception:
                continue
            if ident not in names:
                missing.append(ident)
        if missing:
            print("\n[warn] 有物品定义但无名字（会显示为 ID）: %d 个" % len(missing))
            for m in missing[:20]:
                print("       " + m)
            if len(missing) > 20:
                print("       ... 其余 %d 个" % (len(missing) - 20))


if __name__ == "__main__":
    main()