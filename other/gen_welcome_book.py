# 由 other/gen_welcome_book.py 生成两个产物：
#   Taoism_B/loot_tables/books/wb_book.json       loot 表（minecraft:set_book_contents）
#   Taoism_B/structures/welcome_book.mcstructure   1x1x1 箱子，内含那本成书
# 数据源：Taoism_B/structures/templet.mcstructure 发光物品展示框(6362)里的《玄门初训》
#
# 为什么书内容不内联进命令：
#   34 页书的内联组件命令约 2899 字符。实测短命令（give @s items:guide、
#   手动的 2 页测试书）全部成功，而所有内联 34 页书的命令（脚本 runCommand、
#   player.runCommand、实体 queue_command）全部失败——这是 Bedrock 单条命令
#   长度上限导致的，与物品名、命名空间、方括号语法无关。
#   所以书内容必须放在命令之外，脚本只发极短命令：
#     1. loot give <目标> loot loot_tables/books/wb_book.json
#     2. structure load welcome_book <x> <y> <z>，随后清箱让书掉落
#
# 用法：python other/gen_welcome_book.py
import json, struct, os

# ---------------------------------------------------------------- mcstructure 读取
class R:
    def __init__(s, b, i=0):
        s.b = b; s.i = i
    def u1(s):
        v = s.b[s.i]; s.i += 1; return v
    def i1(s):
        v = struct.unpack_from("<b", s.b, s.i)[0]; s.i += 1; return v
    def i2(s):
        v = struct.unpack_from("<h", s.b, s.i)[0]; s.i += 2; return v
    def u2(s):
        v = struct.unpack_from("<H", s.b, s.i)[0]; s.i += 2; return v
    def i4(s):
        v = struct.unpack_from("<i", s.b, s.i)[0]; s.i += 4; return v
    def i8(s):
        v = struct.unpack_from("<q", s.b, s.i)[0]; s.i += 8; return v
    def f4(s):
        v = struct.unpack_from("<f", s.b, s.i)[0]; s.i += 4; return v
    def f8(s):
        v = struct.unpack_from("<d", s.b, s.i)[0]; s.i += 8; return v
    def s(s):
        n = s.u2(); v = s.b[s.i:s.i+n].decode("utf-8", "replace"); s.i += n; return v

def payload(r, t):
    if t == 1: return r.i1()
    if t == 2: return r.i2()
    if t == 3: return r.i4()
    if t == 4: return r.i8()
    if t == 5: return r.f4()
    if t == 6: return r.f8()
    if t == 7:
        n = r.i4(); v = list(r.b[r.i:r.i+n]); r.i += n; return v
    if t == 8: return r.s()
    if t == 9:
        et = r.u1(); n = r.i4(); return [payload(r, et) for _ in range(n)]
    if t == 10:
        d = {}
        while True:
            tt = r.u1()
            if tt == 0: break
            nm = r.s()
            d[nm] = payload(r, tt)
        return d
    if t == 11:
        n = r.i4(); v = list(struct.unpack_from("<" + "i"*n, r.b, r.i)); r.i += 4*n; return v
    if t == 12:
        n = r.i4(); v = list(struct.unpack_from("<" + "q"*n, r.b, r.i)); r.i += 8*n; return v
    raise ValueError("tag %d at %d" % (t, r.i))

def load(path):
    b = open(path, "rb").read()
    r = R(b)
    tt = r.u1(); r.s()
    return payload(r, tt)

# ---------------------------------------------------------------- NBT 编码（小端）
def enc_str(s):
    d = s.encode("utf-8")
    return struct.pack("<H", len(d)) + d

def enc(t, v):
    """compound: {name: (type, value)}；list: (elemType, [items])"""
    if t == 1: return struct.pack("<b", v)
    if t == 2: return struct.pack("<h", v)
    if t == 3: return struct.pack("<i", v)
    if t == 4: return struct.pack("<q", v)
    if t == 5: return struct.pack("<f", v)
    if t == 6: return struct.pack("<d", v)
    if t == 8: return enc_str(v)
    if t == 9:
        et, items = v
        out = bytes([et]) + struct.pack("<i", len(items))
        for it in items:
            out += enc(et, it)
        return out
    if t == 10:
        out = b""
        for name, pair in v.items():
            t2, v2 = pair
            out += bytes([t2]) + enc_str(name) + enc(t2, v2)
        return out + b"\x00"
    raise ValueError("type %d" % t)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "Taoism_B", "structures", "templet.mcstructure")
