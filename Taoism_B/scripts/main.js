// 道术 Taoism Craft · 脚本入口
// 职责：打开「道术档案」查询界面。
//
// 触发链路：
//   guide.json 末尾交互项（空手，interactions 共 277 条）的事件体为 queue_command:
//       scriptevent guide:touch
//   交互命中后由 guide 实体自身执行该命令。
//   关键点：此时 ev.sourceEntity 是 guide 实体而不是玩家，
//   必须从实体位置反查最近的玩家，否则拿不到要开界面的对象。
//
// 两个事件 id 的区别：
//   guide:touch  来自实体交互，会校验主手必须为空
//   guide:open   手动命令入口，不校验主手，便于调试
import { world, system } from "@minecraft/server";
import { openGuide } from "./guide_ui.js";
// 首次进入引导：侧效应导入，注册 playerSpawn 发放逻辑
import "./onboarding.js";

// 反查最近玩家的半径（格）
const NEAR_RADIUS = 16;

// 允许直接触发的实体形态
const GUIDE_IDS = new Set([
  "entity:guide",
  "entity:guide_sit",
]);

// 同一次交互可能连发两次，短时去重，避免叠开多个界面
const cooldown = new Map();
const COOLDOWN_TICKS = 10;

function inCooldown(playerId) {
  const now = system.currentTick;
  const last = cooldown.get(playerId);
  if (last !== undefined && now - last < COOLDOWN_TICKS) return true;
  cooldown.set(playerId, now);
  return false;
}

// 统一延一 tick 再开，避开命令/事件栈
function push(player) {
  system.runTimeout(function () {
    try {
      openGuide(player);
    } catch (err) {
      // 玩家可能已离线
    }
  }, 1);
}

function isPlayer(entity) {
  return !!entity && entity.typeId === "minecraft:player";
}

// 主手是否为空。读不到装备组件时返回 false（宁可不开，也不误开）
function isEmptyHand(player) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return false;
    return eq.getEquipment("Mainhand") === undefined;
  } catch (err) {
    return false;
  }
}

function dist2(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return dx * dx + dy * dy + dz * dz;
}

// 从实体位置反查最近的玩家；找不到返回 undefined
function nearestPlayer(entity) {
  let best;
  let bestD = Infinity;

  try {
    const list = entity.dimension.getPlayers({
      location: entity.location,
      maxDistance: NEAR_RADIUS,
    });
    for (let i = 0; i < list.length; i++) {
      const d = dist2(list[i].location, entity.location);
      if (d < bestD) {
        bestD = d;
        best = list[i];
      }
    }
  } catch (err) {
    // dimension.getPlayers 不可用时走下面的兜底
  }
  if (best) return best;

  try {
    const all = world.getAllPlayers();
    for (let i = 0; i < all.length; i++) {
      const d = dist2(all[i].location, entity.location);
      if (d < bestD) {
        bestD = d;
        best = all[i];
      }
    }
  } catch (err) {
    // 忽略
  }
  return best;
}

// 把来源实体解析成真正要开界面的玩家
function resolvePlayer(source) {
  if (!source) return undefined;
  if (isPlayer(source)) return source;
  return nearestPlayer(source);
}

// ---------------------------------------------------------------- 命令入口
// guide:touch  实体交互触发，校验空手
// guide:open   手动触发，不校验空手
// guide:ping   确认脚本在线
try {
  system.afterEvents.scriptEventReceive.subscribe(function (ev) {
    if (ev.id === "guide:ping") {
      const p = resolvePlayer(ev.sourceEntity);
      if (p) p.sendMessage("§a[道术档案] 脚本在线。");
      return;
    }

    if (ev.id !== "guide:touch" && ev.id !== "guide:open") return;

    const player = resolvePlayer(ev.sourceEntity);
    if (!player) return;

    // 交互触发时再核一次主手，确保只响应空手
    if (ev.id === "guide:touch" && !isEmptyHand(player)) return;

    if (inCooldown(player.id)) return;
    push(player);
  });
} catch (err) {
  // 本版本若不支持 scriptEventReceive，仅影响命令入口
}

// ---------------------------------------------------------------- 兜底交互入口
// 实体 event 已直接执行命令，这里是脚本事件失效时的备份
try {
  world.afterEvents.playerInteractWithEntity.subscribe(function (ev) {
    const player = ev.player;
    const target = ev.target;
    if (!player || !target) return;
    if (!GUIDE_IDS.has(target.typeId)) return;
    if (!isEmptyHand(player)) return;

    if (inCooldown(player.id)) return;
    push(player);
  });
} catch (err) {
  // 忽略
}

// ---------------------------------------------------------------- 清理
try {
  world.afterEvents.playerLeave.subscribe(function (ev) {
    cooldown.delete(ev.playerId);
  });
} catch (err) {
  // 忽略
}

console.warn("[道术档案] 脚本已加载");