// ============================================================
// 元气弹（气弹）脚本控制
//
// 接管 entity:spba~e 的飞行、碰撞、伤害与元素效果。
// 原 minecraft:projectile 弹道与动画控制器命令逻辑已停用。
//
// 设计要点：
//   1. 飞行：脚本每 tick 分步积分（步长 ≤ 0.25 格），teleport + clearVelocity。
//   2. 方块碰撞：用 entity.getAABB() 得到真实的「脚底 / 顶部」，每小步采样
//      「脚底下方 / 顶部上方 / 中心」三点，任一实心即反弹；tick 起点与终点各做一次自检，
//      防止被引擎顶进方块或贴地漏判。反弹满 3 次后第 4 次撞方块释放效果后销毁。
//   3. 实体碰撞：无排除（含玩家），穿透继续飞；同一实体仅结算一次。
//      发射后 2 tick 内不做实体判定；兜底初速度时把投掷者加入豁免。
//   4. 撞击伤害：固定 4；物品实体跳过。
//   5. tag 结算（仅 monster）：带母元素 tag → 8 伤害 + 移除母 tag → 4 伤害 → 加自身 tag。
//   6. 元素效果：每次撞击（实体/方块）触发，全局 0.2 秒冷却。
//   7. 木/土困住：monster 给缓慢（1 秒 等级10），item 逐 tick 清速度冻结。
//   8. 水漩涡：半径 5、持续 3 秒，每 tick 对范围内 monster / item 施加朝中心冲量（玩家不吸）。
//   9. 飞行粒子：发射后延迟 0.2 秒（4 tick）再开始播，避免污染玩家视线。
//  10. 手持气弹（物品 items:spba~e）：范围内带元素 tag 的实体在头顶上方 1 格播对应元素粒子。
// ============================================================
import { world, system } from "@minecraft/server";

// 元素定义
//   tag        自身元素标记
//   parentTag  被自己克制的母元素标记（相生链：金←土、木←水、水←金、火←木、土←火）
//   fx         撞击后生成的效果实体（火为 null，直接放火方块）
const DEFS = {
  "entity:spba": { element: "metal", particle: "taoism:spb_metal", tag: "spba", parentTag: "spbe", fx: "entity:spb_eff_metal" },
  "entity:spbb": { element: "wood",  particle: "taoism:spb_wood",  tag: "spbb", parentTag: "spbc", fx: "entity:spb_eff_wood" },
  "entity:spbc": { element: "water", particle: "taoism:spb_water", tag: "spbc", parentTag: "spba", fx: "entity:spb_eff_water" },
  "entity:spbd": { element: "fire",  particle: "taoism:spb_fire",  tag: "spbd", parentTag: "spbb", fx: null },
  "entity:spbe": { element: "earth", particle: "taoism:spb_earth", tag: "spbe", parentTag: "spbd", fx: "entity:spb_eff_earth" },
};

const SPB_TYPES = ["entity:spba", "entity:spbb", "entity:spbc", "entity:spbd", "entity:spbe"];

// 玩家手持的气弹物品（手持的是 items:xxx，不是 entity:xxx）
const ITEM_ELEMENT = {
  "items:spba": "metal",
  "items:spbb": "wood",
  "items:spbc": "water",
  "items:spbd": "fire",
  "items:spbe": "earth",
};

// 被元素 tag 标记的实体显示对应元素粒子（按 tag 区分，不按手持气弹）
const TAG_PARTICLE_MAP = {
  spba: "taoism:spb_metal",
  spbb: "taoism:spb_wood",
  spbc: "taoism:spb_water",
  spbd: "taoism:spb_fire",
  spbe: "taoism:spb_earth",
};

