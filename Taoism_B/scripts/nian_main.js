// ============================================================
// 年兽事件 · 脚本控制
//
// 入口：
//   items:firecracker   → 直接在玩家脚下生成 entity:firecracker（无投掷物）
//   items:shuaipao      → 投掷物 entity:shuaipao，脚本控制飞行与碰撞，落地/触实体即爆炸
//   items:nian_spawn    → 玩家左右两侧各生一个爆竹箱（nian_box / nian_box_b），
//                         并发放 items:nian_firework 与事件控制器 entity:nian_event
//   items:nian_firework → 生成 nian_firework_box，随机放原版烟花 15 秒后清场结束事件
// ============================================================
import { world, system, ItemStack } from "@minecraft/server";

const FIRECRACKER_ITEM = "items:firecracker";
const FIRECRACKER_RACK_ITEM = "items:firecracker_rack";
const FIRECRACKER_RACK_ENTITY = "entity:firecracker_rack";
const SHUAIPAO_ITEM = "items:shuaipao";
const NIAN_SPAWN_ITEM = "items:nian_spawn";
const FIREWORK_ITEM = "items:nian_firework";

const SHUAIPAO_ENTITY = "entity:shuaipao";

// 摔炮弹道参数（参考气弹）
const GRAVITY = 0.045;
const STEP_DIST = 0.25;
const HIT_RADIUS = 0.6;
const DEFAULT_SPEED = 1.2;
const MAX_SPEED = 3.0;
const VEL_GRACE_TICKS = 3;   // 等待引擎给初速度的 tick 上限
const SPAWN_GRACE_TICKS = 2; // 生成后豁免实体判定
const MAX_LIFE_TICKS = 120;  // 6 秒兜底

// 烟花
const FIREWORK_DURATION_TICKS = 300; // 15 秒
const FIREWORK_INTERVAL = 6;         // 每 0.3 秒一发

// 冷却
const cooldown = new Map();
const COOLDOWN_TICKS = 10;

// 摔炮状态
const states = new Map();

// 当前烟花任务
let fireworkTask = null;
let lastScanTick = -999;

function diag(text) {
  try { console.warn("[年兽] " + text); } catch (e) {}
}

function isValid(e) {
  try {
    if (!e) return false;
    const v = e.isValid;
    if (typeof v === "function") return v.call(e) === true;
    return v === true;
  } catch (err) { return false; }
}

function isPlayer(e) {
  try { return e.typeId === "minecraft:player"; } catch (err) { return false; }
}

function inCooldown(playerId) {
  const now = system.currentTick;
  const last = cooldown.get(playerId);
  if (last !== undefined && now - last < COOLDOWN_TICKS) return true;
  cooldown.set(playerId, now);
  return false;
}

function isCreative(player) {
  try {
    const g = player.getGameMode();
    return g === "Creative" || g === "creative";
  } catch (err) { return false; }
}

// 消耗主手 1 个物品（创造模式不消耗）
function consumeMainhand(player) {
  if (isCreative(player)) return;
  try {
    const eq = player.getComponent("minecraft:equippable");
    if (!eq) return;
    const item = eq.getEquipment("Mainhand");
    if (!item) return;
    if (item.amount > 1) {
      item.amount -= 1;
      eq.setEquipment("Mainhand", item);
    } else {
      eq.setEquipment("Mainhand", undefined);
    }
  } catch (err) {}
}

// ---------------------------- 方块/实体工具 ----------------------------

function isSolidBlock(block) {
  if (!block) return false;
  try {
    const s = block.isSolid;
    if (typeof s === "boolean") return s;
    if (typeof s === "function") return s.call(block) === true;
  } catch (err) {}
  try {
    return !block.isAir && !block.isLiquid;
  } catch (err) { return false; }
}

function solidAt(dim, x, y, z) {
  let b;
  try { b = dim.getBlock({ x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }); } catch (err) { return false; }
  return isSolidBlock(b);
}

// ---------------------------- 爆炸（与爆竹一致） ----------------------------

