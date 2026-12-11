// 首次进入引导 · 物品发放
//
// 职责：
//   1. 房主引导物品
//      世界创建时（initialSpawn）本世界第一个玩家获得 1 个「道术档案」items:guide。
//      世界动态属性 taoism:guide_given 记录，全存档只发一次。
//   2. 欢迎书《玄门初训》
//      玩家首次进服时获得成书，标题/作者/34 页与 templet.mcstructure 原书一致。
//      玩家动态属性 taoism:welcome_book_given 记录，每人一次。
//
// 与 main.js 的关系（重要）：
//   本模块不在加载时自动注册事件，改为导出 initOnboarding()。
//   由 main.js 在「交互订阅都注册完之后」再显式调用，并包在 try/catch 里。
//   原因：此前 main.js 用 import "./onboarding.js" 静默导入，
//   一旦本模块或其依赖在加载期抛错，main.js 整个模块加载失败，
//   连道术档案的交互订阅都一起没了。显式初始化后，发书出问题不会波及交互。
//
// 关键结论：书内容不能内联进命令。
//   34 页书的内联组件命令约 2899 字符，超出单条命令长度上限。
//   因此书内容放在命令之外，命令保持极短：
//     1. loot 表 loot_tables/books/wb_book.json（set_book_contents）
//     2. 结构 structures/welcome_book.mcstructure（1x1x1 箱子含书），
//        加载到玩家位置后清掉箱子，书掉落被拾取。
//
// 标记语义（重要，修复死亡重发）：
//   标记一旦置上就永不撤销。
//   此前的写法是「标记存在但检测不到书 → 清标记重发」，
//   结果玩家死亡时背包掉落，重生触发 playerSpawn、检测不到书，
//   标记被清掉后又发了一本。现在改为：标记存在直接返回，不再做实物检测。
//   实物检测只用于判断「本次首次发放是否成功」，成功才置标记；
//   失败则不置标记，下次进服自然重试。
//   玩家死亡后书掉在死亡点，需自行捡回，与其他物品行为一致。
import { world, system, ItemStack } from "@minecraft/server";

const GUIDE_KEY = "taoism:guide_given";
const BOOK_KEY = "taoism:welcome_book_given";
const PACK_KEY = "taoism:pack_given";

// 发放道术档案时同步打上的玩家 tag，供 guide_ghost / guide_teleport 定位
const GUIDE_TAG = "guide";

function getFlag(holder, key) {
  try {
    return holder.getDynamicProperty(key) === true;
  } catch (err) {
    return false;
  }
}

function setFlag(holder, key) {
  try {
    holder.setDynamicProperty(key, true);
  } catch (err) {
    // 忽略
  }
}

function clearFlag(holder, key) {
  try {
    holder.setDynamicProperty(key, undefined);
  } catch (err) {
    // 忽略
  }
}

function errText(e) {
  return e && e.message ? e.message : String(e);
}

// 名字仅字母数字下划线时可直接作目标，避免选择器方括号
function isPlainName(name) {
  return /^[A-Za-z0-9_]{1,16}$/.test(name);
}

function targetOf(player) {
  if (isPlainName(player.name)) return player.name;
  return '@a[name="' + player.name + '"]';
}

// 玩家是否已拿到成书：背包里有，或附近 8 格有该书掉落物
function hasBook(player) {
  try {
    const inv = player.getComponent("minecraft:inventory");
    if (inv && inv.container) {
      const c = inv.container;
      for (let i = 0; i < c.size; i++) {
        try {
          const it = c.getItem(i);
          if (it && it.typeId === "minecraft:written_book") return true;
        } catch (e) {
          // 空格位可能抛错，忽略
        }
      }
    }
  } catch (e) {}

  try {
    const list = player.dimension.getEntities({
      location: player.location,
      maxDistance: 8,
      type: "minecraft:item",
    });
    for (let i = 0; i < list.length; i++) {
      try {
        const ic = list[i].getComponent("minecraft:item");
        if (ic && ic.itemStack && ic.itemStack.typeId === "minecraft:written_book") {
          return true;
        }
      } catch (e) {
        // 忽略
      }
    }
  } catch (e) {}

  return false;
}

// 发放「道术档案」，成功时同步打上 guide tag，并记下房主名。
// tag 与物品解耦：玩家把物品丢了 tag 也还在，guide_ghost 定位不会失效。
// 房主名只认定一次，此后 tag 只发给这个人。
function giveGuide(player) {
  let ok = false;

  try {
    player.runCommand("give @s items:guide");
    ok = true;
  } catch (e1) {}

  if (!ok) {
    try {
      player.dimension.runCommand("give " + targetOf(player) + " items:guide");
      ok = true;
    } catch (e2) {}
  }

  if (!ok) {
    try {
      const inv = player.getComponent("minecraft:inventory");
      if (inv && inv.container) {
        inv.container.addItem(new ItemStack("items:guide", 1));
        ok = true;
      }
    } catch (e3) {}
  }

  if (ok) {
    try {
      player.addTag(GUIDE_TAG);
    } catch (e4) {
      // tag 加不上不影响发物品
    }
  }

  return ok;
}

