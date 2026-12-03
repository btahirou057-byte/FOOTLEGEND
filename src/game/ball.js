import * as THREE from 'three';
import { PITCH, BALL_RADIUS, GRAVITY } from '../config.js';
import { clamp } from '../utils.js';

// =====================================================================
//  BALLON : physique réaliste (gravité, air, effet, rebonds, poteaux)
// =====================================================================

const R = BALL_RADIUS;
const AIR_DRAG = 0.013;        // frottement de l'air (quadratique)
const MAGNUS = 0.0045;         // force de l'effet (balle brossée)
const SPIN_DECAY = 0.55;       // l'effet s'atténue
const ROLL_CONST = 0.55;       // frottement de roulement constant (m/s²)
const ROLL_LINEAR = 0.35;      // frottement proportionnel à la vitesse (1/s)
const BOUNCE = 0.55;           // restitution au rebond
const POST_R = 0.06;           // rayon des poteaux / de la barre

const tmp = new THREE.Vector3();

export class Ball {
  constructor() {
    this.pos = new THREE.Vector3(0, R, 0);
    this.vel = new THREE.Vector3();
    this.spin = new THREE.Vector3();        // vitesse angulaire (rad/s)
    this.owner = null;                      // joueur qui a le ballon
    this.lastTouch = null;                  // dernier joueur à l'avoir touché
    this.lastKick = null;                   // { player, type, time }
    this.inNet = false;
    this.crossedLine = 0;                   // signe du but franchi (0 = aucun)
    this.time = 0;
    this.events = [];                       // 'post', 'bar', 'bounce'

    // conduite de balle
    this.touchTime = 0;
    this.touchLen = 0;

    // trajectoire prédite (pour l'IA)
    this._pred = [];
    this._predDirty = true;
    this._predAge = 0;
  }

  get radius() { return R; }

  get speed() { return this.vel.length(); }

  get onGround() { return this.pos.y <= R + 0.02 && Math.abs(this.vel.y) < 0.6; }

  reset(x = 0, z = 0) {
    this.pos.set(x, R, z);
    this.vel.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.owner = null;
    this.inNet = false;
    this.crossedLine = 0;
    this._predDirty = true;
  }

  // frappe : vitesse initiale + effet
  kick(player, velocity, spin, type = 'pass') {
    if (this.owner) this.owner.hasBallSince = 0;
    this.owner = null;
    this.vel.copy(velocity);
    this.spin.copy(spin || tmp.set(0, 0, 0));
    if (this.pos.y < R) this.pos.y = R;
    if (player) {
      this.lastTouch = player;
      this.lastKick = { player, type, time: this.time };
      player.touchCooldown = 0.3;
    }
    this._predDirty = true;
  }

  // un joueur prend le ballon
  take(player) {
    this.owner = player;
    this.lastTouch = player;
    this.vel.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.touchTime = this.time;
    this.touchLen = 0.35;
    player.hasBallSince = this.time;
    this._predDirty = true;
  }

  // ---------- conduite de balle : le ballon reste devant le joueur ----------
  followOwner(dt) {
    const p = this.owner;
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const speed = Math.hypot(p.vel.x, p.vel.z);

    // une touche de balle à intervalles réguliers quand le joueur court
    const close = p.closeControl ? 0.55 : 1;
    const interval = clamp(0.62 - speed * 0.035, 0.3, 0.62);
    let since = this.time - this.touchTime;
    if (since > interval && speed > 0.8) {
      this.touchTime = this.time;
      this.touchLen = clamp(0.25 + speed * 0.09, 0.25, 1.1) * close;
      since = 0;
    }
    const frac = clamp(since / interval, 0, 1);
    const ahead = 0.42 + this.touchLen * (1 - frac) * (speed > 0.8 ? 1 : 0);

    const tx = p.pos.x + fx * ahead;
    const tz = p.pos.z + fz * ahead;
    const k = 1 - Math.exp(-16 * dt);
    const nx = this.pos.x + (tx - this.pos.x) * k;
    const nz = this.pos.z + (tz - this.pos.z) * k;

    this.vel.set((nx - this.pos.x) / dt, 0, (nz - this.pos.z) / dt);
    this.pos.set(nx, R, nz);
    this._predDirty = true;
  }

