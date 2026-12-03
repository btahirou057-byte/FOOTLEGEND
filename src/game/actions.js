import * as THREE from 'three';
import { PITCH, GRAVITY, BALL_RADIUS } from '../config.js';
import { clamp, rand, dist2, chance, headingOf } from '../utils.js';
import { Ball } from './ball.js';

// =====================================================================
//  GESTES TECHNIQUES : passes, tirs, centres, têtes, tacles
//  Utilisés par l'IA et par le joueur humain.
// =====================================================================

const v = new THREE.Vector3();
const spin = new THREE.Vector3();
const MAGNUS = 0.0045;

// bruit gaussien approximatif
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

// pression : adversaire proche du joueur
export function pressureOn(match, player) {
  let min = 99;
  for (const o of player.team.opponent.active) {
    const d = dist2(o.pos, player.pos);
    if (d < min) min = d;
  }
  return clamp(1 - (min - 0.8) / 3, 0, 1);
}

// le joueur se tourne instantanément vers sa frappe (plus naturel à l'écran)
function faceKick(player, dx, dz) {
  player.heading = headingOf(dx, dz);
}

// corrige la cible pour compenser la courbe due à l'effet
function curveCompensate(from, target, vel, spinVec, flightTime) {
  const a = new THREE.Vector3().copy(spinVec).cross(vel).multiplyScalar(MAGNUS);
  const t2 = flightTime * flightTime * 0.5;
  return { x: target.x - a.x * t2, z: target.z - a.z * t2 };
}

// ---------- passe au sol ----------
export function groundPass(match, player, target, receiver = null, opts = {}) {
  const ball = match.ball;
  const from = ball.pos;
  let tx = target.x;
  let tz = target.z;

  // anticipe la course du receveur
  if (receiver) {
    const d0 = Math.hypot(tx - from.x, tz - from.z);
    const tFlight = d0 / 11 + 0.1;
    tx += receiver.vel.x * tFlight * 0.85;
    tz += receiver.vel.z * tFlight * 0.85;
  }

  const dx = tx - from.x;
  const dz = tz - from.z;
  const d = Math.hypot(dx, dz) || 1;
  const arrive = (opts.through ? 4.5 : 6) + d * 0.08;   // passe appuyée (≈ 1,5 s pour 15 m)
  const speed = Ball.groundSpeedFor(d, arrive) * (opts.power || 1);

  // imprécision selon la stat PASSE et la pression
  const skill = player.stats.passing / 100;
  const err = gauss() * ((1 - skill) * 0.12 + pressureOn(match, player) * 0.05 + 0.01);
  const ang = Math.atan2(dz, dx) + err;
  v.set(Math.cos(ang) * speed, 0, Math.sin(ang) * speed);

  faceKick(player, dx, dz);
  ball.kick(player, v, spin.set(0, 0, 0), 'pass');
  ball.lastKick.target = receiver;
  ball.lastKick.point = { x: tx, z: tz };
  player.startAction('pass');
  match.onPass(player, receiver, 'court');
}

// ---------- passe longue / lobée ----------
export function lobPass(match, player, target, receiver = null, kind = 'longue') {
  const ball = match.ball;
  const from = ball.pos;
  let tx = target.x;
  let tz = target.z;
  const d0 = Math.hypot(tx - from.x, tz - from.z);
  const flight = clamp(0.75 + d0 * 0.03, 0.95, 2.3) * (kind === 'centre' ? 0.82 : 1);

  if (receiver) {
    tx += receiver.vel.x * flight * 0.8;
    tz += receiver.vel.z * flight * 0.8;
  }

  // atterrit un peu avant la cible (la balle rebondit et roule)
  const dx = tx - from.x;
  const dz = tz - from.z;
  const land = { x: from.x + dx * 0.94, z: from.z + dz * 0.94, y: kind === 'centre' ? 1.4 : BALL_RADIUS };

  const skill = player.stats.passing / 100;
  const errScale = (1 - skill) * 0.1 + pressureOn(match, player) * 0.05 + 0.015;
  Ball.lobVelocity(from, land, flight, v);
  const ang = gauss() * errScale;
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const vx = v.x * c - v.z * s;
  const vz = v.x * s + v.z * c;
  v.x = vx * (1 + gauss() * errScale);
  v.z = vz * (1 + gauss() * errScale);

  // centre brossé : effet qui rentre vers le but
  spin.set(0, 0, 0);
  if (kind === 'centre') {
    const sideSign = Math.sign(from.z) || 1;
    spin.set(0, sideSign * player.team.dir * 14, 0);
    const corr = curveCompensate(from, land, v, spin, flight);
    Ball.lobVelocity(from, { x: corr.x, z: corr.z, y: land.y }, flight, v);
  }

  faceKick(player, dx, dz);
  ball.kick(player, v, spin, kind === 'centre' ? 'cross' : 'lob');
  ball.lastKick.target = receiver;
  ball.lastKick.point = { x: tx, z: tz };
  player.startAction('lob');
  match.onPass(player, receiver, kind);
}

