import * as THREE from 'three';
import { PITCH } from '../config.js';
import { clamp, dist2 } from '../utils.js';
import * as A from './actions.js';

// =====================================================================
//  JOUEUR HUMAIN : traduit le joystick et les boutons en actions
// =====================================================================
//  ATTAQUE   : PASSE (appui court = au sol, long = lobée) · TIR (maintenir =
//              puissance, appui bref = tir placé) · LOBÉE/CENTRE · DRIBBLE
//              (maintenir = conduite serrée, appui bref = geste technique)
//  DEFENSE   : CHANGER (maintenir = prendre le gardien) · GLISSÉ · TACLE ·
//              PRESSING (maintenir)
//  SANS BALLON (équipe en possession) : PASSE = demander le ballon,
//              TIR / PASSE juste avant de toucher le ballon = tir / passe direct(e)

const TAP = 0.22;
const tmp = new THREE.Vector3();

export class HumanController {
  constructor(match, input, camera) {
    this.match = match;
    this.input = input;
    this.camera = camera;
    this.team = match.humanTeam;
    this.player = null;
    this.charge = 0;            // jauge de tir (0..1)
    this.charging = false;
    this.passHold = 0;
    this.queued = null;         // action demandée juste avant de toucher le ballon
    this.switchCooldown = 0;
    this.aim = { x: this.team.dir, z: 0 };
    this.penaltyAim = { z: 0, y: 1 };
    this.context = 'loose';
    match.human = this;
    this.switchTo(this.team.kickoffTaker());
  }

  // ---------- changement de joueur ----------
  switchTo(p) {
    if (!p || p === this.player || p.sentOff) return;
    if (this.player) {
      this.player.controlled = false;
      this.player.closeControl = false;
    }
    this.player = p;
    p.controlled = true;
    this.charging = false;
    this.charge = 0;
    this.match.emit('switch', { player: p });
  }

  bestCandidate(excludeCurrent = false) {
    const ball = this.match.ball;
    const goalX = this.team.ownGoalX;
    let best = null;
    let bestScore = Infinity;
    for (const p of this.team.field) {
      if (excludeCurrent && p === this.player) continue;
      if (!p.free) continue;
      // plus proche du ballon, avec un bonus pour qui est entre le ballon et le but
      const d = dist2(p.pos, ball.pos);
      const goalSide = Math.abs(p.pos.x - goalX) < Math.abs(ball.pos.x - goalX) ? -2 : 0;
      const s = d + goalSide;
      if (s < bestScore) { bestScore = s; best = p; }
    }
    return best;
  }

  // joystick écran -> direction sur le terrain (selon la caméra)
  worldDir() {
    const inp = this.input;
    const cam = this.camera;
    const x = inp.moveX * cam.right.x + inp.moveY * cam.down.x;
    const z = inp.moveX * cam.right.z + inp.moveY * cam.down.z;
    const l = Math.hypot(x, z);
    return { x: l ? x / l : 0, z: l ? z / l : 0, amount: clamp(inp.amount, 0, 1) };
  }

  // ---------- contexte (étiquettes des boutons) ----------
  computeContext() {
    const m = this.match;
    const ball = m.ball;
    const sp = m.setPiece;
    if ((m.state === 'setpiece' || m.state === 'shootkick') && sp) {
      if (sp.type === 'penalty') return sp.team === this.team ? 'penalty' : 'penaltySave';
      if (sp.team === this.team && sp.taker === this.player) return 'setpiece';
      return 'wait';
    }
    if (m.state !== 'play') return 'wait';
    if (ball.owner === this.player) return 'attack';
    if (ball.owner && ball.owner.team === this.team) return 'support';
    if (ball.owner) return 'defend';
    return 'loose';
  }