// ---------------------------- 参数 ----------------------------
const MAX_LIFE_TICKS = 40;      // 气弹存活上限（2 秒）
const MAX_BOUNCE = 5;           // 方块反弹次数上限
const FX_COOLDOWN_TICKS = 4;    // 元素效果释放冷却（0.2 秒）
const STEP_DIST = 0.25;         // 单步最大位移
const HIT_RADIUS = 1.5;         // 实体碰撞检测半径
const HIT_DAMAGE = 4;           // 固定撞击伤害
const SETTLE_DAMAGE = 8;        // 母元素结算伤害
const SPECIAL_DAMAGE = 15;      // 元素专属高伤害：木→mandrill 水→zombie_mimic 火→taoism_monster 且 undead，最高优先级

const MAX_SPEED = 4;            // 速度上限（防异常速度导致步数爆炸）
const DEFAULT_SPEED = 1.8;      // 兜底初速度
const VEL_GRACE_TICKS = 3;      // 初速度读取等待 tick（引擎没给速度时用兜底）
const SPAWN_GRACE_TICKS = 2;    // 发射后豁免实体判定 tick
const PARTICLE_DELAY_TICKS = 4; // 发射后延迟播粒子的 tick（0.2 秒）
const BOUNCE_MIN = 0.6;         // 反弹后沿法线的最小速度（避免贴面反复触发）

const METAL_RADIUS = 3;         // 金：破片 AoE 半径
const METAL_DAMAGE = 2;         // 金：破片 AoE 伤害

const WATER_RADIUS = 5;         // 水：漩涡半径
const WATER_LIFE_TICKS = 60;    // 水：漩涡存活（3 秒）
const WATER_PULL = 0.12;        // 水：每 tick 吸引强度

// 木/土：缓慢 1 秒（addEffect 的 duration 单位是 tick）、等级 10（amplifier 9）
const SLOW_TICKS = 20;
const SLOW_AMPLIFIER = 9;
const FREEZE_TICKS = 20;        // item 冻结时长（1 秒）

const ORPHAN_SCAN_INTERVAL = 10; // 兜底扫描间隔（tick）
const ORPHAN_SCAN_RADIUS = 48;

const HOLD_PARTICLE_INTERVAL = 2; // 手持气弹标记粒子节流（每 2 tick）
const HOLD_SCAN_RADIUS = 64;      // 手持气弹标记粒子扫描半径

// 不参与“被撞击”判定的实体类型（气弹自身、效果实体、其它道术弹体）
const IGNORE_TYPES = [
  "entity:spba", "entity:spbb", "entity:spbc", "entity:spbd", "entity:spbe",
  "entity:spba_sp", "entity:spb_air", "entity:spb_lantern",
  "entity:spb_hmp", "entity:spb_hmp_lift", "entity:spb_hmp_locked",
  "entity:spb_eff_metal", "entity:spb_eff_wood", "entity:spb_eff_water", "entity:spb_eff_earth",
  "entity:tornado", "entity:spb_life",
];

// 金 AoE 额外排除的实体类型
const AOE_EXCLUDE_TYPES = ["minecraft:player", "minecraft:item"].concat(IGNORE_TYPES);

// ---------------------------- 状态 ----------------------------
const states = new Map();   // entityId -> { id, entity, def, vel, velTries, bounces, hitSet, fxTick, bornTick }
const vortexes = [];        // 水漩涡 { entity, bornTick }
const frozen = [];          // item 冻结 { entity, expireTick }
let lastScanTick = -999;
let lastHoldTick = -999;

function diag(msg) {
  try { console.warn("[气弹] " + msg); } catch (e) {}
}

// ---------------------------- 工具函数 ----------------------------

// 2.0 中 isValid 是只读属性；这里兼容属性/方法两种形态
function isValid(e) {
  try {
    if (!e) return false;
    const v = e.isValid;
    if (typeof v === "function") return v.call(e) === true;
    return v === true;
  } catch (err) { return false; }
}

function hasTag(e, tag) {
  try { return e.hasTag(tag) === true; } catch (err) { return false; }
}

function addTag(e, tag) {
  try { if (!e.hasTag(tag)) e.addTag(tag); } catch (err) {}
}

function removeTag(e, tag) {
  try { if (e.hasTag(tag)) e.removeTag(tag); } catch (err) {}
}

