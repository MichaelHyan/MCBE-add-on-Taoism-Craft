// 附魔编辑器
//
// 入口：
//   /scriptevent enchant:open         指令入口（调试用）
//   使用 items:talisman_k（开光符）    玩家道具入口
//
// 流程：选背包物品 → 选附魔 → 选目标等级 → 扣经验等级写入
//       或 → 卸载已有附魔 → 返还对应经验等级
//
// 费用（经验等级）：2^(等级-1)
//   1级 1 / 2级 2 / 3级 4 / 4级 8 / 5级 16
//   升级只补差价：II 升 III 付 4-2=2 级。
//
// 兼容性：
//   - 上限取 EnchantmentType.maxLevel，不写死。
//   - 互斥 / 不兼容靠 canAddEnchantment 过滤，抛错视为不可用。
//   - 已存在同类型附魔时，在物品副本上临时移除再试探，绝不改原物。
//   - 所有外部调用包 try/catch，单件物品异常不影响其他。
import { world, system, ItemStack, EnchantmentTypes } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { NAMES } from "./storage_names.js";

const COMP_ENCH = "minecraft:enchantable";
const INV_MAX = 36;
const TALISMAN_ID = "items:talisman_k";

// 原版附魔中文名。缺项回退到 id 美化。
const ENCH_NAMES = {
  "protection": "保护",
  "fire_protection": "火焰保护",
  "feather_falling": "摔落缓冲",
  "blast_protection": "爆炸保护",
  "projectile_protection": "弹射物保护",
  "thorns": "荆棘",
  "respiration": "水下呼吸",
  "aqua_affinity": "水下速掘",
  "depth_strider": "深海探索者",
  "frost_walker": "冰霜行者",
  "binding_curse": "绑定诅咒",
  "soul_speed": "灵魂疾行",
  "swift_sneak": "迅捷潜行",
  "sharpness": "锋利",
  "smite": "亡灵杀手",
  "bane_of_arthropods": "节肢杀手",
  "knockback": "击退",
  "fire_aspect": "火焰附加",
  "looting": "抢夺",
  "efficiency": "效率",
  "silk_touch": "精准采集",
  "unbreaking": "耐久",
  "fortune": "时运",
  "power": "力量",
  "punch": "冲击",
  "flame": "火矢",
  "infinity": "无限",
  "luck_of_the_sea": "海之眷顾",
  "lure": "饵钓",
  "loyalty": "忠诚",
  "impaling": "穿刺",
  "riptide": "激流",
  "channeling": "引雷",
  "mending": "经验修补",
  "vanishing_curse": "消失诅咒",
  "multishot": "多重射击",
  "quick_charge": "快速装填",
  "piercing": "穿透",
  "wind_burst": "风爆",
  "density": "密度",
  "breach": "破甲",
};

// 同一附魔在不同版本里存在两套 id，别名指回主表
const ENCH_ALIAS = {
  "curse_of_binding": "binding_curse",
  "curse_of_vanishing": "vanishing_curse",
  "binding": "binding_curse",
  "vanishing": "vanishing_curse",
};

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

// ------------------------------------------------------------ 工具

function roman(n) {
  return ROMAN[n] || String(n);
}

// 目标等级的费用；cur 为当前等级，升级只补差价
function costOf(level) {
  if (!(level > 0)) return 0;
  return Math.pow(2, level - 1);
}

function prettyId(id) {
  const s = String(id || "?");
  const base = s.indexOf(":") >= 0 ? s.slice(s.indexOf(":") + 1) : s;
  return base.replace(/_/g, " ");
}

function shortId(type) {
  const raw = type && type.id ? String(type.id) : String(type);
  const i = raw.indexOf(":");
  return i >= 0 ? raw.slice(i + 1) : raw;
}

function enchName(type) {
  const short = shortId(type);
  const key = ENCH_ALIAS[short] || short;
  return ENCH_NAMES[key] || ENCH_NAMES[short] || prettyId(short);
}

const KEY_CACHE = new Map();

function isVanilla(typeId) {
  return typeof typeId === "string" && typeId.indexOf("minecraft:") === 0;
}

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

// 按钮节点：原版走翻译键，模组物品走中文名表
function itemNode(item) {
  try { if (item.nameTag) return { text: item.nameTag }; } catch (e) {}
  const known = NAMES[item.typeId];
  if (known) return { text: known };
  if (isVanilla(item.typeId)) {
    const k = locKeyOf(item.typeId);
    if (k) return { translate: k };
  }
  return { text: prettyId(item.typeId) };
}

function msg(player, text) {
  try { player.sendMessage(text); } catch (e) {}
}

function errText(e) {
  return e && e.message ? e.message : String(e);
}