function explodeAt(dim, loc, loudSound) {
  const x = loc.x, y = loc.y, z = loc.z;
  if (loudSound) {
    // 摔炮：轻一些的原版烟花爆炸声
    const ok = runCmdSafe(dim, "playsound firework.blast @a " + x + " " + y + " " + z + " 0.7 1");
    if (!ok) {
      try { dim.runCommand("playsound random.explode @a " + x + " " + y + " " + z + " 0.5 1.2"); } catch (e) {}
    }
  } else {
    try { dim.runCommand("playsound firecracker @a " + x + " " + y + " " + z + " 1 1"); } catch (e) {}
  }
  try { dim.spawnParticle("minecraft:knockback_roar_particle", { x: x, y: y + 0.2, z: z }); } catch (e) {}

  // 附近怪物 1 点伤害（同爆竹 /damage @e[family=monster,rm=1,r=3] 1）
  try {
    const list = dim.getEntities({ location: loc, maxDistance: 3, families: ["monster"] });
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!isValid(t) || isPlayer(t)) continue;
      try { t.applyDamage(1); } catch (e) {}
    }
  } catch (e) {}

  // 3 格内年兽：龙死亡特效 + 移除
  try {
    const nians = dim.getEntities({ location: loc, maxDistance: 3, type: "entity:nian" });
    for (let i = 0; i < nians.length; i++) {
      const n = nians[i];
      if (!isValid(n)) continue;
      try { dim.spawnParticle("minecraft:dragon_death_explosion_emitter", n.location); } catch (e) {}
      try { n.remove(); } catch (e) {}
    }
  } catch (e) {}
}

// ---------------------------- 摔炮飞行 ----------------------------

function trackShuaipao(e) {
  if (!e || e.typeId !== SHUAIPAO_ENTITY) return;
  if (states.has(e.id)) return;
  states.set(e.id, {
    id: e.id,
    entity: e,
    vel: null,
    velTries: 0,
    hitSet: new Set(),
    bornTick: system.currentTick,
  });
}

function getVelocitySafe(e) {
  try {
    const v = e.getVelocity();
    if (!v) return null;
    return { x: v.x, y: v.y, z: v.z };
  } catch (err) { return null; }
}

function clampVel(v) {
  const mag = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (mag > MAX_SPEED && mag > 0) {
    const k = MAX_SPEED / mag;
    return { x: v.x * k, y: v.y * k, z: v.z * k };
  }
  return v;
}

// 兜底初速度：最近玩家的视线方向
function fallbackVelocity(e) {
  try {
    const players = e.dimension.getPlayers({ location: e.location, maxDistance: 16 });
    if (players.length) {
      let best = null, bestD = Infinity;
      for (let i = 0; i < players.length; i++) {
        const p = players[i];
        if (!isValid(p)) continue;
        const dx = p.location.x - e.location.x;
        const dy = p.location.y - e.location.y;
        const dz = p.location.z - e.location.z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bestD) { bestD = d; best = p; }
      }
      if (best) {
        const d = best.getViewDirection();
        return {
          x: d.x * DEFAULT_SPEED,
          y: d.y * DEFAULT_SPEED + 0.1,
          z: d.z * DEFAULT_SPEED,
          ownerId: best.id,
        };
      }
    }
  } catch (err) {}
  return { x: 0, y: 0, z: 0, ownerId: undefined };
}

function boom(st) {
  const e = st.entity;
  if (isValid(e)) {
    const dim = e.dimension;
    const loc = e.location;
    try { explodeAt(dim, loc, true); } catch (err) {}
    try { e.remove(); } catch (err) {}
  }
  states.delete(st.id);
}

