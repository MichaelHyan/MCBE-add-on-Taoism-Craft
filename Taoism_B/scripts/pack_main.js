// 随身储物 · 脚本入口（整合入主包）
//
// 移植自 other/Pack_B/scripts/main.js，相对原版改动：
//   1. 物品 ID：pack:private / pack:public → items:pack_private / items:pack_public
//   2. 首发标记键：pack:gifted → taoism:pack:gifted
//   3. 所有事件订阅收进 initPack()，由 main.js 显式调用
//      （与 onboarding.js 同一模式：加载期不注册事件，初始化失败不波及主包）
//   4. 首发只发私人背包（原版发私人+公用，公用意义不大且占背包格）
//
// 交互（纯脚本，不覆盖 player 实体，不依赖动画控制器）：
//   右键使用 items:pack_private  → 打开私人储物
//   右键使用 items:pack_public   → 打开公用储物
//   潜行 + 右键                  → 在私人 / 公用之间切换
//
// 为什么用 itemStartUse 而不是 itemUse：
//   物品是 food + use_duration 999999 的写法，不会真正用光，
//   itemUse 只在「用完」时触发，等到天荒地老。
//   itemStartUse 在按下右键那一刻触发，正合适。
//   手机端：长按屏幕等同于按住右键，同样触发 itemStartUse。
//
// 调试指令：
//   /scriptevent pack:open_private   打开私人储物
//   /scriptevent pack:open_shared    打开公用储物
//   /scriptevent pack:reset          清空（公用需管理员）
//   /scriptevent pack:give           给自己一套背包物品
//   /scriptevent pack:gift_reset     重置首发标记，下次进服重发
import { world, system, ItemStack } from "@minecraft/server";
import { openStore, openStoreReset } from "./pack_store.js";

const PRIVATE_ID = "items:pack_private";
const PUBLIC_ID = "items:pack_public";

// 首发标记，玩家级。死亡重生不重发。
const GIFT_KEY = "taoism:pack:gifted";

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
  try { console.warn("[随身储物] " + text); } catch (e) {}
}

// ------------------------------------------------------------ 主手替换

function swapTo(player, typeId) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return false;
    eq.setEquipment("Mainhand", new ItemStack(typeId, 1));
    return true;
  } catch (e) {
    return false;
  }
}

// ------------------------------------------------------------ 物品交互

function handleUse(player, typeId, sneaking) {
  // 潜行：切换物品本体，不打开界面
  if (sneaking) {
    const target = typeId === PRIVATE_ID ? PUBLIC_ID : PRIVATE_ID;
    if (swapTo(player, target)) {
      try { player.playSound("random.orb", { pitch: 1.4, volume: 0.6 }); } catch (e) {}
      msg(player, target === PRIVATE_ID ? "§b已切换为私人背包。" : "§e已切换为公用背包。");
    } else {
      msg(player, "§c切换失败。");
    }
    return;
  }

  const scope = typeId === PUBLIC_ID ? "shared" : "private";

  // 延一 tick 再开，避开事件栈
  system.runTimeout(function () {
    try {
      openStore(player, scope);
    } catch (err) {
      // 玩家可能已离线
    }
  }, 1);
}

// ------------------------------------------------------------ 发放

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

function givePack(player, typeId) {
  const id = typeId || PRIVATE_ID;

  try {
    player.runCommand("give @s " + id);
    return true;
  } catch (e1) {}

  try {
    player.dimension.runCommand("give " + player.name + " " + id);
    return true;
  } catch (e2) {}

  try {
    const inv = player.getComponent("minecraft:inventory");
    if (inv && inv.container) {
      inv.container.addItem(new ItemStack(id, 1));
      return true;
    }
  } catch (e3) {}

  return false;
}

// ------------------------------------------------------------ 初始化

export function initPack() {
  // 物品交互
  try {
    world.afterEvents.itemStartUse.subscribe(function (ev) {
      const player = ev.source;
      if (!player || player.typeId !== "minecraft:player") return;

      const stack = ev.itemStack;
      if (!stack) return;

      const id = stack.typeId;
      if (id !== PRIVATE_ID && id !== PUBLIC_ID) return;

      if (inCooldown(player.id)) return;

      let sneaking = false;
      try { sneaking = player.isSneaking === true; } catch (e) {}

      handleUse(player, id, sneaking);
    });
  } catch (err) {
    diag("itemStartUse 订阅失败：" + err);
  }

  // 命令入口
  try {
    system.afterEvents.scriptEventReceive.subscribe(function (ev) {
      if (ev.id.indexOf("pack:") !== 0) return;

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
          if (id === "pack:open_private") {
            openStore(player, "private");
          } else if (id === "pack:open_shared") {
            openStore(player, "shared");
          } else if (id === "pack:reset") {
            openStoreReset(player);
          } else if (id === "pack:give") {
            givePack(player, PRIVATE_ID);
            givePack(player, PUBLIC_ID);
            msg(player, "§a已给予私人背包与公用背包各一个。");
          } else if (id === "pack:gift_reset") {
            try { player.setDynamicProperty(GIFT_KEY, undefined); } catch (e) {}
            msg(player, "§a首发标记已重置，重进世界将重新发放。");
          }
        } catch (err) {
          // 玩家可能已离线
        }
      }, 1);
    });
  } catch (err) {
    diag("scriptEventReceive 订阅失败：" + err);
  }

  // 首发：仅私人背包
  try {
    world.afterEvents.playerSpawn.subscribe(function (ev) {
      const player = ev.player;
      if (!player) return;

      system.run(function () {
        try {
          if (hasGift(player)) return;
          if (givePack(player, PRIVATE_ID)) setGift(player);
        } catch (err) {
          // 忽略
        }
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
  } catch (err) {
    // 忽略
  }

  diag("已初始化");
}