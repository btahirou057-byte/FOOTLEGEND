import * as THREE from 'three';
import { PITCH } from '../config.js';
import { clamp, wrapAngle, headingOf } from '../utils.js';

// =====================================================================
//  JOUEUR : déplacement, statistiques, actions (frappe, tacle, plongeon…)
// =====================================================================

// dur : durée (s) ; lock : part de l'action où le joueur ne se dirige plus
export const ACTIONS = {
  kick:      { dur: 0.5,  lock: 0.45, moveMul: 0.35 },
  pass:      { dur: 0.38, lock: 0.4,  moveMul: 0.5 },
  lob:       { dur: 0.5,  lock: 0.45, moveMul: 0.35 },
  header:    { dur: 0.6,  lock: 0.8,  moveMul: 0.3 },
  tackle:    { dur: 0.5,  lock: 0.9,  moveMul: 0.4 },
  slide:     { dur: 1.0,  lock: 1,    moveMul: 0 },
  fall:      { dur: 1.7,  lock: 1,    moveMul: 0 },
  dive:      { dur: 1.15, lock: 1,    moveMul: 0 },
  skill:     { dur: 0.5,  lock: 0,    moveMul: 1 },
  throw:     { dur: 0.7,  lock: 1,    moveMul: 0 },
  catch:     { dur: 0.6,  lock: 1,    moveMul: 0 },
  celebrate: { dur: 3.2,  lock: 0,    moveMul: 1 },
  stunned:   { dur: 0.5,  lock: 1,    moveMul: 0.25 }
};

let nextId = 1;

export class Player {
  constructor(team, index, info) {
    this.id = nextId++;
    this.team = team;
    this.index = index;
    this.name = info.name;
    this.number = info.number;
    this.role = info.role;
    this.isGK = info.role === 'GK';
    this.stats = info.stats;
    this.look = info.look;          // peau, cheveux, coupe…
    this.slot = info.slot;          // place dans la formation

    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.desired = new THREE.Vector3();
    this.heading = 0;               // 0 = regarde vers +Z
    this.faceTarget = null;

    this.action = null;             // { name, t, dur, data }
    this.touchCooldown = 0;
    this.stun = 0;
    this.sprinting = false;
    this.closeControl = false;
    this.hasBallSince = 0;
    this.controlled = false;
    this.sentOff = false;
    this.yellow = 0;
    this.ai = { timer: Math.random() * 0.3, target: new THREE.Vector3(), role: 'shape' };

    // statistiques du match
    this.matchStats = { goals: 0, shots: 0, passes: 0, passesOk: 0, tackles: 0, saves: 0, fouls: 0 };

    // vitesses selon les stats
    const pace = this.stats.pace;
    this.sprintSpeed = 6.7 + pace * 0.027;
    this.runSpeed = this.sprintSpeed * 0.74;
    this.accel = 10 + this.stats.physical * 0.05;
  }

  get forwardX() { return Math.sin(this.heading); }
  get forwardZ() { return Math.cos(this.heading); }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get active() { return !this.sentOff; }

  // le joueur peut-il agir (pas en plein tacle, chute, plongeon…)
  get free() {
    if (this.sentOff) return false;
    if (!this.action) return true;
    const def = ACTIONS[this.action.name];
    return this.action.t > def.dur * def.lock;
  }

  get locked() { return !this.free; }

  // ---------- consignes de déplacement ----------