function tickShuaipao(st, now) {
  const e = st.entity;
  if (!isValid(e)) { states.delete(st.id); return; }

  if (now - st.bornTick >= MAX_LIFE_TICKS) { boom(st); return; }

  if (!st.vel) {
    const v = getVelocitySafe(e);
    if (v) {
      const mag = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
      if (mag >= 0.05) {
        st.vel = clampVel(v);
      } else {
        st.velTries += 1;
        if (st.velTries >= VEL_GRACE_TICKS) {
          const fb = fallbackVelocity(e);
          st.vel = clampVel({ x: fb.x, y: fb.y, z: fb.z });
          if (fb.ownerId) st.hitSet.add(fb.ownerId);
        } else {
          return;
        }
      }
    } else {
      return;
    }
  }

  const dim = e.dimension;
  const pos = { x: e.location.x, y: e.location.y, z: e.location.z };

  st.vel.y -= GRAVITY;

  const v = st.vel;
  const total = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (total < 1e-4) return;

  const steps = Math.max(1, Math.ceil(total / STEP_DIST));
  const sx = v.x / steps, sy = v.y / steps, sz = v.z / steps;

  const entityCheck = (now - st.bornTick) >= SPAWN_GRACE_TICKS;

  let cur = { x: pos.x, y: pos.y, z: pos.z };

  for (let i = 0; i < steps; i++) {
    const next = { x: cur.x + sx, y: cur.y + sy, z: cur.z + sz };

    // 方块碰撞：脚底/中心/顶部采样
    if (
      solidAt(dim, next.x, next.y - 0.05, next.z) ||
      solidAt(dim, next.x, next.y + 0.15, next.z) ||
      solidAt(dim, next.x, next.y + 0.31, next.z)
    ) {
      st.entity.teleport(cur, { keepVelocity: false });
      boom(st);
      return;
    }

    // 实体碰撞
    if (entityCheck) {
      let list = [];
      try {
        list = dim.getEntities({
          location: { x: next.x, y: next.y + 0.15, z: next.z },
          maxDistance: HIT_RADIUS,
        });
      } catch (err) { list = []; }

      for (let k = 0; k < list.length; k++) {
        const t = list[k];
        if (!t || !isValid(t)) continue;
        if (t.id === e.id) continue;
        if (st.hitSet.has(t.id)) continue;
        if (t.typeId === "entity:shuaipao") continue;
        st.hitSet.add(t.id);
        st.entity.teleport(next, { keepVelocity: false });
        boom(st);
        return;
      }
    }

    cur = next;
  }

  try {
    e.teleport(cur, { keepVelocity: false });
    e.clearVelocity();
  } catch (err) {}
}

function scanShuaipao(now) {
  if (now - lastScanTick < 10) return;
  lastScanTick = now;
  let players = [];
  try { players = world.getAllPlayers(); } catch (e) { return; }
  for (let p = 0; p < players.length; p++) {
    const pl = players[p];
    if (!pl || !isValid(pl)) continue;
    let list = [];
    try { list = pl.dimension.getEntities({ location: pl.location, maxDistance: 64 }); } catch (e) { list = []; }
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e.typeId !== SHUAIPAO_ENTITY) continue;
      if (states.has(e.id)) continue;
      trackShuaipao(e);
    }
  }
}

// ---------------------------- 物品使用 ----------------------------

// 视线前方是否瞄着鞭炮挂架（避免手持爆竹时误生成）
function rackInSight(player) {
  try {
    const list = player.dimension.getEntities({
      location: player.location,
      maxDistance: 3.5,
      type: FIRECRACKER_RACK_ENTITY,
    });
    if (!list || !list.length) return false;
    const d = player.getViewDirection();
    const eye = { x: player.location.x, y: player.location.y + 1.5, z: player.location.z };
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!isValid(e)) continue;
      const l = e.location;
      const dx = l.x - eye.x, dy = (l.y + 1.0) - eye.y, dz = l.z - eye.z;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      if ((dx * d.x + dy * d.y + dz * d.z) / len > 0.35) return true;
    }
  } catch (err) {}
  return false;
}

// 给物品（多级兜底）：give @s → dim give → 容器 addItem
function giveItem(player, dim, id, count) {
  let gave = false;
  try {
    const r = player.runCommand("give @s " + id + " " + count);
    gave = !(r && typeof r.successCount === "number" && r.successCount === 0);
  } catch (e1) {}
  if (!gave) gave = runCmdSafe(dim, "give " + targetOf(player) + " " + id + " " + count);
  if (!gave) {
    try {
      const inv = player.getComponent("minecraft:inventory");
      if (inv && inv.container) inv.container.addItem(new ItemStack(id, count));
    } catch (e2) {}
  }
  return gave;
}

// 鞭炮挂架：原地放一个空架子（家具式站桩，不投掷）
function useFirecrackerRack(player) {
  const loc = player.location;
  const dim = player.dimension;
  try { dim.runCommand("scoreboard objectives add charge dummy"); } catch (e) {}
  try {
    dim.spawnEntity(FIRECRACKER_RACK_ENTITY, { x: loc.x, y: loc.y, z: loc.z });
  } catch (err) {
    diag("鞭炮挂架生成失败：" + err);
    return;
  }
  consumeMainhand(player);
}

