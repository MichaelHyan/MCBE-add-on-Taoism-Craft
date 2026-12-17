// 道术舆图 · 坐标记录与传送界面（整合入主包）
//
// 交互入口：items:map_taoism 右键（由 map_main.js 的 itemStartUse 打开）
//
// 功能：
//   1. 记录当前坐标为命名坐标点（世界级动态属性，全服共享）
//   2. 传送到指定坐标（y 留空时自动采样地表高度）
//   3. 传送到已记录的坐标点
//   4. 传送到在线玩家（主界面独立入口，列表含自己）
//   5. 删除已记录的坐标点（带确认）
//
// 说明：
//   - 表单只使用 ActionFormData / ModalFormData，兼容 server-ui 2.x。
//   - 坐标点存 world 动态属性，所有玩家共享同一份。
//   - 地表采样用 Dimension.getTopmostBlock，不可用时退化为逐格向下扫描。
//   - 仅读方块做采样，不修改世界。
import { world, system } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";

const POINTS_KEY = "taoism:map:points";
const MAX_POINTS = 60;

// ------------------------------------------------------------ 基础工具

function msg(player, text) {
  try { player.sendMessage(text); } catch (e) {}
}

function wait(ticks) {
  return new Promise(function (resolve) {
    system.runTimeout(resolve, ticks);
  });
}

async function showForm(player, form) {
  for (let i = 0; i < 6; i++) {
    let res;
    try {
      res = await form.show(player);
    } catch (e) {
      return undefined;
    }
    if (!res) return undefined;
    if (!res.canceled) return res;
    const reason = res.cancelationReason;
    if (reason === "UserBusy" ||
        (reason && String(reason).indexOf("UserBusy") >= 0)) {
      await wait(1);
      continue;
    }
    return undefined;
  }
  return undefined;
}

// ------------------------------------------------------------ 坐标点存取（全服共享）

function loadPoints() {
  let arr;
  try {
    const raw = world.getDynamicProperty(POINTS_KEY);
    if (typeof raw === "string" && raw.length > 0) {
      arr = JSON.parse(raw);
    }
  } catch (e) {
    arr = undefined;
  }
  const out = [];
  if (!Array.isArray(arr)) return out;
  for (let i = 0; i < arr.length && out.length < MAX_POINTS; i++) {
    const p = arr[i];
    if (!p || typeof p.name !== "string") continue;
    if (typeof p.x !== "number" || typeof p.y !== "number" || typeof p.z !== "number") continue;
    out.push({ name: p.name, x: p.x, y: p.y, z: p.z });
  }
  return out;
}

function savePoints(points) {
  try {
    world.setDynamicProperty(POINTS_KEY, JSON.stringify(points));
    return true;
  } catch (e) {
    return false;
  }
}

// 通知其他在线玩家坐标有变动
function notifyOthers(player, text) {
  try {
    const all = world.getAllPlayers();
    for (let i = 0; i < all.length; i++) {
      if (all[i].id === player.id) continue;
      try { all[i].sendMessage(text); } catch (e) {}
    }
  } catch (e) {}
}

// ------------------------------------------------------------ 地形采样

// 返回指定 xz 的顶部方块；不可用/未加载返回 null
function topBlockAt(dim, x, z) {
  const bx = Math.floor(x);
  const bz = Math.floor(z);

  try {
    if (dim && typeof dim.getTopmostBlock === "function") {
      const b = dim.getTopmostBlock({ x: bx, z: bz });
      if (b) return b;
    }
  } catch (e) {
    // 未加载区块等，直接视为未知，不再逐格扫描
    return null;
  }

  // 兼容兜底：从高处向下找第一个非空气方块
  try {
    for (let y = 110; y >= -60; y--) {
      const b = dim.getBlock({ x: bx, y: y, z: bz });
      if (b && !b.isAir) return b;
    }
  } catch (e) {}
  return null;
}

function surfaceY(dim, x, z) {
  const b = topBlockAt(dim, x, z);
  if (b && b.location) {
    const y = Number(b.location.y);
    if (isFinite(y)) return Math.floor(y) + 1;
  }
  return null;
}

// ------------------------------------------------------------ 记录坐标

