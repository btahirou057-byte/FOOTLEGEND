import { TEAMS } from './config.js';
import { simScore } from './tournament.js';

// =====================================================================
//  CHAMPIONNAT : 8 équipes, tous contre tous (7 journées), classement,
//  progression sauvegardée sur l'appareil.
// =====================================================================

const KEY = 'footlegend.league.v1';

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// méthode du cercle : chaque équipe rencontre toutes les autres une fois
function schedule(ids) {
  const n = ids.length;
  const arr = ids.slice();
  const days = [];
  for (let r = 0; r < n - 1; r++) {
    const day = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      const swap = (r + i) % 2 === 1;
      day.push({ home: swap ? b : a, away: swap ? a : b, score: null });
    }
    days.push(day);
    arr.splice(1, 0, arr.pop());     // rotation
  }
  return days;
}

export const League = {
  load() {
    try {
      const l = JSON.parse(localStorage.getItem(KEY) || 'null');
      return l && l.v === 1 && Array.isArray(l.days) ? l : null;
    } catch { return null; }
  },
  save(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* ignore */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } },

  build(userId) {
    return { v: 1, user: userId, day: 0, status: 'playing', days: schedule(shuffle(TEAMS.map(t => t.id))) };
  },

  create(userId) {
    const l = this.build(userId);
    this.save(l);
    return l;
  },

  userMatch(l) {
    if (l.status !== 'playing') return null;
    return l.days[l.day].find(m => m.home === l.user || m.away === l.user) || null;
  },

  opponent(l) {
    const m = this.userMatch(l);
    return m ? (m.home === l.user ? m.away : m.home) : null;
  },

  /** Classement : points, différence de buts, buts marqués. */
  table(l) {
    const rows = {};
    for (const t of TEAMS) rows[t.id] = { id: t.id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 };
    for (const day of l.days) {
      for (const m of day) {
        if (!m.score) continue;
        const [a, b] = m.score, H = rows[m.home], A = rows[m.away];
        H.p++; A.p++; H.gf += a; H.ga += b; A.gf += b; A.ga += a;
        if (a > b) { H.w++; A.l++; H.pts += 3; }
        else if (a < b) { A.w++; H.l++; A.pts += 3; }
        else { H.d++; A.d++; H.pts++; A.pts++; }
      }
    }
    return Object.values(rows).sort((x, y) =>
      y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf);
  },

  rank(l) { return this.table(l).findIndex(r => r.id === l.user) + 1; },

  /** Enregistre le match du joueur, simule la journée, passe à la suivante. */
  report(l, userGoals, oppGoals, persist = true) {
    const m = this.userMatch(l);
    if (!m) return null;
    m.score = m.home === l.user ? [userGoals, oppGoals] : [oppGoals, userGoals];
    const info = { match: m, day: l.day + 1, result: userGoals > oppGoals ? 'win' : userGoals < oppGoals ? 'loss' : 'draw' };
    for (const x of l.days[l.day]) if (!x.score) x.score = simScore(x.home, x.away);
    l.day++;
    if (l.day >= l.days.length) { l.day = l.days.length - 1; l.status = 'finished'; }
    info.rank = this.rank(l);
    info.status = l.status;
    if (persist) this.save(l);
    return info;
  }
};