OUT_LOOT = os.path.join(ROOT, "Taoism_B", "loot_tables", "books", "wb_book.json")
OUT_STRUCT = os.path.join(ROOT, "Taoism_B", "structures", "welcome_book.mcstructure")
IDX = "6362"   # 发光物品展示框

root = load(SRC)
be_src = root["structure"]["palette"]["default"]["block_position_data"][IDX]["block_entity_data"]
item_src = be_src["Item"]
tag_src = item_src.get("tag") or {}

title = tag_src.get("title", "")
author = tag_src.get("author", "")
xuid = tag_src.get("xuid", "")
pages = [p.get("text", "") for p in tag_src.get("pages", [])]

# ---------------------------------------------------------------- 1) loot 表
loot = {
    "pools": [{
        "rolls": 1,
        "entries": [{
            "type": "item",
            "name": "minecraft:written_book",
            "weight": 1,
            "functions": [{
                "function": "minecraft:set_book_contents",
                "author": author,
                "title": title,
                "pages": pages
            }]
        }]
    }]
}
os.makedirs(os.path.dirname(OUT_LOOT), exist_ok=True)
with open(OUT_LOOT, "w", encoding="utf-8", newline="\n") as f:
    json.dump(loot, f, ensure_ascii=False, indent=2)
    f.write("\n")

# ---------------------------------------------------------------- 2) 结构：1x1x1 箱子含书
def state_to_pair(v):
    if isinstance(v, bool): return (1, 1 if v else 0)
    if isinstance(v, int): return (3, v)
    return (8, str(v))

block_entry = {
    "name": (8, "minecraft:chest"),
    "states": (10, {"facing_direction": state_to_pair(2)}),
    "version": (3, 17959425),
}

book_tag = {
    "author": (8, author),
    "generation": (3, 0),
    "pages": (9, (10, [{"photoname": (8, ""), "text": (8, p)} for p in pages])),
    "title": (8, title),
    "xuid": (8, xuid),
}

item_entry = {
    "Name": (8, "minecraft:written_book"),
    "Count": (1, 1),
    "Damage": (2, 0),
    "Slot": (1, 0),
    "WasPickedUp": (1, 0),
    "tag": (10, book_tag),
}

chest_be = {
    "id": (8, "Chest"),
    "x": (3, 0),
    "y": (3, 0),
    "z": (3, 0),
    "Findable": (1, 0),
    "Items": (9, (10, [item_entry])),
}

structure = {
    "block_indices": (9, (9, [(3, [0]), (3, [-1])])),
    "entities": (9, (10, [])),
    "palette": (10, {
        "default": (10, {
            "block_palette": (9, (10, [block_entry])),
            "block_position_data": (10, {
                "0": (10, {"block_entity_data": (10, chest_be)})
            }),
        })
    }),
}

root_out = {
    "format_version": (3, 1),
    "size": (9, (3, [1, 1, 1])),
    "structure": (10, structure),
    "structure_world_origin": (9, (3, [0, 0, 0])),
}

data = bytes([10]) + enc_str("") + enc(10, root_out)
os.makedirs(os.path.dirname(OUT_STRUCT), exist_ok=True)
with open(OUT_STRUCT, "wb") as f:
    f.write(data)

# ---------------------------------------------------------------- 自检
chk = load(OUT_STRUCT)
chk_be = chk["structure"]["palette"]["default"]["block_position_data"]["0"]["block_entity_data"]
chk_item = chk_be["Items"][0]
print("loot   :", OUT_LOOT)
print("struct :", OUT_STRUCT, "| bytes", len(data))
print("title  :", title, "| author:", author)
print("pages  :", len(pages), "| chars:", sum(len(p) for p in pages))
print("verify : size", chk["size"],
      "| block", chk["structure"]["palette"]["default"]["block_palette"][0]["name"],
      "| item", chk_item["Name"],
      "| tag pages", len(chk_item["tag"]["pages"]))