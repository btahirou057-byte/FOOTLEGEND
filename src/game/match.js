import * as THREE from 'three';
import { PITCH, DIFFICULTY, BALL_RADIUS } from '../config.js';
import { clamp, rand, chance, dist2, pick } from '../utils.js';
import { Ball } from './ball.js';
import { Team } from './team.js';
import { TeamAI } from './ai.js';
import * as A from './actions.js';

// =====================================================================
//  MATCH : règles, arbitre, coups de pied arrêtés, chronomètre, stats
// =====================================================================

const tmp = new THREE.Vector3();
const R = BALL_RADIUS;

export class Match {
  constructor({ homeDef, awayDef, humanSide = 'home', formation = '4-3-3', aiFormation = '4-3-3', settings, knockout = false }) {
    this.settings = settings;
    this.knockout = knockout;      // match à élimination directe : tirs au but si égalité
    this.shootout = null;
    this.level = DIFFICULTY[settings.difficulty] || DIFFICULTY.normal;

    this.home = new Team(homeDef, 'home', humanSide === 'home' ? formation : aiFormation, humanSide === 'home');
    this.away = new Team(awayDef, 'away', humanSide === 'away' ? formation : aiFormation, humanSide === 'away');
    this.home.opponent = this.away;
    this.away.opponent = this.home;
    this.teams = [this.home, this.away];
    this.humanTeam = humanSide === 'home' ? this.home : this.away;

    this.ball = new Ball();
    this.ais = {
      home: new TeamAI(this, this.home, this.home.human ? DIFFICULTY.normal : this.level),
      away: new TeamAI(this, this.away, this.away.human ? DIFFICULTY.normal : this.level)
    };

    this.halfLength = settings.halfMinutes * 60;   // secondes réelles
    this.half = 1;
    this.time = 0;
    this.dt = 1 / 60;
    this.state = 'prekick';
    this.stateTime = 0;
    this.setPiece = null;
    this.firstKickoff = 'home';
    this.listeners = {};
    this.events = [];          // journal (buts, cartons) pour l'écran final
    this.human = null;         // contrôleur du joueur humain
    this.paused = false;

    this.referee = { pos: new THREE.Vector3(0, 0, -8), vel: new THREE.Vector3(), heading: 0, card: null };
  }

  get players() { return [...this.home.players, ...this.away.players]; }

  // ---------- événements (commentaires, sons, interface) ----------
  on(name, fn) { (this.listeners[name] ||= []).push(fn); }
  emit(name, data = {}) { (this.listeners[name] || []).forEach(fn => fn(data)); }

  stats(team) { return team.stats; }

  // multiplicateur de stats selon la difficulté (équipe de l'IA seulement)
  statFactor(p) { return p.team.human ? 1 : this.level.stat; }

  // minute affichée
  get minute() {
    return Math.min((this.half - 1) * 45 + (this.time / this.halfLength) * 45, this.half * 45);
  }

  // ==============================================================
  start() {
    this.kickoff(this.firstKickoff);
    this.emit('start', {});
  }