function damage(e, amount) {
  try { e.applyDamage(amount); } catch (err) {}
}

function isMonster(e) {
  try { return e.matches({ families: ["monster"] }) === true; } catch (err) { return false; }
}

// 元素专属高伤害目标（按气弹元素区分）
//   木 wood  -> mandrill（山魈）
//   水 water -> zombie_mimic（typeId 前缀 entity:zombie_mimic*）
//   火 fire  -> taoism_monster 且 undead
function isSpecialTarget(def, e) {
  if (!def || !e) return false;
  try {
    if (def.element === "wood") {
      return e.matches({ families: ["mandrill"] }) === true;
    }
    if (def.element === "water") {
      return String(e.typeId).indexOf("entity:zombie_mimic") === 0;
    }
    if (def.element === "fire") {
      const isTaoismMonster = e.matches({ families: ["taoism_monster"] }) === true;
      const isUndead = e.matches({ families: ["undead"] }) === true;
      return isTaoismMonster && isUndead;
    }
  } catch (err) {}
  return false;
}

function isItem(e) {
  try { return e.typeId === "minecraft:item"; } catch (err) { return false; }
}

function isPlayer(e) {
  try { return e.typeId === "minecraft:player"; } catch (err) { return false; }
}

function isTaoism(e) {
  try { return e.matches({ families: ["taoism"] }) === true; } catch (err) { return false; }
}

// 实心方块判断（兼容属性/方法两种形态）
function isSolidBlock(block) {
  if (!block) return false;
  try {
    const s = block.isSolid;
    if (typeof s === "boolean") return s;
    if (typeof s === "function") return s.call(block) === true;
  } catch (err) {}
  try {
    return !block.isAir && !block.isLiquid;
  } catch (err) {
    return false;
  }
}

// 整型坐标实心检测
function solidAtInt(dim, bx, by, bz) {
  let b;
  try { b = dim.getBlock({ x: bx, y: by, z: bz }); } catch (err) { return false; }
  return isSolidBlock(b);
}

// 用 AABB 推算「脚底 / 顶部 / 中心」相对实体 location 的偏移
// （兼容「实体位置=脚底」与「实体位置=中心」两种约定）
function getBox(e) {
  try {
    const bb = e.getAABB();
    if (bb && bb.center) {
      let ex = 0.5, ey = 0.5, ez = 0.5;
      try {
        if (bb.extent) { ex = bb.extent.x; ey = bb.extent.y; ez = bb.extent.z; }
        else if (typeof bb.extendY === "number") {
          ey = bb.extendY;
          if (typeof bb.extendX === "number") ex = bb.extendX;
          if (typeof bb.extendZ === "number") ez = bb.extendZ;
        }
      } catch (err) {}
      if (!(ey > 0.05)) ey = 0.5;
      const c = bb.center;
      const l = e.location;
      return {
        relBottom: (c.y - ey) - l.y,
        relTop: (c.y + ey) - l.y,
        relCenter: c.y - l.y,
        halfW: Math.max(ex, ez, 0.25),
      };
    }
  } catch (err) {}
  return { relBottom: 0, relTop: 1, relCenter: 0.5, halfW: 0.5 };
}