  // va vers (x, z) ; urgency 0..1 (1 = sprint)
  moveTo(x, z, urgency = 0.6) {
    const dx = x - this.pos.x;
    const dz = z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.25) {
      this.desired.set(0, 0, 0);
      return d;
    }
    this.sprinting = urgency > 0.85;
    const top = urgency > 0.85 ? this.sprintSpeed : this.runSpeed * clamp(urgency / 0.85, 0.35, 1);
    // ralentit en arrivant
    const speed = Math.min(top, d * 2.2);
    this.desired.set((dx / d) * speed, 0, (dz / d) * speed);
    return d;
  }

  // direction donnée (manette) ; amount 0..1
  moveDir(x, z, amount, sprint) {
    const len = Math.hypot(x, z);
    if (len < 0.05 || amount < 0.05) {
      this.desired.set(0, 0, 0);
      this.sprinting = false;
      return;
    }
    this.sprinting = sprint;
    const top = (sprint ? this.sprintSpeed : this.runSpeed) * clamp(amount, 0, 1);
    this.desired.set((x / len) * top, 0, (z / len) * top);
  }

  stop() {
    this.desired.set(0, 0, 0);
    this.sprinting = false;
  }

  lookAt(x, z) {
    this.faceTarget = { x, z };
  }

  startAction(name, data = {}) {
    const def = ACTIONS[name];
    this.action = { name, t: 0, dur: data.dur || def.dur, data };
    if (name === 'slide') {
      const sp = Math.max(this.speed, 6.5) + 1.5;
      this.action.data.speed = sp;
    }
  }

  // ---------- mise à jour physique ----------
  update(dt, hasBall) {
    if (this.sentOff) return;

    this.touchCooldown = Math.max(0, this.touchCooldown - dt);
    this.stun = Math.max(0, this.stun - dt);

    const act = this.action;
    if (act) {
      act.t += dt;
      if (act.t >= act.dur) this.action = null;
    }

    if (act && this.action) {
      const def = ACTIONS[act.name];
      const locked = act.t < act.dur * def.lock;

      if (act.name === 'slide') {
        // glissade : le joueur file dans sa direction et ralentit
        const k = clamp(1 - act.t / (act.dur * 0.8), 0, 1);
        const sp = act.data.speed * k;
        this.vel.set(this.forwardX * sp, 0, this.forwardZ * sp);
        this.integrate(dt);
        return;
      }
      if (act.name === 'dive') {
        // plongeon du gardien
        const k = clamp(1 - act.t / 0.7, 0, 1);
        const d = act.data.dir;
        const sp = (act.data.speed || 6) * k;
        this.vel.set(d.x * sp, 0, d.z * sp);
        this.integrate(dt);
        return;
      }
      if (locked) {
        // pendant l'action : ralentit fortement
        const mul = def.moveMul;
        this.vel.x += (this.vel.x * mul - this.vel.x) * Math.min(1, dt * 8);
        this.vel.z += (this.vel.z * mul - this.vel.z) * Math.min(1, dt * 8);
        this.integrate(dt);
        return;
      }
    }

    // accélération vers la vitesse voulue
    let maxSpeed = this.desired.length();
    if (hasBall) maxSpeed *= this.closeControl ? 0.72 : 0.93;
    if (this.stun > 0) maxSpeed *= 0.4;

    const tx = maxSpeed > 0 ? (this.desired.x / (this.desired.length() || 1)) * maxSpeed : 0;
    const tz = maxSpeed > 0 ? (this.desired.z / (this.desired.length() || 1)) * maxSpeed : 0;
    const accel = this.accel * (hasBall ? 0.85 : 1);
    const dvx = tx - this.vel.x;
    const dvz = tz - this.vel.z;
    const dv = Math.hypot(dvx, dvz);
    // freiner est plus rapide qu'accélérer
    const braking = tx * this.vel.x + tz * this.vel.z < 0 || maxSpeed < this.speed;
    const maxDv = accel * (braking ? 1.6 : 1) * dt;
    if (dv > maxDv) {
      this.vel.x += (dvx / dv) * maxDv;
      this.vel.z += (dvz / dv) * maxDv;
    } else {
      this.vel.x = tx;
      this.vel.z = tz;
    }

    // orientation : vers le déplacement, sinon vers la cible regardée
    const sp = this.speed;
    let want = null;
    if (sp > 0.6) want = headingOf(this.vel.x, this.vel.z);
    else if (this.faceTarget) want = headingOf(this.faceTarget.x - this.pos.x, this.faceTarget.z - this.pos.z);
    if (want !== null) {
      const turnRate = hasBall ? (this.closeControl ? 9 : 6.5) : 10;
      const diff = wrapAngle(want - this.heading);
      this.heading = wrapAngle(this.heading + clamp(diff, -turnRate * dt, turnRate * dt));
    }

    this.integrate(dt);
  }

  integrate(dt) {
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    // reste dans le stade (un peu au-delà des lignes)
    this.pos.x = clamp(this.pos.x, -PITCH.halfL - 3, PITCH.halfL + 3);
    this.pos.z = clamp(this.pos.z, -PITCH.halfW - 2.5, PITCH.halfW + 2.5);
  }
}
