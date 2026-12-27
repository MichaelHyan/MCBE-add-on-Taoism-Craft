// 道术·推力 · 脚本入口
//
// 调试指令：
//   /scriptevent taoism:push   把身边 3 格内的生物向外推开
//   /scriptevent taoism:dash   把自己朝视线方向推出去
//   /scriptevent taoism:up     把自己垂直向上推出去
//   /scriptevent taoism:down   把自己垂直向下压下去
//   /scriptevent taoism:pull   把最近的玩家朝自己拉过来（可带半径，默认 10）
//
// 推开用 applyImpulse，某些实体不支持时退化为 teleport 微移；
// 玩家自身不吃 applyImpulse，一律走 applyKnockback（2.0 签名）。
// 三个方向（水平 + 垂直）都参与计算，抬头能往上冲、脚下也能被掀起来。
import { world, system } from "@minecraft/server";

// 推开的范围（格）
const PUSH_RADIUS = 3;
// 基础推力
const PUSH_FORCE = 1.2;
// 附加的向上分量，让实体离地一点更好看
// （重力约 0.08/tick²，0.15 只升 0.14 格，调到 0.4 才有明显离地感）
const PUSH_LIFT = 0.4;
// 把自己往前推的力度
const DASH_FORCE = 1;
const DASH_LIFT = 0.5;
// 把自己往上抬的力度
const UP_FORCE = 0.8;
// 把自己往下压的力度
const DOWN_FORCE = 1.8;
// 垂直推时附带的水平分力：applyKnockback 水平为 0 时容易被引擎吞掉，
// 给一点点分力才能真的吃到垂直速度。
const VERTICAL_SIDE = 0.2;
// 从来源实体反查最近玩家的范围（格）
const NEAR_RADIUS = 16;

// ------------------------------------------------------------ 拉人
// 把最近的玩家拉向自己的默认半径（格），可由 /scriptevent taoism:pull <半径> 覆盖
const PULL_RADIUS = 15;
// 基础拉力
const PULL_FORCE = 0.9;
// 已经贴近该距离就不再拉，避免贴脸抖动
const PULL_STOP = 1.5;
// 拉人时附带的一点向上分力，避免玩家贴地被地面卡住
const PULL_LIFT = 0.05;

// 拉人兜底：scriptevent 拿不到来源实体时，在这些类型里找中心
const PULL_CENTER_TYPES = ["entity:xiao_water", "entity:xiao_water_hu"];

function diag(text) {
  try { console.warn("[道术·推力] " + text); } catch (e) {}
}

function isValid(e) {
  try {
    return !!e && (typeof e.isValid !== "function" || e.isValid());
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

function isPlayer(e) {
  return !!e && e.typeId === "minecraft:player";
}

// 来源实体不是玩家时，就近找一名玩家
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

// 把来源解析成真正要受力的玩家；解析不了返回 undefined
function resolvePlayer(ev) {
  const src = ev.sourceEntity;
  if (isPlayer(src)) return src;
  if (src && src.location) {
    const near = nearestPlayer(src);
    if (near) return near;
  }

  // 只剩一名玩家在线时直接给他
  try {
    const all = world.getAllPlayers();
    if (all.length === 1) return all[0];
  } catch (err) {
    // 忽略
  }
  return undefined;
}

// 解析失败时提醒在线玩家，避免指令石沉大海
function notifyNoPlayer(id) {
  const text = "§e[道术] " + id + " 需要玩家执行，未找到可作用的玩家。";
  try {
    const all = world.getAllPlayers();
    for (let i = 0; i < all.length; i++) {
      try { all[i].sendMessage(text); } catch (e) {}
    }
  } catch (err) {
    diag("收到 " + id + " 但未能定位玩家。");
  }
}

// 对单个实体施加三维推力（nx/ny/nz 为单位方向，可含垂直分量）
function pushEntity(e, nx, ny, nz, force, lift) {
  const vy = ny * force + lift;

  // 玩家不吃 applyImpulse，必须走 applyKnockback
  // 2.0 签名：applyKnockback(水平力度, 垂直力度, 方向X, 方向Z)
  if (isPlayer(e)) {
    const h = Math.sqrt(nx * nx + nz * nz);
    try {
      if (h > 0.001) {
        e.applyKnockback(force * h, vy, nx / h, nz / h);
      } else {
        e.applyKnockback(0, vy, 1, 0);
      }
      return;
    } catch (err) {
      // 旧签名或不可用 → 继续走下面的兜底
    }
  }

  try {
    e.applyImpulse({ x: nx * force, y: vy, z: nz * force });
    return;
  } catch (err) {
    // 某些实体不支持 applyImpulse → 兜底微移
  }
  try {
    const loc = e.location;
    e.teleport({
      x: loc.x + nx * 0.3,
      y: loc.y + ny * 0.3,
      z: loc.z + nz * 0.3,
    });
  } catch (err2) {}
}

// 把 3 格内的生物以玩家为圆心向外推开（不含自己）
function pushAway(player) {
  const dim = player.dimension;
  const center = player.location;

  let list = [];
  try {
    list = dim.getEntities({
      location: center,
      maxDistance: PUSH_RADIUS,
    });
  } catch (err) {
    return;
  }

  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || !isValid(e)) continue;
    if (e.id === player.id) continue;

    const loc = e.location;
    const dx = loc.x - center.x;
    const dy = loc.y - center.y;
    const dz = loc.z - center.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // 与圆心重合时随便挑个方向，避免除零
    const nx = d < 0.001 ? 1 : dx / d;
    const ny = d < 0.001 ? 0 : dy / d;
    const nz = d < 0.001 ? 0 : dz / d;

    // 越靠近圆心推得越猛（上限 1.4 倍）
    const k = PUSH_FORCE * Math.min(1.4, 0.7 + (PUSH_RADIUS - d) / PUSH_RADIUS);
    pushEntity(e, nx, ny, nz, k, PUSH_LIFT);
  }
}

