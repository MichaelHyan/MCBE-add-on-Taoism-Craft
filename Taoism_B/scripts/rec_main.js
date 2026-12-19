// 回收装置 · 脚本入口
//
// 交互（纯脚本，不覆盖 player 实体，不依赖动画控制器）：
//   右键使用 items:rec  → 打开回收装置主界面
//
// 为什么用 itemStartUse：
//   物品是 food + use_duration 999999 的写法，不会真正用光，
//   itemUse 只在「用完」时触发，等到天荒地老。
//   手机端长按屏幕等同于按住右键，同样触发 itemStartUse。
//
// 调试指令：
//   /scriptevent rec:open         打开回收装置主界面
//   /scriptevent rec:give         给自己一个回收装置
//
// 旧版 entity:rec 的交互表、交易表、动画控制器已全部弃用（文件已移除）。
import { world, system, ItemStack } from "@minecraft/server";
import { openRec } from "./rec_ui.js";

const REC_ID = "items:rec";

// 短时去重：一次长按可能在同一 tick 内产生多个事件
const cooldown = new Map();
const COOLDOWN_TICKS = 6;

function inCooldown(playerId) {
  const now = system.currentTick;
  const last = cooldown.get(playerId);
  if (last !== undefined && now - last < COOLDOWN_TICKS) return true;
  cooldown.set(playerId, now);
  return false;
}

function msg(player, text) {
  try { player.sendMessage(text); } catch (e) {}
}

function diag(text) {
  try { console.warn("[回收装置] " + text); } catch (e) {}
}

function openLater(player) {
  system.runTimeout(function () {
    try {
      const p = openRec(player);
      if (p && typeof p.catch === "function") p.catch(function () {});
    } catch (e) {
      // 玩家可能已离线
    }
  }, 1);
}

function giveRec(player) {
  try {
    player.runCommand("give @s " + REC_ID);
    return true;
  } catch (e1) {}

  try {
    player.dimension.runCommand("give " + player.name + " " + REC_ID);
    return true;
  } catch (e2) {}

  try {
    const inv = player.getComponent("minecraft:inventory");
    if (inv && inv.container) {
      inv.container.addItem(new ItemStack(REC_ID, 1));
      return true;
    }
  } catch (e3) {}

  return false;
}

// ------------------------------------------------------------ 初始化

export function initRec() {
  // 物品交互
  try {
    world.afterEvents.itemStartUse.subscribe(function (ev) {
      const player = ev.source;
      if (!player || player.typeId !== "minecraft:player") return;

      const stack = ev.itemStack;
      if (!stack || stack.typeId !== REC_ID) return;

      if (inCooldown(player.id)) return;
      openLater(player);
    });
  } catch (err) {
    diag("itemStartUse 订阅失败：" + err);
  }

  // 命令入口
  try {
    system.afterEvents.scriptEventReceive.subscribe(function (ev) {
      if (ev.id.indexOf("rec:") !== 0) return;

      let player;
      const src = ev.sourceEntity;
      if (src && src.typeId === "minecraft:player") {
        player = src;
      } else {
        try {
          const all = world.getAllPlayers();
          if (all.length === 1) player = all[0];
        } catch (e) {}
      }
      if (!player) {
        diag("收到 " + ev.id + " 但未能定位玩家。");
        return;
      }

      const id = ev.id;
      system.runTimeout(function () {
        try {
          if (id === "rec:open") {
            const p = openRec(player);
            if (p && typeof p.catch === "function") p.catch(function () {});
          } else if (id === "rec:give") {
            giveRec(player);
            msg(player, "§a已给予回收装置。");
          }
        } catch (err) {
          // 玩家可能已离线
        }
      }, 1);
    });
  } catch (err) {
    diag("scriptEventReceive 订阅失败：" + err);
  }

  // 清理
  try {
    world.afterEvents.playerLeave.subscribe(function (ev) {
      cooldown.delete(ev.playerId);
    });
  } catch (err) {
    // 忽略
  }

  diag("已初始化");
}