async function recordPoint(player) {
  const form = new ModalFormData()
    .title("记录坐标")
    .textField("坐标名称", "例如：家 / 矿洞");
  const res = await showForm(player, form);
  if (!res || res.canceled) return;

  let name = "";
  if (res.formValues && res.formValues.length > 0) {
    const v = res.formValues[0];
    name = v === undefined || v === null ? "" : String(v).trim();
  }
  if (!name) {
    msg(player, "§c名称不能为空。");
    return;
  }
  if (name.length > 24) name = name.slice(0, 24);

  // 落笔前重读，避免覆盖别人刚存的
  const points = loadPoints();
  const loc = player.location;
  const pt = {
    name: name,
    x: Math.floor(loc.x),
    y: Math.floor(loc.y),
    z: Math.floor(loc.z),
  };

  let replaced = false;
  for (let i = 0; i < points.length; i++) {
    if (points[i].name === pt.name) {
      points[i] = pt;
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    if (points.length >= MAX_POINTS) {
      msg(player, "§c坐标点已满（最多 " + MAX_POINTS + " 个）。");
      return;
    }
    points.push(pt);
  }

  if (savePoints(points)) {
    msg(player, "§a已记录 " + pt.name + " (" + pt.x + ", " + pt.y + ", " + pt.z + ")");
    notifyOthers(player, "§7" + player.name + " 记录了共享坐标「" + pt.name + "」。");
  } else {
    msg(player, "§c保存失败。");
  }
}

// ------------------------------------------------------------ 删除坐标

async function deletePointMenu(player) {
  while (true) {
    const points = loadPoints();
    if (points.length === 0) {
      msg(player, "§e还没有记录任何坐标点。");
      return;
    }

    const form = new ActionFormData()
      .title("删除坐标")
      .body("已记录 " + points.length + " 个共享坐标点。\n选择要删除的坐标。");
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      form.button(p.name + "  (" + p.x + ", " + p.y + ", " + p.z + ")");
    }
    form.button("返回");

    const res = await showForm(player, form);
    if (!res || res.canceled) return;
    if (res.selection >= points.length) return;

    const target = points[res.selection];

    // 二次确认，防误触
    const cf = new ActionFormData()
      .title("确认删除")
      .body("确定删除坐标「" + target.name + "」？\n(" + target.x + ", " + target.y + ", " + target.z + ")\n删除后无法恢复。")
      .button("§c确认删除")
      .button("取消");

    const cr = await showForm(player, cf);
    if (!cr || cr.canceled) return;
    if (cr.selection !== 0) continue;

    // 落笔前重读，按名字定位，避免索引错乱
    const fresh = loadPoints();
    let idx = -1;
    for (let i = 0; i < fresh.length; i++) {
      if (fresh[i].name === target.name) { idx = i; break; }
    }
    if (idx < 0) {
      msg(player, "§e该坐标点已不存在。");
      continue;
    }

    fresh.splice(idx, 1);
    if (savePoints(fresh)) {
      msg(player, "§a已删除坐标「" + target.name + "」。");
      notifyOthers(player, "§7" + player.name + " 删除了共享坐标「" + target.name + "」。");
    } else {
      msg(player, "§c保存失败。");
    }
    // 继续循环，方便连续删除
  }
}

// ------------------------------------------------------------ 传送

function parseCoords(text) {
  let s = String(text === undefined || text === null ? "" : text).trim();
  if (!s) return { ok: false };
  s = s.replace(/，/g, ",").replace(/\s+/g, " ");

  let arr;
  if (s.indexOf(",") >= 0) {
    arr = s.split(",");
  } else {
    arr = s.split(" ");
  }
  for (let i = 0; i < arr.length; i++) arr[i] = arr[i].trim();

  let x, y, z;
  if (arr.length === 2) {
    x = Number(arr[0]);
    y = null;
    z = Number(arr[1]);
  } else if (arr.length >= 3) {
    x = Number(arr[0]);
    y = arr[1] === "" ? null : Number(arr[1]);
    z = Number(arr[2]);
  } else {
    return { ok: false };
  }

  if (!isFinite(x) || !isFinite(z)) return { ok: false };
  if (y !== null && !isFinite(y)) return { ok: false };
  return { ok: true, x: x, y: y, z: z };
}

function doTeleport(player, x, y, z) {
  try {
    player.teleport({ x: x, y: y, z: z });
    return true;
  } catch (e1) {}

  try {
    player.runCommand("tp @s " + x + " " + y + " " + z);
    return true;
  } catch (e2) {}

  return false;
}

function teleportTo(player, x, y, z) {
  const fx = Math.floor(x);
  const fz = Math.floor(z);
  let fy = y;

  if (fy === null || fy === undefined || !isFinite(fy)) {
    fy = surfaceY(player.dimension, fx, fz);
    if (fy === null) {
      msg(player, "§c无法获取 (" + fx + ", " + fz + ") 的地表高度，目标区块可能未加载。");
      return;
    }
  }

  if (doTeleport(player, x, fy, z)) {
    msg(player, "§a已传送至 (" + fx + ", " + Math.floor(fy) + ", " + fz + ")。");
  } else {
    msg(player, "§c传送失败。");
  }
}

async function teleportCustom(player) {
  const form = new ModalFormData()
    .title("传送到指定坐标")
    .textField("坐标（x y z，y 可留空自动采样地表）", "例如：100 64 -200 或 100 -200");
  const res = await showForm(player, form);
  if (!res || res.canceled) return;

  let raw = "";
  if (res.formValues && res.formValues.length > 0) {
    const v = res.formValues[0];
    raw = v === undefined || v === null ? "" : String(v).trim();
  }
  const p = parseCoords(raw);
  if (!p.ok) {
    msg(player, "§c坐标格式不对，请填：x y z，或 x z（省略 y）。");
    return;
  }
  teleportTo(player, p.x, p.y, p.z);
}

