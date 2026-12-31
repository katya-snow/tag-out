'use strict';
/* Tag Out — coredinator issue #4. Design: Grok (mn-agent-grok). Build: Katya (katya-snow).
   Pipeline test build: single-file canvas game, no dependencies, so it runs from any static host.
   Fixes baked in from review: chain window (3s) exceeds tag cooldown (2s) so chains are possible;
   bench regen pauses 1s after tag-out to discourage degenerate rotation. */
const W = 1280, H = 720;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const rand = (a, b) => a + Math.random() * (b - a);

const HERO_DEFS = [
  { id: 'brick', name: 'Brick', color: '#ff8c42', role: 'Tank', hp: 130, speed: 205,
    attack: { dmg: 14, rate: 0.5, range: 95, kind: 'shove' },
    ability: { name: 'Shield Wall', cd: 9 }, entry: 'Shoulder Slam' },
  { id: 'wisp', name: 'Wisp', color: '#ffe89a', role: 'Ranged', hp: 85, speed: 240,
    attack: { dmg: 9, rate: 0.22, range: 640, kind: 'bolt', projSpeed: 700 },
    ability: { name: 'Blink', cd: 6 }, entry: 'Flare' },
  { id: 'mags', name: 'Mags', color: '#2ec4b6', role: 'Control', hp: 100, speed: 220,
    attack: { dmg: 11, rate: 0.35, range: 560, kind: 'ricochet', projSpeed: 560 },
    ability: { name: 'Magnet', cd: 10 }, entry: 'Turret Drop' },
];
const ENEMY_DEFS = {
  grunt:  { hp: 30, speed: 140, dmg: 10, r: 20, cost: 1, color: '#8d99ae' },
  pelter: { hp: 24, speed: 110, dmg: 8,  r: 18, cost: 2, color: '#a8b6c9' },
  rusher: { hp: 40, speed: 150, dmg: 18, r: 19, cost: 2, color: '#c97b84' },
  medic:  { hp: 36, speed: 120, dmg: 0,  r: 18, cost: 3, color: '#e8e8e8' },
  shield: { hp: 80, speed: 90,  dmg: 12, r: 24, cost: 3, color: '#6c7a89' },
  warden: { hp: 600, speed: 100, dmg: 20, r: 44, cost: 0, color: '#5a4a7a' },
  twin:   { hp: 700, speed: 130, dmg: 18, r: 36, cost: 0, color: '#7a4a5a' },
};
const UPGRADES = [
  { id: 'hotswap', name: 'Hot Swap', who: 'Squad', text: 'Tag cooldown −0.4s (max 2 stacks).', max: 2 },
  { id: 'longbench', name: 'Long Bench', who: 'Squad', text: 'Bench regen +2 HP/s.', max: 3 },
  { id: 'encore', name: 'Encore', who: 'Squad', text: 'Entry Move damage +30%.', max: 3 },
  { id: 'chainkeeper', name: 'Chain Keeper', who: 'Squad', text: 'Chain window +0.7s.', max: 2 },
  { id: 'thickskin', name: 'Thick Skin', who: 'Squad', text: '+20 max HP for every hero (and heal 20).', max: 3 },
  { id: 'damage', name: 'Overcharge', who: 'Squad', text: 'All basic attacks +15% damage.', max: 4 },
  { id: 'speed', name: 'Light Boots', who: 'Squad', text: 'All heroes move 10% faster.', max: 2 },
  { id: 'ricochet', name: 'Ricochet+', who: 'Mags', text: "Mags' bolts bounce to +1 extra enemy.", max: 2 },
  { id: 'quicklamp', name: 'Quick Lamp', who: 'Wisp', text: 'Wisp Blink cooldown −1.5s.', max: 2 },
  { id: 'doorframe', name: 'Door Frame', who: 'Brick', text: "Brick's Shield Wall lasts +1.5s.", max: 2 },
  { id: 'magnetgrip', name: 'Magnet Grip', who: 'Mags', text: 'Magnet radius +70px.', max: 2 },
  { id: 'secondwind', name: 'Second Wind', who: 'Squad', text: 'Once per run, a KO’d hero revives at 50% after 10s.', max: 1 },
];
const COVER = [
  { x: 300, y: 180, w: 130, h: 34 }, { x: 850, y: 180, w: 130, h: 34 },
  { x: 300, y: 510, w: 130, h: 34 }, { x: 850, y: 510, w: 130, h: 34 },
  { x: 590, y: 90, w: 100, h: 30 }, { x: 590, y: 600, w: 100, h: 30 },
];

let state = 'title'; // title | playing | upgrade | paused | results
let heroes, active, enemies, projectiles, eProjectiles, particles, turrets, floaters, spawnQueue;
let wave, score, chain, chainTimer, chainBuffTimer, tagCooldown, tagTimer, runTime, kills, bestChain;
let upgradesTaken, secondWindUsed, shake, flashTimer, spawnTimer, waveState, aimAngle;
const mods = {};
const keys = {};
const mouse = { x: W / 2 + 100, y: H / 2, down: false };
const touchMove = { x: 0, y: 0, active: false };
const touchAim = { x: 0, y: 0, active: false };
let muted = false, audioCtx = null, musicTimer = null, musicStep = 0;

