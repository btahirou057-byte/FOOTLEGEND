import { League } from './league.js';

// =====================================================================
//  MODE CARRIÈRE : saison après saison (un championnat par saison).
//  Les matchs rapportent des points d'entraînement, à dépenser pour
//  améliorer l'attaque, le milieu, la défense et le gardien.
//  Les adversaires deviennent plus forts à chaque saison.
// =====================================================================

const KEY = 'footlegend.careermode.v1';
export const LINES = [
  { id: 'ATT', name: 'Attaque', icon: '⚔️' },
  { id: 'MID', name: 'Milieu', icon: '🎯' },
  { id: 'DEF', name: 'Défense', icon: '🛡️' },
  { id: 'GK', name: 'Gardien', icon: '🧤' }
];
export const MAX_LEVEL = 10;
export const MAX_SEASONS = 10;
const PER_LEVEL = 1.5;                       // points de note par niveau
const SEASON_BONUS = [12, 8, 5, 3, 2, 2, 1, 1];

export const CareerMode = {
  load() {
    try {
      const c = JSON.parse(localStorage.getItem(KEY) || 'null');
      return c && c.v === 1 && c.league ? c : null;
    } catch { return null; }
  },
  save(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* ignore */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } },

  create(userId) {
    const c = {
      v: 1, user: userId, season: 1, points: 0,
      up: { ATT: 0, MID: 0, DEF: 0, GK: 0 }, history: [],
      rec: { w: 0, d: 0, l: 0, gf: 0, ga: 0 }, done: false,
      league: League.build(userId)
    };
    this.save(c);
    return c;
  },

  cost(c, line) { return (c.up[line] + 1) * 2; },

  /** Améliore une ligne si les points suffisent. */
  upgrade(c, line) {
    const cost = this.cost(c, line);
    if (c.up[line] >= MAX_LEVEL || c.points < cost) return false;
    c.points -= cost;
    c.up[line]++;
    this.save(c);
    return true;
  },

  /** Bonus de note de l'équipe du joueur, par ligne. */
  userBoost(c) {
    const b = {};
    for (const l of LINES) b[l.id] = c.up[l.id] * PER_LEVEL;
    return b;
  },

  /** Bonus de note des adversaires (augmente chaque saison). */
  oppBoost(c) {
    const v = Math.min(12, (c.season - 1) * 2);
    return { ATT: v, MID: v, DEF: v, GK: v };
  },

  report(c, userGoals, oppGoals) {
    const res = League.report(c.league, userGoals, oppGoals, false);
    if (!res) return null;
    const r = c.rec || (c.rec = { w: 0, d: 0, l: 0, gf: 0, ga: 0 });
    r.gf += userGoals; r.ga += oppGoals;
    if (userGoals > oppGoals) r.w++; else if (userGoals === oppGoals) r.d++; else r.l++;
    let earned = userGoals > oppGoals ? 3 : userGoals === oppGoals ? 1 : 0;
    if (oppGoals === 0) earned++;
    res.earned = earned;
    res.bonus = 0;
    if (res.status === 'finished') {
      res.bonus = SEASON_BONUS[Math.min(res.rank, SEASON_BONUS.length) - 1];
      c.history.push({ season: c.season, rank: res.rank });
      if (c.season >= MAX_SEASONS) { c.done = true; res.careerDone = true; }
    }
    c.points += earned + res.bonus;
    this.save(c);
    return res;
  },

  nextSeason(c) {
    c.season++;
    c.league = League.build(c.user);
    this.save(c);
  }
};

/** Bilan final d'une carrière terminée. */
export function careerSummary(c) {
  const ranks = c.history.map(h => h.rank);
  const titles = ranks.filter(r => r === 1).length;
  const podiums = ranks.filter(r => r <= 3).length;
  const avg = ranks.length ? ranks.reduce((a, b) => a + b, 0) / ranks.length : 0;
  const levels = Object.values(c.up).reduce((a, b) => a + b, 0);
  let title = 'Joueur de club';
  if (titles >= 8) title = 'Légende éternelle';
  else if (titles >= 5) title = 'Dynastie';
  else if (titles >= 3) title = 'Grand entraîneur';
  else if (titles >= 1) title = 'Champion';
  else if (podiums >= 4) title = 'Habitué du podium';
  return { ranks, titles, podiums, avg, levels, title, best: ranks.length ? Math.min(...ranks) : 0 };
}