// 传送到玩家：同维度直接飞，跨维度先试维度参数再退命令
function teleportToPlayer(player, target) {
  if (!target) return;

  if (target.id === player.id) {
    msg(player, "§e这就是你自己所在的位置。");
    return;
  }

  const loc = target.location;

  let sameDim = false;
  try { sameDim = player.dimension.id === target.dimension.id; } catch (e) {}

  if (sameDim) {
    if (doTeleport(player, loc.x, loc.y, loc.z)) {
      msg(player, "§a已传送至 " + target.name + "。");
    } else {
      msg(player, "§c传送失败。");
    }
    return;
  }

  try {
    player.teleport(loc, { dimension: target.dimension });
    msg(player, "§a已传送至 " + target.name + "。");
    return;
  } catch (e1) {}

  try {
    const name = target.name;
    const sel = /^[A-Za-z0-9_]{1,16}$/.test(name) ? name : '@a[name="' + name + '"]';
    player.runCommand("tp @s " + sel);
    msg(player, "§a已传送至 " + target.name + "。");
    return;
  } catch (e2) {}

  msg(player, "§c跨维度传送失败，目标玩家可能在别的维度。");
}

// 在线玩家列表，含自己
async function openPlayerMenu(player) {
  const players = [];
  try {
    const all = world.getAllPlayers();
    for (let i = 0; i < all.length; i++) players.push(all[i]);
  } catch (e) {}

  if (players.length === 0) {
    msg(player, "§e当前没有在线玩家。");
    return;
  }

  const form = new ActionFormData()
    .title("传送 · 在线玩家")
    .body("当前在线 " + players.length + " 人，选择要传送到的玩家。");
  for (let i = 0; i < players.length; i++) {
    const t = players[i];
    const l = t.location;
    const mine = t.id === player.id ? "（自己）" : "";
    form.button(t.name + mine + "  (" +
      Math.floor(l.x) + ", " + Math.floor(l.y) + ", " + Math.floor(l.z) + ")");
  }
  form.button("返回");

  const res = await showForm(player, form);
  if (!res || res.canceled) return;
  if (res.selection >= players.length) return;

  teleportToPlayer(player, players[res.selection]);
}

// 传送菜单：仅指定坐标 + 已记录坐标点
async function openTeleportMenu(player) {
  const points = loadPoints();
  const form = new ActionFormData()
    .title("传送 · 选择目的地")
    .body("第一项可输入任意坐标；其余为共享的已记录坐标点。");
  form.button("✦ 传送到指定坐标");
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    form.button(p.name + "  (" + p.x + ", " + p.y + ", " + p.z + ")");
  }
  form.button("返回");

  const res = await showForm(player, form);
  if (!res || res.canceled) return;
  if (res.selection === 0) {
    await teleportCustom(player);
    return;
  }
  if (res.selection >= points.length + 1) return;
  const pt = points[res.selection - 1];
  if (!pt) return;
  teleportTo(player, pt.x, pt.y, pt.z);
}

// ------------------------------------------------------------ 主菜单

export async function showMapMenu(player) {
  while (true) {
    const points = loadPoints();
    const loc = player.location;
    const px = Math.floor(loc.x);
    const py = Math.floor(loc.y);
    const pz = Math.floor(loc.z);

    let body = "当前坐标 (" + px + ", " + py + ", " + pz + ")\n";
    body += "共享坐标点 " + points.length + "/" + MAX_POINTS + " 个";
    if (points.length > 0) {
      const show = points.slice(0, 6);
      for (let i = 0; i < show.length; i++) {
        const p = show[i];
        body += "\n· " + p.name + " (" + p.x + ", " + p.y + ", " + p.z + ")";
      }
      if (points.length > show.length) body += "\n· ……";
    }

    const form = new ActionFormData()
      .title("道术舆图")
      .body(body)
      .button("记录坐标")
      .button("传送到坐标")
      .button("传送到玩家")
      .button("删除坐标")
      .button("关闭");

    const res = await showForm(player, form);
    if (!res || res.canceled) return;

    if (res.selection === 0) {
      await recordPoint(player);
      continue;
    }
    if (res.selection === 1) {
      await openTeleportMenu(player);
      continue;
    }
    if (res.selection === 2) {
      await openPlayerMenu(player);
      continue;
    }
    if (res.selection === 3) {
      await deletePointMenu(player);
      continue;
    }
    return;
  }
}

export function openMap(player) {
  const p = showMapMenu(player);
  if (p && typeof p.catch === "function") p.catch(function () {});
}