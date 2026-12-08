# -*- coding: utf-8 -*-
"""
patch_guide_empty_hand.py —— 给 entity:guide 追加「空手打开道术档案」的交互项

重要教训（务必保留本注释）：
    「不加任何物品过滤」的交互项（只有 is_family=player）会覆盖实体上
    全部原有物品交互 —— 实测表现为：原有 276 条物品对话全部失效，
    只有空手和木棍还能响应。
    因此本脚本**绝不允许**生成无过滤的兜底交互项。

现在只写入一条，且带 has_equipment 过滤：

    has_equipment(hand)=minecraft:air + is_family=player   精确空手

    实测 minecraft:air 过滤器生效，空手可正常触发。

事件体（queue_command，不带前导斜杠）：
    scriptevent guide:touch
    脚本侧会再校验一次主手必须为空，双重保险。

放置位置：interactions 列表最末尾。
    带物品过滤，不会抢占任何原有交互。

幂等：先删除所有 event == guide_open_dossier 的旧项，再追加。

用法：
    python other/patch_guide_empty_hand.py
    python other/patch_guide_empty_hand.py --check
"""

import io
import json
import os
import shutil
import sys

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TARGET = os.path.join(BASE, 'Taoism_B', 'entities', 'guide.json')

EVENT_NAME = 'guide_open_dossier'
TEXT_KEY = 'addon.guide.dossier'

# queue_command 不带前导斜杠
COMMAND = 'scriptevent guide:touch'

PLAYER_COND = {
    'test': 'is_family',
    'subject': 'other',
    'value': 'player',
}

AIR_COND = {
    'test': 'has_equipment',
    'subject': 'other',
    'domain': 'hand',
    'value': 'minecraft:air',
}


def make_entry(conds):
    return {
        'on_interact': {
            'filters': {'all_of': conds},
            'event': EVENT_NAME,
        },
        'use_item': False,
        'interact_text': TEXT_KEY,
    }


# 只保留空手一条，必须带 has_equipment 过滤
ENTRIES = [
    make_entry([AIR_COND, PLAYER_COND]),
]

EVENT_BODY = {
    'queue_command': {
        'command': COMMAND,
        'target': 'self',
    }
}


def is_ours(entry):
    if not isinstance(entry, dict):
        return False
    on_int = entry.get('on_interact')
    if not isinstance(on_int, dict):
        return False
    return on_int.get('event') == EVENT_NAME


def check_no_unfiltered(entry):
    """确认交互项带 has_equipment 过滤，防止再次生成抢占型交互。"""
    conds = entry.get('on_interact', {}).get('filters', {}).get('all_of', [])
    for c in conds:
        if isinstance(c, dict) and c.get('test') == 'has_equipment':
            return True
    return False


def main(argv):
    check = '--check' in argv

    if not os.path.isfile(TARGET):
        print('[ERR] 找不到 %s' % TARGET)
        return 2

    with io.open(TARGET, 'r', encoding='utf-8') as f:
        data = json.load(f)

    ent = data.get('minecraft:entity')
    if not isinstance(ent, dict):
        print('[ERR] 未找到 minecraft:entity')
        return 2

    comps = ent.setdefault('components', {})
    events = ent.setdefault('events', {})

    interact = comps.get('minecraft:interact')
    if not isinstance(interact, dict) or not isinstance(interact.get('interactions'), list):
        print('[ERR] minecraft:interact 结构异常')
        return 2

    # 自检：绝不允许无过滤项
    for e in ENTRIES:
        if not check_no_unfiltered(e):
            print('[ERR] 生成项缺少 has_equipment 过滤，会抢占原有交互，已中止')
            return 2

    lst = interact['interactions']
    kept = [e for e in lst if not is_ours(e)]
    removed = len(lst) - len(kept)

    print('[INFO] 原有交互项: %d 条' % len(lst))
    print('[INFO] 清理本脚本旧项: %d 条' % removed)
    print('[INFO] 保留原有交互项: %d 条' % len(kept))
    print('[INFO] 将追加: 空手(minecraft:air)')
    print('[INFO] 事件体: %s' % json.dumps(EVENT_BODY, ensure_ascii=False))

    if check:
        print('[CHECK] 未写入。')
        return 0

    kept.extend(ENTRIES)
    interact['interactions'] = kept
    events[EVENT_NAME] = EVENT_BODY

    bak = TARGET + '.bak'
    shutil.copy2(TARGET, bak)

    with io.open(TARGET, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')

    print('[OK] 已写入 %s' % TARGET)
    print('[INFO] 交互项现为 %d 条（末 1 条为本功能新增，带物品过滤）' % len(kept))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))