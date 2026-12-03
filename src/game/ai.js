import * as THREE from 'three';
import { PITCH } from '../config.js';
import { clamp, rand, chance, dist2, distToSegment } from '../utils.js';
import * as A from './actions.js';

// =====================================================================
//  INTELLIGENCE ARTIFICIELLE D'UNE EQUIPE
//  placement, pressing, marquage, décisions du porteur, gardien
// =====================================================================

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

export class TeamAI {
  constructor(match, team, level) {
    this.match = match;
    this.team = team;
    this.level = level;          // réglages de difficulté
    this.phase = 'loose';
    this.chaser = null;
    this.presser = null;
    this.cover = null;
    this.runTimer = 0;
  }

  get ball() { return this.match.ball; }

  // --------------------------------------------------------------
  update(dt) {
    const team = this.team;
    const ball = this.ball;
    const owner = ball.owner;

    // phase de jeu
    if (owner) this.phase = owner.team === team ? 'attack' : 'defend';
    else if (ball.lastKick && ball.lastKick.player.team === team &&
             ball.lastKick.target && ball.time - ball.lastKick.time < 2.5) this.phase = 'attack';
    else this.phase = 'loose';

    // arrêt de jeu : tout le monde se replace tranquillement
    if (this.match.state === 'dead') {
      for (const p of team.active) {
        if (p.controlled || !p.free || (p.action && p.action.name === 'celebrate')) continue;
        team.formationSpot(p, ball.pos, 'defend', tmp);
        if (p.isGK) tmp.set(team.ownGoalX + team.dir * 1.5, 0, 0);
        p.moveTo(tmp.x, tmp.z, 0.4);
        p.lookAt(ball.pos.x, ball.pos.z);
      }
      return;
    }

    this.assignRoles();

    for (const p of team.active) {
      if (p.controlled) continue;
      if (p.isGK) { this.updateGK(p, dt); continue; }
      if (!p.free) { p.stop(); continue; }
      if (owner === p) { this.updateCarrier(p, dt); continue; }
      this.updateOffBall(p, dt);
    }
  }

  // ---------- qui va au ballon, qui presse, qui couvre ----------
  assignRoles() {
    const team = this.team;
    const ball = this.ball;
    const owner = ball.owner;
    this.chaser = null;
    this.presser = null;
    this.cover = null;

    const field = team.field.filter(p => p.free || (p.action && p.action.name === 'skill'));
    if (!field.length) return;

    if (!owner) {
      // ballon libre : passe en cours vers un coéquipier ?
      const lk = ball.lastKick;
      if (lk && lk.target && lk.target.team === team && !lk.target.sentOff &&
          ball.time - lk.time < 3 && !lk.target.controlled) {
        this.chaser = lk.target;
      } else {
        let best = Infinity;
        for (const p of field) {
          const t = this.interceptTime(p);
          if (t < best) { best = t; this.chaser = p; }
        }
      }
      // si le joueur humain est le mieux placé, l'IA ne l'envoie pas en double
      const human = team.players.find(p => p.controlled);
      if (human && this.chaser && human !== this.chaser &&
          this.interceptTime(human) < this.interceptTime(this.chaser) + 0.2) {
        this.chaser = null;
      }
    } else if (owner.team !== team) {
      // défense : le plus proche presse, le 2e couvre
      const sorted = field.slice().sort((a, b) => dist2(a.pos, owner.pos) - dist2(b.pos, owner.pos));
      const human = team.players.find(p => p.controlled);
      this.presser = sorted[0];
      this.cover = sorted[1] || null;
      if (human && human === this.presser) {
        this.presser = null;   // l'humain presse lui-même ; un coéquipier couvre
      }
    }
  }