// 采样某位置是否撞到方块：脚底下方 → 顶部上方 → 中心
function sampleHit(dim, x, yBottom, yTop, z, sx, sy, sz) {
  const bx = Math.floor(x);
  const bz = Math.floor(z);

  const h = Math.max(0.05, yTop - yBottom);
  const yLo = yBottom + h * 0.25;
  const yMid = yBottom + h * 0.5;
  const yHi = yBottom + h * 0.75;

  const hitBottom = function () {
    return solidAtInt(dim, bx, Math.floor(yBottom - 0.05), bz);
  };
  const hitTop = function () {
    return solidAtInt(dim, bx, Math.floor(yTop + 0.05), bz);
  };
  const hitMid = function () {
    return solidAtInt(dim, bx, Math.floor(yLo), bz) ||
      solidAtInt(dim, bx, Math.floor(yMid), bz) ||
      solidAtInt(dim, bx, Math.floor(yHi), bz);
  };

  const ax = Math.abs(sx || 0);
  const ay = Math.abs(sy || 0);
  const az = Math.abs(sz || 0);
  const vert = ay > 0.1 && ay >= ax && ay >= az;

  // 向上飞：先看天花板
  if (vert && (sy || 0) > 0) {
    if (hitTop()) return "top";
    if (hitMid()) return "mid";
    if (hitBottom()) return "bottom";
    return null;
  }
  // 向下飞：先看脚底
  if (vert && (sy || 0) < 0) {
    if (hitBottom()) return "bottom";
    if (hitMid()) return "mid";
    if (hitTop()) return "top";
    return null;
  }
  // 水平：先看墙，再看（按纵向趋势）顶 / 底
  if (hitMid()) return "mid";
  if ((sy || 0) >= 0) {
    if (hitTop()) return "top";
    if (hitBottom()) return "bottom";
  } else {
    if (hitBottom()) return "bottom";
    if (hitTop()) return "top";
  }
  return null;
}

// 由命中类型与本步方向推导法线
function normalForHit(kind, sx, sy, sz) {
  if (kind === "bottom") return { x: 0, y: 1, z: 0 };
  if (kind === "top") return { x: 0, y: -1, z: 0 };

  // mid：按位移主轴反推
  const ax = Math.abs(sx), ay = Math.abs(sy), az = Math.abs(sz);
  if (ay >= ax && ay >= az && ay > 1e-6) return { x: 0, y: sy > 0 ? -1 : 1, z: 0 };
  if (ax >= az) return { x: sx > 0 ? -1 : 1, y: 0, z: 0 };
  if (az > 1e-6) return { x: 0, y: 0, z: sz > 0 ? -1 : 1 };
  return { x: 0, y: 1, z: 0 };
}

function clampVec(v) {
  const mag = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (mag > MAX_SPEED && mag > 0) {
    const k = MAX_SPEED / mag;
    return { x: v.x * k, y: v.y * k, z: v.z * k };
  }
  return v;
}

function getVelocitySafe(e) {
  try {
    const v = e.getVelocity();
    if (!v) return null;
    return { x: v.x, y: v.y, z: v.z };
  } catch (err) { return null; }
}

// 兜底初速度：最近玩家的视线方向；同时把该玩家作为 ownerId 返回，供调用方豁免自撞
function fallbackVelocity(e) {
  try {
    const players = e.dimension.getPlayers({ location: e.location, maxDistance: 16 });
    if (players.length) {
      let best = null;
      let bestD = Infinity;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (!isValid(p)) continue;
        const l = p.location;
        const dx = l.x - e.location.x;
        const dy = l.y - e.location.y;
        const dz = l.z - e.location.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) {
        const d = best.getViewDirection();
        const len = Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z) || 1;
        return {
          x: (d.x / len) * DEFAULT_SPEED,
          y: (d.y / len) * DEFAULT_SPEED,
          z: (d.z / len) * DEFAULT_SPEED,
          ownerId: best.id,
        };
      }
    }
  } catch (err) {}
  return { x: 0, y: 0, z: 0, ownerId: undefined };
}

function trackEntity(e) {
  if (!e) return;
  const def = DEFS[e.typeId];
  if (!def) return;
  if (states.has(e.id)) return;
  states.set(e.id, {
    id: e.id,
    entity: e,
    def: def,
    vel: null,
    velTries: 0,
    bounces: 0,
    hitSet: new Set(),
    fxTick: -999,
    bornTick: system.currentTick,
  });
}

// ---------------------------- 撞击处理 ----------------------------