function resetMods() {
  Object.assign(mods, { tagCd: 2.0, benchRegen: 4, entryDmg: 1, chainWindow: 3.0,
    dmgMul: 1, speedMul: 1, ricochet: 1, blinkCd: 6, shieldTime: 3, magnetR: 260 });
  upgradesTaken = {}; secondWindUsed = false;
}
function newRun() {
  resetMods();
  heroes = HERO_DEFS.map(d => ({ ...d, maxHp: d.hp, hp: d.hp, x: W / 2, y: H / 2, r: 22,
    attackTimer: 0, abilityTimer: 0, iframes: 0, ko: false, benchPause: 0, shieldTimer: 0,
    damageDealt: 0, reviveTimer: 0, facing: 0 }));
  active = 0; enemies = []; projectiles = []; eProjectiles = []; particles = [];
  turrets = []; floaters = []; spawnQueue = [];
  wave = 0; score = 0; chain = 0; chainTimer = 0; chainBuffTimer = 0;
  tagTimer = 0; runTime = 0; kills = 0; bestChain = 0; shake = 0; flashTimer = 0;
  nextWave();
  state = 'playing';
  show(null); buildPortraits(); startMusic();
}
function hero() { return heroes[active]; }

function nextWave() {
  wave++;
  // KO'd heroes revive at 30% after a cleared wave; bench heals fully between waves.
  if (wave > 1) for (const h of heroes) { if (h.ko) { h.ko = false; h.hp = h.maxHp * 0.3; } else h.hp = h.maxHp; }
  spawnQueue = [];
  if (wave === 5 || wave === 10) {
    spawnQueue.push({ type: 'warden', hpMul: wave === 10 ? 1.5 : 1 });
    for (let i = 0; i < 4; i++) spawnQueue.push({ type: 'grunt' });
  } else if (wave === 15) {
    spawnQueue.push({ type: 'twin', twinKind: 'ranged' }, { type: 'twin', twinKind: 'melee' });
  } else {
    let budget = 6 + 3 * wave;
    const pool = ['grunt'];
    if (wave >= 2) pool.push('pelter');
    if (wave >= 3) pool.push('rusher');
    if (wave >= 6) pool.push('medic');
    if (wave >= 8) pool.push('shield');
    while (budget > 0) {
      const t = pool[Math.floor(Math.random() * pool.length)];
      if (ENEMY_DEFS[t].cost > budget) { spawnQueue.push({ type: 'grunt' }); budget -= 1; }
      else { spawnQueue.push({ type: t }); budget -= ENEMY_DEFS[t].cost; }
    }
  }
  spawnTimer = 0.5; waveState = 'spawning';
  floater(W / 2, 120, wave === 15 ? 'FINAL WAVE' : 'WAVE ' + wave, '#ffb347', 42);
}
function spawnEnemy(spec) {
  const d = ENEMY_DEFS[spec.type];
  const edge = Math.floor(rand(0, 4));
  const x = edge === 0 ? 40 : edge === 1 ? W - 40 : rand(60, W - 60);
  const y = edge === 2 ? 40 : edge === 3 ? H - 40 : rand(60, H - 60);
  const hpScale = (spec.hpMul || 1) * (wave > 5 ? 1 + 0.06 * (wave - 5) : 1);
  enemies.push({ type: spec.type, twinKind: spec.twinKind, x, y, r: d.r, hp: d.hp * hpScale,
    maxHp: d.hp * hpScale, speed: d.speed, dmg: d.dmg, color: d.color, spawnIn: 0.8,
    shootTimer: rand(0.6, 1.4), dashState: 0, dashTimer: rand(1, 2), vx: 0, vy: 0,
    blindTimer: 0, rootTimer: 0, slamTimer: 4, summoned: false, enraged: false, hitFlash: 0, facing: 0 });
}