// 发放私人背包：与 guide 同样的三级降级
function givePack(player) {
  try {
    player.runCommand("give @s items:pack_private");
    return true;
  } catch (e1) {}

  try {
    player.dimension.runCommand("give " + targetOf(player) + " items:pack_private");
    return true;
  } catch (e2) {}

  try {
    const inv = player.getComponent("minecraft:inventory");
    if (inv && inv.container) {
      inv.container.addItem(new ItemStack("items:pack_private", 1));
      return true;
    }
  } catch (e3) {}

  return false;
}
// 发放《玄门初训》：命令必须极短，书内容在 loot 表 / 结构里
function giveBook(player) {
  const errs = [];
  const dim = player.dimension;
  const target = targetOf(player);

  // 路径 1：loot 表（命令形如 loot give <目标> loot <路径>）
  const lootPaths = [
    "loot_tables/books/wb_book.json",
    "loot_tables/books/wb_book",
    "books/wb_book",
  ];
  for (let i = 0; i < lootPaths.length; i++) {
    const cmd = "loot give " + target + " loot " + lootPaths[i];
    try {
      dim.runCommand(cmd);
      return { ok: true, mode: "loot " + lootPaths[i], errs: errs };
    } catch (e) {
      errs.push(cmd + " → " + errText(e));
    }
  }

  // 路径 2：结构加载到玩家位置，随后清掉箱子让书掉落
  const loc = player.location;
  const bx = Math.floor(loc.x);
  const by = Math.floor(loc.y);
  const bz = Math.floor(loc.z);
  const structs = ["welcome_book", "mystructure:welcome_book"];
  for (let i = 0; i < structs.length; i++) {
    const cmd = "structure load " + structs[i] + " " + bx + " " + by + " " + bz;
    try {
      dim.runCommand(cmd);
      // 延后 3 tick 再清箱子：等方块实体写入，destroy 模式必定掉落内容物
      system.runTimeout(function () {
        try {
          dim.runCommand("setblock " + bx + " " + by + " " + bz + " air destroy");
        } catch (e) {
          // 忽略
        }
      }, 3);
      return { ok: true, mode: "structure " + structs[i], errs: errs };
    } catch (e) {
      errs.push(cmd + " → " + errText(e));
    }
  }

  return { ok: false, errs: errs };
}

function handleSpawn(player, initialSpawn) {
  // 房主引导物品：世界级，全存档一次；发放时同步打 guide tag
  if (initialSpawn && !getFlag(world, GUIDE_KEY)) {
    if (giveGuide(player)) setFlag(world, GUIDE_KEY);
  }

  // 私人背包：玩家级，每人一次。死亡重生不重发，
  // 物品掉在死亡点自行捡回；私有储物存在动态属性，不依赖此物品。
  if (!getFlag(player, PACK_KEY)) {
    if (givePack(player)) setFlag(player, PACK_KEY);
  }

  // 欢迎书：标记一旦置上就永不撤销、不再发放。
  // 死亡重生时标记仍在，因此不会重发；书掉在死亡点，需自行捡回。
  if (getFlag(player, BOOK_KEY)) return;

  const r = giveBook(player);

  // 延时检测本次发放是否真的成功；成功才置标记。
  // 失败则保持无标记，下次进服自然重试（不会因此撤销已有标记）。
  system.runTimeout(function () {
    try {
      if (getFlag(player, BOOK_KEY)) return;
      if (hasBook(player)) {
        setFlag(player, BOOK_KEY);
        return;
      }
      const why = r.ok
        ? "命令未报错但未检测到书（" + r.mode + "）"
        : "所有命令均失败";
      let detail = "";
      if (r.errs && r.errs.length) {
        detail = "\n§7" + r.errs.join("\n§7");
      }
      player.sendMessage("§c[引导] 欢迎书发放失败：" + why + detail);
    } catch (e) {
      // 忽略
    }
  }, 20);
}

// ---------------------------------------------------------------- 对外初始化
// 由 main.js 在交互订阅注册完之后显式调用。
export function initOnboarding() {
  world.afterEvents.playerSpawn.subscribe(function (ev) {
    const player = ev.player;
    if (!player) return;
    const initialSpawn = ev.initialSpawn === true;
    // 延后 1 tick，确保玩家实体与背包已就绪
    system.run(function () {
      try {
        handleSpawn(player, initialSpawn);
      } catch (err) {
        // 忽略
      }
    });
  });

  // 调试入口：/scriptevent guide:book_reset
  // 清除所有玩家的发放标记，下次进服重新发放。
  system.afterEvents.scriptEventReceive.subscribe(function (ev) {
    if (ev.id !== "guide:book_reset") return;
    const all = world.getAllPlayers();
    for (let i = 0; i < all.length; i++) {
      clearFlag(all[i], BOOK_KEY);
      clearFlag(all[i], GUIDE_KEY);
      clearFlag(all[i], PACK_KEY);
      try { all[i].removeTag(GUIDE_TAG); } catch (e) {}
    }
    clearFlag(world, GUIDE_KEY);
    for (let i = 0; i < all.length; i++) {
      try {
        all[i].sendMessage("§a[引导] 发放标记已重置，重进世界将重新发放。");
      } catch (e) {
        // 忽略
      }
    }
  });
}
