// 随身储物 · 存储与界面（整合入主包）
//
// 移植自 other/Pack_B/scripts/storage.js，相对原版仅改动四处：
//   1. 物品 ID：pack:private / pack:public → items:pack_private / items:pack_public
//   2. 存储键前缀：pack:store* → taoism:pack:*
//   3. NAME_MAP 键名同步
//   4. 禁止把背包类物品（items:pack_private / items:pack_public）存入储物
// 其余逻辑（序列化、附魔、交换、公用去竞争）与原版保持一致。
//
// 兼容性处理（相对原版新增，均为防御性包裹，不改变行为）：
//   - CustomForm 构造签名在 server-ui 各小版本间不一致，
//     构造与实际写入方法均做双路尝试；若不可用则降级为 ActionForm 简版界面。
//   - show() 参数同样双路尝试；UserBusy 判定同时兼容字符串与对象两种返回。
//
// 存储层：动态属性 JSON，不占方块，死亡 / 退世界不重置。
//   私有：key = taoism:pack:<玩家名小写>，存玩家实体，别人读不到。
//   公用：key = taoism:pack:shared，存 world，全服共用一份。
//   公用在每次落笔前重新读取，避免多人同开互相覆盖。
import { world, system, ItemStack, EnchantmentTypes } from "@minecraft/server";
import * as UI from "@minecraft/server-ui";
import { NAMES } from "./storage_names.js";

const ActionFormData = UI.ActionFormData;
const CustomForm = UI.CustomForm;

const COLS = 3;
const SLOTS = 27;
const INV_MAX = 36;
const LABEL_MAX = 5;

const SHARED_KEY = "taoism:pack:shared";
const PRIV_PREFIX = "taoism:pack:";
const COMP_ENCH = "minecraft:enchantable";
const COMP_DUR = "minecraft:durability";

// 兜底名字表。主名字表是 storage_names.js（由 zh_CN.lang 生成），
// 这里只留两件储物物品，防止生成器缺失时显示为 ID。
const NAME_MAP = {
  "items:pack_private": "私人背包",
  "items:pack_public": "公用背包",
};

// ------------------------------------------------------------ 基础

function isShared(scope) {
  return scope === "shared";
}

function keyOf(player, scope) {
  if (isShared(scope)) return SHARED_KEY;
  return PRIV_PREFIX + String(player.name).toLowerCase();
}