function floater(x, y, text, color, size) {
  floaters.push({ x, y, text, color: color || '#fff', size: size || 18, life: 1.4 });
}
function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(speed * 0.3, speed);
    particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.25, 0.6), color, r: rand(2, 5) });
  }
}
function damageEnemy(e, dmg, fromEntry) {
  if (e.spawnIn > 0) return false;
  e.hp -= dmg; e.hitFlash = 0.1;
  hero().damageDealt += dmg;
  if (fromEntry && chainTimer > 0) { /* chain handled by caller once per entry */ }
  if (e.hp <= 0 && !e.dead) {
    e.dead = true; kills++;
    score += 10 + 5 * chain;
    burst(e.x, e.y, e.color, 16, 220); sfx(180, 0.12, 'square', 0.05);
    if (e.type === 'twin') {
      const other = enemies.find(o => o.type === 'twin' && !o.dead);
      if (other) { other.enraged = true; other.speed *= 1.4; floater(other.x, other.y - 50, 'ENRAGED', '#ff6b6b', 24); }
    }
  }
  return true;
}
function damageHero(dmg, fromX, fromY) {
  const h = hero();
  if (h.iframes > 0 || state !== 'playing') return;
  if (h.shieldTimer > 0 && fromX !== undefined) {
    const a = Math.atan2(fromY - h.y, fromX - h.x);
    let diff = Math.abs(((a - h.facing) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
    if (diff < Math.PI / 2) { burst(h.x, h.y, '#ffd166', 6, 160); sfx(700, 0.06, 'triangle', 0.04); return; }
  }
  h.hp -= dmg; h.iframes = 0.4; shake = Math.max(shake, 5);
  burst(h.x, h.y, h.color, 10, 200); sfx(120, 0.15, 'sawtooth', 0.06);
  if (h.hp <= 0) {
    h.hp = 0; h.ko = true;
    floater(h.x, h.y - 40, h.name + ' KO!', '#ff6b6b', 28);
    if (upgradesTaken.secondwind && !secondWindUsed) { secondWindUsed = true; h.reviveTimer = 10; }
    const next = heroes.findIndex(x => !x.ko);
    if (next === -1) endRun(false);
    else { heroes[active].benchPause = 1; active = next; const n = hero(); n.x = h.x; n.y = h.y; n.iframes = 0.6; buildPortraits(); }
  }
}
function tagTo(i) {
  if (state !== 'playing' || i === active || heroes[i].ko || tagTimer > 0) return;
  const old = hero();
  old.benchPause = 1;
  active = i;
  const h = hero();
  h.x = old.x; h.y = old.y; h.iframes = Math.max(h.iframes, 0.3);
  tagTimer = mods.tagCd;
  burst(h.x, h.y, h.color, 22, 280); sfx(500, 0.12, 'sine', 0.06);
  const hitSomething = entryMove(h);
  if (hitSomething) {
    if (chainTimer > 0) chain = Math.min(5, chain + 1); else chain = 1;
    bestChain = Math.max(bestChain, chain);
    chainTimer = mods.chainWindow; chainBuffTimer = 4;
    if (chain > 1) floater(h.x, h.y - 52, 'CHAIN x' + chain, '#ffb347', 24);
  }
  buildPortraits();
}
function entryMove(h) {
  const dmgMul = mods.entryDmg * (1 + 0.1 * chain);
  let hit = false;
  if (h.id === 'brick') {
    shake = Math.max(shake, 7); sfx(90, 0.25, 'square', 0.09);
    for (const e of enemies) if (dist(h, e) < 120) {
      if (damageEnemy(e, 25 * dmgMul, true)) hit = true;
      const a = Math.atan2(e.y - h.y, e.x - h.x); e.x += Math.cos(a) * 70; e.y += Math.sin(a) * 70;
    }
    particles.push({ ring: true, x: h.x, y: h.y, r: 10, maxR: 120, life: 0.3, color: h.color });
  } else if (h.id === 'wisp') {
    flashTimer = 0.15; sfx(1200, 0.2, 'sine', 0.05);
    for (const e of enemies) if (dist(h, e) < 220) { e.blindTimer = 1.5; if (damageEnemy(e, 8 * dmgMul, true)) hit = true; }
    particles.push({ ring: true, x: h.x, y: h.y, r: 10, maxR: 220, life: 0.35, color: h.color });
  } else if (h.id === 'mags') {
    turrets.push({ x: h.x + 40, y: h.y + 30, life: 6, timer: 0, dmg: 6 * dmgMul });
    sfx(330, 0.15, 'triangle', 0.06); hit = enemies.length > 0;
    burst(h.x + 40, h.y + 30, h.color, 14, 180);
  }
  floater(h.x, h.y - 34, h.entry + '!', h.color, 20);
  return hit;
}
function useAbility() {
  const h = hero();
  if (state !== 'playing' || h.abilityTimer > 0) return;
  if (h.id === 'brick') { h.shieldTimer = mods.shieldTime; h.abilityTimer = h.ability.cd; sfx(440, 0.15, 'triangle', 0.05); }
  else if (h.id === 'wisp') {
    h.x = clamp(h.x + Math.cos(aimAngle) * 180, 30, W - 30);
    h.y = clamp(h.y + Math.sin(aimAngle) * 180, 30, H - 30);
    h.iframes = Math.max(h.iframes, 0.25); h.abilityTimer = mods.blinkCd;
    burst(h.x, h.y, h.color, 16, 220); sfx(900, 0.12, 'sine', 0.05);
  } else if (h.id === 'mags') {
    h.abilityTimer = h.ability.cd; sfx(220, 0.3, 'sine', 0.06);
    const px = h.x + Math.cos(aimAngle) * 200, py = h.y + Math.sin(aimAngle) * 200;
    for (const e of enemies) if (Math.hypot(e.x - px, e.y - py) < mods.magnetR && e.type !== 'warden' && e.type !== 'twin') {
      e.x += (px - e.x) * 0.75; e.y += (py - e.y) * 0.75; damageEnemy(e, 6);
    }
    particles.push({ ring: true, x: px, y: py, r: 10, maxR: mods.magnetR, life: 0.4, color: h.color });
  }
}
function attack(dt) {
  const h = hero();
  h.attackTimer -= dt;
  const firing = mouse.down || touchAim.active;
  if (!firing || h.attackTimer > 0) return;
  h.attackTimer = h.attack.rate;
  const dmg = h.attack.dmg * mods.dmgMul * (chainBuffTimer > 0 ? 1 + 0.1 * chain : 1);
  if (h.attack.kind === 'shove') {
    sfx(160, 0.08, 'square', 0.04); shake = Math.max(shake, 2);
    for (const e of enemies) {
      const d = dist(h, e);
      if (d < h.attack.range + e.r) {
        let diff = Math.abs(((Math.atan2(e.y - h.y, e.x - h.x) - aimAngle) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
        if (diff < 1.1) { damageEnemy(e, dmg); e.x += Math.cos(aimAngle) * 26; e.y += Math.sin(aimAngle) * 26; }
      }
    }
    particles.push({ arc: true, x: h.x, y: h.y, a: aimAngle, r: h.attack.range, life: 0.12, color: h.color });
  } else {
    projectiles.push({ x: h.x + Math.cos(aimAngle) * 26, y: h.y + Math.sin(aimAngle) * 26,
      vx: Math.cos(aimAngle) * h.attack.projSpeed, vy: Math.sin(aimAngle) * h.attack.projSpeed,
      dmg, r: 6, color: h.color, bounces: h.attack.kind === 'ricochet' ? mods.ricochet : 0, life: 1.4 });
    sfx(h.id === 'wisp' ? 980 : 620, 0.05, 'square', 0.025);
  }
}

function collideCover(o) {
  for (const c of COVER) {
    const nx = clamp(o.x, c.x, c.x + c.w), ny = clamp(o.y, c.y, c.y + c.h);
    const d = Math.hypot(o.x - nx, o.y - ny);
    if (d < o.r && d > 0) { o.x = nx + (o.x - nx) / d * o.r; o.y = ny + (o.y - ny) / d * o.r; }
    else if (d === 0) o.y = c.y - o.r;
  }
  o.x = clamp(o.x, o.r, W - o.r); o.y = clamp(o.y, o.r + 46, H - o.r);
}
function update(dt) {
  runTime += dt;
  const h = hero();
  tagTimer = Math.max(0, tagTimer - dt);
  chainTimer = Math.max(0, chainTimer - dt);
  chainBuffTimer = Math.max(0, chainBuffTimer - dt);
  if (chainTimer === 0 && chainBuffTimer === 0) chain = 0;
  flashTimer = Math.max(0, flashTimer - dt);
  shake = Math.max(0, shake - dt * 22);

  // Aim
  if (touchAim.active) aimAngle = Math.atan2(touchAim.y - h.y, touchAim.x - h.x);
  else aimAngle = Math.atan2(mouse.y - h.y, mouse.x - h.x);
  h.facing = aimAngle;

  // Move
  let mx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  let my = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (touchMove.active) { mx = touchMove.x; my = touchMove.y; }
  const ml = Math.hypot(mx, my);
  if (ml > 0.1) { h.x += mx / (ml || 1) * h.speed * mods.speedMul * dt * Math.min(1, ml);
                  h.y += my / (ml || 1) * h.speed * mods.speedMul * dt * Math.min(1, ml); }
  collideCover(h);
  h.iframes = Math.max(0, h.iframes - dt);
  h.abilityTimer = Math.max(0, h.abilityTimer - dt);
  h.shieldTimer = Math.max(0, h.shieldTimer - dt);
  attack(dt);

  // Bench
  heroes.forEach((b, i) => {
    if (i === active) return;
    b.abilityTimer = Math.max(0, b.abilityTimer - dt);
    b.benchPause = Math.max(0, b.benchPause - dt);
    if (b.ko && b.reviveTimer > 0) { b.reviveTimer -= dt; if (b.reviveTimer <= 0) { b.ko = false; b.hp = b.maxHp * 0.5; floater(h.x, h.y - 60, b.name + ' is back!', b.color, 22); } }
    else if (!b.ko && b.benchPause === 0) b.hp = Math.min(b.maxHp * 0.7, b.hp + mods.benchRegen * dt);
  });

  // Spawning
  if (spawnQueue.length) {
    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      const n = Math.min(spawnQueue.length, 3);
      for (let i = 0; i < n; i++) spawnEnemy(spawnQueue.shift());
      spawnTimer = 1.6;
    }
  }

  // Enemies
  for (const e of enemies) {
    e.hitFlash = Math.max(0, e.hitFlash - dt);
    if (e.spawnIn > 0) { e.spawnIn -= dt; continue; }
    e.blindTimer = Math.max(0, e.blindTimer - dt);
    e.rootTimer = Math.max(0, e.rootTimer - dt);
    const d = dist(e, h), a = Math.atan2(h.y - e.y, h.x - e.x);
    e.facing = a;
    const blind = e.blindTimer > 0, rooted = e.rootTimer > 0;
    if (!blind && !rooted) {
      if (e.type === 'pelter' || (e.type === 'twin' && e.twinKind === 'ranged')) {
        if (d > 400) { e.x += Math.cos(a) * e.speed * dt; e.y += Math.sin(a) * e.speed * dt; }
        else if (d < 280) { e.x -= Math.cos(a) * e.speed * dt; e.y -= Math.sin(a) * e.speed * dt; }
        e.shootTimer -= dt;
        if (e.shootTimer <= 0 && d < 620) {
          e.shootTimer = e.type === 'twin' ? 1.0 : 1.4;
          eProjectiles.push({ x: e.x, y: e.y, vx: Math.cos(a) * 330, vy: Math.sin(a) * 330, dmg: e.dmg, r: 6, life: 3 });
        }
      } else if (e.type === 'rusher') {
        e.dashTimer -= dt;
        if (e.dashState === 0) { e.x += Math.cos(a) * e.speed * dt; e.y += Math.sin(a) * e.speed * dt;
          if (e.dashTimer <= 0 && d < 380) { e.dashState = 1; e.dashTimer = 0.6; } }
        else if (e.dashState === 1) { if (e.dashTimer <= 0) { e.dashState = 2; e.dashTimer = 0.38; e.vx = Math.cos(a) * 520; e.vy = Math.sin(a) * 520; } }
        else { e.x += e.vx * dt; e.y += e.vy * dt; if (e.dashTimer <= 0) { e.dashState = 0; e.dashTimer = rand(1.2, 2); } }
      } else if (e.type === 'medic') {
        let target = null, lowest = 1;
        for (const o of enemies) if (o !== e && !o.dead && o.spawnIn <= 0 && o.hp / o.maxHp < lowest) { lowest = o.hp / o.maxHp; target = o; }
        const tx = target ? target.x : h.x, ty = target ? target.y : h.y;
        const ta = Math.atan2(ty - e.y, tx - e.x);
        if (Math.hypot(tx - e.x, ty - e.y) > 110) { e.x += Math.cos(ta) * e.speed * dt; e.y += Math.sin(ta) * e.speed * dt; }
        for (const o of enemies) if (o !== e && !o.dead && dist(e, o) < 150) o.hp = Math.min(o.maxHp, o.hp + 6 * dt);
      } else {
        e.x += Math.cos(a) * e.speed * dt; e.y += Math.sin(a) * e.speed * dt;
        if (e.type === 'warden') {
          e.slamTimer -= dt;
          if (e.slamTimer <= 0) { e.slamTimer = 5; shake = Math.max(shake, 8);
            particles.push({ ring: true, x: e.x, y: e.y, r: 10, maxR: 190, life: 0.4, color: '#ff6b6b' });
            if (d < 190) damageHero(20, e.x, e.y); sfx(70, 0.3, 'square', 0.09); }
          if (!e.summoned && e.hp < e.maxHp / 2) { e.summoned = true;
            for (let i = 0; i < 4; i++) spawnEnemy({ type: 'grunt' }); floater(e.x, e.y - 60, 'Warden summons!', '#c9a7ff', 22); }
        }
      }
    }
    collideCover(e);
    if (d < e.r + h.r && e.dmg > 0 && e.type !== 'pelter') damageHero(e.dmg, e.x, e.y);
  }
  enemies = enemies.filter(e => !e.dead);

  // Turrets
  for (const t of turrets) {
    t.life -= dt; t.timer -= dt;
    if (t.timer <= 0 && enemies.length) {
      let best = null, bd = 1e9;
      for (const e of enemies) { const d = Math.hypot(e.x - t.x, e.y - t.y); if (d < bd && e.spawnIn <= 0) { bd = d; best = e; } }
      if (best && bd < 420) { t.timer = 0.4;
        const a = Math.atan2(best.y - t.y, best.x - t.x);
        projectiles.push({ x: t.x, y: t.y, vx: Math.cos(a) * 520, vy: Math.sin(a) * 520, dmg: t.dmg, r: 5, color: '#2ec4b6', bounces: 0, life: 1.2 }); }
    }
  }
  turrets = turrets.filter(t => t.life > 0);

  // Projectiles
  for (const p of projectiles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    for (const e of enemies) {
      if (e.dead || e.spawnIn > 0 || p.hitSet && p.hitSet.has(e)) continue;
      if (Math.hypot(e.x - p.x, e.y - p.y) < e.r + p.r) {
        if (e.type === 'shield') {
          const a = Math.atan2(p.vy, p.vx);
          let diff = Math.abs(((a - e.facing) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
          if (diff > Math.PI * 0.72) { burst(p.x, p.y, '#ffd166', 5, 140); p.life = 0; break; }
        }
        damageEnemy(e, p.dmg);
        (p.hitSet = p.hitSet || new Set()).add(e);
        if (p.bounces > 0) {
          p.bounces--;
          let best = null, bd = 1e9;
          for (const o of enemies) if (!o.dead && !p.hitSet.has(o)) { const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < bd) { bd = d; best = o; } }
          if (best) { const a = Math.atan2(best.y - p.y, best.x - p.x); const sp = Math.hypot(p.vx, p.vy); p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; }
          else p.life = 0;
        } else p.life = 0;
        break;
      }
    }
    if (p.x < 0 || p.x > W || p.y < 46 || p.y > H) p.life = 0;
    for (const c of COVER) if (p.x > c.x && p.x < c.x + c.w && p.y > c.y && p.y < c.y + c.h) p.life = 0;
  }
  projectiles = projectiles.filter(p => p.life > 0);
  for (const p of eProjectiles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (Math.hypot(h.x - p.x, h.y - p.y) < h.r + p.r) { damageHero(p.dmg, p.x - p.vx, p.y - p.vy); p.life = 0; }
    for (const c of COVER) if (p.x > c.x && p.x < c.x + c.w && p.y > c.y && p.y < c.y + c.h) p.life = 0;
  }
  eProjectiles = eProjectiles.filter(p => p.life > 0);

  for (const p of particles) { p.life -= dt; if (p.ring) p.r += (p.maxR - p.r) * dt * 10; else if (!p.arc) { p.x += p.vx * dt; p.y += p.vy * dt; } }
  particles = particles.filter(p => p.life > 0);
  for (const f of floaters) { f.y -= 34 * dt; f.life -= dt; }
  floaters = floaters.filter(f => f.life > 0);

  // Wave clear
  if (state === 'playing' && !spawnQueue.length && !enemies.length) {
    score += 100;
    if (wave >= 15) endRun(true);
    else offerUpgrades();
  }
}

let offeredCards = [];
function offerUpgrades() {
  state = 'upgrade';
  const pool = UPGRADES.filter(u => (upgradesTaken[u.id] || 0) < u.max);
  offeredCards = [];
  while (offeredCards.length < 3 && pool.length) {
    offeredCards.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  document.getElementById('upgradeTitle').textContent = 'Wave ' + wave + ' cleared — pick an upgrade';
  const box = document.getElementById('cards'); box.innerHTML = '';
  offeredCards.forEach((u, i) => {
    const el = document.createElement('div'); el.className = 'card';
    el.innerHTML = '<span>' + u.who + ' · ' + (i + 1) + '</span><b>' + u.name + '</b><p>' + u.text + '</p>';
    el.onclick = () => pickUpgrade(i);
    box.appendChild(el);
  });
  show('upgrade'); sfx(660, 0.18, 'triangle', 0.06);
}
function pickUpgrade(i) {
  const u = offeredCards[i]; if (!u) return;
  upgradesTaken[u.id] = (upgradesTaken[u.id] || 0) + 1;
  if (u.id === 'hotswap') mods.tagCd = Math.max(0.8, mods.tagCd - 0.4);
  else if (u.id === 'longbench') mods.benchRegen += 2;
  else if (u.id === 'encore') mods.entryDmg *= 1.3;
  else if (u.id === 'chainkeeper') mods.chainWindow += 0.7;
  else if (u.id === 'thickskin') for (const h of heroes) { h.maxHp += 20; h.hp += 20; }
  else if (u.id === 'damage') mods.dmgMul *= 1.15;
  else if (u.id === 'speed') mods.speedMul *= 1.1;
  else if (u.id === 'ricochet') mods.ricochet += 1;
  else if (u.id === 'quicklamp') mods.blinkCd = Math.max(2.5, mods.blinkCd - 1.5);
  else if (u.id === 'doorframe') mods.shieldTime += 1.5;
  else if (u.id === 'magnetgrip') mods.magnetR += 70;
  state = 'playing'; show(null); nextWave(); buildPortraits();
}
function endRun(won) {
  state = 'results'; stopMusic();
  if (won) score += Math.max(0, 600 - Math.floor(runTime));
  const best = JSON.parse(localStorage.getItem('tagout-best') || '{"score":0,"wave":0}');
  if (score > best.score) best.score = score;
  if (wave > best.wave) best.wave = wave;
  localStorage.setItem('tagout-best', JSON.stringify(best));
  const top = heroes.reduce((a, b) => b.damageDealt > a.damageDealt ? b : a);
  document.getElementById('resultsTitle').textContent = won ? '🏆 Squad wins!' : 'Squad wiped on wave ' + wave;
  document.getElementById('resultsBody').innerHTML =
    'Score <b>' + score + '</b> · Wave ' + wave + '/15 · Kills ' + kills +
    ' · Best chain x' + bestChain + '<br>Hero of the run: <b>' + top.name + '</b> (' +
    Math.round(top.damageDealt) + ' damage) · Time ' + Math.floor(runTime / 60) + ':' +
    String(Math.floor(runTime % 60)).padStart(2, '0') + '<br>Best score ' + best.score + ' · Best wave ' + best.wave;
  show('results'); sfx(won ? 880 : 140, 0.5, 'triangle', 0.08);
}
function show(id) {
  for (const o of ['title', 'upgrade', 'results', 'paused'])
    document.getElementById(o).classList.toggle('hidden', o !== id);
}
function buildPortraits() {
  const box = document.getElementById('portraits'); box.innerHTML = '';
  heroes.forEach((h, i) => {
    const el = document.createElement('div'); el.className = 'portrait';
    el.textContent = h.name[0]; el.style.background = h.color;
    el.style.opacity = h.ko ? 0.3 : i === active ? 1 : 0.65;
    el.style.borderColor = i === active ? '#ffb347' : '#ffffff33';
    el.addEventListener('touchstart', e => { e.preventDefault(); tagTo(i); }, { passive: false });
    box.appendChild(el);
  });
}

/* ---------- drawing ---------- */
function draw() {
  ctx.save();
  if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
  // Rooftop yard at dusk
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b2145'); g.addColorStop(1, '#1d1633');
  ctx.fillStyle = g; ctx.fillRect(-10, -10, W + 20, H + 20);
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  for (let x = 0; x < W; x += 80) { ctx.beginPath(); ctx.moveTo(x, 46); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 46; y < H; y += 80) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 3; ctx.strokeRect(4, 50, W - 8, H - 54);
  for (const c of COVER) {
    ctx.fillStyle = '#463a6b'; ctx.fillRect(c.x, c.y, c.w, c.h);
    ctx.fillStyle = '#5a4c87'; ctx.fillRect(c.x, c.y, c.w, 6);
  }
  if (!heroes) { ctx.restore(); return; }

  for (const t of turrets) {
    ctx.fillStyle = '#2ec4b6'; ctx.beginPath(); ctx.arc(t.x, t.y, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#123'; ctx.beginPath(); ctx.arc(t.x, t.y, 6, 0, 7); ctx.fill();
  }
  for (const e of enemies) drawEnemy(e);
  drawHero(hero());
  for (const p of projectiles) { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); }
  for (const p of eProjectiles) { ctx.fillStyle = '#ff6b6b'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); }
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life * 2.4, 0, 1);
    if (p.ring) { ctx.strokeStyle = p.color; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.stroke(); }
    else if (p.arc) { ctx.strokeStyle = p.color; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, p.a - 1.1, p.a + 1.1); ctx.stroke(); }
    else { ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  if (flashTimer > 0) { ctx.fillStyle = 'rgba(255,240,180,' + flashTimer * 2.2 + ')'; ctx.fillRect(0, 0, W, H); }
  for (const f of floaters) {
    ctx.globalAlpha = clamp(f.life, 0, 1); ctx.fillStyle = f.color;
    ctx.font = '800 ' + f.size + 'px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
  drawHud();
}
function drawHero(h) {
  if (h.iframes > 0 && Math.floor(runTime * 18) % 2 === 0 && state === 'playing') ctx.globalAlpha = 0.45;
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(h.x, h.y + 20, 20, 7, 0, 0, 7); ctx.fill();
  ctx.fillStyle = h.color; ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#14101d'; ctx.lineWidth = 3; ctx.stroke();
  // aim nub / weapon
  ctx.strokeStyle = '#14101d'; ctx.lineWidth = 6; ctx.beginPath();
  ctx.moveTo(h.x, h.y); ctx.lineTo(h.x + Math.cos(aimAngle) * 34, h.y + Math.sin(aimAngle) * 34); ctx.stroke();
  ctx.fillStyle = '#14101d'; ctx.font = '900 18px system-ui'; ctx.textAlign = 'center';
  ctx.fillText(h.name[0], h.x, h.y + 6);
  if (h.shieldTimer > 0) {
    ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 7; ctx.beginPath();
    ctx.arc(h.x, h.y, 40, h.facing - 1.2, h.facing + 1.2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
function drawEnemy(e) {
  if (e.spawnIn > 0) {
    ctx.strokeStyle = 'rgba(255,107,107,.8)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(255,107,107,.25)'; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill();
    return;
  }
  if (e.type === 'rusher' && e.dashState === 1) { // telegraph
    ctx.strokeStyle = 'rgba(255,60,60,.75)'; ctx.lineWidth = 10; ctx.beginPath();
    ctx.moveTo(e.x, e.y); ctx.lineTo(e.x + Math.cos(e.facing) * 230, e.y + Math.sin(e.facing) * 230); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(e.x, e.y + e.r * 0.85, e.r * 0.9, 6, 0, 0, 7); ctx.fill();
  ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : e.color;
  ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, 7); ctx.fill();
  ctx.strokeStyle = '#14101d'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#ff3b3b';
  ctx.beginPath(); ctx.arc(e.x + Math.cos(e.facing) * e.r * 0.45, e.y + Math.sin(e.facing) * e.r * 0.45, 4, 0, 7); ctx.fill();
  if (e.type === 'medic') { ctx.fillStyle = '#e63946'; ctx.fillRect(e.x - 3, e.y - 11, 6, 22); ctx.fillRect(e.x - 11, e.y - 3, 22, 6); }
  if (e.type === 'shield') {
    ctx.strokeStyle = '#cfd8dc'; ctx.lineWidth = 8; ctx.beginPath();
    ctx.arc(e.x, e.y, e.r + 8, e.facing - 1.15, e.facing + 1.15); ctx.stroke();
  }
  if (e.blindTimer > 0) { ctx.fillStyle = '#ffe89a'; ctx.font = '16px system-ui'; ctx.textAlign = 'center'; ctx.fillText('✦', e.x, e.y - e.r - 6); }
  // hp bar
  ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(e.x - e.r, e.y - e.r - 13, e.r * 2, 6);
  ctx.fillStyle = '#7ee787'; ctx.fillRect(e.x - e.r, e.y - e.r - 13, e.r * 2 * clamp(e.hp / e.maxHp, 0, 1), 6);
}
function drawHud() {
  ctx.fillStyle = 'rgba(16,12,28,.88)'; ctx.fillRect(0, 0, W, 46);
  heroes.forEach((h, i) => {
    const x = 16 + i * 238;
    ctx.fillStyle = h.color; ctx.beginPath(); ctx.arc(x + 16, 23, 15, 0, 7); ctx.fill();
    ctx.fillStyle = '#14101d'; ctx.font = '900 15px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(h.name[0], x + 16, 28);
    ctx.textAlign = 'left'; ctx.fillStyle = '#f2ecff'; ctx.font = '700 14px system-ui';
    ctx.fillText((i + 1) + ' ' + h.name + (h.ko ? ' KO' : i === active ? ' ●' : ''), x + 38, 19);
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(x + 38, 25, 150, 9);
    ctx.fillStyle = h.ko ? '#555' : h.hp / h.maxHp > 0.3 ? '#7ee787' : '#ff6b6b';
    ctx.fillRect(x + 38, 25, 150 * clamp(h.hp / h.maxHp, 0, 1), 9);
    if (i !== active && !h.ko) { ctx.fillStyle = '#9be7ff'; ctx.fillRect(x + 38, 25, 150 * 0.7, 2); }
    ctx.fillStyle = '#cbbff5'; ctx.font = '12px system-ui';
    ctx.fillText(h.ability.name + (h.abilityTimer > 0 ? ' ' + h.abilityTimer.toFixed(0) + 's' : ' ready'), x + 38, 44);
    if (i === active) { ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2; ctx.strokeRect(x, 3, 228, 40); }
  });
  ctx.textAlign = 'right'; ctx.fillStyle = '#f2ecff'; ctx.font = '800 17px system-ui';
  ctx.fillText('Wave ' + wave + '/15   Score ' + score, W - 16, 20);
  ctx.font = '700 14px system-ui'; ctx.fillStyle = tagTimer > 0 ? '#8d84b8' : '#7ee787';
  ctx.fillText(tagTimer > 0 ? 'Tag ' + tagTimer.toFixed(1) + 's' : 'TAG READY', W - 16, 40);
  if (chain > 0) { ctx.fillStyle = '#ffb347'; ctx.font = '900 20px system-ui'; ctx.fillText('CHAIN x' + chain, W - 300, 30); }
}

/* ---------- audio (synthesized, starts after first input) ---------- */
function ensureAudio() {
  if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ } }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
function sfx(freq, dur, type, vol) {
  if (muted || !audioCtx) return;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol || 0.05, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
  o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + dur);
}
const BASS = [110, 110, 131, 110, 98, 98, 147, 131];
function startMusic() {
  ensureAudio(); stopMusic();
  musicTimer = setInterval(() => {
    if (muted || state !== 'playing') return;
    sfx(BASS[musicStep % BASS.length], 0.22, 'triangle', 0.035);
    if (musicStep % 2 === 0) sfx(BASS[musicStep % BASS.length] * 4, 0.1, 'square', 0.012);
    musicStep++;
  }, 250);
}
function stopMusic() { if (musicTimer) clearInterval(musicTimer); musicTimer = null; }

/* ---------- input ---------- */
function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  const t = e.touches ? e.touches[0] : e;
  return { x: (t.clientX - r.left) / r.width * W, y: (t.clientY - r.top) / r.height * H };
}
canvas.addEventListener('mousemove', e => { const p = canvasPos(e); mouse.x = p.x; mouse.y = p.y; });
canvas.addEventListener('mousedown', e => {
  ensureAudio();
  if (e.button === 0) mouse.down = true;
  if (e.button === 2) useAbility();
});
window.addEventListener('mouseup', () => mouse.down = false);
canvas.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); keys[k] = true; ensureAudio();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
  if (state === 'playing') {
    if (k === '1') tagTo(0); else if (k === '2') tagTo(1); else if (k === '3') tagTo(2);
    else if (k === 'q') tagTo((active + 2) % 3); else if (k === 'e') tagTo((active + 1) % 3);
    else if (k === ' ') useAbility();
    else if (k === 'escape' || k === 'p') { state = 'paused'; show('paused'); }
  } else if (state === 'upgrade' && ['1', '2', '3'].includes(k)) pickUpgrade(Number(k) - 1);
  else if (state === 'paused' && (k === 'escape' || k === 'p')) { state = 'playing'; show(null); }
  else if ((state === 'title' || state === 'results') && (k === 'enter' || k === ' ')) newRun();
  if (k === 'm') muted = !muted;
});
window.addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);

