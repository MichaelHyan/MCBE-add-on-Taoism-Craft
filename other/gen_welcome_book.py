# 由 other/gen_welcome_book.py 生成：
#   Taoism_B/scripts/welcome_book_data.js —— 《玄门初训》书页数据（title / author / pages）
# 数据源：Taoism_B/structures/templet.mcstructure 中
#         发光物品展示框(GlowItemFrame，block_position_data["6362"])里的成书。
#
# 书页不再走 loot table，而是由 scripts/onboarding.js 用
#   give @s written_book[written_book_content={...}]
# 直接发放。因此这里只导出数据模块，不生成 loot table / mcfunction。
import json, struct, sys, os

class R:
    def __init__(s, b, i=0):
        s.b=b; s.i=i
    def u1(s):
        v=s.b[s.i]; s.i+=1; return v
    def i1(s):
        v=struct.unpack_from("<b", s.b, s.i)[0]; s.i+=1; return v
    def i2(s):
        v=struct.unpack_from("<h", s.b, s.i)[0]; s.i+=2; return v
    def u2(s):
        v=struct.unpack_from("<H", s.b, s.i)[0]; s.i+=2; return v
    def i4(s):
        v=struct.unpack_from("<i", s.b, s.i)[0]; s.i+=4; return v
    def i8(s):
        v=struct.unpack_from("<q", s.b, s.i)[0]; s.i+=8; return v
    def f4(s):
        v=struct.unpack_from("<f", s.b, s.i)[0]; s.i+=4; return v
    def f8(s):
        v=struct.unpack_from("<d", s.b, s.i)[0]; s.i+=8; return v
    def s(s):
        n=s.u2(); v=s.b[s.i:s.i+n].decode("utf-8","replace"); s.i+=n; return v

def payload(r,t):
    if t==1: return r.i1()
    if t==2: return r.i2()
    if t==3: return r.i4()
    if t==4: return r.i8()
    if t==5: return r.f4()
    if t==6: return r.f8()
    if t==7:
        n=r.i4(); v=list(r.b[r.i:r.i+n]); r.i+=n; return v
    if t==8: return r.s()
    if t==9:
        et=r.u1(); n=r.i4(); return [payload(r,et) for _ in range(n)]
    if t==10:
        d={}
        while True:
            tt=r.u1()
            if tt==0: break
            nm=r.s()
            d[nm]=payload(r,tt)
        return d
    if t==11:
        n=r.i4(); v=list(struct.unpack_from("<"+"i"*n, r.b, r.i)); r.i+=4*n; return v
    if t==12:
        n=r.i4(); v=list(struct.unpack_from("<"+"q"*n, r.b, r.i)); r.i+=8*n; return v
    raise ValueError("tag %d at %d"%(t,r.i))

def load(path):
    b=open(path,"rb").read()
    r=R(b)
    tt=r.u1(); r.s()
    return payload(r,tt)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC  = os.path.join(ROOT, "Taoism_B", "structures", "templet.mcstructure")
OUT  = os.path.join(ROOT, "Taoism_B", "scripts", "welcome_book_data.js")
IDX  = "6362"   # 发光物品展示框里的《玄门初训》

root = load(SRC)
be = root["structure"]["palette"]["default"]["block_position_data"][IDX]["block_entity_data"]
item = be["Item"]
tag = item.get("tag") or {}

title  = tag.get("title", "")
author = tag.get("author", "")
pages  = [p.get("text", "") for p in tag.get("pages", [])]

book = {"title": title, "author": author, "pages": pages}

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8", newline="\n") as f:
    f.write("// 由 other/gen_welcome_book.py 自动生成，请勿手动修改。\n")
    f.write("// 数据源：Taoism_B/structures/templet.mcstructure 发光物品展示框中的《%s》\n" % title)
    f.write("// 用途：scripts/onboarding.js 构造 give 命令发放成书。\n")
    f.write("export const BOOK = ")
    f.write(json.dumps(book, ensure_ascii=False, indent=2))
    f.write(";\n")

print("output:", OUT)
print("title :", title, "| author:", author)
print("pages :", len(pages), "| chars:", sum(len(p) for p in pages))