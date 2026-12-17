// 道术舆图 · 脚本入口（整合入主包）
//
// 入口：
//   items:map_taoism 右键 / 长按使用 → 打开地图界面
//   /scriptevent map:open       调试打开
//   /scriptevent map:give       补发一张地图
//   /scriptevent map:gift_reset 重置首发标记，重进世界重新发放
//
// 发放：每位玩家首次进入世界时发一张，玩家动态属性记录，死亡重生不重发。
import { world, system, ItemStack } from "@minecraft/server";
import { openMap } from "./map_ui.js";

const MAP_ID = "items:map_taoism";
const GIFT_KEY = "taoism:map:gifted";

const cooldown = new Map();
const COOLDOWN_TICKS = 6;

function msg(player, text) {
  try { player.sendMessage(text); } catch (e) {}
}

function diag(text) {
  try { console.warn("[道术舆图] " + text); } catch (e) {}
}

function inCooldown(playerId) {
  const now = system.currentTick;
  const last = cooldown.get(playerId);
  if (last !== undefined && now - last < COOLDOWN_TICKS) return true;
  cooldown.set(playerId, now);
  return false;
}

function hasGift(player) {
  try {
    return player.getDynamicProperty(GIFT_KEY) === true;
  } catch (e) {
    return false;
  }
}

function setGift(player) {
  try {
    player.setDynamicProperty(GIFT_KEY, true);
  } catch (e) {}
}

function isPlainName(name) {
  return /^[A-Za-z0-9_]{1,16}$/.test(name);
}

function targetOf(player) {
  if (isPlainName(player.name)) return player.name;
  return '@a[name="' + player.name + '"]';
}

function giveMap(player) {
  try {
    player.runCommand("give @s " + MAP_ID);
    return true;
  } catch (e1) {}

  try {
    player.dimension.runCommand("give " + targetOf(player) + " " + MAP_ID);
    return true;
  } catch (e2) {}

  try {
    const inv = player.getComponent("minecraft:inventory");
    if (inv && inv.container) {
      inv.container.addItem(new ItemStack(MAP_ID, 1));
      return true;
    }
  } catch (e3) {}

  return false;
}

function resolvePlayer(ev) {
  const src = ev.sourceEntity;
  if (src && src.typeId === "minecraft:player") return src;
  try {
    const all = world.getAllPlayers();
    if (all.length === 1) return all[0];
  } catch (e) {}
  return undefined;
}

export function initMap() {
  // 物品右键入口
  try {
    world.afterEvents.itemStartUse.subscribe(function (ev) {
      const player = ev.source;
      if (!player || player.typeId !== "minecraft:player") return;
      const stack = ev.itemStack;
      if (!stack || stack.typeId !== MAP_ID) return;
      if (inCooldown(player.id)) return;

      system.runTimeout(function () {
        try {
          openMap(player);
        } catch (e) {}
      }, 1);
    });
  } catch (err) {
    diag("itemStartUse 订阅失败：" + err);
  }

  // 命令入口
  try {
    system.afterEvents.scriptEventReceive.subscribe(function (ev) {
      const id = ev.id;
      if (id.indexOf("map:") !== 0) return;

      const player = resolvePlayer(ev);
      if (!player) return;

      system.runTimeout(function () {
        try {
          if (id === "map:open") {
            openMap(player);
          } else if (id === "map:give") {
            if (giveMap(player)) msg(player, "§a已发放道术舆图。");
            else msg(player, "§c发放失败。");
          } else if (id === "map:gift_reset") {
            const all = world.getAllPlayers();
            for (let i = 0; i < all.length; i++) {
              try { all[i].setDynamicProperty(GIFT_KEY, undefined); } catch (e) {}
            }
            msg(player, "§a舆图首发标记已重置，重进世界将重新发放。");
          }
        } catch (e) {}
      }, 1);
    });
  } catch (err) {
    diag("scriptEventReceive 订阅失败：" + err);
  }

  // 开局分发给所有玩家：每人一次
  try {
    world.afterEvents.playerSpawn.subscribe(function (ev) {
      const player = ev.player;
      if (!player) return;

      system.run(function () {
        try {
          if (hasGift(player)) return;
          if (giveMap(player)) setGift(player);
        } catch (e) {}
      });
    });
  } catch (err) {
    diag("playerSpawn 订阅失败：" + err);
  }

  // 清理
  try {
    world.afterEvents.playerLeave.subscribe(function (ev) {
      cooldown.delete(ev.playerId);
    });
  } catch (e) {}

  diag("已初始化");
}