// 反弹：释放效果 + 计一次方块撞击 + 反射速度 + 推离表面
function bounceOffBlock(st, atPos, n, now) {
  const e = st.entity;
  onBlockHit(st, null, now);           // 内部可能直接 remove 掉实体
  if (!isValid(e)) return;

  // 反射 v' = v - 2(v·n)n
  const v = st.vel || { x: 0, y: 0, z: 0 };
  const dot = v.x * n.x + v.y * n.y + v.z * n.z;
  const r = {
    x: v.x - 2 * dot * n.x,
    y: v.y - 2 * dot * n.y,
    z: v.z - 2 * dot * n.z,
  };

  // 贴着表面（如水平撞地）时反射后法向速度为 0，这里补一个最小弹开速度
  const along = r.x * n.x + r.y * n.y + r.z * n.z;
  if (along < BOUNCE_MIN) {
    const add = BOUNCE_MIN - along;
    r.x += n.x * add;
    r.y += n.y * add;
    r.z += n.z * add;
  }
  st.vel = clampVec(r);

  // 沿法线推离一点，避免下一 tick 再次判定同一方块
  const push = 0.08;
  try {
    e.teleport(
      { x: atPos.x + n.x * push, y: atPos.y + n.y * push, z: atPos.z + n.z * push },
      { keepVelocity: false }
    );
  } catch (err) {}
  try { e.clearVelocity(); } catch (err) {}
}

// 实体撞击：伤害 + tag 结算 + 尝试释放元素效果
function onEntityHit(st, target, now) {
  const def = st.def;
  // 道术自家实体（火灯笼、其它气弹、效果实体等）一律不算撞击目标
  if (isTaoism(target)) return;
  const item = isItem(target);
  const monster = isMonster(target);

  if (!item) {
    if (isSpecialTarget(def, target)) {
      // 0) 元素专属高伤害：最高优先级，直接结算，不再走常规伤害
      damage(target, SPECIAL_DAMAGE);
      if (monster && hasTag(target, def.parentTag)) removeTag(target, def.parentTag);
    } else {
      // 1) 母元素结算（仅 monster）
      if (monster && hasTag(target, def.parentTag)) {
        damage(target, SETTLE_DAMAGE);
        removeTag(target, def.parentTag);
      }
      // 2) 自身固定伤害
      damage(target, HIT_DAMAGE);
    }
    // 3) 给 monster 加上自身元素标记
    if (monster) addTag(target, def.tag);
  }

  tryReleaseFx(st, target, now);
}

// 方块撞击：释放效果 + 计反弹
function onBlockHit(st, hit, now) {
  tryReleaseFx(st, null, now);

  st.bounces += 1;
  if (st.bounces > MAX_BOUNCE) {
    // 反弹次数用尽：释放完本次效果后销毁
    try { st.entity.remove(); } catch (err) {}
    states.delete(st.id);
  }
}

function tryReleaseFx(st, target, now) {
  if (now - st.fxTick < FX_COOLDOWN_TICKS) return;
  st.fxTick = now;
  releaseFx(st, target, now);
}

function releaseFx(st, target, now) {
  const def = st.def;
  const dim = st.entity.dimension;
  const loc = st.entity.location;

  // 火：直接在撞击处放火（仅替换空气）
  if (def.element === "fire") {
    tryPlaceFire(dim, loc);
    return;
  }

  if (!def.fx) return;

  // 其余：生成效果实体
  let fx;
  try {
    fx = dim.spawnEntity(def.fx, { x: loc.x, y: loc.y + 0.2, z: loc.z });
  } catch (err) {
    return;
  }

  // 金：生成时立刻对半径 3 内目标造成 2 伤害
  if (def.element === "metal") {
    try {
      const list = dim.getEntities({
        location: loc,
        maxDistance: METAL_RADIUS,
        excludeTypes: AOE_EXCLUDE_TYPES,
        excludeFamilies: ["taoism"],
      });
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (!t || !isValid(t)) continue;
        if (isPlayer(t) || isItem(t)) continue;
        damage(t, METAL_DAMAGE);
      }
    } catch (err) {}
    return;
  }

  // 木 / 土：对“被撞到的那只实体”施加困住效果
  if (def.element === "wood" || def.element === "earth") {
    if (target && isValid(target)) {
      if (isMonster(target)) {
        // addEffect 的 duration 单位是 tick：20 = 1 秒；amplifier 9 = 等级 10
        try {
          target.addEffect("slowness", SLOW_TICKS, { amplifier: SLOW_AMPLIFIER, showParticles: false });
        } catch (err) {}
      } else if (isItem(target)) {
        // 物品无法获得药水效果：登记冻结，逐 tick 清速度
        frozen.push({ entity: target, expireTick: now + FREEZE_TICKS });
      }
    }
    return;
  }

  // 水：登记为漩涡，交由 tick 循环持续吸引
  if (def.element === "water") {
    vortexes.push({ entity: fx, bornTick: now });
    return;
  }
}

