import * as THREE from 'three';
import {
  PITCH, FORMATIONS, KICKOFF_DEPTH, FIRST_INITIALS, SURNAMES, SKIN_TONES, HAIR_COLORS
} from '../config.js';
import { clamp } from '../utils.js';
import { Player } from './player.js';

// =====================================================================
//  EQUIPE : effectif, statistiques, formation et placement
// =====================================================================

// numéros de maillot classiques selon la place dans la formation
const NUMBERS = [1, 2, 4, 5, 3, 8, 6, 10, 7, 9, 11];

// profil des stats selon le poste (écart par rapport au niveau de l'équipe)
const ROLE_PROFILE = {
  GK:  { pace: -25, shooting: -40, passing: -14, dribbling: -30, defending: -20, physical: -4, goalkeeping: 3 },
  DEF: { pace: -6,  shooting: -24, passing: -8,  dribbling: -14, defending: 4,   physical: 2,  goalkeeping: -70 },
  MID: { pace: -3,  shooting: -8,  passing: 4,   dribbling: 1,   defending: -10, physical: -3, goalkeeping: -70 },
  ATT: { pace: 4,   shooting: 4,   passing: -5,  dribbling: 3,   defending: -35, physical: -4, goalkeeping: -70 }
};

// générateur aléatoire reproductible (même effectif à chaque partie)
function seeded(str) {
  let h = 1779033703;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

export class Team {
  constructor(def, side, formationName, human) {
    this.def = def;
    this.side = side;               // 'home' ou 'away'
    this.human = human;             // équipe du joueur humain
    this.dir = side === 'home' ? 1 : -1;   // sens d'attaque (axe X)
    this.formationName = formationName;
    this.opponent = null;
    this.score = 0;
    this.stats = {
      shots: 0, onTarget: 0, passes: 0, passesOk: 0, fouls: 0,
      yellow: 0, red: 0, corners: 0, possession: 0, tackles: 0, saves: 0
    };
    this.players = this.buildSquad();
    this.setFormation(formationName);
  }

  buildSquad() {
    const rnd = seeded(this.def.id);
    const formation = FORMATIONS[this.formationName];
    const used = new Set();
    const players = [];

    formation.forEach((slot, i) => {
      // nom fictif
      let name = this.def.star && this.def.star.index === i ? this.def.star.name : null;
      while (!name || used.has(name)) {
        const initial = FIRST_INITIALS[Math.floor(rnd() * FIRST_INITIALS.length)];
        const surname = SURNAMES[Math.floor(rnd() * SURNAMES.length)];
        name = `${initial}. ${surname}`;
      }
      used.add(name);

      // statistiques
      const prof = ROLE_PROFILE[slot.role];
      const boost = this.def.star && this.def.star.index === i ? this.def.star.boost : 0;
      const stat = (key, extra = 0) =>
        Math.round(clamp(this.def.rating + ((this.def.roleBoost && this.def.roleBoost[slot.role]) || 0) + prof[key] + (rnd() - 0.5) * 10 + extra, 25, 99));
      const stats = {
        pace: stat('pace', boost),
        shooting: stat('shooting', boost),
        passing: stat('passing', boost * 0.5),
        dribbling: stat('dribbling', boost),
        defending: stat('defending'),
        physical: stat('physical'),
        goalkeeping: stat('goalkeeping')
      };

      // apparence
      const look = {
        skin: SKIN_TONES[Math.floor(rnd() * SKIN_TONES.length)],
        hair: HAIR_COLORS[Math.floor(rnd() * HAIR_COLORS.length)],
        hairStyle: Math.floor(rnd() * 5),     // 0 ras, 1 court, 2 touffu, 3 long attaché, 4 crâne rasé
        beard: rnd() < 0.3,
        height: 0.94 + rnd() * 0.12,
        boots: [0x111111, 0xffffff, 0xff3b30, 0x00c2ff, 0xffd60a, 0x39ff14][Math.floor(rnd() * 6)]
      };

      players.push(new Player(this, i, {
        name, number: NUMBERS[i], role: slot.role, stats, look, slot
      }));
    });
    return players;
  }

  setFormation(name) {
    this.formationName = name;
    const formation = FORMATIONS[name];
    // garde le gardien en 0 ; les autres prennent les places dans l'ordre
    this.players.forEach((p, i) => { p.slot = formation[i]; p.role = formation[i].role; p.isGK = p.role === 'GK'; });
  }

  get gk() { return this.players[0]; }
  get active() { return this.players.filter(p => !p.sentOff); }
  get field() { return this.players.filter(p => !p.sentOff && !p.isGK); }

  get ownGoalX() { return -this.dir * PITCH.halfL; }
  get attackGoalX() { return this.dir * PITCH.halfL; }

  // coordonnées "équipe" : along = progression vers le but adverse
  along(x) { return x * this.dir; }
  worldX(along) { return along * this.dir; }

  // ---------- placement en jeu ----------
  // phase : 'attack' (on a le ballon), 'defend', 'loose'
  formationSpot(player, ball, phase, out = new THREE.Vector3()) {
    const slot = player.slot;
    const L = PITCH.length;
    const ballAlong = this.along(ball.x);

    // bloc équipe compact qui suit le ballon : la ligne défensive
    // monte/descend avec le ballon, les autres lignes s'étagent derrière
    // ou devant elle (≈ 25-30 m entre défenseurs et attaquants)
    const attacking = phase === 'attack';
    const defLine = attacking
      ? clamp(ballAlong * 0.6 - 8, -38, 12)
      : clamp(ballAlong * 0.6 - 14, -42, 0);
    const spread = attacking ? 62 : 48;
    let along = defLine + (slot.depth - 0.2) * spread;

    // largeur : plus large en attaque, plus resserré en défense
    const width = PITCH.halfW * (phase === 'attack' ? 0.86 : 0.66);
    let lateral = slot.side * width + ball.z * (phase === 'defend' ? 0.38 : 0.22);

    // limites par poste
    if (slot.role === 'DEF') {
      along = clamp(along, -PITCH.halfL + 7, Math.min(18, ballAlong + 4));
    } else if (slot.role === 'MID') {
      along = clamp(along, -PITCH.halfL + 12, PITCH.halfL - 18);
    } else if (slot.role === 'ATT') {
      // les attaquants ne descendent pas trop bas et restent en jeu
      along = clamp(along, -14, PITCH.halfL - 9);
    }

    lateral = clamp(lateral, -PITCH.halfW + 2, PITCH.halfW - 2);
    along = clamp(along, -PITCH.halfL + 2, PITCH.halfL - 2);
    return out.set(this.worldX(along), 0, lateral);
  }

  // ---------- placement au coup d'envoi ----------
  kickoffSpot(player, kicking, out = new THREE.Vector3()) {
    const slot = player.slot;
    let along = -PITCH.halfL + KICKOFF_DEPTH[slot.role] * PITCH.length;
    let lateral = slot.side * PITCH.halfW * 0.72;

    const kicker = this.kickoffTaker();
    if (kicking && player === kicker) {
      along = -0.45;
      lateral = 0;
    } else if (kicking && player === this.kickoffPartner()) {
      along = -1.5;
      lateral = 5;
    }

    along = Math.min(along, -0.5);
    // l'équipe qui n'engage pas reste hors du rond central
    if (!kicking) {
      const d = Math.hypot(along, lateral);
      if (d < PITCH.centerRadius + 0.6) {
        const k = (PITCH.centerRadius + 0.6) / (d || 1);
        along *= k;
        lateral *= k;
        if (Math.abs(along) < 1) along = -(PITCH.centerRadius + 0.6);
      }
    }
    return out.set(this.worldX(along), 0, lateral);
  }

  // avant-centre : attaquant le plus central
  kickoffTaker() {
    const cands = this.field.filter(p => p.role === 'ATT');
    const list = cands.length ? cands : this.field;
    return list.reduce((a, b) => (Math.abs(b.slot.side) < Math.abs(a.slot.side) ? b : a));
  }

  kickoffPartner() {
    const taker = this.kickoffTaker();
    const others = this.field.filter(p => p !== taker && (p.role === 'ATT' || p.role === 'MID'));
    if (!others.length) return null;
    return others.reduce((a, b) => (b.slot.depth > a.slot.depth ? b : a));
  }
}