  // temps pour atteindre le ballon (prévision de trajectoire)
  interceptTime(p, out) {
    const ball = this.ball;
    const reaction = 0.15;
    for (let t = 0; t <= 3; t += 0.1) {
      ball.predict(t, tmp);
      if (tmp.y > 2.2) continue;
      const d = dist2(p.pos, tmp) - 0.6;
      const need = d / p.sprintSpeed + reaction;
      if (need <= t) {
        if (out) out.copy(tmp);
        return t;
      }
    }
    ball.predict(3, tmp);
    if (out) out.copy(tmp);
    return 3 + dist2(p.pos, tmp) / p.sprintSpeed;
  }

  // ---------- joueurs sans ballon ----------
  updateOffBall(p, dt) {
    const team = this.team;
    const ball = this.ball;
    const owner = ball.owner;

    // aller chercher le ballon
    if (p === this.chaser) {
      this.interceptTime(p, tmp2);
      p.moveTo(tmp2.x, tmp2.z, 1);
      this.tryAirBall(p);
      return;
    }

    // pressing sur le porteur
    if (p === this.presser && owner) {
      const gx = team.ownGoalX;
      const dx = gx - owner.pos.x;
      const dz = -owner.pos.z;
      const dl = Math.hypot(dx, dz) || 1;
      const tx = owner.pos.x + (dx / dl) * 0.9 + owner.vel.x * 0.25;
      const tz = owner.pos.z + (dz / dl) * 0.9 + owner.vel.z * 0.25;
      p.moveTo(tx, tz, 0.95);
      p.lookAt(owner.pos.x, owner.pos.z);
      this.tryTackle(p, owner, dt);
      return;
    }

    // couverture : entre le porteur et le but
    if (p === this.cover && owner) {
      const gx = team.ownGoalX;
      const tx = owner.pos.x + (gx - owner.pos.x) * 0.22;
      const tz = owner.pos.z * 0.75;
      p.moveTo(tx, tz, 0.8);
      p.lookAt(owner.pos.x, owner.pos.z);
      return;
    }

    // placement collectif
    const phase = this.phase === 'loose' ? (ball.lastTouch && ball.lastTouch.team === team ? 'attack' : 'defend') : this.phase;
    team.formationSpot(p, ball.pos, phase, tmp);

    if (phase === 'defend' && (p.role === 'DEF' || p.role === 'MID')) {
      // marquage de zone : suit l'attaquant le plus proche de sa zone
      const opp = this.nearestOpponent(tmp, 11, p);
      if (opp) {
        const gx = team.ownGoalX;
        const dx = gx - opp.pos.x;
        const dz = -opp.pos.z;
        const dl = Math.hypot(dx, dz) || 1;
        tmp.set(opp.pos.x + (dx / dl) * 1.8, 0, opp.pos.z + (dz / dl) * 1.8);
      }
    }

    if (phase === 'attack' && owner && owner !== p) {
      // appels de balle des attaquants
      if (p.role === 'ATT' || (p.role === 'MID' && chance(0.002))) {
        p.ai.runTimer = (p.ai.runTimer || 0) - dt;
        if (p.ai.runTimer <= 0) {
          p.ai.runTimer = rand(2.5, 5);
          p.ai.running = chance(0.55);
        }
        if (p.ai.running) {
          const lastLine = this.lastDefenderAlong();
          const along = Math.min(lastLine + 1.5, PITCH.halfL - 8);
          tmp.x = team.worldX(Math.max(team.along(tmp.x), along));
        }
      }
      // s'écarte des adversaires pour offrir une solution
      const opp = this.nearestOpponent(p.pos, 4, null);
      if (opp) {
        tmp.x += (p.pos.x - opp.pos.x) * 0.5;
        tmp.z += (p.pos.z - opp.pos.z) * 0.5;
      }
    }

    const d = dist2(p.pos, tmp);
    p.moveTo(tmp.x, tmp.z, d > 12 ? 0.9 : d > 4 ? 0.7 : 0.45);
    p.lookAt(ball.pos.x, ball.pos.z);
  }