// ---------- tir ----------
// power 0..1 ; placed = tir placé (précis, enroulé) ; aimZ = point visé dans le but
export function shoot(match, player, { power = 0.7, placed = false, aimZ = null, aimY = null } = {}) {
  const ball = match.ball;
  const team = player.team;
  const gx = team.attackGoalX;
  const gw = PITCH.goalHalfWidth;
  const from = ball.pos;

  // point visé : par défaut le second poteau
  if (aimZ === null) {
    const far = from.z > 0 ? -1 : 1;
    aimZ = far * (gw - 0.55);
  }
  aimZ = clamp(aimZ, -gw + 0.35, gw - 0.35);
  let ty = aimY !== null ? aimY : placed ? rand(0.3, 1.0) : rand(0.4, 1.7);

  const shooting = player.stats.shooting / 100;
  const pressure = pressureOn(match, player);

  let speed = placed
    ? 16 + shooting * 6 + power * 2
    : 19 + power * (8 + shooting * 6);
  const dx = gx - from.x;
  const dz = aimZ - from.z;
  const d = Math.hypot(dx, dz);
  const t = d / (speed * 0.94);

  // effet : tir placé enroulé vers l'intérieur
  spin.set(0, 0, 0);
  if (placed) {
    const curl = Math.sign(aimZ - from.z) || 1;
    spin.set(0, -curl * team.dir * 16, 0);
  }

  // vitesse verticale pour arriver à la bonne hauteur
  const computeVel = (txp, tzp) => {
    const ddx = txp - from.x;
    const ddz = tzp - from.z;
    const dd = Math.hypot(ddx, ddz) || 1;
    const vy = (ty - from.y) / t + 0.5 * GRAVITY * t;
    v.set((ddx / dd) * speed, vy, (ddz / dd) * speed);
  };
  computeVel(gx, aimZ);
  if (placed) {
    const corr = curveCompensate(from, { x: gx, z: aimZ }, v, spin, t);
    computeVel(corr.x, corr.z);
  }

  // imprécision : plus forte si tir puissant, mauvaise stat, pression ou loin
  const far = clamp((d - 12) / 25, 0, 1);
  const errSd = 0.012 + (1 - shooting) * 0.05 * (0.5 + power) + pressure * 0.03 + far * 0.035;
  const yawErr = gauss() * 3 * errSd;
  const c = Math.cos(yawErr);
  const s = Math.sin(yawErr);
  const vx = v.x * c - v.z * s;
  const vz = v.x * s + v.z * c;
  v.x = vx;
  v.z = vz;
  // trop de puissance ou de loin : la balle peut passer au-dessus
  v.y += gauss() * 3 * ((1 - shooting) * 1.2 * power + far * 0.8) + Math.max(0, power - 0.85) * rand(0, 6);

  faceKick(player, dx, dz);
  ball.kick(player, v, spin, 'shot');
  ball.lastKick.dist = d;
  player.startAction('kick');
  player.matchStats.shots++;
  match.onShot(player, d);
}

// ---------- tête ----------
export function header(match, player, target, isShot) {
  const ball = match.ball;
  const dx = target.x - ball.pos.x;
  const dz = target.z - ball.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  const power = isShot ? 13 + player.stats.physical * 0.05 + player.stats.shooting * 0.03 : 11;
  const err = gauss() * (1 - player.stats.shooting / 100) * 0.12;
  const ang = Math.atan2(dz, dx) + err;
  const vy = isShot ? rand(-2.5, 1.2) : 3.5;
  v.set(Math.cos(ang) * power, vy, Math.sin(ang) * power);
  faceKick(player, dx, dz);
  ball.kick(player, v, spin.set(0, 0, 0), isShot ? 'shot' : 'header');
  player.startAction('header');
  if (isShot) {
    player.matchStats.shots++;
    match.onShot(player, d, true);
  } else {
    match.onPass(player, null, 'tête');
  }
}

