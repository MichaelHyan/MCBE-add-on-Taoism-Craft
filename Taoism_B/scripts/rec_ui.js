// 回收装置 · 界面与逻辑
//
// 入口在 rec_main.js（items:rec 右键 / scriptevent rec:open）。
//
// 数据存放：
//   点数  player 动态属性 taoism:rec:points，玩家独立，死亡/退世界不丢
//   价目  rec_data.js（由 other/gen_rec_data.py 生成）
//         回收价目来源 lines/rec_list.md，兑换列表来源 lines/rec_exchange.md
//   背包  直接读写玩家 inventory，不另开存储
//
// 流程：
//   主界面 → 回收物资 / 兑换物资 / 关闭
//   回收：背包网格点一格 → 确认 → 清空该格并加点数
//   兑换：分页列表选物品 → 选数量 → 扣点数给物品
//
// 兼容性：
//   网格用 CustomForm（与随身储物同一套兼容包裹），不可用时降级为 ActionFormData 列表。
//   表单 show 带 UserBusy 重试。
import { system, ItemStack } from "@minecraft/server";
import { ActionFormData, CustomForm } from "@minecraft/server-ui";
import { NAMES } from "./storage_names.js";
import { REC_PRICE, EXCHANGE_LIST } from "./rec_data.js";

const PTS_KEY = "taoism:rec:points";
const COLS = 3;
const LABEL_MAX = 5;
const PAGE_SIZE = 12;
const INV_MAX = 36;

// ------------------------------------------------------------ 基础

function msg(player, text) {
  try { player.sendMessage(text); } catch (e) {}
}

function wait(ticks) {
  return new Promise(function (resolve) { system.runTimeout(resolve, ticks); });
}

function getPoints(player) {
  try {
    const v = player.getDynamicProperty(PTS_KEY);
    if (typeof v === "number" && isFinite(v)) return Math.max(0, Math.floor(v));
  } catch (e) {}
  return 0;
}

function setPoints(player, n) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  try {
    player.setDynamicProperty(PTS_KEY, v);
    return true;
  } catch (e) {
    return false;
  }
}

function addPoints(player, delta) {
  return setPoints(player, getPoints(player) + (Number(delta) || 0));
}

function containerOf(player) {
  try {
    const inv = player.getComponent("minecraft:inventory");
    return inv && inv.container ? inv.container : undefined;
  } catch (e) { return undefined; }
}

function getItemSafe(container, idx) {
  try { return container.getItem(idx); } catch (e) { return undefined; }
}

function setItemSafe(container, idx, item) {
  try { container.setItem(idx, item); return true; } catch (e) { return false; }
}

function callSafe(fn) {
  try { fn(); } catch (e) {}
}

// ------------------------------------------------------------ 名字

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
  try { k = new ItemStack(typeId, 1).localizationKey; } catch (e) { k = undefined; }
  KEY_CACHE.set(typeId, k);
  return k;
}

function clip(text) {
  const firstLine = String(text).split("\n")[0];
  const chars = Array.from(firstLine);
  if (chars.length <= LABEL_MAX) return chars.join("");
  return chars.slice(0, LABEL_MAX).join("");
}

function nameNode(typeId) {
  const known = NAMES[typeId];
  if (known) return { text: clip(known) };
  if (isVanilla(typeId)) {
    const k = locKeyOf(typeId);
    if (k) return { translate: k };
  }
  return { text: clip(baseName(typeId)) };
}

function plainName(typeId) {
  const known = NAMES[typeId];
  if (known) return known;
  return baseName(typeId);
}

// ------------------------------------------------------------ 表单兼容层

function newCustomForm(player, title) {
  if (typeof CustomForm !== "function") return undefined;
  let form;
  try { form = new CustomForm(player, title); } catch (e) { form = undefined; }
  if (!form) {
    try { form = new CustomForm(); } catch (e2) { return undefined; }
  }
  if (!form) return undefined;
  try { if (typeof form.title === "function") form.title(title); } catch (e) {}
  if (typeof form.multiButtonRow !== "function") return undefined;
  return form;
}

async function showCustomForm(form, player) {
  try { return await form.show(player); } catch (e1) {
    try { return await form.show(); } catch (e2) { return undefined; }
  }
}

function isUserBusy(res) {
  if (!res) return false;
  if (res === "UserBusy") return true;
  if (typeof res === "object" && res.cancelationReason === "UserBusy") return true;
  return false;
}