function holderOf(player, scope) {
  return isShared(scope) ? world : player;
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

function isOperator(player) {
  try {
    if (player.playerPermissionLevel === "Operator") return true;
  } catch (e) {}
  try {
    const c = player.commandPermissionLevel;
    if (typeof c === "number" && c >= 2) return true;
  } catch (e) {}
  return false;
}

// ------------------------------------------------------------ 背包禁入

// 储物里不允许放的物品：会产生「套娃背包」，且能借公用储物复制背包。
const PACK_BLACKLIST = {
  "items:pack_private": true,
  "items:pack_public": true,
};

function isPackItem(typeId) {
  return typeof typeId === "string" && PACK_BLACKLIST[typeId] === true;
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

// 截到 LABEL_MAX：先按换行取首行，再按码点切
function clip(text) {
  const firstLine = String(text).split("\n")[0];
  const chars = Array.from(firstLine);
  if (chars.length <= LABEL_MAX) return chars.join("");
  return chars.slice(0, LABEL_MAX).join("");
}

// 按钮标签节点：截断后的名字
function nameNode(typeId, customName) {
  if (customName) return { text: clip(customName) };
  if (isVanilla(typeId)) {
    const k = locKeyOf(typeId);
    if (k) return { translate: k };
  }
  const known = NAMES[typeId] || NAME_MAP[typeId];
  if (known) return { text: clip(known) };
  return { text: clip(baseName(typeId)) };
}

// tooltip 节点：完整名字
function fullNode(typeId, customName) {
  if (customName) return customName;
  if (isVanilla(typeId)) {
    const k = locKeyOf(typeId);
    if (k) return { translate: k };
  }
  return NAMES[typeId] || NAME_MAP[typeId] || baseName(typeId);
}

// 纯文本名字，简版界面用
function plainName(typeId, customName) {
  const n = fullNode(typeId, customName);
  if (typeof n === "string") return n;
  if (n && typeof n.text === "string") return n.text;
  return baseName(typeId);
}

// 格子内容：{ label, options }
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

function firstEmptySlot(container, limit) {
  const size = Math.min(container.size, limit);
  for (let i = 0; i < size; i++) {
    if (!getItemSafe(container, i)) return i;
  }
  return -1;
}

// ------------------------------------------------------------ 列表

async function pickList(player, title, total, labelOf, hint) {
  const form = new ActionFormData()
    .title(title)
    .body((hint ? hint + "\n" : "") + "共 " + total + " 项。");
  for (let i = 0; i < total; i++) form.button((i + 1) + ". " + labelOf(i));
  form.button("关闭");
  let res;
  try { res = await form.show(player); } catch (e) { return undefined; }
  if (!res || res.canceled) return undefined;
  if (res.selection >= total) return undefined;
  return res.selection;
}

// ------------------------------------------------------------ 表单兼容层

// CustomForm 构造签名与写入方法在各版本间不一致，全部防御性包裹。
// 返回 undefined 表示该环境不可用，调用方应走简版界面。
function newCustomForm(player, title) {
  if (typeof CustomForm !== "function") return undefined;

  let form;
  try { form = new CustomForm(player, title); } catch (e) { form = undefined; }
  if (!form) {
    try { form = new CustomForm(); } catch (e2) { return undefined; }
  }
  if (!form) return undefined;

  // 两种构造都要再试一次 title，谁生效都行
  try { if (typeof form.title === "function") form.title(title); } catch (e) {}

  // 网格界面依赖 multiButtonRow，没有就走简版
  if (typeof form.multiButtonRow !== "function") return undefined;
  return form;
}

function callSafe(fn) {
  try { fn(); } catch (e) {}
}

async function showCustomForm(form, player) {
  try { return await form.show(player); } catch (e1) {
    try { return await form.show(); } catch (e2) { return undefined; }
  }
}

// UserBusy：不同版本返回字符串或带 cancelationReason 的对象
function isUserBusy(res) {
  if (!res) return false;
  if (res === "UserBusy") return true;
  if (typeof res === "object" && res.cancelationReason === "UserBusy") return true;
  return false;
}

// ------------------------------------------------------------ 网格

function addGrid(form, count, dataAt, area, pending, onPick) {
  const rows = Math.ceil(count / COLS);
  for (let row = 0; row < rows; row++) {
    const btns = [];
    for (let col = 0; col < COLS; col++) {
      const idx = row * COLS + col;
      if (idx >= count) continue;
      const d = dataAt(idx);
      const isP = !!pending && pending.area === area && pending.idx === idx;
      const c = cellContent(d ? d.typeId : null, d ? d.n : 0, isP, d ? d.custom : undefined);
      (function (i) {
        const btn = { label: c.label, onClick: function () { onPick(area, i); } };
        if (c.options) btn.options = c.options;
        btns.push(btn);
      })(idx);
    }
    if (btns.length > 0) form.multiButtonRow(btns);
  }
}

// ------------------------------------------------------------ 主流程（网格）

async function runStoreGrid(player, scope) {
  const shared = isShared(scope);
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

    const form = newCustomForm(player, shared ? "公用储物" : "我的储物");
    if (!form) {
      // 该环境不支持网格界面，交给简版
      await runStoreFallback(player, scope);
      return;
    }

    let status;
    if (!pending) {
      status = "点一格选中，再点另一格交换";
    } else {
      const where = pending.area === "store" ? "储物" : "背包";
      status = "▶ 已选 " + where + " #" + (pending.idx + 1) + "，再点一格交换";
    }
    callSafe(function () { form.label(status); });
    callSafe(function () { form.label(shared ? "公用：所有玩家共享一份" : "私有：仅自己可见"); });
    callSafe(function () { form.label("注意：附魔与成书内容可能丢失"); });

    let buildErr = false;
    try {
      form.header((shared ? "公用储物（" : "我的储物（") + SLOTS + " 格）");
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
      buildErr = true;
    }

    if (!buildErr) {
      callSafe(function () { form.divider(); });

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
        buildErr = true;
      }
    }

    if (buildErr) {
      msg(player, "§e储物界面组件异常，已切换简版。");
      await runStoreFallback(player, scope);
      return;
    }

    callSafe(function () { form.closeButton(); });

    const closed = await showCustomForm(form, player);

    if (isUserBusy(closed)) { await wait(1); continue; }
    if (!picked) return;

    if (!pending) { pending = picked; continue; }

    if (pending.area === picked.area && pending.idx === picked.idx) {
      pending = null;
      continue;
    }

    const a = pending;
    pending = null;

    // 落笔前重读，公用在多人同开时避免覆盖别人刚存的
    const fresh = load(player, scope);

    if (a.area === "store" && picked.area === "store") {
      const tmp = fresh[a.idx];
      fresh[a.idx] = fresh[picked.idx];
      fresh[picked.idx] = tmp;
      if (!save(player, scope, fresh)) msg(player, "§c写档失败。");
      continue;
    }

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

    const storeIdx = a.area === "store" ? a.idx : picked.idx;
    const invIdx = a.area === "inv" ? a.idx : picked.idx;

    const storeObj = fresh[storeIdx];
    const invItem = getItemSafe(inv, invIdx);

    // 禁止把背包类物品存入储物（无论私有还是公用）
    if (invItem && isPackItem(invItem.typeId)) {
      msg(player, "§c背包不能再放进储物里。");
      continue;
    }

    let rebuilt;
    if (storeObj) {
      rebuilt = deserialize(storeObj);
      if (!rebuilt) {
        msg(player, "§c物品 " + storeObj.i + " 无法还原，可能已被移除。");
        continue;
      }
    }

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

// ------------------------------------------------------------ 简版界面（兼容降级）
// 只依赖 ActionFormData，功能完整但交互更朴素：
//   点储物条目 → 取到背包第一个空位
//   点背包条目 → 存入储物第一个空位

async function listButtons(player, title, body, buttons) {
  const form = new ActionFormData().title(title).body(body);
  for (let i = 0; i < buttons.length; i++) form.button(buttons[i]);
  let res;
  try { res = await form.show(player); } catch (e) { return undefined; }
  if (!res || res.canceled) return undefined;
  return res.selection;
}

async function runStoreFallback(player, scope) {
  const shared = isShared(scope);

  while (true) {
    const store = load(player, scope);
    const inv = containerOf(player);
    if (!inv) {
      msg(player, "§c读不到背包。");
      return;
    }
    const invSize = Math.min(inv.size, INV_MAX);

    const labels = [];
    const actions = [];

    for (let i = 0; i < SLOTS; i++) {
      const o = store[i];
      if (!o) continue;
      labels.push("§7[储物 " + (i + 1) + "] §f" + plainName(o.i, o.m) + (o.n > 1 ? " ×" + o.n : ""));
      actions.push({ kind: "take", idx: i });
    }
    for (let i = 0; i < invSize; i++) {
      const it = getItemSafe(inv, i);
      if (!it) continue;
      labels.push("§7[背包 " + (i + 1) + "] §f" + plainName(it.typeId, it.nameTag) + (it.amount > 1 ? " ×" + it.amount : ""));
      actions.push({ kind: "put", idx: i });
    }

    labels.push("§c关闭");
    actions.push({ kind: "close" });

    const body = (shared ? "公用：所有玩家共享一份" : "私有：仅自己可见") +
      "\n点储物条目取出到背包，点背包条目存入储物。";

    const sel = await listButtons(player, shared ? "公用储物（简版）" : "我的储物（简版）", body, labels);
    if (sel === undefined) return;

    const act = actions[sel];
    if (!act || act.kind === "close") return;

    if (act.kind === "take") {
      const fresh = load(player, scope);
      const obj = fresh[act.idx];
      if (!obj) continue;
      const slot = firstEmptySlot(inv, invSize);
      if (slot < 0) { msg(player, "§c背包已满。"); continue; }
      const rebuilt = deserialize(obj);
      if (!rebuilt) { msg(player, "§c物品无法还原。"); continue; }
      if (!setItemSafe(inv, slot, rebuilt)) { msg(player, "§c写入背包失败。"); continue; }
      fresh[act.idx] = null;
      if (!save(player, scope, fresh)) {
        setItemSafe(inv, slot, undefined);
        msg(player, "§c写档失败，已回滚。");
        continue;
      }
      msg(player, "§7已取出 " + baseName(obj.i));
      continue;
    }

    if (act.kind === "put") {
      const it = getItemSafe(inv, act.idx);
      if (!it) continue;
      if (isPackItem(it.typeId)) {
        msg(player, "§c背包不能再放进储物里。");
        continue;
      }
      const fresh = load(player, scope);
      let slot = -1;
      for (let i = 0; i < SLOTS; i++) {
        if (!fresh[i]) { slot = i; break; }
      }
      if (slot < 0) { msg(player, "§c储物已满。"); continue; }
      fresh[slot] = serialize(it);
      if (!save(player, scope, fresh)) { msg(player, "§c写档失败。"); continue; }
      if (!setItemSafe(inv, act.idx, undefined)) {
        fresh[slot] = null;
        save(player, scope, fresh);
        msg(player, "§c清空背包格失败，已回滚。");
        continue;
      }
      msg(player, "§7已存入 " + baseName(it.typeId));
      continue;
    }
  }
}

// ------------------------------------------------------------ 入口

async function runStore(player, scope) {
  return runStoreGrid(player, scope);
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

  const scope = res === 1 ? "shared" : "private";

  if (isShared(scope) && !isOperator(player)) {
    msg(player, "§c公用储物只有管理员能清空。");
    return;
  }

  const what = isShared(scope) ? "公用储物" : "我的私有储物";
  const ok = save(player, scope, emptyList(SLOTS));

  if (ok) {
    msg(player, "§a已清空" + what + "。");
    if (isShared(scope)) {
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
  const p = runStore(player, isShared(scope) ? "shared" : "private");
  if (p && typeof p.catch === "function") p.catch(function () {});
}

export function openStoreReset(player) {
  const p = runReset(player);
  if (p && typeof p.catch === "function") p.catch(function () {});
}