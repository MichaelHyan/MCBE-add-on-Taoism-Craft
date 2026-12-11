// 储物系统
//
// 入口：
//   /scriptevent storage:private   我的 27 格私有储物
//   /scriptevent storage:public    公用 27 格储物
//   /scriptevent storage:reset     清空（公用需管理员）
//
// 界面：CustomForm 同屏显示储物区 + 背包区，3 列 × N 行。
//   multiButtonRow 一行上限 3 个按钮，做不到原版箱子的 9 列。
//   点一格选中（▶），再点另一格交换。
//   同区互换 = 整理；跨区互换 = 存入 / 取出。
//
// 标签：CustomForm 按钮里 § 颜色码不解析，所以标签为纯文本。
//   模组物品查 storage_names.js（由 zh_CN.lang 生成）；
//   原版物品用 localizationKey 交给客户端翻译。
//   名字截 LABEL_MAX 字，数量 >1 时附在名后。
//   完整名字与数量放在 tooltip，悬停可见。
//
// 存储：动态属性 JSON，不占方块，死亡 / 退世界不重置。
//   私有：key = taoism:store:<玩家名小写>，存在玩家实体上，别人读不到。
//   公用：key = taoism:store_pub，存在 world 上，全服共用一份。
//   公用在每次落笔前重新读取，避免覆盖其他玩家刚做的改动。
//
// 保真度：
//   能存：typeId / amount / nameTag / lore / 耐久损伤 / 不可破坏 /
//         附魔(id+等级) / canDestroy / canPlaceOn
//   必丢：成书正文、容器内容物、旗帜图案、染色、纹饰、
//         地图内容、告示牌文本、物品动态属性、未暴露的自定义 NBT
import { world, system, ItemStack, EnchantmentTypes } from "@minecraft/server";
import * as UI from "@minecraft/server-ui";
import { NAMES } from "./storage_names.js";

const ActionFormData = UI.ActionFormData;
const CustomForm = UI.CustomForm;

const COLS = 3;
const SLOTS = 27;
const INV_MAX = 36;
const LABEL_MAX = 5;

const PUB_KEY = "taoism:store_pub";
const PRIV_PREFIX = "taoism:store:";
const COMP_ENCH = "minecraft:enchantable";
const COMP_DUR = "minecraft:durability";

// ------------------------------------------------------------ 基础

function isPub(scope) {
  return scope === "pub";
}

// 私有按玩家名分 key，公用全服一个 key
function keyOf(player, scope) {
  if (isPub(scope)) return PUB_KEY;
  return PRIV_PREFIX + String(player.name).toLowerCase();
}

// 私有存玩家实体，公用存 world
function holderOf(player, scope) {
  return isPub(scope) ? world : player;
}

function errText(e) {
  if (!e) return String(e);
  return e.message ? e.message : String(e);
}

function msg(player, text) {
  try { player.sendMessage(text); } catch (e) {}
}

function wait(ticks) {
  return new Promise(function (resolve) { system.runTimeout(resolve, ticks); });
}

function emptyList(size) {
  const arr = new Array(size);
  for (let i = 0; i < size; i++) arr[i] = null;
  return arr;
}

// 公用清空只允许管理员，私有随便清自己的
function isOperator(player) {
  try {
    const lv = player.playerPermissionLevel;
    if (lv === "Operator") return true;
  } catch (e) {}
  try {
    const c = player.commandPermissionLevel;
    if (typeof c === "number" && c >= 2) return true;
  } catch (e) {}
  return false;
}

// ------------------------------------------------------------ 名称

function baseName(typeId) {
  let s = String(typeId || "?");
  const i = s.indexOf(":");
  if (i >= 0) s = s.slice(i + 1);
  return s.replace(/_/g, " ");
}

function isVanilla(typeId) {
  return typeof typeId === "string" && typeId.indexOf("minecraft:") === 0;
}

const KEY_CACHE = new Map();

function locKeyOf(typeId) {
  if (KEY_CACHE.has(typeId)) return KEY_CACHE.get(typeId);
  let k;
  try {
    const probe = new ItemStack(typeId, 1);
    k = probe.localizationKey;
  } catch (e) {
    k = undefined;
  }
  KEY_CACHE.set(typeId, k);
  return k;
}

// 截到 LABEL_MAX 个字符：先按换行取首行，再按码点切
function clip(text) {
  const firstLine = String(text).split("\n")[0];
  const chars = Array.from(firstLine);
  if (chars.length <= LABEL_MAX) return chars.join("");
  return chars.slice(0, LABEL_MAX).join("");
}