function wait(ticks) {
  return new Promise(function (resolve) { system.runTimeout(resolve, ticks); });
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

function getLevel(player) {
  try {
    const n = player.level;
    if (typeof n === "number") return Math.floor(n);
  } catch (e) {}
  return 0;
}

function enchantCompOf(item) {
  try { return item.getComponent(COMP_ENCH); } catch (e) { return undefined; }
}

// 带 UserBusy 重试的表单显示
async function showForm(form, player) {
  for (let i = 0; i < 3; i++) {
    let res;
    try { res = await form.show(player); } catch (e) { return undefined; }
    if (res && res.cancelationReason === "UserBusy") {
      await wait(1);
      continue;
    }
    return res;
  }
  return undefined;
}

function canAdd(ench, type, level) {
  try {
    return ench.canAddEnchantment({ type: type, level: level });
  } catch (e) {
    return false;
  }
}

// 在副本上找出该附魔最高可加等级。
// 已存在同类型时先临时移除，试探完再恢复原等级；副本出错不影响真物品。
function probeTop(ench, type, cur) {
  if (cur > 0) {
    try {
      ench.removeEnchantment(type);
    } catch (e) {
      return 0;
    }
  }

  let top = 0;
  const max = Number(type.maxLevel) || 1;
  for (let lv = max; lv > cur; lv--) {
    if (canAdd(ench, type, lv)) { top = lv; break; }
  }

  if (cur > 0) {
    try {
      ench.addEnchantment({ type: type, level: cur });
    } catch (e) {
      // 副本恢复失败无妨，真物品未被触碰
    }
  }
  return top;
}

function currentLevel(ench, type) {
  try {
    const e = ench.getEnchantment(type);
    if (e && typeof e.level === "number") return e.level;
  } catch (e) {}
  return 0;
}

// 取全部附魔类型。
// EnchantmentTypes.getAll() 是较新的接口，低版本没有或返回空；
// 此时退回内置 id 表逐个 get()，保证界面不会静默变空。
function listEnchTypes() {
  let all = [];
  try {
    all = EnchantmentTypes.getAll();
  } catch (e) {
    all = [];
  }
  if (all && all.length > 0) return all;

  const out = [];
  const seen = {};
  for (const key in ENCH_NAMES) {
    if (seen[key]) continue;
    seen[key] = 1;
    let ty;
    try {
      ty = EnchantmentTypes.get("minecraft:" + key);
    } catch (e) {
      ty = undefined;
    }
    if (!ty) {
      // 少数环境只认不带命名空间的写法
      try {
        ty = EnchantmentTypes.get(key);
      } catch (e) {
        ty = undefined;
      }
    }
    if (ty && ty.id) out.push(ty);
  }
  return out;
}

// ------------------------------------------------------------ 界面：选物品

async function pickItem(player) {
  const inv = containerOf(player);
  if (!inv) { msg(player, "§c读不到背包。"); return undefined; }

  const list = [];
  const size = Math.min(inv.size, INV_MAX);
  for (let i = 0; i < size; i++) {
    const it = getItemSafe(inv, i);
    if (!it) continue;
    if (!enchantCompOf(it)) continue;
    list.push({ idx: i, item: it });
  }

  if (!list.length) {
    msg(player, "§e背包里没有可附魔的物品。");
    return undefined;
  }

  const form = new ActionFormData()
    .title("附魔编辑器")
    .body("选择要附魔的物品（经验等级：" + getLevel(player) + "）");

  for (let i = 0; i < list.length; i++) {
    const it = list[i].item;
    const suffix = it.amount > 1 ? " ×" + it.amount : "";
    const node = itemNode(it);
    const tail = suffix ? [{ text: suffix }] : [];
    form.button({ rawtext: [{ text: (i + 1) + ". " }, node].concat(tail) });
  }
  form.button("关闭");

  const res = await showForm(form, player);
  if (!res || res.canceled) return undefined;
  if (res.selection >= list.length) return undefined;
  return list[res.selection];
}

// ------------------------------------------------------------ 界面：选附魔 + 等级

async function pickEnchant(player, item) {
  const real = enchantCompOf(item);
  if (!real) { msg(player, "§c这件物品不能附魔。"); return undefined; }

  // 试探一律在副本上进行，原物品零副作用
  let probe = item;
  try { probe = item.clone(); } catch (e) { probe = item; }
  const ench = enchantCompOf(probe) || real;

  const all = listEnchTypes();

  // 物品上已有附魔，供「卸载」入口使用
  const owned = [];
  for (let i = 0; i < all.length; i++) {
    const t = all[i];
    if (!t || !t.id) continue;
    const lv = currentLevel(real, t);
    if (lv > 0) owned.push({ type: t, level: lv });
  }

  const entries = [];
  for (let i = 0; i < all.length; i++) {
    const t = all[i];
    if (!t || !t.id) continue;

    const cur = currentLevel(real, t);
    const max = Number(t.maxLevel) || 1;
    if (max <= cur) continue;

    const top = probeTop(ench, t, cur);
    if (top <= cur) continue;

    entries.push({ type: t, cur: cur, top: top });
  }

  if (!entries.length && owned.length === 0) {
    msg(player, "§e这件物品没有可继续添加的附魔了。");
    return undefined;
  }

  entries.sort(function (a, b) {
    return String(a.type.id).localeCompare(String(b.type.id));
  });

  const form = new ActionFormData()
    .title("附魔编辑器")
    .body("经验等级：" + getLevel(player) + "\n" +
          (entries.length > 0 ? "选择要添加的附魔" : "所有附魔均已满级"));

  for (let i = 0; i < entries.length; i++) {
    const en = entries[i];
    const cur = en.cur > 0 ? " " + roman(en.cur) : "";
    form.button(enchName(en.type) + cur + "  (最高 " + roman(en.top) + ")");
  }

  const hasRemove = owned.length > 0;
  if (hasRemove) form.button("§c卸载附魔（" + owned.length + "）");
  form.button("返回");

  const res = await showForm(form, player);
  if (!res || res.canceled) return undefined;
  if (res.selection >= entries.length) {
    if (hasRemove && res.selection === entries.length) {
      return await pickRemove(player, owned);
    }
    return "back";
  }

  const en = entries[res.selection];

  const levels = [];
  for (let lv = en.cur + 1; lv <= en.top; lv++) levels.push(lv);

  const form2 = new ActionFormData()
    .title(enchName(en.type))
    .body("当前：" + (en.cur > 0 ? roman(en.cur) : "无") +
          "\n原版上限：" + roman(en.type.maxLevel) +
          "\n经验等级：" + getLevel(player));

  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    const cost = costOf(lv) - costOf(en.cur);
    form2.button(roman(lv) + " 级 · " + cost + " 级经验");
  }
  form2.button("返回");

  const res2 = await showForm(form2, player);
  if (!res2 || res2.canceled) return undefined;
  if (res2.selection >= levels.length) return "back";

  const target = levels[res2.selection];
  return {
    type: en.type,
    level: target,
    cur: en.cur,
    cost: costOf(target) - costOf(en.cur),
  };
}