// 取一个半径参数，非数字或越界时回落到默认值
function parseRadius(text, fallback) {
  const n = Number(String(text === undefined || text === null ? "" : text).trim());
  if (!isFinite(n) || n <= 0) return fallback;
  return Math.min(32, n);
}

// 找拉人的中心实体：
//   1) 有非玩家来源实体 → 直接用它（动画控制器 / execute as 实体）
//   2) 玩家手动执行 /scriptevent → 在玩家所在维度找水魈
//   3) 来源为空 → 三个维度都找
function findPullCenters(ev) {
  const src = ev.sourceEntity;

  if (src && src.location && src.typeId && src.typeId !== "minecraft:player") {
    return [src];
  }

  const centers = [];
  const dims = [];

  if (src && src.typeId === "minecraft:player" && src.dimension) {
    dims.push(src.dimension);
  } else {
    try { dims.push(world.getDimension("overworld")); } catch (e) {}
    try { dims.push(world.getDimension("nether")); } catch (e) {}
    try { dims.push(world.getDimension("the_end")); } catch (e) {}
  }

  for (let i = 0; i < dims.length; i++) {
    const d = dims[i];
    for (let j = 0; j < PULL_CENTER_TYPES.length; j++) {
      try {
        const list = d.getEntities({ type: PULL_CENTER_TYPES[j] });
        for (let k = 0; k < list.length; k++) centers.push(list[k]);
      } catch (e) {}
    }
  }
  return centers;
}

// 让玩家面向某点（先用 setRotation，失败则 teleport 带 rotation）
function faceTo(player, target) {
  const from = player.location;
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dz = target.z - from.z;
  const h = Math.sqrt(dx * dx + dz * dz);
  const yaw = Math.atan2(-dx, dz) * 180 / Math.PI;
  const pitch = -Math.atan2(dy, h) * 180 / Math.PI;
  const rot = { x: pitch, y: yaw };

  try {
    if (typeof player.setRotation === "function") {
      player.setRotation(rot);
      return true;
    }
  } catch (err) {}

  try {
    player.teleport(player.location, { rotation: rot });
    return true;
  } catch (err) {}

  return false;
}

// 让玩家朝目标像 dash 一样冲出去（复刻 dashForward 的施力，方向直接给定）
function dashToward(player, target) {
  const from = player.location;
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const dz = target.z - from.z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 0.001) return;

  const nx = dx / len;
  const ny = dy / len;
  const nz = dz / len;

  const vy = ny * DASH_FORCE + DASH_LIFT;
  const h = Math.sqrt(nx * nx + nz * nz);

  // 2.0 签名：applyKnockback(水平力度, 垂直力度, 方向X, 方向Z)
  try {
    if (typeof player.applyKnockback === "function") {
      if (h > 0.001) {
        player.applyKnockback(DASH_FORCE * h, vy, nx / h, nz / h);
      } else {
        player.applyKnockback(0, vy, 1, 0);
      }
      return;
    }
  } catch (err) {}

  try {
    player.applyImpulse({ x: nx * DASH_FORCE, y: vy, z: nz * DASH_FORCE });
  } catch (err2) {}
}

// 把距自己最近的玩家朝自己拉过来（xiao_water 等实体使用）
// 方向取「玩家 → 自己」的水平分量，距离越远拉得越强
function pullNearestPlayer(center, radius) {
  if (!center || !center.location) return;

  let list = [];
  try {
    // 不用 location / maxDistance 选项，避免各版本参数差异，自己筛
    list = center.dimension.getPlayers();
  } catch (err) {
    return;
  }

  const c = center.location;
  const r2 = radius * radius;
  let best;
  let bestD = Infinity;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    if (!isValid(p)) continue;
    if (p.id === center.id) continue;   // 自己是玩家时不拉自己
    const d = dist2(p.location, c);
    if (d > r2) continue;
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!best) return;

  const d = Math.sqrt(bestD);
  if (d < PULL_STOP) return;   // 已经贴近，不再拉

  // 先让玩家面向水魈，再像 dash 一样朝它冲过来
  const target = { x: c.x, y: c.y + 1, z: c.z };
  faceTo(best, target);
  system.runTimeout(function () {
    try { dashToward(best, target); } catch (err) {}
  }, 1);
}

