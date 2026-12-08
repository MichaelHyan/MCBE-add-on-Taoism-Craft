# -*- coding: utf-8 -*-
"""
gen_readme_texture.py —— 生成 readme 的特殊备份（合成表图片改为资源包物品贴图）

背景：
    other/readme_modify.md 里有 67 处引用 crafting-table/xxx.png。
    该目录不在资源包内，游戏读不到，这些条目在道术档案里没有图标。

本脚本生成 other/readme_modify_texture.md：
    把 crafting-table/xxx.png 全部换写成资源包内真实存在的贴图路径
    （Taoism_R/textures/...），使游戏内能正常显示图标。
    原文件 readme_modify.md 不改动。

映射规则（按优先级）：
    1. 同名贴图：在 textures/items、accessory、ny、construction、fanart
       里找与 crafting-table 文件名完全相同的 png
    2. 别名表：文件名对不上、但语义对应同一物品的，用手写表转换

别名依据（均已核对资源包与语言键）：
    pilla.png / pillb.png  -> items/pill        大还丹 / 小还丹共用图标
    txpb.png               -> items/txp         符箓卷轴
    shield_q.png           -> items/shield      乾坤圈
    hy.png                 -> items/phase       浑仪（真实物品是 items:phase）
    temple1.png            -> construction/unit_j   道观建筑单元
    helmet_*/chestplate_*/leggings_*/boots_* -> accessory/同名
                          饰品贴图位于 textures/accessory 而非 items

用法：
    python other/gen_readme_texture.py            # 生成
    python other/gen_readme_texture.py --check    # 只统计，不写文件
"""

import io
import os
import re
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(BASE, 'other', 'readme_modify.md')
DST = os.path.join(BASE, 'other', 'readme_modify_texture.md')
RP = os.path.join(BASE, 'Taoism_R')

# crafting-table 图片行
CT_RE = re.compile(r'^crafting-table[/\\](.+\.png)$', re.I)

# 扫描的资源包贴图子目录（顺序即优先级）
TEX_SUBS = ('items', 'accessory', 'ny', 'construction', 'fanart')

# 手写别名表：crafting-table 文件名 -> 资源包贴图相对路径（不含扩展名）
ALIAS = {
    # 丹药：大还丹 / 小还丹 共用 items:pill 图标
    'pilla.png': 'textures/items/pill',
    'pillb.png': 'textures/items/pill',
    # 符箓卷轴使用 txp 图标
    'txpb.png': 'textures/items/txp',
    # 乾坤圈
    'shield_q.png': 'textures/items/shield',
    # 浑仪（真实物品 items:phase）
    'hy.png': 'textures/items/phase',
    # 道馆：使用道观建筑单元图标
    'temple1.png': 'textures/construction/unit_j',
    # 饰品：贴图在 accessory 目录
    'helmet_d.png': 'textures/accessory/helmet_d',
    'helmet_a.png': 'textures/accessory/helmet_a',
    'helmet_b.png': 'textures/accessory/helmet_b',
    'helmet_c.png': 'textures/accessory/helmet_c',
    'chestplate_a.png': 'textures/accessory/chestplate_a',
    'chestplate_b.png': 'textures/accessory/chestplate_b',
    'chestplate_c.png': 'textures/accessory/chestplate_c',
    'leggings_a.png': 'textures/accessory/leggings_a',
    'leggings_b.png': 'textures/accessory/leggings_b',
    'leggings_c.png': 'textures/accessory/leggings_c',
    'boots_a.png': 'textures/accessory/boots_a',
    'boots_b.png': 'textures/accessory/boots_b',
    'boots_c.png': 'textures/accessory/boots_c',
}


def scan_textures():
    """返回 {子目录: set(文件名)}"""
    out = {}
    for sub in TEX_SUBS:
        d = os.path.join(RP, 'textures', sub)
        out[sub] = set(f for f in os.listdir(d) if f.lower().endswith('.png')) if os.path.isdir(d) else set()
    return out


def resolve(name, avail):
    """把 crafting-table 文件名换算成资源包贴图路径（不含扩展名）。返回 (路径, 方式)"""
    base = name.split('/')[-1].split('\\')[-1]

    # 1. 同名
    for sub in TEX_SUBS:
        if base in avail[sub]:
            return 'textures/%s/%s' % (sub, base[:-4]), '同名'

    # 2. 别名
    tgt = ALIAS.get(base)
    if tgt:
        p = os.path.join(RP, tgt.replace('/', os.sep) + '.png')
        if os.path.isfile(p):
            return tgt, '别名'
        return None, '别名目标缺失'

    return None, '未命中'


def main(argv):
    check = '--check' in argv

    if not os.path.isfile(SRC):
        print('[ERR] 找不到数据源: %s' % SRC)
        return 2

    raw = io.open(SRC, encoding='utf-8', newline='').read()
    eol = '\r\n' if '\r\n' in raw else '\n'
    lines = raw.replace('\r\n', '\n').split('\n')

    avail = scan_textures()
    print('[INFO] 资源包贴图库存:')
    for sub in TEX_SUBS:
        print('       %-13s %d 张' % (sub, len(avail[sub])))
    print()

    out_lines = []
    stat = {'same': 0, 'alias': 0, 'miss': 0}
    details = []

    for i, ln in enumerate(lines, 1):
        s = ln.strip()
        m = CT_RE.match(s)
        if not m:
            out_lines.append(ln)
            continue

        name = m.group(1)
        target, how = resolve(name, avail)

        if target:
            newline = 'Taoism_R/' + target + '.png'
            out_lines.append(newline)
            if how == '同名':
                stat['same'] += 1
            else:
                stat['alias'] += 1
            details.append((i, 'crafting-table/' + name, newline, how))
        else:
            out_lines.append(ln)
            stat['miss'] += 1
            details.append((i, 'crafting-table/' + name, '(保持原样)', how))

    total = stat['same'] + stat['alias'] + stat['miss']
    print('[INFO] crafting-table 引用共 %d 处' % total)
    print('       同名映射 %d / 别名映射 %d / 未命中 %d'
          % (stat['same'], stat['alias'], stat['miss']))
    print()

    print('=== 别名映射明细 ===')
    for i, old, new, how in details:
        if how == '别名':
            print('  行%-5d %-34s -> %s' % (i, old, new))
    print()

    if stat['miss']:
        print('=== 未映射明细（保持原样）===')
        for i, old, new, how in details:
            if new == '(保持原样)':
                print('  行%-5d %-34s %s' % (i, old, how))
        print()

    if check:
        print('[CHECK] 未写入文件。')
        return 0

    body = eol.join(out_lines)
    with io.open(DST, 'w', encoding='utf-8', newline='') as f:
        f.write(body)

    size = os.path.getsize(DST)
    print('[OK] 已写入 %s (%.1f KB)' % (DST, size / 1024.0))
    print('[INFO] 原文件未改动: %s' % SRC)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))