// ------------------------------------------------------------ 界面：卸载附魔

async function pickRemove(player, owned) {
  const form = new ActionFormData()
    .title("卸载附魔")
    .body("选择要卸载的附魔，将返还对应经验等级\n当前等级：" + getLevel(player));

  for (let i = 0; i < owned.length; i++) {
    const o = owned[i];
    form.button(enchName(o.type) + " " + roman(o.level) +
                "  ·  返还 " + costOf(o.level) + " 级");
  }
  form.button("返回");

  const res = await showForm(form, player);
  if (!res || res.canceled) return undefined;
  if (res.selection >= owned.length) return "back";

  const o = owned[res.selection];
  return {
    kind: "remove",
    type: o.type,
    level: o.level,
    refund: costOf(o.level),
  };
}

// ------------------------------------------------------------ 执行

function refund(player, amount) {
  try { player.addLevels(amount); } catch (e) {}
}

function applyEnchant(player, slotIdx, item, act) {
  const inv = containerOf(player);
  if (!inv) { msg(player, "§c读不到背包。"); return false; }

  const now = getItemSafe(inv, slotIdx);
  if (!now || now.typeId !== item.typeId) {
    msg(player, "§e物品已移动，界面已重置。");
    return false;
  }

  const lv = getLevel(player);
  if (lv < act.cost) {
    msg(player, "§c经验等级不足，需要 " + act.cost + " 级，你当前 " + lv + " 级。");
    return true;
  }

  const ench = enchantCompOf(now);
  if (!ench) {
    msg(player, "§c物品已不支持附魔。");
    return true;
  }

  // 先扣等级，任何一步失败都退回
  try {
    player.addLevels(-act.cost);
  } catch (e) {
    msg(player, "§c扣经验等级失败：" + errText(e));
    return true;
  }

  // 升级场景：先摘掉旧等级，再写新等级
  if (act.cur > 0) {
    try {
      ench.removeEnchantment(act.type);
    } catch (e) {
      refund(player, act.cost);
      msg(player, "§c移除旧附魔失败：" + errText(e) + "，等级已退回。");
      return true;
    }
  }

  try {
    ench.addEnchantment({ type: act.type, level: act.level });
  } catch (e) {
    if (act.cur > 0) {
      try { ench.addEnchantment({ type: act.type, level: act.cur }); } catch (e2) {}
    }
    refund(player, act.cost);
    msg(player, "§c附魔失败：" + errText(e) + "，等级已退回。");
    return true;
  }

  if (!setItemSafe(inv, slotIdx, now)) {
    if (act.cur > 0) {
      try { ench.removeEnchantment(act.type); } catch (e) {}
      try { ench.addEnchantment({ type: act.type, level: act.cur }); } catch (e) {}
    } else {
      try { ench.removeEnchantment(act.type); } catch (e) {}
    }
    refund(player, act.cost);
    msg(player, "§c写回背包失败，等级已退回。");
    return true;
  }

  msg(player, "§a已附魔 " + enchName(act.type) + " " + roman(act.level) +
              "，消耗 " + act.cost + " 级经验。");
  return true;
}

