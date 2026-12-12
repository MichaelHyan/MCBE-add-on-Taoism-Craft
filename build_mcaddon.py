#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Taoism Craft · mcaddon 构建脚本

用途
    把 Taoism_B（行为包）与 Taoism_R（资源包）打成一个 .mcaddon。
    一次产出两个变体：

        full  整合版    —— 含随身储物（背包）完整功能
        lite  非整合版  —— 剔除 main.js 中 PACK_BEGIN/PACK_END 区块，
                          背包脚本文件仍在包内，但不会被 import、
                          不会注册任何事件。即「仅禁用导入阶段，不删除功能」。

版本号
    一律从 Taoism_B/manifest.json 的 header.version 读取，改版本只改那一处。

用法
    python build_mcaddon.py            # 两个变体都出
    python build_mcaddon.py full       # 只出整合版
    python build_mcaddon.py lite       # 只出非整合版

输出
    dist/TaoismCraft_<版本>.mcaddon
    dist/TaoismCraft_<版本>_lite.mcaddon
"""

import io
import os
import re
import shutil
import sys
import zipfile

# Windows 控制台默认 GBK，中文与替换符会撑爆 print。
# 能切就切成 UTF-8，切不了也不影响后面 log() 的兜底。
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = os.path.dirname(os.path.abspath(__file__))
BP_DIR = os.path.join(ROOT, "Taoism_B")
RP_DIR = os.path.join(ROOT, "Taoism_R")
DIST_DIR = os.path.join(ROOT, "dist")
TEMP_DIR = os.path.join(ROOT, ".build_tmp")

# 打包时排除的文件 / 目录
EXCLUDE_DIRS = {".git", "__pycache__", ".build_tmp", "dist", "node_modules"}
EXCLUDE_EXTS = {".pyc", ".pyo", ".bk", ".bak", ".tmp", ".log"}
EXCLUDE_NAMES = {".DS_Store", "Thumbs.db", "desktop.ini"}

# 构建期剔除标记（仅出现在 main.js）
MARK_BEGIN = "// >>> PACK_BEGIN"
MARK_END = "// <<< PACK_END"


# ---------------------------------------------------------------- 工具

def log(msg):
    """控制台编码兜底：GBK 装不下的字符降级为替换符，不抛异常。"""
    try:
        print(msg)
    except UnicodeEncodeError:
        try:
            enc = sys.stdout.encoding or "utf-8"
            print(str(msg).encode(enc, "replace").decode(enc, "replace"))
        except Exception:
            pass
    except Exception:
        pass


def fail(msg):
    print("[fail] " + msg)
    sys.exit(1)


def read_text(path):
    with io.open(path, "r", encoding="utf-8", newline="") as f:
        return f.read()


def write_text(path, text, crlf=None):
    """写出文本。crlf=None 时自动沿用原文件换行符。"""
    d = os.path.dirname(path)
    if d:
        os.makedirs(d, exist_ok=True)

    use_crlf = crlf
    if use_crlf is None:
        use_crlf = False
        if os.path.isfile(path):
            raw = open(path, "rb").read()
            use_crlf = raw.count(b"\r\n") > 0

    text = text.replace("\r\n", "\n").replace("\r", "\n")
    if use_crlf:
        text = text.replace("\n", "\r\n")

    with io.open(path, "w", encoding="utf-8", newline="") as f:
        f.write(text)


def read_version():
    """从行为包 manifest 读取版本号。兼容 [6,0,0] 与 "6.0.0" 两种写法。"""
    path = os.path.join(BP_DIR, "manifest.json")
    if not os.path.isfile(path):
        fail("找不到 " + path)

    text = read_text(path)

    m = re.search(r'"version"\s*:\s*\[\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\]', text)
    if m:
        return "%s.%s.%s" % (m.group(1), m.group(2), m.group(3))

    m = re.search(r'"version"\s*:\s*"(\d+\.\d+\.\d+)"', text)
    if m:
        return m.group(1)

    fail("无法从 manifest.json 解析 header.version")


# ---------------------------------------------------------------- 清理

def should_skip(name, is_dir):
    if is_dir:
        return name in EXCLUDE_DIRS
    if name in EXCLUDE_NAMES:
        return True
    _, ext = os.path.splitext(name)
    return ext.lower() in EXCLUDE_EXTS


def copy_tree(src, dst):
    """递归复制，按规则跳过垃圾文件。返回复制的文件数。"""
    count = 0
    for entry in sorted(os.listdir(src)):
        s = os.path.join(src, entry)
        d = os.path.join(dst, entry)

        if os.path.isdir(s):
            if should_skip(entry, True):
                continue
            count += copy_tree(s, d)
            continue

        if should_skip(entry, False):
            continue

        os.makedirs(os.path.dirname(d), exist_ok=True)
        shutil.copy2(s, d)
        count += 1
    return count


# ---------------------------------------------------------------- 变体处理

def strip_line_comments(text):
    """去掉 // 行注释，仅用于残留检查，避免注释里的说明文字被误判。"""
    out = []
    for line in text.split("\n"):
        i = line.find("//")
        if i >= 0:
            line = line[:i]
        out.append(line)
    return "\n".join(out)