// 爆竹：直接在脚下生成
function useFirecracker(player) {
  if (rackInSight(player)) return;
  const loc = player.location;
  const dim = player.dimension;
  const d = player.getViewDirection();
  const len = Math.sqrt(d.x * d.x + d.z * d.z) || 1;
  const fx = d.x / len * 0.6;
  const fz = d.z / len * 0.6;
  try {
    dim.spawnEntity("entity:firecracker", { x: loc.x + fx, y: loc.y, z: loc.z + fz });
  } catch (err) {
    diag("爆竹生成失败：" + err);
    return;
  }
  consumeMainhand(player);
}

// 岁焰筒：左右两侧各生一箱 + 发烟花 + 生成事件控制器
function useNianSpawn(player) {
  const loc = player.location;
  const dim = player.dimension;
  const d = player.getViewDirection();

  // 水平右方向
  let rx = -d.z, rz = d.x;
  const len = Math.sqrt(rx * rx + rz * rz) || 1;
  rx = rx / len * 1.6;
  rz = rz / len * 1.6;

  try {
    dim.spawnEntity("entity:nian_box", { x: loc.x + rx, y: loc.y, z: loc.z + rz });
    dim.spawnEntity("entity:nian_box_b", { x: loc.x - rx, y: loc.y, z: loc.z - rz });
    dim.spawnEntity("entity:nian_event", { x: loc.x, y: loc.y, z: loc.z });
  } catch (err) {
    diag("岁焰筒生成失败：" + err);
  }

  // 发烟花 + 鞭炮挂架 5 个（多级兜底）
  giveItem(player, dim, FIREWORK_ITEM, 1);
  giveItem(player, dim, FIRECRACKER_RACK_ITEM, 5);

  consumeMainhand(player);
}

// 烟花：放箱子，随机放原版烟花 15 秒，结束后清场
function useFirework(player) {
  const loc = player.location;
  const dim = player.dimension;

  let box;
  try {
    box = dim.spawnEntity("entity:nian_firework_box", { x: loc.x, y: loc.y, z: loc.z });
  } catch (err) {
    diag("烟花箱生成失败：" + err);
    return;
  }

  fireworkTask = {
    dim: dim,
    box: box,
    center: { x: loc.x, y: loc.y, z: loc.z },
    endTick: system.currentTick + FIREWORK_DURATION_TICKS,
    lastTick: system.currentTick - FIREWORK_INTERVAL,
  };

  consumeMainhand(player);
}

function endEvent() {
  const task = fireworkTask;
  fireworkTask = null;
  if (!task) return;

  const dim = task.dim;

  // 清场：年兽、爆竹箱、烟花箱、事件控制器
  const types = ["entity:nian", "entity:nian_box", "entity:nian_box_b", "entity:nian_firework_box", "entity:nian_event", "entity:nian_firework_shot"];
  for (let i = 0; i < types.length; i++) {
    let list = [];
    try { list = dim.getEntities({ type: types[i] }); } catch (err) { list = []; }
    for (let k = 0; k < list.length; k++) {
      const e = list[k];
      if (!isValid(e)) continue;
      try { e.remove(); } catch (err) {}
    }
  }

  try { dim.runCommand("effect @a village_hero 8400 1 true"); } catch (e) {}
}

const FIREWORK_COLORS = [
  16711680, 16755200, 16776960, 65280, 65535,
  255, 16711935, 16753920, 12303291, 16738740,
];

function randColor() {
  return FIREWORK_COLORS[Math.floor(Math.random() * FIREWORK_COLORS.length)];
}

// 执行命令：成功返回 true；失败时 runCommand 未必抛异常，而是 successCount=0
function runCmdSafe(dim, cmd) {
  try {
    const r = dim.runCommand(cmd);
    if (r && typeof r.successCount === "number") return r.successCount > 0;
    return true;
  } catch (err) {
    diag("命令失败：" + cmd);
    return false;
  }
}

function targetOf(player) {
  try {
    if (/^[A-Za-z0-9_]{1,16}$/.test(player.name)) return player.name;
  } catch (e) {}
  return '@a[name="' + player.name + '"]';
}