  // ---------- simulation physique ----------
  update(dt) {
    this.time += dt;
    this.events.length = 0;

    if (this.owner) {
      this.followOwner(dt);
      return;
    }

    const speed = this.vel.length();
    if (speed < 0.02 && this.pos.y <= R + 0.001) {
      this.vel.set(0, 0, 0);
      return;
    }

    // sous-pas pour les frappes rapides (collisions avec les poteaux)
    const steps = clamp(Math.ceil((speed * dt) / 0.2), 1, 8);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h);

    this._predAge += dt;
    if (this._predAge > 0.1) this._predDirty = true;
  }

  step(h) {
    const v = this.vel;
    const p = this.pos;
    const airborne = p.y > R + 0.01 || v.y > 0.05;

    if (airborne) {
      v.y -= GRAVITY * h;
      // frottement de l'air
      const s = v.length();
      v.multiplyScalar(1 - AIR_DRAG * s * h);
      // effet Magnus (balle brossée)
      tmp.copy(this.spin).cross(v).multiplyScalar(MAGNUS * h);
      v.add(tmp);
    } else {
      // roulement sur l'herbe
      const s = Math.hypot(v.x, v.z);
      if (s > 0) {
        const ns = Math.max(0, s - (ROLL_CONST + ROLL_LINEAR * s) * h);
        v.x *= ns / s;
        v.z *= ns / s;
      }
      // l'effet fait légèrement dévier la balle au sol
      tmp.copy(this.spin).cross(v).multiplyScalar(MAGNUS * 0.25 * h);
      v.x += tmp.x;
      v.z += tmp.z;
      v.y = 0;
    }

    this.spin.multiplyScalar(1 - SPIN_DECAY * h);

    const prevX = p.x;
    p.addScaledVector(v, h);

    // rebond au sol
    if (p.y < R) {
      p.y = R;
      if (v.y < -1.2) {
        v.y = -v.y * BOUNCE;
        v.x *= 0.86;
        v.z *= 0.86;
        this.spin.multiplyScalar(0.6);
        this.events.push('bounce');
      } else {
        v.y = 0;
      }
    }

    this.collideGoal(prevX);
    this.collideStadium();
  }

  // poteaux, barre transversale et filets
  collideGoal(prevX) {
    const p = this.pos;
    const v = this.vel;
    const L = PITCH.halfL;
    const gw = PITCH.goalHalfWidth;
    const gh = PITCH.goalHeight;

    for (const side of [-1, 1]) {
      const gx = side * L;
      if (Math.abs(p.x - gx) > 3) continue;

      // poteaux (cylindres verticaux)
      for (const pz of [-gw, gw]) {
        if (p.y > gh + R) continue;
        const dx = p.x - gx;
        const dz = p.z - pz;
        const d = Math.hypot(dx, dz);
        if (d < R + POST_R && d > 1e-5) {
          const nx = dx / d;
          const nz = dz / d;
          const vn = v.x * nx + v.z * nz;
          if (vn < 0) {
            v.x -= 1.65 * vn * nx;
            v.z -= 1.65 * vn * nz;
            this.events.push('post');
          }
          p.x = gx + nx * (R + POST_R);
          p.z = pz + nz * (R + POST_R);
        }
      }

      // barre transversale (cylindre horizontal le long de Z)
      if (Math.abs(p.z) < gw) {
        const dx = p.x - gx;
        const dy = p.y - gh;
        const d = Math.hypot(dx, dy);
        if (d < R + POST_R && d > 1e-5) {
          const nx = dx / d;
          const ny = dy / d;
          const vn = v.x * nx + v.y * ny;
          if (vn < 0) {
            v.x -= 1.6 * vn * nx;
            v.y -= 1.6 * vn * ny;
            this.events.push('bar');
          }
          p.x = gx + nx * (R + POST_R);
          p.y = gh + ny * (R + POST_R);
        }
      }

      // franchissement de la ligne de but
      const wasIn = Math.abs(prevX) <= L;
      const isOut = Math.abs(p.x) > L && Math.sign(p.x) === side;
      if (wasIn && isOut && !this.crossedLine) {
        this.crossedLine = side;
        this.inNet = Math.abs(p.z) < gw && p.y < gh;
      }

      // filets : le ballon reste dans le but
      if (this.inNet && this.crossedLine === side) {
        const back = L + PITCH.goalDepth - R;
        if (Math.abs(p.x) > back) {
          p.x = side * back;
          v.x *= -0.15;
          v.y *= 0.5;
          v.z *= 0.5;
        }
        if (Math.abs(p.z) > gw - R) {
          p.z = Math.sign(p.z) * (gw - R);
          v.z *= -0.2;
        }
        if (p.y > gh - R) {
          p.y = gh - R;
          v.y = Math.min(0, v.y) * 0.3;
        }
        v.multiplyScalar(0.97);
        this.spin.multiplyScalar(0.9);
      }
    }
  }

  // panneaux publicitaires autour du terrain
  collideStadium() {
    const p = this.pos;
    const v = this.vel;
    const maxX = PITCH.halfL + 5;
    const maxZ = PITCH.halfW + 4;
    if (Math.abs(p.x) > maxX && p.y < 1) {
      p.x = Math.sign(p.x) * maxX;
      v.x *= -0.3;
    }
    if (Math.abs(p.z) > maxZ && p.y < 1) {
      p.z = Math.sign(p.z) * maxZ;
      v.z *= -0.3;
    }
  }

  // ---------- prédiction de trajectoire (IA, gardiens) ----------
  // retourne la position prévue dans t secondes (sans collisions)
  predict(t, out = new THREE.Vector3()) {
    if (this.owner) return out.copy(this.pos);
    if (this._predDirty) this.computePrediction();
    const i = clamp(t / 0.05, 0, this._pred.length - 1);
    const i0 = Math.floor(i);
    const i1 = Math.min(i0 + 1, this._pred.length - 1);
    return out.copy(this._pred[i0]).lerp(this._pred[i1], i - i0);
  }

  computePrediction() {
    const saved = {
      pos: this.pos.clone(),
      vel: this.vel.clone(),
      spin: this.spin.clone(),
      inNet: this.inNet,
      crossed: this.crossedLine,
      events: this.events.slice()
    };
    if (this._pred.length === 0) {
      for (let i = 0; i <= 60; i++) this._pred.push(new THREE.Vector3());
    }
    for (let i = 0; i <= 60; i++) {
      this._pred[i].copy(this.pos);
      this.step(0.05);
    }
    this.pos.copy(saved.pos);
    this.vel.copy(saved.vel);
    this.spin.copy(saved.spin);
    this.inNet = saved.inNet;
    this.crossedLine = saved.crossed;
    this.events = saved.events;
    this._predDirty = false;
    this._predAge = 0;
  }

  // ---------- aides au calcul des frappes ----------

  // distance parcourue au sol en partant de v0 jusqu'à v1
  static rollDistance(v0, v1 = 0) {
    const a = ROLL_CONST;
    const b = ROLL_LINEAR;
    const D = v => v / b - (a / (b * b)) * Math.log(1 + (b * v) / a);
    return D(v0) - D(v1);
  }

  // vitesse au sol pour arriver à "distance" avec la vitesse "arrive"
  static groundSpeedFor(distance, arrive = 3) {
    let lo = arrive;
    let hi = 40;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (Ball.rollDistance(mid, arrive) < distance) lo = mid;
      else hi = mid;
    }
    return clamp((lo + hi) / 2, 4, 34);
  }

  // vitesse d'une passe lobée vers une cible (temps de vol donné)
  static lobVelocity(from, to, flightTime, out = new THREE.Vector3()) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dz);
    // le frottement de l'air ralentit la balle : petite compensation
    const comp = 1 + AIR_DRAG * (d / flightTime) * flightTime * 0.5;
    out.set(
      (dx / flightTime) * comp,
      (GRAVITY * flightTime) / 2 + ((to.y || R) - from.y) / flightTime,
      (dz / flightTime) * comp
    );
    return out;
  }
}
