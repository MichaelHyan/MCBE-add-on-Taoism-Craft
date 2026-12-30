// 道术 Taoism Craft · 脚本入口
//
// 事件 id：
//   guide:touch        实体交互触发，名单内物品只出字幕、不弹界面
//   guide:open         手动命令入口，不校验主手，便于调试
//   guide:ping         确认脚本在线
//
// 加载项：
//   道术档案（guide_ui.js）—— 本文件直接注册交互
//   引导发放（onboarding.js）—— 由 initOnboarding() 显式初始化
//   随身储物（pack_main.js）—— 由 initPack() 显式初始化
//   回收装置（rec_main.js）—— 由 initRec() 显式初始化
//   元气弹（spb_main.js）—— 由 initSpb() 显式初始化
//
// 构建期开关（非运行期）：
//   PACK_BEGIN ~ PACK_END 之间的内容为「整合版专用」。
//   build_mcaddon.py 生成非整合版时会整段剔除，
//   效果是背包脚本文件仍在包内，但不会 import、不会注册事件，
//   即「仅禁用导入阶段，不删除功能」。
//
// 2.x 适配：
//   Entity.getComponent 现在可能抛异常，全部包在 try/catch 里。
//   server-ui 2.4.0 才有 CustomForm + multiButtonRow。
import { world, system } from "@minecraft/server";
import { openGuide } from "./guide_ui.js";
import { GUIDE_SAY_IDS } from "./guide_say_ids.js";
import { initOnboarding } from "./onboarding.js";
// >>> PACK_BEGIN
import { initPack } from "./pack_main.js";
// <<< PACK_END
import { initEnchant } from "./enchant_ui.js";
import { initMap } from "./map_main.js";
import { initRec } from "./rec_main.js";
import { initSpb } from "./spb_main.js";
import { initPush } from "./push_main.js";
import { initNian } from "./nian_main.js";

// 版本标记：/scriptevent guide:ping 的回复会带上它
const BUILD_TAG = "v13";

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

// 名单内的物品已有专属 say 台词，交互时不再弹出道术档案界面
function isSayOnlyItem(player) {
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return false;
    const item = eq.getEquipment("Mainhand");
    if (!item) return false;
    return GUIDE_SAY_IDS.has(item.typeId);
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

    // 名单内物品已有专属 say 台词，交互时只出字幕、不弹档案界面
    if (ev.id === "guide:touch" && isSayOnlyItem(player)) {
      return;
    }

    if (inCooldown(player.id)) return;
    push(player);
  });
} catch (err) {
  // 本版本若不支持 scriptEventReceive，仅影响命令入口
}

// ---------------------------------------------------------------- 清理
try {
  world.afterEvents.playerLeave.subscribe(function (ev) {
    cooldown.delete(ev.playerId);
  });
} catch (err) {
  // 忽略
}

// ---------------------------------------------------------------- 计分板统一注册
// 原先散落在各动画控制器 / 函数里的 159 处 scoreboard objectives add，
// 已统一收敛到 functions/sb_init.mcfunction；
// 这里只在世界首次加载时执行一次，后续进入世界直接跳过。
try {
  const SB_INIT_FLAG = "taoism_sb_init";
  system.runTimeout(function () {
    try {
      if (world.getDynamicProperty(SB_INIT_FLAG)) return;
      world.getDimension("overworld").runCommand("function sb_init");
      world.setDynamicProperty(SB_INIT_FLAG, true);
    } catch (err) {
      try {
        console.warn("[计分板] sb_init 执行失败：" + err);
      } catch (e) {
        // 忽略
      }
    }
  }, 1);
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

// ---------------------------------------------------------------- 随身储物初始化
// 独立 try/catch：储物出问题不影响道术档案与引导。
// 非整合版整段会被构建脚本剔除。
// >>> PACK_BEGIN
try {
  initPack();
} catch (err) {
  try {
    console.warn("[随身储物] 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}
// <<< PACK_END

// ---------------------------------------------------------------- 附魔编辑器初始化
// 独立 try/catch：附魔出问题不影响道术档案、引导与储物。
try {
  initEnchant();
} catch (err) {
  try {
    console.warn("[附魔编辑器] 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}

// ---------------------------------------------------------------- 道术舆图初始化
// 独立 try/catch：地图出问题不影响其他功能。
try {
  initMap();
} catch (err) {
  try {
    console.warn("[道术舆图] 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}

// ---------------------------------------------------------------- 回收装置初始化
// 独立 try/catch：回收装置出问题不影响其他功能。
try {
  initRec();
} catch (err) {
  try {
    console.warn("[回收装置] 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}

// ---------------------------------------------------------------- 元气弹初始化
// 独立 try/catch：气弹出问题不影响其他功能。
try {
  initSpb();
} catch (err) {
  try {
    console.warn("[气弹] 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}

// ---------------------------------------------------------------- 推力初始化
// 独立 try/catch：推力出问题不影响其他功能。
try {
  initPush();
} catch (err) {
  try {
    console.warn("[推力] 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}

// ---------------------------------------------------------------- 年兽初始化
// 独立 try/catch：年兽出问题不影响其他功能。
try {
  initNian();
} catch (err) {
  try {
    console.warn("[年兽] 初始化失败：" + err);
  } catch (e) {
    // 忽略
  }
}

console.warn("[道术档案] 脚本已加载 " + BUILD_TAG);