  nearestOpponent(point, maxDist, self) {
    let best = null;
    let bd = maxDist;
    for (const o of this.team.opponent.active) {
      if (o.isGK) continue;
      const d = dist2(o.pos, point);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  // ligne du dernier défenseur adverse (en coordonnées "équipe")
  lastDefenderAlong() {
    let max = -Infinity;
    for (const o of this.team.opponent.field) {
      const a = this.team.along(o.pos.x);
      if (a > max) max = a;
    }
    return max === -Infinity ? 30 : max;
  }

  // ---------- tacles de l'IA ----------
  tryTackle(p, owner, dt) {
    if (!p.free) return;
    const d = dist2(p.pos, owner.pos);
    const agg = this.level.aggression;
    // tacle debout de face
    if (d < 1.5) {
      p.ai.tackleTimer = (p.ai.tackleTimer || rand(0.2, 0.6)) - dt;
      if (p.ai.tackleTimer <= 0) {
        p.ai.tackleTimer = rand(0.5, 1.1) / agg;
        A.standTackle(this.match, p);
      }
      return;
    }
    // tacle glissé si l'attaquant s'échappe
    if (d < 2.6 && owner.speed > 4 && chance(0.25 * dt * agg)) {
      const dx = owner.pos.x + owner.vel.x * 0.25 - p.pos.x;
      const dz = owner.pos.z + owner.vel.z * 0.25 - p.pos.z;
      p.heading = Math.atan2(dx, dz);
      A.slideTackle(this.match, p);
    }
  }

  // ---------- ballon aérien : tête ou reprise ----------
  tryAirBall(p) {
    const ball = this.ball;
    if (ball.owner || !p.free || p.touchCooldown > 0) return;
    const d = dist2(p.pos, ball.pos);
    if (d > 1.3 || ball.pos.y < 0.9 || ball.pos.y > 2.7) return;
    if (ball.lastTouch === p) return;
    const team = this.team;
    // contrôle orienté (poitrine / cuisse) si personne ne presse
    if (p.ai.airKick !== ball.lastKick) {
      p.ai.airKick = ball.lastKick;
      p.ai.airControl = chance(0.6 + p.stats.dribbling / 300);
    }
    if (p.ai.airControl && ball.pos.y < 1.75 && !this.nearestOpponent(p.pos, 2.2, null) &&
        Math.hypot(ball.vel.x, ball.vel.z) < 22) {
      this.match.giveBall(p);
      ball.pos.y = 0.16;
      return;
    }
    const goalDist = Math.abs(team.attackGoalX - ball.pos.x);
    if (goalDist < 20 && Math.abs(ball.pos.z) < 16) {
      A.header(this.match, p, { x: team.attackGoalX, z: rand(-2.5, 2.5) }, true);
    } else {
      // tête vers un coéquipier ou vers l'avant
      const best = this.bestPassTarget(p, false);
      const mate = best ? best.player : null;
      const target = mate ? mate.pos : { x: team.worldX(team.along(p.pos.x) + 15), z: p.pos.z * 0.7 };
      A.header(this.match, p, target, false);
    }
  }

  // ---------- porteur du ballon ----------
  updateCarrier(p, dt) {
    const team = this.team;
    p.ai.decide = (p.ai.decide ?? rand(0.1, 0.3)) - dt;

    // continue sa conduite de balle entre deux décisions
    if (p.ai.dribbleDir) {
      const dd = p.ai.dribbleDir;
      p.moveDir(dd.x, dd.z, 1, p.ai.sprint);
    }
    if (p.ai.decide > 0) return;
    p.ai.decide = this.level.reaction * rand(0.7, 1.3);

    const options = [];
    const noise = () => (1 - this.level.decision) * rand(-0.5, 0.5);
    const along = team.along(p.pos.x);
    const pressure = A.pressureOn(this.match, p);
    const gx = team.attackGoalX;
    const goalDist = Math.hypot(gx - p.pos.x, p.pos.z);

    // --- tir ---
    if (goalDist < 30) {
      const angle = this.goalAngle(p.pos);
      const blockers = this.blockersOnLine(p.pos, { x: gx, z: 0 });
      let s = (1 - goalDist / 32) * 1.5 + angle * 1.2 - blockers * 0.22 + p.stats.shooting / 300;
      if (goalDist < 12) s += 0.5;
      if (goalDist > 22) s -= 0.3;
      options.push({ type: 'shot', score: s + noise() });
    }

    // --- passes ---
    const best = this.bestPassTarget(p, true);
    if (best) options.push({ type: best.long ? 'lob' : 'pass', score: best.score + noise() + pressure * 0.25, mate: best.player });

    // --- centre ---
    if (along > PITCH.halfL - 30 && Math.abs(p.pos.z) > 13) {
      const inBox = team.field.filter(m => m !== p &&
        Math.abs(team.attackGoalX - m.pos.x) < 18 && Math.abs(m.pos.z) < 12);
      if (inBox.length) options.push({ type: 'cross', score: 0.75 + inBox.length * 0.12 + noise(), mate: inBox[0] });
    }

    // --- conduite de balle ---
    const space = this.spaceAhead(p);
    options.push({ type: 'dribble', score: 0.42 + p.stats.dribbling / 260 + space * 0.7 - pressure * 0.4 + noise() });

    // --- dégagement (défenseur sous pression dans son camp) ---
    if (along < -PITCH.halfL + 30 && pressure > 0.55 && p.role !== 'ATT') {
      options.push({ type: 'clear', score: 0.55 + pressure * 0.4 + noise() });
    }

    options.sort((a, b) => b.score - a.score);
    const choice = options[0];
    p.ai.dribbleDir = null;

    switch (choice.type) {
      case 'shot': {
        const placed = goalDist < 16 && chance(0.55);
        const far = p.pos.z > 0 ? -1 : 1;
        const aimZ = far * rand(1.2, 3.1) * (chance(0.8) ? 1 : -1);
        A.shoot(this.match, p, { power: placed ? 0.4 : rand(0.55, 0.95), placed, aimZ });
        break;
      }
      case 'pass':
        A.groundPass(this.match, p, choice.mate.pos, choice.mate);
        break;
      case 'lob':
        A.lobPass(this.match, p, choice.mate.pos, choice.mate, 'longue');
        break;
      case 'cross': {
        const m = choice.mate;
        A.lobPass(this.match, p, { x: m.pos.x, z: clamp(m.pos.z, -8, 8) }, m, 'centre');
        break;
      }
      case 'clear':
        A.clearance(this.match, p);
        break;
      default:
        this.startDribble(p);
        // garde le ballon un moment avant de reconsidérer
        p.ai.decide = this.level.reaction * rand(1.2, 2.2) * (0.6 + space * 0.6);
    }
  }

  startDribble(p) {
    const team = this.team;
    const gx = team.attackGoalX;
    // direction : vers le but, en évitant les adversaires proches
    let dx = gx - p.pos.x;
    let dz = (0 - p.pos.z) * 0.6;
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    let rx = 0;
    let rz = 0;
    for (const o of team.opponent.active) {
      const ox = p.pos.x - o.pos.x;
      const oz = p.pos.z - o.pos.z;
      const d = Math.hypot(ox, oz);
      if (d < 6 && d > 0.01) {
        const w = (6 - d) / 6;
        rx += (ox / d) * w * 1.6;
        rz += (oz / d) * w * 1.6;
      }
    }
    // reste dans le terrain
    if (Math.abs(p.pos.z) > PITCH.halfW - 5) rz -= Math.sign(p.pos.z) * 1.5;
    dx += rx;
    dz += rz;
    const l = Math.hypot(dx, dz) || 1;
    p.ai.dribbleDir = { x: dx / l, z: dz / l };
    p.ai.sprint = this.spaceAhead(p) > 0.5;

    // geste technique si un défenseur est tout près devant
    const close = this.nearestOpponent(p.pos, 2.4, null);
    if (close && p.free && chance(p.stats.dribbling / 230)) {
      p.startAction('skill', { side: chance(0.5) ? 1 : -1 });
      this.match.onSkill(p);
    }
  }

  // espace libre devant le porteur (0 = bouché, 1 = libre)
  spaceAhead(p) {
    const team = this.team;
    const fx = team.dir;
    let min = 12;
    for (const o of team.opponent.active) {
      const ox = o.pos.x - p.pos.x;
      const oz = o.pos.z - p.pos.z;
      const ahead = ox * fx;
      if (ahead < -1) continue;
      const d = Math.hypot(ox, oz);
      if (Math.abs(oz) < 5 + ahead * 0.3 && d < min) min = d;
    }
    return clamp((min - 2) / 8, 0, 1);
  }

  // angle d'ouverture du but (radians, normalisé)
  goalAngle(pos) {
    const gx = this.team.attackGoalX;
    const gw = PITCH.goalHalfWidth;
    const a1 = Math.atan2(gw - pos.z, Math.abs(gx - pos.x));
    const a2 = Math.atan2(-gw - pos.z, Math.abs(gx - pos.x));
    return clamp(Math.abs(a1 - a2) / 0.6, 0, 1);
  }

  blockersOnLine(from, to) {
    let n = 0;
    for (const o of this.team.opponent.active) {
      const { d, t } = distToSegment(o.pos, from, to);
      if (t > 0.05 && d < 1.2) n++;
    }
    return n;
  }

  // meilleure solution de passe
  bestPassTarget(p, allowLong) {
    const team = this.team;
    const myAlong = team.along(p.pos.x);
    let best = null;
    for (const m of team.active) {
      if (m === p || !m.free) continue;
      const d = dist2(p.pos, m.pos);
      if (d < 5 || d > 48) continue;
      let lane = 99;
      for (const o of team.opponent.active) {
        const r = distToSegment(o.pos, p.pos, m.pos);
        if (r.t > 0.08 && r.d < lane) lane = r.d;
      }
      let open = 99;
      for (const o of team.opponent.active) open = Math.min(open, dist2(o.pos, m.pos));
      const progress = team.along(m.pos.x) - myAlong;
      let score = progress * 0.045 + clamp(open, 0, 8) * 0.06 - d * 0.006;
      if (progress < -4) score -= 0.15;              // passe en retrait : seulement si nécessaire
      if (m.isGK) score -= 0.6;
      if (team.along(m.pos.x) > PITCH.halfL - 22 && Math.abs(m.pos.z) < 15) score += 0.2;
      const long = d > 30 || lane < 1.8;
      if (long) {
        if (!allowLong || open < 3) continue;
        score -= 0.12;
      } else if (lane < 2.2) {
        score -= 0.5;
      } else {
        score += 0.25;
      }
      if (!best || score > best.score) best = { player: m, score, long };
    }
    return best;
  }

  // ==============================================================
  //  GARDIEN
  // ==============================================================
  updateGK(gk, dt) {
    const team = this.team;
    const ball = this.ball;
    const gx = team.ownGoalX;

    if (!gk.free) { gk.stop(); return; }

    // le gardien a le ballon : relance après un court instant
    if (ball.owner === gk) {
      gk.stop();
      gk.ai.hold = (gk.ai.hold ?? rand(1.0, 2.0)) - dt;
      gk.lookAt(0, 0);
      if (gk.ai.hold <= 0) {
        gk.ai.hold = null;
        const mate = this.bestPassTarget(gk, true);
        if (mate && !mate.long && chance(0.7)) A.groundPass(this.match, gk, mate.player.pos, mate.player);
        else A.clearance(this.match, gk);
      }
      return;
    }

    // tir vers le but : plongeon
    if (!ball.owner && this.reactToShot(gk)) return;

    // ballon libre dans la surface : sortir le prendre
    const inBox = Math.abs(ball.pos.x - gx) < PITCH.boxDepth && Math.abs(ball.pos.z) < PITCH.boxHalfWidth;
    if (!ball.owner && inBox && ball.speed < 14) {
      const myT = this.interceptTime(gk);
      let oppT = Infinity;
      for (const o of team.opponent.field) oppT = Math.min(oppT, this.match.ais[o.team.side].interceptTime(o));
      if (myT < oppT + 0.1) {
        this.interceptTime(gk, tmp2);
        gk.moveTo(tmp2.x, tmp2.z, 1);
        return;
      }
    }

    // face à face : sortir pour fermer l'angle
    const owner = ball.owner;
    if (owner && owner.team !== team) {
      const dOwner = Math.hypot(owner.pos.x - gx, owner.pos.z);
      if (dOwner < 14 && Math.abs(owner.pos.z) < PITCH.boxHalfWidth) {
        const k = clamp(1 - dOwner / 14, 0, 1) * 0.55;
        const tx = gx + (owner.pos.x - gx) * k;
        const tz = owner.pos.z * k;
        gk.moveTo(tx, tz, 0.95);
        gk.lookAt(owner.pos.x, owner.pos.z);
        if (dist2(gk.pos, owner.pos) < 1.4 && gk.free && chance(dt * 2.5)) {
          // plongeon dans les pieds
          if (chance(0.35 + gk.stats.goalkeeping / 300 - owner.stats.dribbling / 400)) {
            ball.take(gk);
            gk.startAction('catch');
            this.match.onSave(gk, true);
          } else {
            gk.startAction('stunned', { dur: 0.8 });
          }
        }
        return;
      }
    }

    // placement sur la ligne entre le ballon et le centre du but
    const bx = ball.pos.x - gx;
    const bz = ball.pos.z;
    const bl = Math.hypot(bx, bz) || 1;
    const depth = clamp(bl * 0.1, 0.8, 5.5);
    const tx = gx + (bx / bl) * depth;
    const tz = clamp((bz / bl) * depth + bz * 0.04, -PITCH.goalHalfWidth + 0.3, PITCH.goalHalfWidth - 0.3);
    gk.moveTo(tx, tz, 0.7);
    gk.lookAt(ball.pos.x, ball.pos.z);
  }

  // détecte un tir cadré et lance le plongeon
  reactToShot(gk) {
    const team = this.team;
    const ball = this.ball;
    const gx = team.ownGoalX;
    const vx = ball.vel.x;
    if (Math.sign(vx) !== Math.sign(gx) || Math.abs(vx) < 5) return false;
    const lk = ball.lastKick;
    if (!lk || lk.player.team === team) return false;
    if (gk.ai.reactedTo === lk) return gk.action && gk.action.name === 'dive';

    // point de passage au niveau du gardien
    const tLine = (Math.abs(gx - gk.pos.x) > 0.3 ? Math.abs(gk.pos.x - ball.pos.x) : Math.abs(gx - ball.pos.x)) / Math.abs(vx);
    if (tLine > 1.6) return false;
    ball.predict(tLine, tmp);
    const onTarget = Math.abs(tmp.z) < PITCH.goalHalfWidth + 1.2 && tmp.y < PITCH.goalHeight + 0.8;
    if (!onTarget) return false;

    // temps de réaction selon le niveau du gardien
    gk.ai.reactDelay = (gk.ai.reactDelay ?? (0.22 - gk.stats.goalkeeping / 900)) - this.match.dt;
    if (gk.ai.reactDelay > 0) return true;
    gk.ai.reactDelay = null;
    gk.ai.reactedTo = lk;

    const dz = tmp.z - gk.pos.z;
    const dx = tmp.x - gk.pos.x;
    if (Math.abs(dz) > 0.9 || tmp.y > 1.9) {
      const l = Math.hypot(dx * 0.3, dz) || 1;
      const reach = Math.abs(dz) / Math.max(tLine, 0.3);
      // le gardien fait face au jeu puis plonge sur le côté
      gk.heading = team.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
      gk.startAction('dive', {
        dir: { x: (dx * 0.3) / l, z: dz / l },
        speed: clamp(reach * 1.3, 3.5, 7.5),
        high: tmp.y > 1.3
      });
    } else {
      gk.moveTo(tmp.x, tmp.z, 1);
    }
    return true;
  }
}