function tryPlaceFire(dim, loc) {
  try {
    const bx = Math.floor(loc.x);
    const by = Math.floor(loc.y);
    const bz = Math.floor(loc.z);
    const block = dim.getBlock({ x: bx, y: by, z: bz });
    if (!block) return;
    if (!block.isAir) return;          // 仅替换空气
    block.setType("minecraft:fire");
  } catch (err) {}
}

// ---------------------------- 水漩涡 ----------------------------

function applyPull(e, center, strength) {
  try {
    const loc = e.location;
    const dx = center.x - loc.x;
    const dz = center.z - loc.z;
    const rd = Math.sqrt(dx * dx + dz * dz);
    if (rd < 0.4) return;              // 已吸到中心附近，无需再拉

    const nx = dx / rd;
    const nz = dz / rd;
    // 离得越远拉得越强（上限 1.6 倍）
    const k = strength * Math.min(1.6, 0.6 + rd / WATER_RADIUS);

    try {
      e.applyImpulse({ x: nx * k, y: 0.04, z: nz * k });
      return;
    } catch (err) {
      // 某些实体不支持 applyImpulse → 兜底微移
    }

    try {
      e.teleport({ x: loc.x + nx * 0.12, y: loc.y, z: loc.z + nz * 0.12 });
    } catch (err2) {}
  } catch (err) {}
}

function tickVortexes(now) {
  for (let i = vortexes.length - 1; i >= 0; i--) {
    const v = vortexes[i];
    const e = v.entity;

    if (!isValid(e)) {
      vortexes.splice(i, 1);
      continue;
    }

    if (now - v.bornTick >= WATER_LIFE_TICKS) {
      try { e.remove(); } catch (err) {}
      vortexes.splice(i, 1);
      continue;
    }

    const center = e.location;
    const dim = e.dimension;

    let list = [];
    try {
      list = dim.getEntities({
        location: center,
        maxDistance: WATER_RADIUS,
        excludeTypes: ["minecraft:player"].concat(IGNORE_TYPES),
      });
    } catch (err) { list = []; }

    for (let k = 0; k < list.length; k++) {
      const t = list[k];
      if (!t || !isValid(t)) continue;
      if (isPlayer(t)) continue;
      if (!isMonster(t) && !isItem(t)) continue;
      applyPull(t, center, WATER_PULL);
    }
  }
}

// ---------------------------- 物品冻结 ----------------------------

function tickFrozen(now) {
  for (let i = frozen.length - 1; i >= 0; i--) {
    const f = frozen[i];
    const e = f.entity;

    if (!isValid(e) || now >= f.expireTick) {
      frozen.splice(i, 1);
      continue;
    }
    try { e.clearVelocity(); } catch (err) {}
  }
}

// ---------------------------- 手持气弹：显示被标记实体 ----------------------------
// 主手为任意气弹物品的玩家：附近带有元素 tag 的实体，在头顶上方 1 格播对应元素粒子。
// 等价于：/execute as @e[tag=spba] at @s run particle taoism:spb_metal ~~1~