def strip_pack_block(script_path):
    """剔除 main.js 中 PACK_BEGIN ~ PACK_END 之间的所有内容（含标记行）。"""
    if not os.path.isfile(script_path):
        return 0

    text = read_text(script_path)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    out = []
    depth = 0
    removed = 0

    for line in lines:
        stripped = line.strip()

        if stripped == MARK_BEGIN:
            depth += 1
            removed += 1
            continue
        if stripped == MARK_END:
            if depth > 0:
                depth -= 1
            removed += 1
            continue
        if depth > 0:
            removed += 1
            continue

        out.append(line)

    write_text(script_path, "\n".join(out))
    return removed


def apply_variant(variant, bp_dst, rp_dst):
    """在已复制好的临时目录上做变体差异处理。"""
    if variant != "lite":
        return

    main_js = os.path.join(bp_dst, "scripts", "main.js")
    if not os.path.isfile(main_js):
        fail("非整合版需要 scripts/main.js，未找到：" + main_js)

    removed = strip_pack_block(main_js)
    if removed == 0:
        fail("非整合版剔除失败：main.js 中未找到 PACK_BEGIN/PACK_END 标记")
    log("    剔除 main.js 背包区块：%d 行" % removed)

    # 保险：确认剔除后已无背包引用（只查代码，忽略注释）
    code = strip_line_comments(read_text(main_js))
    if "pack_main.js" in code or "initPack" in code:
        fail("非整合版剔除不彻底：main.js 仍引用背包模块")


# ---------------------------------------------------------------- 打包

def make_mcaddon(version, variant, bp_src, rp_src):
    if variant == "full":
        filename = "TaoismCraft_%s.mcaddon" % version
    else:
        filename = "TaoismCraft_%s_%s.mcaddon" % (version, variant)

    out_path = os.path.join(DIST_DIR, filename)
    if os.path.exists(out_path):
        os.remove(out_path)

    file_count = 0
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        # 两个包目录并列放在压缩包根下
        for pack_dir, pack_name in ((bp_src, "Taoism_B"), (rp_src, "Taoism_R")):
            for root, dirs, files in os.walk(pack_dir):
                dirs[:] = sorted(d for d in dirs if d not in EXCLUDE_DIRS)
                for name in sorted(files):
                    if should_skip(name, False):
                        continue
                    full = os.path.join(root, name)
                    rel = os.path.relpath(full, pack_dir)
                    arc = os.path.join(pack_name, rel).replace("\\", "/")
                    zf.write(full, arc)
                    file_count += 1

    size_mb = os.path.getsize(out_path) / (1024.0 * 1024.0)
    log("    %s  (%.2f MB, %d 个文件)" % (filename, size_mb, file_count))
    return out_path


# ---------------------------------------------------------------- 主流程

def ensure_storage_names():
    """
    重新生成 scripts/storage_names.js。

    JS 脚本读不到 .lang，脚本自建界面（随身储物）的物品名全靠这张常量表。
    每次构建前从 zh_CN.lang 重新生成，保证与语言文件同步。
    """
    gen = os.path.join(ROOT, "gen_storage_names.py")
    if not os.path.isfile(gen):
        fail("找不到 gen_storage_names.py，无法生成 storage_names.js")

    import subprocess
    r = subprocess.run([sys.executable, gen], cwd=ROOT,
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode != 0:
        fail("生成 storage_names.js 失败：\n" + (r.stdout or "") + (r.stderr or ""))

    for line in (r.stdout or "").split("\n"):
        line = line.strip()
        if not line:
            continue
        # 子进程输出可能含控制台转换出的替换符，剔掉再打
        line = line.replace("\ufffd", "")
        if line:
            log("    " + line)


def build(variants):
    version = read_version()
    log("版本号（读取自 manifest）：%s" % version)

    if not os.path.isdir(BP_DIR):
        fail("找不到行为包目录：" + BP_DIR)
    if not os.path.isdir(RP_DIR):
        fail("找不到资源包目录：" + RP_DIR)

    os.makedirs(DIST_DIR, exist_ok=True)

    ensure_storage_names()

    results = []

    for variant in variants:
        log("\n[%s] 开始构建" % variant)

        if os.path.isdir(TEMP_DIR):
            shutil.rmtree(TEMP_DIR)
        os.makedirs(TEMP_DIR)

        bp_dst = os.path.join(TEMP_DIR, "Taoism_B")
        rp_dst = os.path.join(TEMP_DIR, "Taoism_R")

        n1 = copy_tree(BP_DIR, bp_dst)
        n2 = copy_tree(RP_DIR, rp_dst)
        log("    复制：行为包 %d 文件，资源包 %d 文件" % (n1, n2))

        apply_variant(variant, bp_dst, rp_dst)

        out = make_mcaddon(version, variant, bp_dst, rp_dst)
        results.append(out)

        shutil.rmtree(TEMP_DIR)

    log("\n==== 构建完成 ====")
    for p in results:
        log("  " + os.path.relpath(p, ROOT).replace("\\", "/"))
    return results


def main():
    arg = ""
    if len(sys.argv) > 1:
        arg = sys.argv[1].strip().lower()

    if arg in ("", "all"):
        variants = ["full", "lite"]
    elif arg in ("full", "lite"):
        variants = [arg]
    elif arg in ("-h", "--help", "help"):
        print(__doc__)
        return
    else:
        fail("未知参数：%s（可用：full / lite / 留空）" % arg)

    build(variants)


if __name__ == "__main__":
    main()