// 按钮标签用：截断后的名字节点
function nameNode(typeId, customName) {
  if (customName) return { text: clip(customName) };
  if (isVanilla(typeId)) {
    const k = locKeyOf(typeId);
    if (k) return { translate: k };
  }
  return { text: clip(NAMES[typeId] || baseName(typeId)) };
}

// tooltip 用：完整名字
function fullNode(typeId, customName) {
  if (customName) return customName;
  if (isVanilla(typeId)) {
    const k = locKeyOf(typeId);
    if (k) return { translate: k };
  }
  return NAMES[typeId] || baseName(typeId);
}

// 按钮内容：{ label, options }。图标方案已停用，只用文字 + tooltip。
function cellContent(typeId, count, isPending, customName) {
  const n = Number(count) || 0;

  if (!typeId) {
    return { label: isPending ? "▶ 空" : "·", options: undefined };
  }

  const parts = [];
  if (isPending) parts.push({ text: "▶" });
  parts.push(nameNode(typeId, customName));
  if (n > 1) parts.push({ text: " ×" + n });

  const label = parts.length === 1 ? parts[0] : { rawtext: parts };

  const full = fullNode(typeId, customName);
  let tip;
  if (full && typeof full === "object") {
    tip = n > 1 ? { rawtext: [full, { text: " ×" + n }] } : full;
  } else {
    tip = n > 1 ? String(full) + " ×" + n : String(full);
  }

  return { label: label, options: { tooltip: tip } };
}

// ------------------------------------------------------------ 附魔

function resolveEnchType(id) {
  try {
    if (EnchantmentTypes && typeof EnchantmentTypes.get === "function") {
      const t = EnchantmentTypes.get(id);
      if (t) return t;
    }
  } catch (e) {}
  return id;
}

function enchIdOf(type) {
  if (!type) return undefined;
  if (typeof type === "string") return type;
  if (typeof type.id === "string") return type.id;
  return undefined;
}

// ------------------------------------------------------------ 序列化

function serialize(item) {
  if (!item) return null;
  const o = { i: item.typeId, n: item.amount };

  try { if (item.nameTag) o.m = item.nameTag; } catch (e) {}

  try {
    const lore = item.getLore();
    if (lore && lore.length > 0) o.l = lore;
  } catch (e) {}

  try {
    const d = item.getComponent(COMP_DUR);
    if (d) {
      if (typeof d.damage === "number") o.d = d.damage;
      if (d.unbreakable) o.u = 1;
    }
  } catch (e) {}

  try {
    const e = item.getComponent(COMP_ENCH);
    if (e) {
      const list = e.getEnchantments();
      if (list && list.length > 0) {
        const out = [];
        for (let k = 0; k < list.length; k++) {
          const id = enchIdOf(list[k].type);
          if (id) out.push([id, list[k].level]);
        }
        if (out.length > 0) o.e = out;
      }
    }
  } catch (e) {}

  try {
    const c = item.getCanDestroy();
    if (c && c.length > 0) o.cd = c;
  } catch (e) {}

  try {
    const p = item.getCanPlaceOn();
    if (p && p.length > 0) o.cp = p;
  } catch (e) {}

  return o;
}

function deserialize(o) {
  if (!o || typeof o.i !== "string") return undefined;

  let item;
  try {
    item = new ItemStack(o.i, Math.max(1, Math.floor(o.n) || 1));
  } catch (e) {
    return undefined;
  }

  try { if (o.m) item.nameTag = o.m; } catch (e) {}
  try { if (o.l && o.l.length) item.setLore(o.l); } catch (e) {}

  try {
    const d = item.getComponent(COMP_DUR);
    if (d) {
      if (typeof o.d === "number") d.damage = o.d;
      if (o.u) d.unbreakable = true;
    }
  } catch (e) {}

  try {
    if (o.e && o.e.length) {
      const e = item.getComponent(COMP_ENCH);
      if (e && typeof e.addEnchantment === "function") {
        for (let k = 0; k < o.e.length; k++) {
          try {
            e.addEnchantment({ type: resolveEnchType(o.e[k][0]), level: o.e[k][1] });
          } catch (e2) {}
        }
      }
    }
  } catch (e) {}

  try { if (o.cd && o.cd.length) item.setCanDestroy(o.cd); } catch (e) {}
  try { if (o.cp && o.cp.length) item.setCanPlaceOn(o.cp); } catch (e) {}

  return item;
}

// ------------------------------------------------------------ 读写