async function showForm(form, player) {
  for (let i = 0; i < 3; i++) {
    let res;
    try { res = await form.show(player); } catch (e) { return undefined; }
    if (isUserBusy(res)) { await wait(1); continue; }
    return res;
  }
  return undefined;
}

// ------------------------------------------------------------ 主界面

export async function openRec(player) {
  while (true) {
    const pts = getPoints(player);
    const form = new ActionFormData()
      .title("回收装置")
      .body("当前点数：" + pts + "\n\n回收背包里的物资换点数，用点数兑换所需。");
    form.button("回收物资");
    form.button("兑换物资");
    form.button("关闭");

    const res = await showForm(form, player);
    if (!res || res.canceled) return;
    if (res.selection === 0) { await runRecycle(player); }
    else if (res.selection === 1) { await runExchange(player); }
    else return;
  }
}

// ------------------------------------------------------------ 回收

function cellOf(item) {
  if (!item) return { label: "·" };
  const price = REC_PRICE[item.typeId];
  const parts = [];
  if (!price) parts.push({ text: "✗ " });
  parts.push(nameNode(item.typeId));
  if (item.amount > 1) parts.push({ text: " ×" + item.amount });
  const label = { rawtext: parts };
  const tip = price
    ? plainName(item.typeId) + " ×" + item.amount + " · 回收 " + (price * item.amount) + " 分"
    : plainName(item.typeId) + " ×" + item.amount + " · 不可回收";
  return { label: label, options: { tooltip: tip } };
}

async function pickInvSlotFallback(player, inv) {
  const form = new ActionFormData()
    .title("回收物资（" + getPoints(player) + " 分）")
    .body("当前环境不支持网格界面，改为列表显示可回收物品。");

  const slots = [];
  const size = Math.min(inv.size, INV_MAX);
  for (let i = 0; i < size; i++) {
    const it = getItemSafe(inv, i);
    if (!it) continue;
    const price = REC_PRICE[it.typeId];
    if (!price) continue;
    slots.push(i);
    form.button({ rawtext: [nameNode(it.typeId), { text: " ×" + it.amount + " · " + (price * it.amount) + " 分" }] });
  }
  if (slots.length === 0) {
    msg(player, "§e背包里没有可回收的物品。");
    return undefined;
  }
  form.button("返回");

  const res = await showForm(form, player);
  if (!res || res.canceled) return undefined;
  if (res.selection >= slots.length) return undefined;
  return slots[res.selection];
}

async function pickInvSlot(player, inv) {
  const form = newCustomForm(player, "回收物资（" + getPoints(player) + " 分）");
  if (!form) return await pickInvSlotFallback(player, inv);

  let picked = -1;
  const size = Math.min(inv.size, INV_MAX);

  callSafe(function () { form.label("点一格 → 确认回收"); });
  callSafe(function () { form.label("只显示你自己的背包"); });

  let buildErr = false;
  try {
    const rows = Math.ceil(size / COLS);
    for (let row = 0; row < rows; row++) {
      const btns = [];
      for (let col = 0; col < COLS; col++) {
        const idx = row * COLS + col;
        if (idx >= size) continue;
        const it = getItemSafe(inv, idx);
        const c = cellOf(it);
        (function (i) {
          const btn = {
            label: c.label,
            onClick: function () { picked = i; callSafe(function () { form.close(); }); },
          };
          if (c.options) btn.options = c.options;
          btns.push(btn);
        })(idx);
      }
      if (btns.length > 0) form.multiButtonRow(btns);
    }
  } catch (e) {
    buildErr = true;
  }

  if (buildErr) return await pickInvSlotFallback(player, inv);

  callSafe(function () { form.closeButton(); });

  const res = await showCustomForm(form, player);
  if (isUserBusy(res)) { await wait(1); return -1; }
  if (picked < 0) return undefined;
  return picked;
}