// ---------- dégagement ----------
export function clearance(match, player) {
  const team = player.team;
  const target = {
    x: team.worldX(team.along(player.pos.x) + rand(25, 40)),
    z: clamp(player.pos.z + rand(-15, 15), -PITCH.halfW + 4, PITCH.halfW - 4)
  };
  lobPass(match, player, target, null, 'longue');
}

// ---------- tacle debout ----------
export function standTackle(match, tackler) {
  const ball = match.ball;
  tackler.startAction('tackle');
  match.stats(tackler.team).tackles++;
  tackler.matchStats.tackles++;

  const owner = ball.owner;
  const d = dist2(tackler.pos, ball.pos);

  // ballon libre à portée : on le dégage du pied
  if (!owner) {
    if (d < 1.4 && ball.pos.y < 0.8) {
      v.set(tackler.forwardX * 6, 0.5, tackler.forwardZ * 6);
      ball.kick(tackler, v, null, 'tackle');
    }
    return;
  }
  if (owner.team === tackler.team || d > 1.8) return;

  // tacle par derrière ?
  const bx = tackler.pos.x - owner.pos.x;
  const bz = tackler.pos.z - owner.pos.z;
  const bl = Math.hypot(bx, bz) || 1;
  const behind = (owner.forwardX * bx + owner.forwardZ * bz) / bl < -0.35;

  let p = 0.44 + (tackler.stats.defending - owner.stats.dribbling) / 170;
  if (owner.closeControl) p -= 0.08;
  if (owner.action && owner.action.name === 'skill') p -= 0.28;
  if (behind) p -= 0.15;
  p *= match.statFactor(tackler);

  if (behind && chance(0.4)) {
    match.foul(tackler, owner, { behind: true, slide: false });
    return;
  }
  if (chance(clamp(p, 0.08, 0.85))) {
    if (chance(0.55)) {
      ball.take(tackler);
    } else {
      v.set(tackler.forwardX * 5 + rand(-2, 2), 0.3, tackler.forwardZ * 5 + rand(-2, 2));
      ball.kick(tackler, v, null, 'tackle');
    }
    owner.startAction('stunned');
    match.onTackle(tackler, owner, true);
  } else {
    tackler.startAction('stunned', { dur: 0.6 });
    match.onTackle(tackler, owner, false);
  }
}

// ---------- tacle glissé (résolu image par image dans le match) ----------
export function slideTackle(match, tackler) {
  tackler.startAction('slide', { wonBall: false, fouled: false });
  match.stats(tackler.team).tackles++;
  tackler.matchStats.tackles++;
}

// chaque image pendant une glissade : contact avec le ballon ou un joueur
export function resolveSlide(match, tackler) {
  const act = tackler.action;
  if (!act || act.name !== 'slide' || act.t > 0.75) return;
  const ball = match.ball;
  const fx = tackler.pos.x + tackler.forwardX * 0.85;
  const fz = tackler.pos.z + tackler.forwardZ * 0.85;

  // le ballon d'abord : tacle propre
  if (!act.data.wonBall && ball.pos.y < 0.6 && Math.hypot(ball.pos.x - fx, ball.pos.z - fz) < 0.75) {
    const owner = ball.owner;
    act.data.wonBall = true;
    v.set(tackler.forwardX * 7 + rand(-2.5, 2.5), 0.6, tackler.forwardZ * 7 + rand(-2.5, 2.5));
    ball.kick(tackler, v, null, 'tackle');
    if (owner && owner.team !== tackler.team) {
      owner.startAction('fall', { dur: 1.1 });
      match.onTackle(tackler, owner, true);
    }
    return;
  }

  // le joueur d'abord : faute
  if (!act.data.wonBall && !act.data.fouled) {
    for (const o of tackler.team.opponent.active) {
      if (o.action && (o.action.name === 'fall' || o.action.name === 'dive')) continue;
      if (Math.hypot(o.pos.x - fx, o.pos.z - fz) < 0.7) {
        act.data.fouled = true;
        const bx = tackler.pos.x - o.pos.x;
        const bz = tackler.pos.z - o.pos.z;
        const bl = Math.hypot(bx, bz) || 1;
        const behind = (o.forwardX * bx + o.forwardZ * bz) / bl < -0.3;
        match.foul(tackler, o, { behind, slide: true });
        return;
      }
    }
  }
}