  // étiquettes affichées sur les 5 boutons
  get labels() {
    switch (this.context) {
      case 'attack': return { pass: 'PASSE', shoot: 'TIR', action: 'LOBÉE', dribble: 'DRIBBLE', sprint: 'SPRINT' };
      case 'support': return { pass: 'DEMANDER', shoot: 'TIR', action: 'LOBÉE', dribble: 'DRIBBLE', sprint: 'SPRINT' };
      case 'defend': return { pass: 'CHANGER', shoot: 'GLISSÉ', action: 'TACLE', dribble: 'PRESSING', sprint: 'SPRINT' };
      case 'setpiece': {
        const sp = this.match.setPiece;
        return { pass: 'PASSE', shoot: 'TIR', action: sp && sp.type === 'corner' ? 'CENTRE' : 'LOBÉE', dribble: '—', sprint: '—' };
      }
      case 'penalty': return { pass: '—', shoot: 'TIR', action: '—', dribble: '—', sprint: '—' };
      case 'penaltySave': return { pass: 'PLONGER', shoot: 'PLONGER', action: 'PLONGER', dribble: '—', sprint: '—' };
      case 'loose': return { pass: 'CHANGER', shoot: 'TIR', action: 'TACLE', dribble: 'DRIBBLE', sprint: 'SPRINT' };
      default: return { pass: 'PASSE', shoot: 'TIR', action: 'TACLE', dribble: 'DRIBBLE', sprint: 'SPRINT' };
    }
  }

  onSetPiece(sp) {
    this.queued = null;
    this.charging = false;
    this.charge = 0;
    if (sp.team === this.team) {
      this.switchTo(sp.taker);
      // visée par défaut : vers le but adverse
      // visée par défaut : surface adverse (corner), axe du but (coup franc),
      // vers l'avant (six mètres, touche)
      const gx = this.team.attackGoalX;
      let tx = gx;
      let tz = 0;
      if (sp.type === 'corner') tx = gx - this.team.dir * 10;
      else if (sp.type === 'goalkick' || sp.type === 'throw') { tx = sp.spot.x + this.team.dir * 20; tz = sp.spot.z * 0.6; }
      this.aim = { x: tx - sp.spot.x, z: tz - sp.spot.z };
      const l = Math.hypot(this.aim.x, this.aim.z);
      this.aim.x /= l;
      this.aim.z /= l;
    } else if (sp.type === 'penalty') {
      this.switchTo(this.team.gk);
    } else if (this.player && this.player.isGK) {
      this.switchTo(this.bestCandidate());
    }
    this.penaltyAim = { z: 0, y: 1 };
  }

  // ==============================================================
  update(dt) {
    const m = this.match;
    const inp = this.input;
    const b = inp.buttons;
    this.switchCooldown -= dt;

    if (!this.player || this.player.sentOff) this.switchTo(this.bestCandidate());
    this.autoSwitch();
    const p = this.player;
    this.context = this.computeContext();

    if (this.context === 'wait') {
      if (m.state === 'play' || m.state === 'dead') this.freeMove(p);
      else p.stop();
      this.charging = false;
      return;
    }
    if (this.context === 'setpiece') return this.updateSetPiece(dt);
    if (this.context === 'penalty') return this.updatePenalty(dt);
    if (this.context === 'penaltySave') return this.updatePenaltySave();

    const dir = this.worldDir();

    // ---------- déplacement ----------
    const pressing = this.context === 'defend' && b.dribble.down;
    if (pressing && m.ball.owner) {
      const o = m.ball.owner;
      p.moveTo(o.pos.x + (this.team.ownGoalX - o.pos.x) * 0.03, o.pos.z, b.sprint.down ? 1 : 0.85);
    } else if (dir.amount > 0.08) {
      p.moveDir(dir.x, dir.z, dir.amount, b.sprint.down);
    } else if (this.context === 'loose' && m.ball.lastKick && m.ball.lastKick.target === p) {
      // passe vers moi : je vais à la rencontre du ballon
      m.ais[this.team.side].interceptTime(p, tmp);
      p.moveTo(tmp.x, tmp.z, 0.8);
    } else {
      p.stop();
      p.lookAt(m.ball.pos.x, m.ball.pos.z);
    }
    p.closeControl = this.context === 'attack' && b.dribble.down && b.dribble.held > TAP;

    // ---------- boutons ----------
    switch (this.context) {
      case 'attack': this.attackButtons(dt, dir); break;
      case 'support': this.supportButtons(dt, dir); break;
      case 'defend': this.defendButtons(dt, dir); break;
      case 'loose': this.looseButtons(dt, dir); break;
    }

    // action demandée avant de toucher le ballon (tir/passe direct, tête)
    this.resolveQueued(dt, dir);
  }

