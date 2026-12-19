#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen_rec_data.py —— 生成 Taoism_B/scripts/rec_data.js

读两份源文件：
    Taoism_B/lines/rec_list.md      回收价目表（背包里这些东西 -> 点数）
    Taoism_B/lines/rec_exchange.md  可兑换物品表（点数 -> 这些东西）

两份文件格式一致，每行一条：
    <物品id> <分值/点数>
规则：
    - 行首 # 或 // 为注释，空行跳过
    - 行内以最后一个空白切分
    - 物品 id 不含 ":" 时补 "minecraft:"
    - 重复 id 只取首次出现的
    - 缺文件时对应列表为空，不报错

产出（写入 Taoism_B/scripts/rec_data.js）：
    REC_LIST       回收价目 [[id, price], ...]
    REC_PRICE      回收查价 { id: price }
    EXCHANGE_LIST  可兑换物品 [[id, price], ...]（按源文件顺序）
    EXCHANGE_PRICE 兑换查价 { id: price }

用法：
    python other/gen_rec_data.py
    python other/gen_rec_data.py --dry-run
"""

import io
import os
import re
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REC_SRC = os.path.join(BASE, "Taoism_B", "lines", "rec_list.md")
EX_SRC = os.path.join(BASE, "Taoism_B", "lines", "rec_exchange.md")
OUT = os.path.join(BASE, "Taoism_B", "scripts", "rec_data.js")

LINE_RE = re.compile(r"^(\S+)\s+(-?\d+)$")


def parse(path):
    items = []
    seen = set()
    bad = []
    if not os.path.isfile(path):
        return items, bad
    with io.open(path, "r", encoding="utf-8") as f:
        for lineno, raw in enumerate(f, 1):
            line = raw.strip()
            if not line or line.startswith("#") or line.startswith("//"):
                continue
            m = LINE_RE.match(line)
            if not m:
                bad.append((lineno, line))
                continue
            item_id = m.group(1)
            price = int(m.group(2))
            if ":" not in item_id:
                item_id = "minecraft:" + item_id
            if item_id in seen:
                continue
            seen.add(item_id)
            items.append((item_id, price))
    return items, bad


def emit_pair(name, items):
    lines = []
    lines.append("export const %s = [" % name)
    for item_id, price in items:
        lines.append('  ["%s", %d],' % (item_id, price))
    lines.append("];")
    lines.append("")
    return lines


def emit_map(name, src_name):
    lines = []
    lines.append("export const %s = (function () {" % name)
    lines.append("  const m = {};")
    lines.append("  for (let i = 0; i < %s.length; i++) {" % src_name)
    lines.append("    m[%s[i][0]] = %s[i][1];" % (src_name, src_name))
    lines.append("  }")
    lines.append("  return m;")
    lines.append("})();")
    lines.append("")
    return lines


def emit(rec_items, ex_items):
    lines = []
    lines.append("// 由 other/gen_rec_data.py 自动生成，勿手动改。")
    lines.append("// 回收价目来源：Taoism_B/lines/rec_list.md")
    lines.append("// 兑换价目来源：Taoism_B/lines/rec_exchange.md")
    lines.append("// 重新生成：python other/gen_rec_data.py")
    lines.append("")
    lines.extend(emit_pair("REC_LIST", rec_items))
    lines.extend(emit_map("REC_PRICE", "REC_LIST"))
    lines.extend(emit_pair("EXCHANGE_LIST", ex_items))
    lines.extend(emit_map("EXCHANGE_PRICE", "EXCHANGE_LIST"))
    return "\n".join(lines)


def main():
    dry = "--dry-run" in sys.argv

    rec_items, rec_bad = parse(REC_SRC)
    ex_items, ex_bad = parse(EX_SRC)

    if not rec_items:
        raise SystemExit("[fail] 未从 rec_list.md 解析出任何条目")
    if not ex_items:
        print("[warn] rec_exchange.md 为空或不存在，兑换列表将为空")

    for lineno, line in rec_bad:
        print("[warn] rec_list.md 第 %d 行格式不符已跳过: %s" % (lineno, line))
    for lineno, line in ex_bad:
        print("[warn] rec_exchange.md 第 %d 行格式不符已跳过: %s" % (lineno, line))

    content = emit(rec_items, ex_items)

    if dry:
        print("[dry-run] 回收 %d 条 / 兑换 %d 条" % (len(rec_items), len(ex_items)))
        print(content[:1200])
        return

    d = os.path.dirname(OUT)
    if d:
        os.makedirs(d, exist_ok=True)

    with io.open(OUT, "w", encoding="utf-8", newline="") as f:
        f.write(content.replace("\n", "\r\n"))

    print("[ok] 生成 %s" % os.path.relpath(OUT, BASE).replace("\\", "/"))
    print("     回收 %d 条 / 兑换 %d 条" % (len(rec_items), len(ex_items)))


if __name__ == "__main__":
    main()