function load(player, scope) {
  const out = emptyList(SLOTS);
  let arr;
  try {
    const raw = holderOf(player, scope).getDynamicProperty(keyOf(player, scope));
    if (typeof raw === "string" && raw.length > 0) arr = JSON.parse(raw);
  } catch (e) {
    arr = undefined;
  }
  if (!Array.isArray(arr)) return out;
  for (let i = 0; i < SLOTS && i < arr.length; i++) {
    const v = arr[i];
    if (v && typeof v.i === "string") out[i] = v;
  }
  return out;
}

function save(player, scope, arr) {
  try {
    holderOf(player, scope).setDynamicProperty(keyOf(player, scope), JSON.stringify(arr));
    return true;
  } catch (e) {
    return false;
  }
}

// ------------------------------------------------------------ 背包

function containerOf(player) {
  try {
    const inv = player.getComponent("minecraft:inventory");
    return inv && inv.container ? inv.container : undefined;
  } catch (e) {
    return undefined;
  }
}

function getItemSafe(container, idx) {
  try { return container.getItem(idx); } catch (e) { return undefined; }
}

function setItemSafe(container, idx, item) {
  try { container.setItem(idx, item); return true; } catch (e) { return false; }
}

// ------------------------------------------------------------ 列表（清空选择用）

async function pickList(player, title, total, labelOf, hint) {
  const form = new ActionFormData()
    .title(title)
    .body((hint ? hint + "\n" : "") + "共 " + total + " 项。");
  for (let i = 0; i < total; i++) form.button((i + 1) + ". " + labelOf(i));
  form.button("关闭");
  let res;
  try {
    res = await form.show(player);
  } catch (e) {
    return undefined;
  }
  if (!res || res.canceled) return undefined;
  if (res.selection >= total) return undefined;
  return res.selection;
}

// ------------------------------------------------------------ 网格

// dataAt(i) → { typeId, n, custom } | null
function addGrid(form, count, dataAt, area, pending, onPick) {
  const rows = Math.ceil(count / COLS);
  for (let row = 0; row < rows; row++) {
    const btns = [];
    for (let col = 0; col < COLS; col++) {
      const idx = row * COLS + col;
      if (idx >= count) continue;
      const d = dataAt(idx);
      const isP = !!pending && pending.area === area && pending.idx === idx;
      const c = cellContent(
        d ? d.typeId : null,
        d ? d.n : 0,
        isP,
        d ? d.custom : undefined
      );
      (function (i) {
        const btn = { label: c.label, onClick: function () { onPick(area, i); } };
        if (c.options) btn.options = c.options;
        btns.push(btn);
      })(idx);
    }
    if (btns.length > 0) form.multiButtonRow(btns);
  }
}

// ------------------------------------------------------------ 主流程