  freeMove(p) {
    const dir = this.worldDir();
    if (dir.amount > 0.08 && p.free) p.moveDir(dir.x, dir.z, dir.amount, this.input.buttons.sprint.down);
    else p.stop();
  }

  // ---------- attaque : j'ai le ballon ----------
  attackButtons(dt, dir) {
    const b = this.input.buttons;
    const p = this.player;
    const m = this.match;

    // TIR : maintenir pour charger
    if (b.shoot.pressed) { this.charging = true; this.charge = 0; }
    if (this.charging) {
      this.charge = clamp(this.charge + dt / 0.9, 0, 1);
      if (b.shoot.released) {
        const placed = b.shoot.held < TAP;
        this.doShot(placed ? 0.35 : this.charge, placed, dir);
        this.charging = false;
        this.charge = 0;
        return;
      }
    }

    // PASSE : appui court = au sol, long = lobée
    if (b.pass.released) {
      if (b.pass.held < 0.3) this.doPass(dir, false);
      else this.doPass(dir, true);
      return;
    }

    // LOBÉE / CENTRE
    if (b.action.pressed) {
      this.doPass(dir, true);
      return;
    }

    // DRIBBLE : appui bref = geste technique (crochet)
    if (b.dribble.released && b.dribble.held < TAP && p.free) {
      const side = dir.amount > 0.3 ? Math.sign(dir.x * Math.cos(p.heading) - dir.z * Math.sin(p.heading)) || 1 : 1;
      p.startAction('skill', { side });
      // petit crochet sur le côté
      const lx = Math.cos(p.heading) * side;
      const lz = -Math.sin(p.heading) * side;
      p.vel.x += lx * 4.5;
      p.vel.z += lz * 4.5;
      m.onSkill(p);
    }
  }

  // ---------- un coéquipier a le ballon ----------
  supportButtons(dt, dir) {
    const b = this.input.buttons;
    const m = this.match;
    if (b.pass.pressed && m.ball.owner) {
      // demander le ballon : le porteur IA me fait la passe
      m.ball.owner.ai.passRequest = { player: this.player, time: m.ball.time };
      m.emit('request', { player: this.player });
    }
    if (b.shoot.pressed) this.queue('shot');
    void dt; void dir;
  }

  // ---------- défense ----------
  defendButtons(dt, dir) {
    const b = this.input.buttons;
    const p = this.player;
    const m = this.match;

    // gardien contrôlé : plongeon
    if (p.isGK) {
      if ((b.shoot.pressed || b.action.pressed) && p.free) this.gkDive(dir);
      if (b.pass.released) this.switchTo(this.bestCandidate(true));
      return;
    }

    // CHANGER (maintenir = gardien)
    if (b.pass.down && b.pass.held > 0.6 && !this.gkSwitchDone) {
      this.gkSwitchDone = true;
      this.switchTo(this.team.gk);
      return;
    }
    if (b.pass.released) {
      if (!this.gkSwitchDone) {
        this.switchTo(this.bestCandidate(true));
        this.switchCooldown = 1.2;
      }
      this.gkSwitchDone = false;
    }

    if (!p.free) return;
    // TACLE debout
    if (b.action.pressed) {
      A.standTackle(m, p);
      return;
    }
    // TACLE GLISSÉ
    if (b.shoot.pressed) {
      if (dir.amount > 0.2) p.heading = Math.atan2(dir.x, dir.z);
      else if (m.ball.owner) p.heading = Math.atan2(m.ball.pos.x - p.pos.x, m.ball.pos.z - p.pos.z);
      A.slideTackle(m, p);
    }
  }