// ---------------------------- 烟花弹 ----------------------------
// 参照金元弹：独立弹体 entity:nian_firework_shot，脚本逐 tick 推进飞行，
// 飞行到目标高度后爆开（多色元素粒子 + 原版烟花音效）并移除。

const fireworkShots = [];

const FIREWORK_SHOT_SPEED = 1.2;  // 每 tick 位移（50 格约 2.5 秒）
const FIREWORK_SHOT_TRAIL = 2;    // 每几 tick 播一次拖尾粒子

// 五色元素粒子：爆炸时随机选两到三种
const FIREWORK_PARTICLES = [
  "taoism:spb_metal",
  "taoism:spb_wood",
  "taoism:spb_water",
  "taoism:spb_fire",
  "taoism:spb_earth",
];
const SPHERE_GOLDEN = Math.PI * (3 - Math.sqrt(5));

function pickParticles(n) {
  const pool = FIREWORK_PARTICLES.slice();
  const out = [];
  for (let i = 0; i < n && pool.length; i++) {
    const k = Math.floor(Math.random() * pool.length);
    out.push(pool[k]);
    pool.splice(k, 1);
  }
  if (!out.length) out.push("taoism:spb_metal");
  return out;
}

// 播放音效：按列表顺序尝试，成功即止
function playSoundSafe(dim, sounds, loc, volume, pitch) {
  for (let i = 0; i < sounds.length; i++) {
    const cmd =
      "playsound " + sounds[i] + " @a " +
      loc.x.toFixed(1) + " " + loc.y.toFixed(1) + " " + loc.z.toFixed(1) + " " +
      volume + " " + pitch;
    if (runCmdSafe(dim, cmd)) return true;
  }
  return false;
}

function launchFirework(dim, from, to) {
  let e;
  try {
    e = dim.spawnEntity("entity:nian_firework_shot", { x: from.x, y: from.y, z: from.z });
  } catch (err) {
    return false;
  }

  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  const k = FIREWORK_SHOT_SPEED / dist;

  // 这一发的配色，拖尾与爆炸共用
  const palette = pickParticles(3);

  // 原版烟花发射声
  playSoundSafe(dim, ["firework.launch", "random.bow"], from, 1.0, 1.0);

  fireworkShots.push({
    entity: e,
    vel: { x: dx * k, y: dy * k, z: dz * k },
    lifeTicks: Math.max(8, Math.ceil(dist / FIREWORK_SHOT_SPEED)),
    age: 0,
    palette: palette,
  });
  return true;
}

// 斐波那契球面均布
function sphereOffset(radius, i, n) {
  const y = n <= 1 ? 0 : 1 - (i / (n - 1)) * 2;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = SPHERE_GOLDEN * i;
  return {
    x: Math.cos(theta) * r * radius,
    y: y * radius,
    z: Math.sin(theta) * r * radius,
  };
}

function boomFirework(shot) {
  const e = shot.entity;
  if (!isValid(e)) return;
  const dim = e.dimension;
  const loc = e.location;
  const palette = shot.palette && shot.palette.length ? shot.palette : ["taoism:spb_metal"];

  // 三层球面：外圈 24、中圈 14、核心 8，颜色交错
  const rings = [
    { radius: 2.2, count: 24 },
    { radius: 1.3, count: 14 },
    { radius: 0.5, count: 8 },
  ];
  for (let r = 0; r < rings.length; r++) {
    const ring = rings[r];
    const pcolor = palette[r % palette.length];
    for (let i = 0; i < ring.count; i++) {
      const off = sphereOffset(ring.radius, i, ring.count);
      try {
        dim.spawnParticle(pcolor, {
          x: loc.x + off.x,
          y: loc.y + off.y,
          z: loc.z + off.z,
        });
      } catch (err) {}
    }
  }

  // 中心补一团各色核心
  for (let i = 0; i < palette.length; i++) {
    try { dim.spawnParticle(palette[i], { x: loc.x, y: loc.y, z: loc.z }); } catch (err) {}
  }

  // 原版烟花爆炸声
  playSoundSafe(dim, ["firework.large_blast", "firework.blast", "random.explode"], loc, 1.0, 1.0);

  try { e.remove(); } catch (err) {}
}

