# -*- coding: utf-8 -*-
"""
patch_guide_lang.py —— 为 5 个语言文件补充「道术档案」交互按钮文案

键名：addon.guide.dossier
用途：entity:guide 空手交互项的 interact_text

特性：
    - 保留原文件的行尾形态（CRLF / LF），不做全量重排，不加 BOM
    - 幂等：已存在则跳过
    - 新增行统一追加在文件末尾

用法：
    python other/patch_guide_lang.py
    python other/patch_guide_lang.py --check
"""

import io
import os
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LANG_DIR = os.path.join(BASE, 'Taoism_R', 'texts')
KEY = 'addon.guide.dossier'

TEXTS = {
    'zh_CN.lang': '道术档案',
    'en_US.lang': 'Taoism Dossier',
    'en_UK.lang': 'Taoism Dossier',
    'fr_FR.lang': 'Dossier Taoiste',
    'ru_RU.lang': 'Даосское досье',
}


def patch(path, value, check):
    if not os.path.isfile(path):
        print('[WARN] 缺少语言文件: %s' % os.path.basename(path))
        return 0

    raw = io.open(path, 'rb').read()
    text = raw.decode('utf-8')
    name = os.path.basename(path)

    if KEY + '=' in text:
        print('[SKIP] %s 已存在 %s' % (name, KEY))
        return 0

    if check:
        print('[CHECK] %s 需要补充' % name)
        return 1

    # 行尾跟随原文件（bytes 比较）
    eol = '\r\n' if b'\r\n' in raw else '\n'

    body = text
    if body and not body.endswith('\n'):
        body += eol
    body += KEY + '=' + value + eol

    with io.open(path, 'wb') as f:
        f.write(body.encode('utf-8'))

    print('[OK] %s <- %s=%s' % (name, KEY, value))
    return 0


def main(argv):
    check = '--check' in argv
    pending = 0
    for name, value in TEXTS.items():
        pending += patch(os.path.join(LANG_DIR, name), value, check)
    if check:
        print('[CHECK] 待补充文件数: %d' % pending)
    else:
        print('[DONE] 语言键处理完成')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))