  // ---------- ballon libre ----------
  looseButtons(dt, dir) {
    const b = this.input.buttons;
    const p = this.player;
    const m = this.match;
    if (p.isGK) {
      if ((b.shoot.pressed || b.action.pressed) && p.free) this.gkDive(dir);
      if (b.pass.released) this.switchTo(this.bestCandidate(true));
      return;
    }
    // TIR / PASSE juste avant de toucher le ballon
    if (b.shoot.pressed) { this.queue('shot'); this.charging = true; this.charge = 0; }
    if (this.charging) this.charge = clamp(this.charge + dt / 0.9, 0, 1);
    if (b.shoot.released) this.charging = false;
    if (b.pass.released) {
      // ballon proche : passe directe ; sinon changer de joueur
      if (dist2(p.pos, m.ball.pos) < 4) this.queue(b.pass.held < 0.3 ? 'pass' : 'lob');
      else this.switchTo(this.bestCandidate(true));
    }
    if (b.action.pressed && p.free) {
      if (dist2(p.pos, m.ball.pos) < 2) A.standTackle(m, p);
      else this.queue('lob');
    }
    void dt;
  }

  queue(type) {
    this.queued = { type, t: 0.8, power: this.charge };
  }

  resolveQueued(dt, dir) {
    const q = this.queued;
    if (!q) return;
    q.t -= dt;
    if (q.t <= 0) { this.queued = null; return; }
    const m = this.match;
    const p = this.player;
    const ball = m.ball;
    if (!p.free) return;

    // j'ai récupéré le ballon : frappe immédiate
    if (ball.owner === p) {
      this.queued = null;
      if (q.type === 'shot') this.doShot(Math.max(0.55, this.charge || q.power), false, dir);
      else this.doPass(dir, q.type === 'lob');
      return;
    }
    // ballon aérien à portée : tête ou reprise de volée
    if (!ball.owner && dist2(p.pos, ball.pos) < 1.3 && ball.pos.y > 0.5 && ball.pos.y < 2.7) {
      this.queued = null;
      const goalX = this.team.attackGoalX;
      if (ball.pos.y > 1.2) {
        if (q.type === 'shot') {
          A.header(m, p, { x: goalX, z: this.aimZFromDir(dir) ?? 0 }, true);
        } else {
          const t = this.pickPassTarget(dir, false);
          A.header(m, p, t ? t.pos : { x: p.pos.x + dir.x * 12, z: p.pos.z + dir.z * 12 }, false);
        }
      } else {
        ball.owner = null;
        if (q.type === 'shot') this.doShot(0.75, false, dir, true);
        else this.doPass(dir, q.type === 'lob', true);
      }
    }
  }

  // ---------- gestes ----------
  aimZFromDir(dir) {
    // composante latérale du joystick -> coin visé
    if (dir.amount < 0.3) return null;
    return clamp(dir.z, -1, 1) * (PITCH.goalHalfWidth - 0.4);
  }

  doShot(power, placed, dir, volley = false) {
    const m = this.match;
    const p = this.player;
    if (!volley && m.ball.owner !== p) return;
    A.shoot(m, p, { power, placed, aimZ: this.aimZFromDir(dir) });
  }