// 把自己朝视线方向推出去（含俯仰）
function dashForward(player) {
  let dir;
  try {
    dir = player.getViewDirection();
  } catch (err) {
    return;
  }
  if (!dir) return;

  const len = Math.sqrt(dir.x * dir.x + dir.y * dir.y + dir.z * dir.z);
  if (len < 0.001) return;
  const nx = dir.x / len;
  const ny = dir.y / len;
  const nz = dir.z / len;

  const vy = ny * DASH_FORCE + DASH_LIFT;
  const h = Math.sqrt(nx * nx + nz * nz);

  // 2.0 签名：applyKnockback(水平力度, 垂直力度, 方向X, 方向Z)
  try {
    if (typeof player.applyKnockback === "function") {
      if (h > 0.001) {
        player.applyKnockback(DASH_FORCE * h, vy, nx / h, nz / h);
      } else {
        player.applyKnockback(0, vy, 1, 0);
      }
      return;
    }
  } catch (err) {
    // 旧签名或不可用 → 兜底
  }

  try {
    player.applyImpulse({ x: nx * DASH_FORCE, y: vy, z: nz * DASH_FORCE });
  } catch (err2) {}
}

// 取玩家朝向的水平单位向量（朝向近乎竖直时回落到 +X）
function viewHorizontal(player) {
  let dx = 1;
  let dz = 0;
  try {
    const dir = player.getViewDirection();
    const h = Math.sqrt(dir.x * dir.x + dir.z * dir.z);
    if (h > 0.001) {
      dx = dir.x / h;
      dz = dir.z / h;
    }
  } catch (err) {
    // 忽略
  }
  return { x: dx, z: dz };
}

// 垂直方向施力：附带极小水平分力，让 applyKnockback 的垂直分量真正生效
function applyVertical(player, vy) {
  // 先清掉当前垂直速度，再施加新动量，避免被旧速度抵消
  try {
    if (typeof player.clearVelocity === "function") player.clearVelocity();
  } catch (err) {}
  const dir = viewHorizontal(player);

  // 2.0 签名：applyKnockback(水平力度, 垂直力度, 方向X, 方向Z)
  try {
    if (typeof player.applyKnockback === "function") {
      player.applyKnockback(VERTICAL_SIDE, vy, dir.x, dir.z);
      return;
    }
  } catch (err) {
    // 旧签名或不可用 → 兜底
  }

  try {
    player.applyImpulse({ x: dir.x * VERTICAL_SIDE, y: vy, z: dir.z * VERTICAL_SIDE });
    return;
  } catch (err2) {}
  try {
    const loc = player.location;
    player.teleport({
      x: loc.x,
      y: loc.y + (vy > 0 ? 0.5 : -0.5),
      z: loc.z,
    });
  } catch (err3) {}
}

// 把自己垂直向上推出去
function pushUp(player) {
  applyVertical(player, UP_FORCE);
}

// 把自己垂直向下压下去
function pushDown(player) {
  applyVertical(player, -DOWN_FORCE);
}

// ------------------------------------------------------------ 初始化

export function initPush() {
  try {
    system.afterEvents.scriptEventReceive.subscribe(function (ev) {
      if (
        ev.id !== "taoism:push" &&
        ev.id !== "taoism:dash" &&
        ev.id !== "taoism:up" &&
        ev.id !== "taoism:down" &&
        ev.id !== "taoism:pull"
      ) return;

      // 拉人：以水魈（或来源实体）为中心，把最近的玩家拉过来
      if (ev.id === "taoism:pull") {
        const radius = parseRadius(ev.message, PULL_RADIUS);
        const centers = findPullCenters(ev);
        if (centers.length === 0) {
          diag("收到 taoism:pull 但没有可用中心实体。");
          return;
        }
        system.runTimeout(function () {
          for (let i = 0; i < centers.length; i++) {
            try {
              pullNearestPlayer(centers[i], radius);
            } catch (err) {
              // 实体或玩家可能已离线
            }
          }
        }, 1);
        return;
      }

      const player = resolvePlayer(ev);
      if (!player) {
        notifyNoPlayer(ev.id);
        return;
      }

      system.runTimeout(function () {
        try {
          if (ev.id === "taoism:push") {
            pushAway(player);
          } else if (ev.id === "taoism:dash") {
            dashForward(player);
          } else if (ev.id === "taoism:up") {
            pushUp(player);
          } else if (ev.id === "taoism:down") {
            pushDown(player);
          }
        } catch (err) {
          // 玩家可能已离线
        }
      }, 1);
    });
  } catch (err) {
    diag("scriptEventReceive 订阅失败：" + err);
  }
}