function tickHoldParticles(now) {
  if (now - lastHoldTick < HOLD_PARTICLE_INTERVAL) return;
  lastHoldTick = now;

  let players;
  try { players = world.getAllPlayers(); } catch (e) { return; }

  const holders = [];
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p || !isValid(p)) continue;
    let main;
    try {
      const eq = p.getComponent("minecraft:equippable");
      main = eq && eq.getEquipment("Mainhand");
    } catch (e) {}
    if (main && ITEM_ELEMENT[main.typeId]) holders.push(p);
  }
  if (holders.length === 0) return;

  const seen = new Set();
  for (let h = 0; h < holders.length; h++) {
    const p = holders[h];
    let list;
    try {
      list = p.dimension.getEntities({ location: p.location, maxDistance: HOLD_SCAN_RADIUS });
    } catch (e) { continue; }

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !isValid(e)) continue;
      if (seen.has(e.id)) continue;

      for (const tag in TAG_PARTICLE_MAP) {
        if (hasTag(e, tag)) {
          seen.add(e.id);
          try {
            const l = e.location;
            e.dimension.spawnParticle(TAG_PARTICLE_MAP[tag], { x: l.x, y: l.y + 1, z: l.z });
          } catch (err) {}
          break;
        }
      }
    }
  }
}

// ---------------------------- 兜底扫描 ----------------------------
// entitySpawn 万一没捕获到（或世界重载后残留），定期在玩家附近补登记。

function scanOrphans(now) {
  if (now - lastScanTick < ORPHAN_SCAN_INTERVAL) return;
  lastScanTick = now;

  let players = [];
  try { players = world.getAllPlayers(); } catch (err) { players = []; }

  for (let p = 0; p < players.length; p++) {
    const player = players[p];
    if (!player || !isValid(player)) continue;

    let list = [];
    try {
      list = player.dimension.getEntities({
        location: player.location,
        maxDistance: ORPHAN_SCAN_RADIUS,
      });
    } catch (err) { list = []; }

    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || !isValid(e)) continue;
      if (SPB_TYPES.indexOf(e.typeId) < 0) continue;
      if (states.has(e.id)) continue;
      trackEntity(e);
    }
  }
}

// ---------------------------- 主 tick ----------------------------