  pickPassTarget(dir, long) {
    const p = this.player;
    let d = dir;
    if (d.amount < 0.2) d = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
    let best = null;
    let bestScore = -Infinity;
    for (const m of this.team.active) {
      if (m === p) continue;
      const dx = m.pos.x - p.pos.x;
      const dz = m.pos.z - p.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 3 || dist > (long ? 60 : 40)) continue;
      const cos = (dx * d.x + dz * d.z) / dist;
      if (cos < 0.72) continue;
      const score = cos * 2 - (long ? Math.abs(dist - 28) / 40 : dist / 30) - (m.isGK ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  doPass(dir, long, volley = false) {
    const m = this.match;
    const p = this.player;
    if (!volley && m.ball.owner !== p) return;
    const team = this.team;
    let d = dir;
    if (d.amount < 0.2) d = { x: Math.sin(p.heading), z: Math.cos(p.heading), amount: 0 };

    // centre depuis un côté dans le dernier tiers
    const along = team.along(p.pos.x);
    if (long && along > PITCH.halfL - 32 && Math.abs(p.pos.z) > 12) {
      const inBox = team.field.filter(t => t !== p && Math.abs(team.attackGoalX - t.pos.x) < 18 && Math.abs(t.pos.z) < 13);
      const target = inBox.sort((a, b) => b.stats.physical - a.stats.physical)[0];
      const pt = target ? target.pos : { x: team.attackGoalX - team.dir * 9, z: 0 };
      A.lobPass(m, p, pt, target || null, 'centre');
      if (target) this.switchTo(target);
      return;
    }

    const mate = this.pickPassTarget(d, long);
    if (mate) {
      if (long) A.lobPass(m, p, mate.pos, mate, 'longue');
      else A.groundPass(m, p, mate.pos, mate);
      this.switchTo(mate);
    } else {
      // passe dans l'espace
      const len = long ? 28 : 12;
      const pt = {
        x: clamp(p.pos.x + d.x * len, -PITCH.halfL + 1, PITCH.halfL - 1),
        z: clamp(p.pos.z + d.z * len, -PITCH.halfW + 1, PITCH.halfW - 1)
      };
      if (long) A.lobPass(m, p, pt, null, 'longue');
      else A.groundPass(m, p, pt, null, { through: true });
    }
  }

  gkDive(dir) {
    const p = this.player;
    const ball = this.match.ball;
    let dz = dir.amount > 0.2 ? dir.z : Math.sign(ball.pos.z - p.pos.z) || 1;
    let dx = dir.amount > 0.2 ? dir.x * 0.3 : 0;
    const l = Math.hypot(dx, dz) || 1;
    p.heading = this.team.dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    p.startAction('dive', { dir: { x: dx / l, z: dz / l }, speed: 6.5, high: ball.pos.y > 1.3 });
    p.ai.saveTried = null;
  }

  // ---------- passage automatique au joueur le mieux placé ----------
  autoSwitch() {
    const m = this.match;
    const ball = m.ball;
    if (m.state !== 'play') return;
    // un coéquipier récupère le ballon : je le contrôle
    if (ball.owner && ball.owner.team === this.team && ball.owner !== this.player) {
      this.switchTo(ball.owner);
      return;
    }
    if (this.switchCooldown > 0) return;
    const p = this.player;
    // en défense : si un coéquipier est bien plus proche du ballon
    const ownPassInFlight = !ball.owner && ball.lastKick && ball.lastKick.player.team === this.team &&
      ball.time - ball.lastKick.time < 2;
    if (ownPassInFlight) return;
    const cand = this.bestCandidate();
    if (!cand || cand === p) return;
    const dMe = dist2(p.pos, ball.pos);
    const dCand = dist2(cand.pos, ball.pos);
    if ((p.isGK && dMe > 20) || (dMe > 9 && dMe - dCand > 7)) {
      this.switchTo(cand);
      this.switchCooldown = 1.5;
    }
  }

  // ==============================================================
  //  COUPS DE PIED ARRETES
  // ==============================================================
  updateSetPiece(dt) {
    const m = this.match;
    const sp = m.setPiece;
    const p = this.player;
    const b = this.input.buttons;
    const dir = this.worldDir();
    p.stop();

    // le joystick oriente la visée
    if (dir.amount > 0.25) this.aim = { x: dir.x, z: dir.z };
    p.heading = Math.atan2(this.aim.x, this.aim.z);
    const aimDir = { x: this.aim.x, z: this.aim.z, amount: 1 };

    if (sp.type === 'throw') {
      if (b.pass.released || b.action.pressed || b.shoot.released) {
        const mate = this.pickPassTarget(aimDir, false) || this.pickPassTarget(aimDir, true);
        const pt = mate ? mate.pos : { x: p.pos.x + this.aim.x * 10, z: p.pos.z + this.aim.z * 10 };
        m.throwIn(p, pt, mate);
        if (mate) this.switchTo(mate);
      }
      return;
    }
    if (sp.type === 'kickoff') {
      if (b.pass.released || b.shoot.released || b.action.pressed) {
        const partner = this.team.kickoffPartner();
        A.groundPass(m, p, partner.pos, partner);
        this.switchTo(partner);
      }
      return;
    }

    if (b.shoot.pressed) { this.charging = true; this.charge = 0; }
    if (this.charging) {
      this.charge = clamp(this.charge + dt / 0.9, 0, 1);
      if (b.shoot.released) {
        // point visé sur la ligne de but dans la direction de la flèche
        const gx = this.team.attackGoalX;
        const t = (gx - m.ball.pos.x) / (this.aim.x || 1e-3);
        const aimZ = t > 0 ? m.ball.pos.z + this.aim.z * t : 0;
        const placed = b.shoot.held < TAP || sp.type === 'freekick';
        A.shoot(m, p, { power: placed ? Math.max(0.35, this.charge) : this.charge, placed, aimZ });
        this.charging = false;
        this.charge = 0;
      }
      return;
    }
    // ballon arrêté : le tireur n'en est pas "propriétaire", d'où volley = true
    if (b.pass.released) this.doPass(aimDir, b.pass.held >= 0.3, true);
    else if (b.action.pressed) this.doPass(aimDir, true, true);
  }

  // penalty pour mon équipe : viser puis frapper
  updatePenalty(dt) {
    const m = this.match;
    const p = this.player;
    const b = this.input.buttons;
    const sp = m.setPiece;
    if (m.state === 'shootkick') { this.charging = false; return; }   // tir déjà parti
    if (sp.taker !== p) this.switchTo(sp.taker);
    p.stop();
    const gw = PITCH.goalHalfWidth;
    // visée : position du joystick sur le but (vue de derrière le tireur)
    const dir = this.worldDir();
    if (dir.amount > 0.1) {
      this.penaltyAim.z = clamp(dir.z * dir.amount, -1, 1) * (gw - 0.3);
    }
    this.penaltyAim.y = clamp(1.1 - this.input.moveY * 0.95, 0.25, 2.2);

    if (b.shoot.pressed) { this.charging = true; this.charge = 0; }
    if (this.charging) {
      this.charge = clamp(this.charge + dt / 0.9, 0, 1);
      if (b.shoot.released) {
        const power = this.charge;
        A.shoot(m, p, { power, placed: power < 0.45, aimZ: this.penaltyAim.z, aimY: this.penaltyAim.y });
        m.penaltyGK(this.team.opponent.gk, Math.sign(this.penaltyAim.z) || 1);
        this.charging = false;
        this.charge = 0;
      }
    }
  }

  // penalty contre moi : je contrôle le gardien
  updatePenaltySave() {
    const p = this.player;
    const b = this.input.buttons;
    p.stop();
    const dir = this.worldDir();
    const lk = this.match.ball.lastKick;
    const kicked = lk && lk.type === 'shot' && lk.time >= this.match.setPiece.startTime;
    if (p.free && (b.pass.pressed || b.shoot.pressed || b.action.pressed || (kicked && dir.amount > 0.3))) {
      this.gkDive(dir);
    }
  }
}
