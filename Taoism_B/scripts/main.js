// 道术 Taoism Craft · 脚本入口
// 职责：打开「道术档案」查询界面、储物界面。
//
// 事件 id：
//   guide:touch        实体交互触发，会二次校验主手为空
//   guide:open         手动命令入口，不校验主手，便于调试
//   guide:ping         确认脚本在线
//   storage:private    打开自己的 27 格私有储物
//   storage:public     打开公用 27 格储物
//   storage:reset      清空储物（公用需管理员）
//
// 聊天触发（需 @minecraft/server 2.14+）：
//   聊天栏输入 #pack 或 #pack@s  → 打开私人储物
//   聊天栏输入 #pack@a           → 打开公用储物
//   该事件在 2.14.0-beta 才有，当前 2.0.0 下会自动跳过，不影响其他功能。
//
// 2.x 适配：
//   Entity.getComponent 现在可能抛异常，全部包在 try/catch 里。
//   server-ui 2.4.0 才有 CustomForm + multiButtonRow。
import { world, system } from "@minecraft/server";
import { openGuide } from "./guide_ui.js";
import { initOnboarding } from "./onboarding.js";
import { openStore, openStoreReset } from "./storage.js";

// 版本标记：/scriptevent guide:ping 的回复会带上它
const BUILD_TAG = "v11";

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

// 统一延一 tick 再开，避开命令 / 事件栈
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

// 2.x 里 getComponent 可能抛异常，读不到一律视为主手为空
function isEmptyHand(player) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return true;
    return eq.getEquipment("Mainhand") === undefined;
  } catch (err) {
    return true;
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
      if (d < bestD) { bestD = d; best = list[i]; }
    }
  } catch (err) {
    // 忽略
  }
  if (best) return best;

  try {
    const all = world.getAllPlayers();
    for (let i = 0; i < all.length; i++) {
      const d = dist2(all[i].location, entity.location);
      if (d < bestD) { bestD = d; best = all[i]; }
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

// 兜底：来源解析失败时，若只有一名玩家在线，直接用他
function fallbackPlayer() {
  try {
    const all = world.getAllPlayers();
    if (all.length === 1) return all[0];
  } catch (err) {
    // 忽略
  }
  return undefined;
}

function diag(msg) {
  try {
    console.warn("[道术档案] " + msg);
  } catch (err) {
    // 忽略
  }
}

// ---------------------------------------------------------------- 命令入口
try {
  system.afterEvents.scriptEventReceive.subscribe(function (ev) {
    if (ev.id === "guide:ping") {
      const p = resolvePlayer(ev.sourceEntity) || fallbackPlayer();
      const text = "§a[道术档案] 脚本在线 " + BUILD_TAG + "。";
      if (p) {
        p.sendMessage(text);
        return;
      }
      const all = world.getAllPlayers();
      for (let i = 0; i < all.length; i++) {
        try { all[i].sendMessage(text); } catch (e) {}
      }
      return;
    }

    if (ev.id !== "guide:touch" && ev.id !== "guide:open") return;

    let player = resolvePlayer(ev.sourceEntity);
    if (!player) player = fallbackPlayer();

    if (!player) {
      diag(
        "已收到 " + ev.id + "，但未能定位玩家（sourceEntity=" +
        (ev.sourceEntity ? ev.sourceEntity.typeId : "空") + "）"
      );
      return;
    }

    // 交互触发时再核一次主手；读不到装备组件时放行
    if (ev.id === "guide:touch" && !isEmptyHand(player)) {
      diag("已收到 guide:touch，但主手不为空，已忽略。");
      return;
    }

    if (inCooldown(player.id)) return;
    push(player);
  });
} catch (err) {
  // 本版本若不支持 scriptEventReceive，仅影响命令入口
}

// ---------------------------------------------------------------- 储物入口
// 单独一个订阅，避免影响上面道术档案的分支结构。
// ev 在事件结束后可能失效，先把 id 和 player 取成局部变量再延后开界面。
try {
  system.afterEvents.scriptEventReceive.subscribe(function (ev) {
    if (
      ev.id !== "storage:private" &&
      ev.id !== "storage:public" &&
      ev.id !== "storage:reset"
    ) return;

    const player = resolvePlayer(ev.sourceEntity) || fallbackPlayer();
    if (!player) {
      diag("已收到 " + ev.id + "，但未能定位玩家。");
      return;
    }

    const id = ev.id;
    system.runTimeout(function () {
      try {
        if (id === "storage:reset") {
          openStoreReset(player);
        } else {
          openStore(player, id === "storage:public" ? "pub" : "priv");
        }
      } catch (err) {
        // 玩家可能已离线
      }
    }, 1);
  });
} catch (err) {
  // 忽略
}

// ---------------------------------------------------------------- 聊天触发
// #pack / #pack@s → 私有；#pack@a → 公用。
// 注意：world.beforeEvents.chatSend 在 @minecraft/server 2.14.0 才有，
// 当前 manifest 锁 2.0.0，取不到就跳过，不影响其他入口。
// 关掉这条消息本身（cancel），不在公屏留痕。
try {
  const chatSig = world.beforeEvents.chatSend;
  if (chatSig && typeof chatSig.subscribe === "function") {
    chatSig.subscribe(function (ev) {
      const raw = ev.message;
      if (typeof raw !== "string") return;

      const text = raw.trim().toLowerCase();
      if (text !== "#pack" && text !== "#pack@s" && text !== "#pack@a") return;

      const player = ev.sender;
      if (!player) return;

      // 吞掉这条聊天，不让它广播出去
      try { ev.cancel = true; } catch (e) {}

      const scope = text === "#pack@a" ? "pub" : "priv";
      system.runTimeout(function () {
        try {
          openStore(player, scope);
        } catch (err) {
          // 玩家可能已离线
        }
      }, 1);
    });
    diag("聊天触发已启用：#pack / #pack@s 私有，#pack@a 公用。");
  } else {
    diag(
      "聊天触发未启用：world.beforeEvents.chatSend 不存在。" +
      "该功能需 @minecraft/server 2.14.0+，当前为 2.0.0。"
    );
  }
} catch (err) {
  diag("聊天触发订阅失败：" + err);
}

// ---------------------------------------------------------------- 兜底交互入口
// 实体 event 已直接执行命令，这里是脚本事件失效时的备份。
// 该事件自带 ev.player，不依赖来源解析，是最可靠的入口。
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

// ---------------------------------------------------------------- 发书初始化
// 放在最后：交互订阅已全部注册完毕。
try {
  initOnboarding();
} catch (err) {
  try {
    console.warn("[引导] onboarding 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}

console.warn("[道术档案] 脚本已加载 " + BUILD_TAG);