async function runRecycle(player) {
  while (true) {
    const inv = containerOf(player);
    if (!inv) { msg(player, "§c读不到背包。"); return; }

    const slot = await pickInvSlot(player, inv);
    if (slot === undefined) return;
    if (slot < 0) continue;

    const item = getItemSafe(inv, slot);
    if (!item) continue;

    const price = REC_PRICE[item.typeId];
    if (!price) {
      msg(player, "§e" + plainName(item.typeId) + " 不能回收。");
      continue;
    }

    const total = price * item.amount;
    const form = new ActionFormData()
      .title("确认回收")
      .body(
        "物品：" + plainName(item.typeId) +
        "\n数量：" + item.amount +
        "\n单价：" + price + " 分" +
        "\n合计：" + total + " 分"
      );
    form.button("确认回收");
    form.button("取消");

    const res = await showForm(form, player);
    if (!res || res.canceled || res.selection !== 0) continue;

    const now = getItemSafe(inv, slot);
    if (!now || now.typeId !== item.typeId || now.amount !== item.amount) {
      msg(player, "§e物品已变动，请重新选择。");
      continue;
    }

    if (!setItemSafe(inv, slot, undefined)) {
      msg(player, "§c清空背包格失败。");
      continue;
    }

    if (!addPoints(player, total)) {
      setItemSafe(inv, slot, now);
      msg(player, "§c点数写入失败。");
      continue;
    }

    msg(player, "§a已回收 " + plainName(now.typeId) + " ×" + now.amount + "，+" + total + " 分。");
    try { player.playSound("random.orb", { pitch: 1.2, volume: 0.7 }); } catch (e) {}
  }
}

// ------------------------------------------------------------ 兑换

function buildCounts(max) {
  if (max <= 8) {
    const out = [];
    for (let i = 1; i <= max; i++) out.push(i);
    return out;
  }
  const base = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
  const out = [];
  for (let i = 0; i < base.length; i++) {
    if (base[i] <= max) out.push(base[i]);
  }
  if (out[out.length - 1] !== max) out.push(max);
  return out;
}

function giveItems(inv, typeId, count) {
  let left = count;
  let given = 0;
  while (left > 0) {
    const n = Math.min(64, left);
    let stack;
    try { stack = new ItemStack(typeId, n); } catch (e) { break; }
    let rem;
    try { rem = inv.addItem(stack); } catch (e) { break; }
    if (rem && rem.amount > 0) {
      given += n - rem.amount;
      break;
    }
    given += n;
    left -= n;
  }
  return given;
}

async function doExchange(player, id, price) {
  const pts = getPoints(player);
  if (pts < price) {
    msg(player, "§c点数不足，需要 " + price + " 分，当前 " + pts + " 分。");
    return;
  }

  const max = Math.floor(pts / price);
  const counts = buildCounts(max);

  const form = new ActionFormData()
    .title("兑换 " + plainName(id))
    .body("单价：" + price + " 分\n拥有点数：" + pts + " 分\n最多可换：" + max + " 个");
  for (let i = 0; i < counts.length; i++) {
    const n = counts[i];
    form.button("换 " + n + " 个（" + (n * price) + " 分）");
  }
  form.button("返回");

  const res = await showForm(form, player);
  if (!res || res.canceled) return;
  if (res.selection >= counts.length) return;

  const n = counts[res.selection];
  const cost = n * price;

  if (getPoints(player) < cost) { msg(player, "§c点数不足。"); return; }

  const inv = containerOf(player);
  if (!inv) { msg(player, "§c读不到背包。"); return; }

  const given = giveItems(inv, id, n);
  if (given <= 0) { msg(player, "§c背包放不下。"); return; }

  addPoints(player, -(given * price));
  msg(player, "§a已兑换 " + plainName(id) + " ×" + given + "，-" + (given * price) + " 分。");
  try { player.playSound("random.orb", { pitch: 1.4, volume: 0.6 }); } catch (e) {}
}

async function runExchange(player) {
  let page = 0;
  const total = EXCHANGE_LIST.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  while (true) {
    if (page < 0) page = 0;
    if (page >= pages) page = pages - 1;

    const pts = getPoints(player);
    const form = new ActionFormData()
      .title("兑换物资")
      .body("当前点数：" + pts + "\n页 " + (page + 1) + "/" + pages);

    const actions = [];
    const start = page * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, total);
    for (let i = start; i < end; i++) {
      const id = EXCHANGE_LIST[i][0];
      const price = EXCHANGE_LIST[i][1];
      form.button({ rawtext: [nameNode(id), { text: "  ·  " + price + " 分" }] });
      actions.push({ kind: "item", id: id, price: price });
    }
    if (page > 0) { form.button("上一页"); actions.push({ kind: "prev" }); }
    if (page < pages - 1) { form.button("下一页"); actions.push({ kind: "next" }); }
    form.button("返回"); actions.push({ kind: "back" });

    const res = await showForm(form, player);
    if (!res || res.canceled) return;
    const act = actions[res.selection];
    if (!act || act.kind === "back") return;
    if (act.kind === "prev") { page--; continue; }
    if (act.kind === "next") { page++; continue; }

    await doExchange(player, act.id, act.price);
  }
}