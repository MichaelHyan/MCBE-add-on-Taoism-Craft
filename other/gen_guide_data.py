#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen_guide_data.py —— 把数据源 md 解析成 Taoism_B/scripts/guide_data.js

默认数据源：other/readme_modify_texture.md（特殊备份）
    该文件由 gen_readme_texture.py 生成，
    已把全部 crafting-table/ 图片换成资源包内真实存在的贴图路径，
    游戏内能正常显示图标。
    可用 --src 切回 other/readme_modify.md（原始版，合成表图无法显示）。

源文件每条条目形如（条目之间空一行）:

    序号
    标题
    描述（可多行）
    图片（可多行，或 none）
    上一级条目序号

解析规则:
    - 记录以「独占一行且前面是空行的数字」为起点（首条除外）
    - 记录末尾第一行是上一级条目序号
    - 紧在它前面的连续「图片行 / none 行」为图片
    - 其余部分为描述

图片处理:
    - 只保留 Taoism_R/textures/ 下的资源（资源包里取得到）
    - 其它前缀一律置空
    - 会校验文件真实存在，缺失则置空并告警

用法:
    python other/gen_guide_data.py                      # 用特殊备份生成
    python other/gen_guide_data.py --src readme_modify.md   # 用原始版生成
    python other/gen_guide_data.py --check              # 只统计，不写文件
"""

import io
import json
import os
import re
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_SRC = os.path.join(BASE, 'other', 'readme_modify_texture.md')
DST = os.path.join(BASE, 'Taoism_B', 'scripts', 'guide_data.js')
RP_ROOT = os.path.join(BASE, 'Taoism_R')

ID_RE = re.compile(r'^\d+$')
IMG_RE = re.compile(r'^[A-Za-z0-9_.\-]+[/\\].+\.png$', re.I)
NONE_RE = re.compile(r'^none$', re.I)

RP_PREFIX = 'Taoism_R/textures/'


# ---------------------------------------------------------------- 解析


def read_lines(path):
    with io.open(path, 'r', encoding='utf-8') as f:
        raw = f.read()
    if raw.startswith('\ufeff'):
        raw = raw[1:]
    raw = raw.replace('\r\n', '\n').replace('\r', '\n')
    return raw.split('\n')


def find_starts(lines):
    """返回每条记录起始行号。"""
    starts = []
    seen_content = False
    for i, ln in enumerate(lines):
        s = ln.strip()
        if not s:
            continue
        if not seen_content:
            # 文件第一条非空行
            if ID_RE.match(s):
                starts.append(i)
            seen_content = True
            continue
        if not ID_RE.match(s):
            continue
        if lines[i - 1].strip() != '':
            continue
        # 下一条非空行应当是标题，且不能又是纯数字
        j = i + 1
        while j < len(lines) and not lines[j].strip():
            j += 1
        if j >= len(lines):
            continue
        if ID_RE.match(lines[j].strip()):
            continue
        starts.append(i)
    return starts


def parse(path):
    lines = read_lines(path)
    starts = find_starts(lines)
    warn = []
    entries = []

    for k, start in enumerate(starts):
        end = starts[k + 1] if k + 1 < len(starts) else len(lines)
        block = lines[start:end]

        # 去掉尾部空行
        while block and not block[-1].strip():
            block.pop()
        if len(block) < 3:
            warn.append('第 %d 行起的条目内容过短，已跳过' % (start + 1))
            continue

        idx = int(block[0].strip())
        title = block[1].strip()
        body = block[2:]

        # 上一级条目序号 = 末尾数字行
        parent = None
        if body and ID_RE.match(body[-1].strip()):
            parent = int(body[-1].strip())
            body = body[:-1]
        else:
            warn.append('条目 %d 的上一级条目序号缺失' % idx)

        # 尾部连续图片行 / none 行
        while body and not body[-1].strip():
            body.pop()
        imgs = []
        while body:
            s = body[-1].strip()
            if NONE_RE.match(s) or IMG_RE.match(s):
                imgs.insert(0, s)
                body.pop()
                while body and not body[-1].strip():
                    body.pop()
            else:
                break

        while body and not body[-1].strip():
            body.pop()
        while body and not body[0].strip():
            body.pop(0)

        desc = '\n'.join(ln.rstrip() for ln in body)

        entry = {
            'i': idx,
            't': title,
            'd': desc,
            'img': pick_image(imgs, idx, warn),
            'p': parent,
        }
        entries.append(entry)

    entries.sort(key=lambda e: e['i'])
    return entries, warn


def pick_image(imgs, idx, warn):
    """把图片引用换算成资源包内的贴图路径（无扩展名），不可用返回 None。"""
    for raw in imgs:
        if NONE_RE.match(raw):
            continue
        p = raw.replace('\\', '/')
        if not p.startswith(RP_PREFIX):
            # 非资源包路径，界面上取不到
            continue
        rel = p[len(RP_PREFIX):]
        if not rel.lower().endswith('.png'):
            continue
        rel = rel[:-4]
        on_disk = os.path.join(RP_ROOT, 'textures', rel.replace('/', os.sep) + '.png')
        if not os.path.isfile(on_disk):
            warn.append('条目 %d 的图片不存在: %s' % (idx, p))
            continue
        return 'textures/' + rel
    return None


# ---------------------------------------------------------------- 输出


def js(v):
    return json.dumps(v, ensure_ascii=False)


def emit(entries, path, src_name):
    out = []
    out.append('// 由 other/gen_guide_data.py 自动生成，请勿手动修改。')
    out.append('// 数据源：other/%s' % src_name)
    out.append('// 字段：i 条目序号 / t 标题 / d 描述 / img 图标路径(可为 null) / p 上一级条目序号(可为 null)')
    out.append('export const ENTRIES = [')
    for e in entries:
        img = js(e['img']) if e['img'] else 'null'
        par = 'null' if e['p'] is None else str(e['p'])
        out.append('  {i:%d,t:%s,d:%s,img:%s,p:%s},'
                   % (e['i'], js(e['t']), js(e['d']), img, par))
    out.append('];')
    out.append('')
    with io.open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(out))


def main(argv):
    check = '--check' in argv

    src = DEFAULT_SRC
    for i, a in enumerate(argv):
        if a == '--src' and i + 1 < len(argv):
            src = os.path.join(BASE, 'other', argv[i + 1])

    if not os.path.isfile(src):
        print('[ERR] 找不到数据源: %s' % src)
        return 2

    entries, warn = parse(src)

    total = len(entries)
    with_img = sum(1 for e in entries if e['img'])
    with_par = sum(1 for e in entries if e['p'] is not None)
    ids = set(e['i'] for e in entries)
    orphan = [e['i'] for e in entries if e['p'] is not None and e['p'] not in ids]
    dup = total - len(ids)

    print('[INFO] 数据源: %s' % os.path.basename(src))
    print('[INFO] 解析条目: %d 条' % total)
    print('[INFO] 带图片: %d 条 / 有上一级条目: %d 条' % (with_img, with_par))
    if dup:
        print('[WARN] 存在重复条目序号 %d 个' % dup)
    if orphan:
        print('[WARN] 上一级条目序号指向不存在的条目: %s' % orphan)
    for w in warn:
        print('[WARN] %s' % w)

    longest = max((len(e['d']) for e in entries), default=0)
    print('[INFO] 最长描述: %d 字符' % longest)

    if check:
        print('[CHECK] 未写入文件。')
        return 0

    emit(entries, DST, os.path.basename(src))
    size = os.path.getsize(DST)
    print('[OK] 已写入 %s (%.1f KB)' % (DST, size / 1024.0))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))