  // ---------- coup d'envoi ----------
  kickoff(side) {
    const kicking = side === 'home' ? this.home : this.away;
    this.ball.reset(0, 0);
    this.ball.lastTouch = null;
    this.ball.lastKick = null;
    for (const team of this.teams) {
      for (const p of team.players) {
        if (p.sentOff) continue;
        team.kickoffSpot(p, team === kicking, tmp);
        this.place(p, tmp.x, tmp.z, team.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      }
    }
    const taker = kicking.kickoffTaker();
    this.setPiece = { type: 'kickoff', team: kicking, taker, spot: { x: 0, z: 0 }, wait: rand(1.2, 1.8), startTime: this.ball.time };
    this.setState('setpiece');
    this.emit('fade');
    this.emit('kickoff', { team: kicking, half: this.half });
    if (this.human) this.human.onSetPiece(this.setPiece);
  }

  place(p, x, z, heading) {
    p.pos.set(x, 0, z);
    p.vel.set(0, 0, 0);
    p.desired.set(0, 0, 0);
    p.action = null;
    if (heading !== undefined) p.heading = heading;
  }

  setState(s) {
    this.state = s;
    this.stateTime = 0;
  }

  // ==============================================================
  //  BOUCLE PRINCIPALE
  // ==============================================================
  update(dt) {
    if (this.paused) return;
    this.dt = dt;
    this.stateTime += dt;

    if (this.state === 'fulltime') return;

    // chronomètre
    const waitingKickoff = this.state === 'setpiece' && this.setPiece && this.setPiece.type === 'kickoff';
    if (this.state !== 'halftime' && this.state !== 'prekick' && !waitingKickoff && !this.shootout) {
      this.time += dt;
    }

    // joueur humain, puis IA
    if (this.human) this.human.update(dt);
    if (this.state === 'play' || this.state === 'dead') {
      this.ais.home.update(dt);
      this.ais.away.update(dt);
    } else if (this.state === 'setpiece') {
      this.updateSetPieceAI(dt);
    }

    // physique des joueurs
    const ball = this.ball;
    for (const p of this.players) p.update(dt, ball.owner === p);
    this.separatePlayers();

    // ballon
    if (ball.owner && (ball.owner.sentOff || (ball.owner.action &&
        ['fall', 'stunned', 'slide', 'dive'].includes(ball.owner.action.name)))) {
      ball.owner = null;
    }
    // avant un coup de pied arrêté, le ballon reste posé sur son point
    if (this.state === 'setpiece' && !this.setPieceKicked()) {
      ball.time += dt;
      ball.vel.set(0, 0, 0);
      ball.events.length = 0;
    } else {
      ball.update(dt);
    }
    for (const e of ball.events) {
      if (e === 'post' || e === 'bar') this.emit('woodwork', { type: e });
    }

    if (this.state === 'play') {
      this.updatePlay(dt);
    } else if (this.state === 'setpiece') {
      this.updateSetPiece(dt);
    } else if (this.state === 'dead') {
      if (this.stateTime > this.deadDuration) this.afterDead();
    } else if (this.state === 'halftime') {
      if (this.stateTime > 3) this.secondHalf();
    } else if (this.state === 'shootkick') {
      this.updateShootoutKick(dt);
    } else if (this.state === 'shootwait') {
      if (this.stateTime > 2.2) this.nextShootoutKick();
    }

    this.updateReferee(dt);
    // l'état a pu changer pendant ce pas (coup de pied arrêté joué, sortie...) :
    // le contexte affiché du joueur humain doit suivre
    if (this.human) this.human.context = this.human.computeContext();

    // fin de mi-temps / de match (pas pendant une action dangereuse)
    if (!this.shootout && this.time >= this.halfLength && (this.state === 'play' || this.state === 'setpiece')) {
      const danger = ball.owner && Math.abs(ball.owner.team.attackGoalX - ball.pos.x) < 25;
      if (!danger || this.time > this.halfLength + 8) this.endHalf();
    }
  }

  // ---------- jeu en cours ----------
  updatePlay(dt) {
    const ball = this.ball;

    // possession
    if (ball.owner) ball.owner.team.stats.possession += dt;
    else this.claimBall();

    // glissades et arrêts du gardien
    for (const p of this.players) {
      if (p.action && p.action.name === 'slide') A.resolveSlide(this, p);
    }
    if (this.state !== 'play') return;
    this.goalkeeperSaves();

    // sorties de balle et buts
    this.checkBallOut();
  }

  // un joueur prend le contrôle du ballon libre
  claimBall() {
    const ball = this.ball;
    let best = null;
    let bestD = Infinity;
    // le ballon vient d'être frappé : il quitte le pied avant d'être jouable
    if (ball.lastKick && ball.time - ball.lastKick.time < 0.12) return;
    for (const p of this.players) {
      if (p.sentOff || !p.free || p.touchCooldown > 0) continue;
      const d = dist2(p.pos, ball.pos);
      const inOwnBox = p.isGK && this.inPenaltyBox(p.team, ball.pos);
      const reach = inOwnBox ? 1.15 : 0.8;
      const maxY = inOwnBox ? 2.5 : 0.75;
      if (d > reach || ball.pos.y > maxY) continue;
      // amorti : un ballon trop rapide est mal contrôlé
      const rel = Math.hypot(ball.vel.x - p.vel.x, ball.vel.z - p.vel.z);
      const limit = inOwnBox ? 24 : 11 + p.stats.dribbling * 0.08;
      if (rel > limit) {
        if (d < 0.6 && !inOwnBox) {
          // déviation
          ball.vel.multiplyScalar(0.45);
          ball.vel.x += rand(-2, 2);
          ball.vel.z += rand(-2, 2);
          ball.lastTouch = p;
          p.touchCooldown = 0.25;
        }
        continue;
      }
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best) this.giveBall(best);
  }

  // le joueur prend possession (statistiques de passe, gardien qui capte)
  giveBall(best) {
    const ball = this.ball;
    const prev = ball.lastKick;
    // passe réussie ?
    if (prev && (prev.type === 'pass' || prev.type === 'lob' || prev.type === 'cross')) {
      if (best.team === prev.player.team && best !== prev.player) {
        best.team.stats.passesOk++;
        prev.player.matchStats.passesOk++;
      } else if (best.team !== prev.player.team) {
        this.emit('interception', { player: best });
      }
    }
    ball.take(best);
    if (best.isGK && this.inPenaltyBox(best.team, ball.pos)) {
      best.startAction('catch');
    }
    this.emit('possession', { player: best });
  }

  inPenaltyBox(team, pos) {
    const gx = team.ownGoalX;
    return Math.abs(pos.x - gx) < PITCH.boxDepth && Math.abs(pos.z) < PITCH.boxHalfWidth;
  }

  // arrêts des gardiens
  goalkeeperSaves() {
    const ball = this.ball;
    if (ball.owner || !ball.lastKick) return;
    const lk = ball.lastKick;
    if (lk.type !== 'shot' && lk.type !== 'header') return;
    for (const team of this.teams) {
      const gk = team.gk;
      if (gk.sentOff || lk.player.team === team || gk.ai.saveTried === lk) continue;
      if (!this.inPenaltyBox(team, ball.pos)) continue;
      const diving = gk.action && gk.action.name === 'dive';
      let cx = gk.pos.x;
      let cz = gk.pos.z;
      if (diving) {
        // corps à l'horizontale : centre décalé vers le côté du plongeon
        cx += gk.action.data.dir.x * 0.6;
        cz += gk.action.data.dir.z * 0.6;
      }
      const reachH = diving ? 1.25 : 0.9;
      const reachY = diving ? (gk.action.data.high ? 2.5 : 1.7) : 2.45;
      const d = Math.hypot(ball.pos.x - cx, ball.pos.z - cz);
      if (d > reachH || ball.pos.y > reachY) continue;

      gk.ai.saveTried = lk;
      const speed = ball.speed;
      let p = 0.6 + gk.stats.goalkeeping / 230 - (speed - 15) * 0.022 + (diving ? 0 : 0.12);
      p += clamp(((lk.dist || 12) - 16) / 40, 0, 0.25);      // frappe lointaine : le gardien a le temps
      p -= Math.max(0, d - 0.6) * 0.25;
      p *= this.statFactor(gk);
      if (gk.controlled) p += 0.05;
      if (!chance(clamp(p, 0.08, 0.95))) continue;

      team.stats.saves++;
      gk.matchStats.saves++;
      lk.player.team.stats.onTarget++;
      if (speed < 19 && chance(0.6)) {
        ball.take(gk);
        gk.startAction('catch');
        this.emit('save', { gk, caught: true, shooter: lk.player });
      } else {
        // parade : ballon repoussé
        const out = -Math.sign(team.ownGoalX);
        ball.kick(gk, tmp.set(out * rand(4, 8), rand(2, 5), ball.vel.z * 0.3 + rand(-6, 6)), null, 'save');
        this.emit('save', { gk, caught: false, shooter: lk.player });
      }
      return;
    }
  }

  // ---------- sorties de balle ----------
  checkBallOut() {
    const ball = this.ball;
    const p = ball.pos;

    // ballon conduit au-delà de la ligne de but
    if (!ball.crossedLine && Math.abs(p.x) > PITCH.halfL) {
      ball.crossedLine = Math.sign(p.x);
      ball.inNet = Math.abs(p.z) < PITCH.goalHalfWidth && p.y < PITCH.goalHeight;
      ball.owner = null;
    }

    // but ou sortie derrière la ligne de but
    if (ball.crossedLine) {
      const side = ball.crossedLine;
      const attacking = this.teams.find(t => t.dir === side);
      const defending = attacking.opponent;
      if (ball.inNet) {
        this.goal(attacking);
      } else {
        const last = ball.lastTouch;
        const wasShot = ball.lastKick && (ball.lastKick.type === 'shot' || ball.lastKick.type === 'header');
        if (wasShot) this.emit('miss', { player: ball.lastKick.player });
        if (last && last.team === defending) {
          this.stop('corner', attacking, 1.2, { side: Math.sign(p.z) || 1, x: side * PITCH.halfL });
        } else {
          this.stop('goalkick', defending, 1.2, { side: Math.sign(p.z) || 1 });
        }
      }
      return;
    }

    // touche
    if (Math.abs(p.z) > PITCH.halfW + R) {
      ball.owner = null;
      const last = ball.lastTouch;
      const team = last ? last.team.opponent : this.home;
      this.stop('throw', team, 1.0, {
        x: clamp(p.x, -PITCH.halfL + 1, PITCH.halfL - 1),
        z: Math.sign(p.z) * PITCH.halfW
      });
    }
  }

  // arrêt de jeu puis coup de pied arrêté
  stop(type, team, delay, spot) {
    this.setState('dead');
    this.deadDuration = delay;
    this.pending = { type, team, spot };
    if (type !== 'goal') this.emit('whistle', { short: true });
    this.emit(type === 'goalkick' ? 'goalkick' : type, { team });
  }

  afterDead() {
    const pd = this.pending;
    this.pending = null;
    if (!pd) { this.setState('play'); return; }
    if (pd.type === 'goal') {
      this.kickoff(pd.team.side);
      return;
    }
    if (pd.type === 'halftime') {
      this.setState('halftime');
      this.emit('halftime', {});
      return;
    }
    if (pd.type === 'fulltime') {
      if (this.knockout && this.home.score === this.away.score) this.startShootout();
      else this.finish();
      return;
    }
    this.startSetPiece(pd.type, pd.team, pd.spot);
  }

  // ---------- but ----------
  goal(team) {
    const ball = this.ball;
    const scorer = ball.lastTouch;
    const own = scorer && scorer.team !== team;
    team.score++;
    if (scorer && !own) {
      scorer.matchStats.goals++;
      team.stats.onTarget++;
    }
    this.events.push({ type: 'goal', minute: Math.ceil(this.minute), team: team.side, name: scorer ? scorer.name : '?', own });
    this.emit('goal', { team, scorer, own });
    this.emit('whistle', { short: false });

    // célébration
    if (scorer && !own && !scorer.sentOff) scorer.startAction('celebrate');
    this.setState('dead');
    this.deadDuration = 3.6;
    this.pending = { type: 'goal', team: team.opponent };
  }

  // ---------- fautes et cartons ----------
  foul(offender, victim, { behind, slide }) {
    if (this.state !== 'play') return;
    const team = offender.team;
    team.stats.fouls++;
    offender.matchStats.fouls++;
    victim.startAction('fall');
    if (this.ball.owner === victim) this.ball.owner = null;

    // occasion de but nette : dernier défenseur
    const vt = victim.team;
    const toGoal = Math.abs(vt.attackGoalX - victim.pos.x);
    let lastMan = toGoal < 35;
    if (lastMan) {
      for (const d of team.field) {
        if (d === offender) continue;
        if (Math.abs(team.ownGoalX - d.pos.x) < toGoal) { lastMan = false; break; }
      }
    }

    let card = null;
    const r = Math.random();
    if (lastMan) card = (slide || behind) && r < 0.6 ? 'red' : 'yellow';   // annulation d'une occasion nette
    else if (slide && behind) card = r < 0.04 ? 'red' : r < 0.45 ? 'yellow' : null;
    else if (slide) card = r < 0.12 ? 'yellow' : null;
    else if (behind) card = r < 0.12 ? 'yellow' : null;
    if (card === 'yellow' && offender.yellow >= 1) card = 'red2';

    const inBox = this.inPenaltyBox(team, victim.pos);
    this.emit('foul', { offender, victim, card, penalty: inBox });
    this.emit('whistle', { short: true });

    if (card) {
      if (card === 'yellow') { offender.yellow++; team.stats.yellow++; }
      else { team.stats.red++; offender.yellow++; }
      this.referee.card = { type: card === 'yellow' ? 'yellow' : 'red', t: 0 };
      this.events.push({ type: card === 'yellow' ? 'yellow' : 'red', minute: Math.ceil(this.minute), team: team.side, name: offender.name });
      this.emit('card', { player: offender, type: card });
      if (card !== 'yellow') this.sendOff(offender);
    }

    this.setState('dead');
    this.deadDuration = card ? 2.6 : 1.8;
    if (inBox) {
      this.pending = { type: 'penalty', team: vt, spot: null };
    } else {
      this.pending = { type: 'freekick', team: vt, spot: { x: victim.pos.x, z: victim.pos.z } };
    }
  }

  sendOff(p) {
    p.sentOff = true;
    p.pos.set(0, -50, PITCH.halfW + 8);
    if (this.ball.owner === p) this.ball.owner = null;
    if (p.controlled && this.human) this.human.switchTo(this.human.bestCandidate());
  }

  // ==============================================================
  //  COUPS DE PIED ARRETES
  // ==============================================================
  startSetPiece(type, team, spot, forcedTaker = null) {
    const ball = this.ball;
    const opp = team.opponent;
    const gw = PITCH.goalHalfWidth;
    let taker;
    let bx;
    let bz;

    if (type === 'corner') {
      bx = spot.x - Math.sign(spot.x) * 0.5;
      bz = spot.side * (PITCH.halfW - 0.5);
      taker = this.bestBy(team.field, p => p.stats.passing - dist2(p.pos, { x: bx, z: bz }) * 0.5);
      this.arrangeCorner(team, bx);
      team.stats.corners++;
    } else if (type === 'goalkick') {
      bx = team.ownGoalX + team.dir * PITCH.smallBoxDepth;
      bz = spot.side * 4;
      taker = team.gk;
      for (const o of opp.field) {
        if (this.inPenaltyBox(team, o.pos)) {
          this.place(o, team.ownGoalX + team.dir * (PITCH.boxDepth + 3), clamp(o.pos.z, -20, 20));
        }
      }
    } else if (type === 'throw') {
      bx = spot.x;
      bz = spot.z;
      taker = this.bestBy(team.field, p => -dist2(p.pos, spot));
    } else if (type === 'freekick') {
      bx = clamp(spot.x, -PITCH.halfL + 1, PITCH.halfL - 1);
      bz = clamp(spot.z, -PITCH.halfW + 1, PITCH.halfW - 1);
      const near = Math.abs(team.attackGoalX - bx) < 32 && Math.abs(bz) < 22;
      taker = near
        ? this.bestBy(team.field, p => p.stats.shooting + p.stats.passing)
        : this.bestBy(team.field, p => -dist2(p.pos, { x: bx, z: bz }));
      this.keepDistance(opp, bx, bz);
      if (near) this.buildWall(opp, bx, bz);
    } else if (type === 'penalty') {
      const gx = team.attackGoalX;
      bx = gx - team.dir * PITCH.penaltySpot;
      bz = 0;
      taker = forcedTaker || this.bestBy(team.field, p => p.stats.shooting);
      this.arrangePenalty(team, bx);
    }

    ball.reset(bx, bz);
    ball.lastTouch = null;
    if (type === 'throw') ball.pos.y = 2.1;

    // le tireur se place derrière le ballon
    const toX = team.attackGoalX - bx;
    const toZ = (type === 'throw' ? 0 : -bz * 0.3);
    const l = Math.hypot(toX, toZ) || 1;
    const back = type === 'throw' ? 0.2 : 0.9;
    this.place(taker, bx - (toX / l) * back, bz - (toZ / l) * back + (type === 'throw' ? Math.sign(bz) * 0.4 : 0),
      Math.atan2(toX, toZ));

    this.setPiece = {
      type, team, taker, spot: { x: bx, z: bz },
      wait: type === 'penalty' ? 1.5 : rand(1.0, 1.8),
      startTime: ball.time
    };
    this.setState('setpiece');
    if (type === 'penalty' || type === 'corner' || type === 'goalkick' || type === 'freekick') this.emit('fade');
    this.emit('setpiece', this.setPiece);
    if (this.human) this.human.onSetPiece(this.setPiece);
  }

  bestBy(list, score) {
    return list.reduce((a, b) => (score(b) > score(a) ? b : a));
  }

  keepDistance(team, bx, bz) {
    for (const o of team.active) {
      const d = Math.hypot(o.pos.x - bx, o.pos.z - bz);
      if (d < PITCH.centerRadius) {
        const k = PITCH.centerRadius / (d || 1);
        this.place(o, bx + (o.pos.x - bx) * k, bz + (o.pos.z - bz) * k);
      }
    }
  }

  // mur de défenseurs à 9,15 m
  buildWall(team, bx, bz) {
    const gx = team.ownGoalX;
    const dx = gx - bx;
    const dz = -bz;
    const l = Math.hypot(dx, dz) || 1;
    const ux = dx / l;
    const uz = dz / l;
    const n = Math.abs(gx - bx) < 22 ? 4 : 3;
    const wall = team.field.slice().sort((a, b) => dist2(a.pos, { x: bx, z: bz }) - dist2(b.pos, { x: bx, z: bz })).slice(0, n);
    wall.forEach((p, i) => {
      const off = (i - (n - 1) / 2) * 0.62;
      this.place(p, bx + ux * PITCH.centerRadius - uz * off, bz + uz * PITCH.centerRadius + ux * off, Math.atan2(-ux, -uz));
      p.ai.wall = true;
    });
  }

  arrangeCorner(team, cornerX) {
    const opp = team.opponent;
    const gx = Math.sign(cornerX) * PITCH.halfL;
    const inward = -Math.sign(gx);
    const attackSpots = [[7, -3], [9, 2], [11, -1], [6, 5], [13, 6]];
    const defendSpots = [[5, -2], [6, 2], [8, 0], [7, -5], [9, 4], [4, 5]];
    const attackers = team.field.slice().sort((a, b) => b.stats.physical - a.stats.physical);
    attackers.slice(0, attackSpots.length).forEach((p, i) => {
      const [d, z] = attackSpots[i];
      this.place(p, gx + inward * d, z, Math.atan2(gx - p.pos.x, -p.pos.z));
    });
    opp.field.slice(0, defendSpots.length).forEach((p, i) => {
      const [d, z] = defendSpots[i];
      this.place(p, gx + inward * d, z);
    });
    this.place(opp.gk, gx + inward * 0.6, 0);
  }

  arrangePenalty(team, bx) {
    const opp = team.opponent;
    const gx = team.attackGoalX;
    const edge = gx - team.dir * (PITCH.boxDepth + 1.5);
    let i = 0;
    for (const p of [...team.active, ...opp.active]) {
      if (p === opp.gk) continue;
      this.place(p, edge - team.dir * (i % 3), -14 + (i * 2.3) % 28);
      i++;
    }
    this.place(opp.gk, gx - team.dir * 0.2, 0, team.dir > 0 ? -Math.PI / 2 : Math.PI / 2);
    void bx;
  }

  // pendant l'attente : l'IA se replace, le tireur IA joue
  updateSetPieceAI(dt) {
    const sp = this.setPiece;
    const ball = this.ball;
    for (const team of this.teams) {
      for (const p of team.active) {
        if (p.controlled || p === sp.taker) continue;
        if (sp.type === 'penalty' || sp.type === 'kickoff' || sp.type === 'corner' || p.ai.wall) {
          p.stop();
          p.lookAt(ball.pos.x, ball.pos.z);
          continue;
        }
        const phase = team === sp.team ? 'attack' : 'defend';
        team.formationSpot(p, ball.pos, phase, tmp);
        if (p.isGK) tmp.set(team.ownGoalX + team.dir * 1.2, 0, clamp(ball.pos.z * 0.1, -2, 2));
        // les adversaires respectent la distance
        if (team !== sp.team) {
          const d = Math.hypot(tmp.x - ball.pos.x, tmp.z - ball.pos.z);
          if (d < PITCH.centerRadius) {
            const k = PITCH.centerRadius / (d || 1);
            tmp.x = ball.pos.x + (tmp.x - ball.pos.x) * k;
            tmp.z = ball.pos.z + (tmp.z - ball.pos.z) * k;
          }
        }
        p.moveTo(tmp.x, tmp.z, 0.6);
        p.lookAt(ball.pos.x, ball.pos.z);
      }
    }
    if (!sp.taker.controlled) {
      sp.taker.stop();
      sp.taker.lookAt(sp.team.attackGoalX, 0);
    }
    void dt;
  }

  setPieceKicked() {
    const sp = this.setPiece;
    const lk = this.ball.lastKick;
    return !!(sp && lk && lk.player === sp.taker && lk.time >= sp.startTime);
  }

  updateSetPiece(dt) {
    const sp = this.setPiece;

    // ballon joué : le jeu reprend
    if (this.setPieceKicked()) {
      if (this.shootout) this.setState('shootkick');
      else this.endSetPiece();
      return;
    }

    // tireur de l'IA (ou tireur humain trop lent)
    sp.wait -= dt;
    const humanTaker = sp.taker.controlled;
    if ((!humanTaker && sp.wait <= 0) || (humanTaker && this.stateTime > 10)) {
      this.aiTakeSetPiece(sp);
    }
  }

  endSetPiece() {
    for (const p of this.players) p.ai.wall = false;
    if (this.setPiece.type === 'penalty') this.penaltyKicked = true;
    this.setPiece = null;
    this.setState('play');
  }

  aiTakeSetPiece(sp) {
    const team = sp.team;
    const taker = sp.taker;
    const ai = this.ais[team.side];
    this.ball.pos.y = Math.max(this.ball.pos.y, R);

    switch (sp.type) {
      case 'kickoff': {
        const partner = team.kickoffPartner() || team.field.find(p => p !== taker);
        A.groundPass(this, taker, partner.pos, partner);
        break;
      }
      case 'penalty': {
        const side = chance(0.5) ? 1 : -1;
        A.shoot(this, taker, { power: rand(0.55, 0.85), placed: chance(0.4), aimZ: side * rand(1.5, 3.2), aimY: rand(0.3, 1.6) });
        this.penaltyGK(team.opponent.gk, side);
        break;
      }
      case 'freekick': {
        const gDist = Math.abs(team.attackGoalX - this.ball.pos.x);
        if (gDist < 30 && Math.abs(this.ball.pos.z) < 20 && chance(0.7)) {
          const side = chance(0.5) ? 1 : -1;
          A.shoot(this, taker, { power: 0.6, placed: true, aimZ: side * rand(2, 3.2), aimY: rand(1.5, 2.2) });
        } else {
          const best = ai.bestPassTarget(taker, true);
          if (best) (best.long ? A.lobPass : A.groundPass)(this, taker, best.player.pos, best.player);
          else A.clearance(this, taker);
        }
        break;
      }
      case 'corner': {
        const targets = team.field.filter(p => p !== taker && Math.abs(team.attackGoalX - p.pos.x) < 16);
        const m = targets.length ? pick(targets) : null;
        A.lobPass(this, taker, m ? m.pos : { x: team.attackGoalX - team.dir * 8, z: 0 }, m, 'centre');
        break;
      }
      case 'throw': {
        const best = ai.bestPassTarget(taker, false);
        const target = best ? best.player : team.field.find(p => p !== taker);
        this.throwIn(taker, target.pos, target);
        break;
      }
      case 'goalkick':
      default: {
        const best = ai.bestPassTarget(taker, true);
        if (best && !best.long && chance(0.5)) A.groundPass(this, taker, best.player.pos, best.player);
        else A.clearance(this, taker);
      }
    }
  }

  // touche : lancer à deux mains
  throwIn(taker, target, receiver) {
    const ball = this.ball;
    const d = dist2(ball.pos, target);
    const flight = clamp(0.5 + d * 0.04, 0.6, 1.3);
    Ball.lobVelocity(ball.pos, { x: target.x, z: target.z, y: 0.6 }, flight, tmp);
    ball.kick(taker, tmp, null, 'pass');
    ball.lastKick.target = receiver;
    taker.startAction('throw');
    this.onPass(taker, receiver, 'touche');
  }

  // plongeon du gardien sur penalty (IA)
  penaltyGK(gk, realSide) {
    if (gk.controlled) return;
    const guessRight = chance(0.38 + gk.stats.goalkeeping / 500);
    const side = guessRight ? realSide : (chance(0.3) ? 0 : -realSide);
    if (side === 0) return;
    gk.startAction('dive', { dir: { x: 0, z: side }, speed: 6.5, high: chance(0.4), delay: 0 });
    gk.ai.saveTried = null;
  }

  // ---------- fin de mi-temps / de match ----------
  endHalf() {
    if (this.half === 1) {
      this.setState('dead');
      this.deadDuration = 1.6;
      this.pending = { type: 'halftime' };
      this.emit('whistle', { short: false, triple: false });
      this.emit('halftimeWhistle', {});
    } else {
      this.setState('dead');
      this.deadDuration = 2;
      this.pending = { type: 'fulltime' };
      this.emit('whistle', { short: false, triple: true });
    }
    this.time = this.halfLength;
  }

  secondHalf() {
    this.half = 2;
    this.time = 0;
    for (const t of this.teams) t.dir *= -1;
    this.kickoff(this.firstKickoff === 'home' ? 'away' : 'home');
  }

  // ==============================================================
  //  TIRS AU BUT (match à élimination directe terminé sur un nul)
  // ==============================================================
  startShootout() {
    const order = team => team.active.filter(p => !p.isGK)
      .sort((a, b) => b.stats.shooting - a.stats.shooting);
    this.shootout = {
      kicks: { home: [], away: [] },
      order: { home: order(this.home), away: order(this.away) },
      turn: 'home',
      winner: null
    };
    this.emit('shootoutStart', this.shootout);
    this.emit('whistle', { short: false });
    this.nextShootoutKick(true);
  }

  // résultat acquis ? (5 tirs chacun, puis mort subite)
  shootoutDecided() {
    const so = this.shootout;
    const h = so.kicks.home;
    const a = so.kicks.away;
    const goals = l => l.filter(Boolean).length;
    const gh = goals(h);
    const ga = goals(a);
    if (h.length <= 5 && a.length <= 5) {
      if (gh + (5 - h.length) < ga) return 'away';
      if (ga + (5 - a.length) < gh) return 'home';
      if (h.length === 5 && a.length === 5 && gh !== ga) return gh > ga ? 'home' : 'away';
      return null;
    }
    if (h.length === a.length && gh !== ga) return gh > ga ? 'home' : 'away';
    return null;
  }

  nextShootoutKick(first = false) {
    const so = this.shootout;
    if (!first) {
      const w = this.shootoutDecided();
      if (w) {
        so.winner = w;
        this.emit('whistle', { short: false, triple: true });
        this.finish();
        return;
      }
    }
    const team = so.turn === 'home' ? this.home : this.away;
    const list = so.order[so.turn];
    const taker = list[so.kicks[so.turn].length % list.length];
    for (const p of this.players) { p.action = null; p.stun = 0; }
    this.startSetPiece('penalty', team, null, taker);
  }

  // ballon frappé : but, arrêt ou raté ?
  updateShootoutKick(dt) {
    const so = this.shootout;
    const ball = this.ball;
    const sp = this.setPiece;
    const team = sp.team;
    const gk = team.opponent.gk;
    if (!gk.controlled) this.ais[team.opponent.side].updateGK(gk, dt);
    this.goalkeeperSaves();
    const gx = team.attackGoalX;
    let result = null;
    if (Math.abs(ball.pos.x) > PITCH.halfL) {
      const inNet = ball.inNet || (Math.abs(ball.pos.z) < PITCH.goalHalfWidth && ball.pos.y < PITCH.goalHeight);
      result = inNet && Math.sign(ball.pos.x) === Math.sign(gx) ? 'goal' : 'miss';
    } else if (ball.owner === gk) {
      result = 'save';
    } else if (this.stateTime > 0.4 && (ball.speed < 1.5 || (ball.vel.x * Math.sign(gx) < 0 && this.stateTime > 0.6))) {
      result = ball.lastKick && ball.lastKick.type === 'save' ? 'save' : 'miss';
    } else if (this.stateTime > 4) {
      result = 'miss';
    } else if (Math.abs(ball.pos.z) > PITCH.halfW) {
      result = 'miss';
    }
    if (!result) return;
    const scored = result === 'goal';
    so.kicks[so.turn].push(scored);
    if (scored) sp.taker.startAction('celebrate');
    this.emit('shootoutKick', { team, taker: sp.taker, result, kicks: so.kicks });
    if (scored) this.emit('whistle', { short: true });
    so.turn = so.turn === 'home' ? 'away' : 'home';
    this.setState('shootwait');
  }

  finish() {
    this.setState('fulltime');
    const total = this.home.stats.possession + this.away.stats.possession || 1;
    this.emit('fulltime', {
      home: this.home, away: this.away,
      possession: Math.round((this.home.stats.possession / total) * 100),
      events: this.events,
      shootout: this.shootout,
      motm: this.manOfTheMatch()
    });
  }

  // vainqueur du match ('home', 'away' ou null pour un nul)
  get winnerSide() {
    if (this.home.score !== this.away.score) return this.home.score > this.away.score ? 'home' : 'away';
    return this.shootout ? this.shootout.winner : null;
  }

  manOfTheMatch() {
    let winner = this.home.score >= this.away.score ? this.home : this.away;
    if (this.shootout && this.shootout.winner) winner = this.shootout.winner === 'home' ? this.home : this.away;
    const score = p => p.matchStats.goals * 4 + p.matchStats.saves * 1.5 + p.matchStats.tackles * 0.6 +
      p.matchStats.passesOk * 0.12 + p.matchStats.shots * 0.3 - (p.sentOff ? 5 : 0);
    return winner.players.reduce((a, b) => (score(b) > score(a) ? b : a));
  }

  // ---------- arbitre : suit l'action ----------
  updateReferee(dt) {
    const ref = this.referee;
    const b = this.ball.pos;
    const tx = clamp(b.x - 6, -PITCH.halfL + 8, PITCH.halfL - 8);
    const tz = clamp(b.z - 10, -PITCH.halfW + 3, PITCH.halfW - 3);
    const dx = tx - ref.pos.x;
    const dz = tz - ref.pos.z;
    const d = Math.hypot(dx, dz);
    const sp = d > 1 ? Math.min(7, d * 1.2) : 0;
    ref.vel.set(d > 0 ? (dx / d) * sp : 0, 0, d > 0 ? (dz / d) * sp : 0);
    ref.pos.addScaledVector(ref.vel, dt);
    const lx = b.x - ref.pos.x;
    const lz = b.z - ref.pos.z;
    ref.heading = Math.atan2(lx, lz);
    if (ref.card) {
      ref.card.t += dt;
      if (ref.card.t > 2.5) ref.card = null;
    }
  }

  // les joueurs ne se traversent pas
  separatePlayers() {
    const list = this.players.filter(p => !p.sentOff);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 0.49 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (0.7 - d) * 0.5;
          // le plus costaud pousse un peu plus
          const wa = b.stats.physical / (a.stats.physical + b.stats.physical);
          a.pos.x -= (dx / d) * push * wa * 2;
          a.pos.z -= (dz / d) * push * wa * 2;
          b.pos.x += (dx / d) * push * (1 - wa) * 2;
          b.pos.z += (dz / d) * push * (1 - wa) * 2;
        }
      }
    }
  }

  // ---------- notifications des gestes ----------
  onPass(player, receiver, kind) {
    player.team.stats.passes++;
    player.matchStats.passes++;
    this.emit('pass', { player, receiver, kind });
  }

  onShot(player, distance, headerShot = false) {
    player.team.stats.shots++;
    this.emit('shot', { player, distance, header: headerShot });
  }

  onSave(gk, caught) {
    gk.team.stats.saves++;
    gk.matchStats.saves++;
    this.emit('save', { gk, caught });
  }

  onTackle(tackler, victim, success) {
    this.emit('tackle', { tackler, victim, success });
  }

  onSkill(player) {
    this.emit('skill', { player });
  }
}
