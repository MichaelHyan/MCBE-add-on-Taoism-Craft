// 首次进入引导 · 物品发放
//
// 职责：
//   1. 房主引导物品
//      世界创建时（initialSpawn）本世界第一个玩家获得 1 个「道术档案」items:guide。
//      由世界动态属性 taoism:guide_given 记录，全存档只发一次；换新存档重新判定。
//   2. 欢迎书《玄门初训》
//      玩家第一次进服时获得成书，标题/作者/34 页书页元数据与 templet.mcstructure 中
//      发光物品展示框里的原书完全一致。
//      由玩家动态属性 taoism:welcome_book_given 记录，每人一次；不依赖 initialSpawn，
//      因此老存档里的玩家下次进服也会补发且不会重复。
//
// 发放方式说明：
//   - 一律使用 give 命令，走 dimension.runCommand：
//       写成 execute as @a[name="玩家名"] run give @s ...
//     因为 player.runCommand 以玩家身份执行，非管理员会被权限拦下；
//     dimension.runCommand 以世界身份执行，且不受世界「允许作弊」开关限制。
//   - 成书用 give 的 written_book_content 组件写入书页，书页数据来自
//     scripts/welcome_book_data.js（由 other/gen_welcome_book.py 从结构文件自动生成）。
//     命令里的 \n 是 JSON 转义序列，解析后即为换行。
//   - 引导物品命令失败时回退到 container.addItem，避免静默丢失。
import { world, system, ItemStack } from "@minecraft/server";
import { BOOK } from "./welcome_book_data.js";

// 世界级：房主引导物品，全存档一次
const GUIDE_KEY = "taoism:guide_given";
// 玩家级：欢迎书，每人一次
const BOOK_KEY = "taoism:welcome_book_given";

// 把执行者转成目标玩家
function selfSelector(player) {
  return 'execute as @a[name="' + player.name + '"] run ';
}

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

// 执行命令，返回 {ok, err}
function runCmd(player, cmd) {
  try {
    player.dimension.runCommand(cmd);
    return { ok: true };
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    return { ok: false, err: msg };
  }
}

// 发放「道术档案」
function giveGuide(player) {
  const r = runCmd(player, selfSelector(player) + "give @s items:guide");
  if (r.ok) return { ok: true };

  // 命令不可用时退回脚本内塞背包
  try {
    const inv = player.getComponent("minecraft:inventory");
    if (inv && inv.container) {
      inv.container.addItem(new ItemStack("items:guide", 1));
      return { ok: true };
    }
  } catch (err) {
    // 忽略
  }
  return { ok: false, err: r.err };
}

// 拼 written_book_content 组件文本
// 逐字段 JSON.stringify，\n 输出为标准转义序列，由命令解析器还原为换行
function buildBookComponent() {
  const pages = BOOK.pages.map(function (p) {
    return JSON.stringify(p);
  }).join(",");
  return "written_book_content={" +
    "title:" + JSON.stringify(BOOK.title) + "," +
    "author:" + JSON.stringify(BOOK.author) + "," +
    "generation:0," +
    "pages:[" + pages + "]" +
    "}";
}

// 发放《玄门初训》成书
function giveBook(player) {
  let cmd;
  try {
    cmd = selfSelector(player) + "give @s written_book[" + buildBookComponent() + "]";
  } catch (err) {
    return { ok: false, err: "构造命令失败：" + String(err) };
  }
  return runCmd(player, cmd);
}

// 仅处理首次生成（房主创建世界）与该玩家在本存档的第一次进服
function handleSpawn(player, initialSpawn) {
  // 房主引导物品：世界级，全存档一次
  if (initialSpawn && !getFlag(world, GUIDE_KEY)) {
    const r = giveGuide(player);
    if (r.ok) {
      setFlag(world, GUIDE_KEY);
    } else {
      player.sendMessage("§c[引导] 道术档案发放失败：" + r.err);
    }
  }

  // 欢迎书：玩家级，每人一次
  if (!getFlag(player, BOOK_KEY)) {
    const r = giveBook(player);
    if (r.ok) {
      setFlag(player, BOOK_KEY);
      return;
    }
    // 首次失败（实体或背包尚未就绪）时延后 20 tick 再试一次
    system.runTimeout(function () {
      try {
        if (getFlag(player, BOOK_KEY)) return;
        const r2 = giveBook(player);
        if (r2.ok) {
          setFlag(player, BOOK_KEY);
        } else {
          player.sendMessage("§c[引导] 欢迎书发放失败：" + r2.err);
        }
      } catch (err) {
        // 忽略
      }
    }, 20);
  }
}

try {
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
} catch (err) {
  // 本版本若不支持 playerSpawn，忽略
}