function tickOne(st, now) {
  const e = st.entity;
  if (!isValid(e)) { states.delete(st.id); return; }

  // 存活上限
  if (now - st.bornTick >= MAX_LIFE_TICKS) {
    try { e.remove(); } catch (err) {}
    states.delete(st.id);
    return;
  }

  // 初速度：给几 tick 宽限；读不到或近似 0 时用最近玩家视线兜底
  if (!st.vel) {
    const v = getVelocitySafe(e);
    if (v) {
      const mag = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      if (mag >= 0.05) {
        st.vel = clampVec(v);
      } else {
        st.velTries += 1;
        if (st.velTries >= VEL_GRACE_TICKS) {
          const fb = fallbackVelocity(e);
          const fmag = Math.sqrt(fb.x * fb.x + fb.y * fb.y + fb.z * fb.z);
          if (fmag < 0.05) { states.delete(st.id); return; }
          st.vel = clampVec({ x: fb.x, y: fb.y, z: fb.z });
          if (fb.ownerId) st.hitSet.add(fb.ownerId);
        } else {
          return;   // 再等一 tick
        }
      }
    } else {
      return;     // 这一 tick 拿不到速度，下 tick 再试
    }
  }

  const dim = e.dimension;
  let pos = e.location;

  const box = getBox(e);
  const sampleAt = function (p) {
    const dir = st.vel || { x: 0, y: 0, z: 0 };
    return sampleHit(dim, p.x, p.y + box.relBottom, p.y + box.relTop, p.z, dir.x, dir.y, dir.z);
  };

  const v = st.vel;
  const total = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (total < 1e-4) return;            // 静止

  const steps = Math.max(1, Math.ceil(total / STEP_DIST));
  const sx = v.x / steps;
  const sy = v.y / steps;
  const sz = v.z / steps;

  const entityCheck = (now - st.bornTick) >= SPAWN_GRACE_TICKS;
  const showParticle = (now - st.bornTick) >= PARTICLE_DELAY_TICKS;

  // ---------- 起点自检：若已处在方块内，立刻反弹 ----------
  const startKind = sampleAt(pos);
  if (startKind) {
    bounceOffBlock(st, pos, normalForHit(startKind, v.x, v.y, v.z), now);
    return;
  }

  for (let i = 0; i < steps; i++) {
    const next = { x: pos.x + sx, y: pos.y + sy, z: pos.z + sz };

    // ---------- 方块碰撞：逐小步采样 ----------
    const kind = sampleAt(next);
    if (kind) {
      bounceOffBlock(st, pos, normalForHit(kind, sx, sy, sz), now);
      return;
    }

    // ---------- 实体碰撞：取本步中点（AABB 中心高度）的附近实体 ----------
    if (entityCheck) {
      const mid = {
        x: (pos.x + next.x) / 2,
        y: (pos.y + next.y) / 2 + box.relCenter,
        z: (pos.z + next.z) / 2,
      };

      let list = [];
      try {
        list = dim.getEntities({
          location: mid,
          maxDistance: HIT_RADIUS,
          excludeTypes: IGNORE_TYPES,
          excludeFamilies: ["taoism"],
        });
      } catch (err) { list = []; }

      for (let k = 0; k < list.length; k++) {
        const t = list[k];
        if (!t || !isValid(t)) continue;
        if (t.id === e.id) continue;
        if (st.hitSet.has(t.id)) continue;     // 同一实体只结算一次（含投掷者豁免）
        st.hitSet.add(t.id);
        onEntityHit(st, t, now);
      }
    }

    pos = next;
  }

  // ---------- 位移落地 ----------
  try {
    e.teleport(pos, { keepVelocity: false });
    e.clearVelocity();
  } catch (err) {}

  // ---------- 终点自检：teleport 后被引擎顶进方块里则立即反弹 ----------
  const endKind = sampleAt(pos);
  if (endKind && isValid(e)) {
    bounceOffBlock(st, pos, normalForHit(endKind, sx, sy, sz), now);
    return;
  }

  // ---------- 飞行粒子（元素配色）：发射后延迟 0.2 秒再播 ----------
  if (showParticle) {
    try {
      dim.spawnParticle(st.def.particle, { x: pos.x, y: pos.y + box.relCenter, z: pos.z });
    } catch (err) {}
  }
}

// ---------------------------- 初始化 ----------------------------

export function initSpb() {
  // 捕获气弹生成
  try {
    world.afterEvents.entitySpawn.subscribe(function (ev) {
      const e = ev.entity;
      if (!e) return;
      trackEntity(e);
    });
  } catch (err) {
    diag("entitySpawn 订阅失败：" + err);
  }

  // 主循环
  try {
    system.runInterval(function () {
      const now = system.currentTick;

      // 用数组快照迭代，避免迭代中删键的影响
      const ids = [];
      for (const id of states.keys()) ids.push(id);
      for (let i = 0; i < ids.length; i++) {
        const st = states.get(ids[i]);
        if (!st) continue;
        try { tickOne(st, now); } catch (err) {}
      }

      try { tickVortexes(now); } catch (err) {}
      try { tickFrozen(now); } catch (err) {}
      try { scanOrphans(now); } catch (err) {}
      try { tickHoldParticles(now); } catch (err) {}
    }, 1);
  } catch (err) {
    diag("runInterval 失败：" + err);
  }

  // 调试入口：/scriptevent spb:ping
  try {
    system.afterEvents.scriptEventReceive.subscribe(function (ev) {
      if (ev.id !== "spb:ping") return;

      let p = ev.sourceEntity;
      if (!p || p.typeId !== "minecraft:player") {
        try {
          const all = world.getAllPlayers();
          if (all.length) p = all[0];
        } catch (e) {}
      }

      const text = "§a[气弹] 脚本在线，跟踪 " + states.size + " 枚。";
      if (p) { try { p.sendMessage(text); } catch (e) {} }
    });
  } catch (err) {}

  diag("已初始化");
}