async function runStore(player, scope) {
  const pub = isPub(scope);
  let pending = null;

  while (true) {
    const store = load(player, scope);
    const inv = containerOf(player);
    if (!inv) {
      msg(player, "§c读不到背包。");
      return;
    }
    const invSize = Math.min(inv.size, INV_MAX);

    let picked = null;
    let form;
    try {
      form = new CustomForm(player, pub ? "公用储物" : "我的储物");
    } catch (e) {
      msg(player, "§c无法创建界面：" + errText(e));
      return;
    }

    let status;
    if (!pending) {
      status = "点一格选中，再点另一格交换";
    } else {
      const where = pending.area === "store" ? "储物" : "背包";
      status = "▶ 已选 " + where + " #" + (pending.idx + 1) + "，再点一格交换";
    }
    try { form.label(status); } catch (e) {}
    try {
      form.label(pub ? "公用：所有玩家共享一份" : "私有：仅自己可见");
    } catch (e) {}
    try { form.label("注意：附魔与成书内容可能丢失"); } catch (e) {}

    try {
      form.header((pub ? "公用储物（" : "我的储物（") + SLOTS + " 格）");
      addGrid(
        form, SLOTS,
        function (i) {
          const o = store[i];
          return o ? { typeId: o.i, n: o.n, custom: o.m } : null;
        },
        "store", pending,
        function (area, i) {
          picked = { area: area, idx: i };
          try { form.close(); } catch (e) {}
        }
      );
    } catch (e) {
      msg(player, "§c构建储物区失败：" + errText(e));
      return;
    }

    try { form.divider(); } catch (e) {}

    try {
      form.header("背包（" + invSize + " 格）");
      addGrid(
        form, invSize,
        function (i) {
          const it = getItemSafe(inv, i);
          return it ? { typeId: it.typeId, n: it.amount, custom: it.nameTag } : null;
        },
        "inv", pending,
        function (area, i) {
          picked = { area: area, idx: i };
          try { form.close(); } catch (e) {}
        }
      );
    } catch (e) {
      msg(player, "§c构建背包区失败：" + errText(e));
      return;
    }

    try { form.closeButton(); } catch (e) {}

    let closed;
    try {
      closed = await form.show();
    } catch (e) {
      msg(player, "§c界面显示失败：" + errText(e));
      return;
    }

    if (closed === "UserBusy") { await wait(1); continue; }
    if (!picked) return;

    // 第一次点击：记下选中
    if (!pending) { pending = picked; continue; }

    // 点同一格：取消选中
    if (pending.area === picked.area && pending.idx === picked.idx) {
      pending = null;
      continue;
    }

    const a = pending;
    pending = null;

    // 落笔前重新读取。公用在多人同开时尤其重要，
    // 直接写回旧快照会把别人刚存的覆盖掉。
    const fresh = load(player, scope);

    // ---- 同区：储物 ↔ 储物
    if (a.area === "store" && picked.area === "store") {
      const tmp = fresh[a.idx];
      fresh[a.idx] = fresh[picked.idx];
      fresh[picked.idx] = tmp;
      if (!save(player, scope, fresh)) msg(player, "§c写档失败。");
      continue;
    }

    // ---- 同区：背包 ↔ 背包
    if (a.area === "inv" && picked.area === "inv") {
      const i1 = getItemSafe(inv, a.idx);
      const i2 = getItemSafe(inv, picked.idx);
      if (!setItemSafe(inv, a.idx, i2)) { msg(player, "§c写入失败。"); continue; }
      if (!setItemSafe(inv, picked.idx, i1)) {
        setItemSafe(inv, a.idx, i1);
        msg(player, "§c写入失败，已回滚。");
      }
      continue;
    }

    // ---- 跨区：存入 / 取出
    const storeIdx = a.area === "store" ? a.idx : picked.idx;
    const invIdx = a.area === "inv" ? a.idx : picked.idx;

    const storeObj = fresh[storeIdx];
    const invItem = getItemSafe(inv, invIdx);

    let rebuilt;
    if (storeObj) {
      rebuilt = deserialize(storeObj);
      if (!rebuilt) {
        msg(player, "§c物品 " + storeObj.i + " 无法还原，可能已被移除。");
        continue;
      }
    }

    // 先写背包，成功后再写存储；写档失败则回滚背包
    if (!setItemSafe(inv, invIdx, rebuilt)) {
      msg(player, "§c写入背包失败。");
      continue;
    }

    fresh[storeIdx] = invItem ? serialize(invItem) : null;
    if (!save(player, scope, fresh)) {
      setItemSafe(inv, invIdx, invItem);
      msg(player, "§c写档失败，已回滚。");
      continue;
    }

    let tip = "§7交换：";
    tip += storeObj ? "取出 " + baseName(storeObj.i) : "空";
    tip += " ↔ ";
    tip += invItem ? "存入 " + baseName(invItem.typeId) : "空";
    msg(player, tip);
  }
}

// ------------------------------------------------------------ 清空

async function runReset(player) {
  const res = await pickList(
    player,
    "储物 · 清空",
    2,
    function (i) {
      return i === 0 ? "我的私有储物（27 格）" : "公用储物（27 格，需管理员）";
    },
    "清空后无法恢复，请谨慎。"
  );
  if (res === undefined) return;

  const scope = res === 1 ? "pub" : "priv";

  if (isPub(scope) && !isOperator(player)) {
    msg(player, "§c公用储物只有管理员能清空。");
    return;
  }

  const what = isPub(scope) ? "公用储物" : "我的私有储物";
  const ok = save(player, scope, emptyList(SLOTS));

  if (ok) {
    msg(player, "§a已清空" + what + "。");
    if (isPub(scope)) {
      try {
        const all = world.getAllPlayers();
        for (let i = 0; i < all.length; i++) {
          if (all[i].id === player.id) continue;
          try { all[i].sendMessage("§7公用储物已被 " + player.name + " 清空。"); } catch (e) {}
        }
      } catch (e) {}
    }
  } else {
    msg(player, "§c清空失败。");
  }
}

// ------------------------------------------------------------ 对外接口

export function openStore(player, scope) {
  const p = runStore(player, isPub(scope) ? "pub" : "priv");
  if (p && typeof p.catch === "function") p.catch(function () {});
}

export function openStoreReset(player) {
  const p = runReset(player);
  if (p && typeof p.catch === "function") p.catch(function () {});
}