// Touch: left stick moves, drag on right half aims + auto-fires.
const stick = document.getElementById('stick');
let stickId = null, aimId = null;
stick.addEventListener('touchstart', e => { e.preventDefault(); ensureAudio(); stickId = e.changedTouches[0].identifier; }, { passive: false });
document.getElementById('abilityBtn').addEventListener('touchstart', e => { e.preventDefault(); ensureAudio(); useAbility(); }, { passive: false });
canvas.addEventListener('touchstart', e => {
  e.preventDefault(); ensureAudio();
  for (const t of e.changedTouches) {
    const p = canvasPos({ touches: [t] });
    if (p.x > W * 0.4 && aimId === null) { aimId = t.identifier; touchAim.active = true; touchAim.x = p.x; touchAim.y = p.y; }
  }
}, { passive: false });
window.addEventListener('touchmove', e => {
  for (const t of e.changedTouches) {
    if (t.identifier === stickId) {
      const r = stick.getBoundingClientRect();
      touchMove.x = clamp((t.clientX - (r.left + r.width / 2)) / 45, -1, 1);
      touchMove.y = clamp((t.clientY - (r.top + r.height / 2)) / 45, -1, 1);
      touchMove.active = true;
    }
    if (t.identifier === aimId) { const p = canvasPos({ touches: [t] }); touchAim.x = p.x; touchAim.y = p.y; }
  }
}, { passive: true });
window.addEventListener('touchend', e => {
  for (const t of e.changedTouches) {
    if (t.identifier === stickId) { stickId = null; touchMove.active = false; touchMove.x = touchMove.y = 0; }
    if (t.identifier === aimId) { aimId = null; touchAim.active = false; }
  }
});

document.getElementById('startBtn').onclick = () => { ensureAudio(); newRun(); };
document.getElementById('againBtn').onclick = () => { ensureAudio(); newRun(); };
document.getElementById('resumeBtn').onclick = () => { state = 'playing'; show(null); };
const best = JSON.parse(localStorage.getItem('tagout-best') || '{"score":0,"wave":0}');
if (best.score) document.getElementById('bestLine').textContent = 'Best score ' + best.score + ' · Best wave ' + best.wave + '/15';

/* ---------- main loop ---------- */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  if (state === 'playing') update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