function tickFireworkShots(now) {
  for (let i = fireworkShots.length - 1; i >= 0; i--) {
    const s = fireworkShots[i];
    const e = s.entity;

    if (!isValid(e)) {
      fireworkShots.splice(i, 1);
      continue;
    }

    s.age += 1;
    if (s.age >= s.lifeTicks) {
      boomFirework(s);
      fireworkShots.splice(i, 1);
      continue;
    }

    const loc = e.location;
    const next = { x: loc.x + s.vel.x, y: loc.y + s.vel.y, z: loc.z + s.vel.z };

    try {
      e.teleport(next, { keepVelocity: false });
      e.clearVelocity();
    } catch (err) {}

    if (s.age % FIREWORK_SHOT_TRAIL === 0) {
      const pcolor = s.palette[0] || "taoism:spb_metal";
      try { e.dimension.spawnParticle(pcolor, next); } catch (err) {}
    }
  }
}

function tickFirework(now) {
  if (!fireworkTask) return;

  if (now >= fireworkTask.endTick) {
    endEvent();
    return;
  }

  if (now - fireworkTask.lastTick < FIREWORK_INTERVAL) return;
  fireworkTask.lastTick = now;

  let base = fireworkTask.center;
  try {
    if (isValid(fireworkTask.box)) base = fireworkTask.box.location;
  } catch (err) {}

  const from = { x: base.x, y: base.y + 1.2, z: base.z };

  // 发射锥角 25 度：水平偏移按高度 * tan(25°) 计算
  const vertical = 24 + Math.random() * 5; // 从发射点算约 24~29 格
  const rad = 25 * Math.PI / 180;
  const maxOff = vertical * Math.tan(rad);
  const ang = Math.random() * Math.PI * 2;
  const distOff = Math.random() * maxOff;

  const to = {
    x: from.x + Math.cos(ang) * distOff,
    y: from.y + vertical,
    z: from.z + Math.sin(ang) * distOff,
  };

  launchFirework(fireworkTask.dim, from, to);
}

// ---------------------------- 初始化 ----------------------------

export function initNian() {
  // 物品使用入口
  try {
    world.afterEvents.itemStartUse.subscribe(function (ev) {
      const player = ev.source;
      if (!player || player.typeId !== "minecraft:player") return;

      const stack = ev.itemStack;
      if (!stack) return;
      const id = stack.typeId;
      if (id !== FIRECRACKER_ITEM && id !== FIRECRACKER_RACK_ITEM && id !== NIAN_SPAWN_ITEM && id !== FIREWORK_ITEM) return;

      if (inCooldown(player.id)) return;

      if (id === FIRECRACKER_ITEM) useFirecracker(player);
      else if (id === FIRECRACKER_RACK_ITEM) useFirecrackerRack(player);
      else if (id === NIAN_SPAWN_ITEM) useNianSpawn(player);
      else if (id === FIREWORK_ITEM) useFirework(player);
    });
  } catch (err) {
    diag("itemStartUse 订阅失败：" + err);
  }

  // 摔炮生成捕获
  try {
    world.afterEvents.entitySpawn.subscribe(function (ev) {
      const e = ev.entity;
      if (e && e.typeId === SHUAIPAO_ENTITY) trackShuaipao(e);
    });
  } catch (err) {
    diag("entitySpawn 订阅失败：" + err);
  }

  // 主循环
  try {
    system.runInterval(function () {
      const now = system.currentTick;

      if (states.size) {
        const ids = [];
        for (const id of states.keys()) ids.push(id);
        for (let i = 0; i < ids.length; i++) {
          const st = states.get(ids[i]);
          if (!st) continue;
          try { tickShuaipao(st, now); } catch (err) {}
        }
      }

      try { scanShuaipao(now); } catch (err) {}
      try { tickFirework(now); } catch (err) {}
      try { tickFireworkShots(now); } catch (err) {}
    }, 1);
  } catch (err) {
    diag("runInterval 失败：" + err);
  }

  // 清理
  try {
    world.afterEvents.playerLeave.subscribe(function (ev) {
      cooldown.delete(ev.playerId);
    });
  } catch (err) {}

  diag("已初始化");
}