// 卸载附魔：先摘附魔并写回，成功后才返还等级，失败不留副作用
function applyRemove(player, slotIdx, item, act) {
  const inv = containerOf(player);
  if (!inv) { msg(player, "§c读不到背包。"); return false; }

  const now = getItemSafe(inv, slotIdx);
  if (!now || now.typeId !== item.typeId) {
    msg(player, "§e物品已移动，界面已重置。");
    return false;
  }

  const ench = enchantCompOf(now);
  if (!ench) { msg(player, "§c物品已不支持附魔。"); return true; }

  try {
    ench.removeEnchantment(act.type);
  } catch (e) {
    msg(player, "§c卸载失败：" + errText(e));
    return true;
  }

  if (!setItemSafe(inv, slotIdx, now)) {
    try { ench.addEnchantment({ type: act.type, level: act.level }); } catch (e) {}
    msg(player, "§c写回背包失败，附魔未变动。");
    return true;
  }

  refund(player, act.refund);
  msg(player, "§a已卸载 " + enchName(act.type) + " " + roman(act.level) +
              "，返还 " + act.refund + " 级经验。");
  return true;
}

// ------------------------------------------------------------ 主循环

async function openEditor(player) {
  let slotIdx = -1;
  let item = undefined;

  while (true) {
    if (!item) {
      const picked = await pickItem(player);
      if (!picked) return;
      slotIdx = picked.idx;
      item = picked.item;
    }

    const act = await pickEnchant(player, item);
    if (!act) return;
    if (act === "back") { item = undefined; continue; }

    const keep = act.kind === "remove"
      ? applyRemove(player, slotIdx, item, act)
      : applyEnchant(player, slotIdx, item, act);
    if (!keep) return;

    // 重新读取，保证下一轮拿到更新后的附魔状态
    item = getItemSafe(containerOf(player), slotIdx);
    if (!item) return;
  }
}

function openLater(player) {
  system.runTimeout(function () {
    try {
      openEditor(player);
    } catch (e) {
      try { console.warn("[附魔编辑器] " + e); } catch (e2) {}
    }
  }, 1);
}

// ------------------------------------------------------------ 入口

function resolvePlayer(ev) {
  const src = ev.sourceEntity;
  if (src && src.typeId === "minecraft:player") return src;
  try {
    const all = world.getAllPlayers();
    if (all.length === 1) return all[0];
  } catch (e) {}
  return undefined;
}

export function initEnchant() {
  // 指令入口
  try {
    system.afterEvents.scriptEventReceive.subscribe(function (ev) {
      if (ev.id !== "enchant:open") return;
      const p = resolvePlayer(ev);
      if (!p) return;
      openLater(p);
    });
  } catch (e) {
    try { console.warn("[附魔编辑器] 指令入口订阅失败：" + e); } catch (e2) {}
  }

  // 开光符入口。物品是 food + use_duration 写法，itemStartUse 在按下时触发。
  const cooldown = new Map();
  const COOLDOWN_TICKS = 6;

  try {
    world.afterEvents.itemStartUse.subscribe(function (ev) {
      const player = ev.source;
      if (!player || player.typeId !== "minecraft:player") return;
      const stack = ev.itemStack;
      if (!stack || stack.typeId !== TALISMAN_ID) return;

      const now = system.currentTick;
      const last = cooldown.get(player.id);
      if (last !== undefined && now - last < COOLDOWN_TICKS) return;
      cooldown.set(player.id, now);

      openLater(player);
    });
  } catch (e) {
    try { console.warn("[附魔编辑器] 开光符入口订阅失败：" + e); } catch (e2) {}
  }

  try {
    world.afterEvents.playerLeave.subscribe(function (ev) {
      cooldown.delete(ev.playerId);
    });
  } catch (e) {}

  try { console.warn("[附魔编辑器] 已加载"); } catch (e) {}
}