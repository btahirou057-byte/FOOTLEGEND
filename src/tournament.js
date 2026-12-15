import { TEAMS } from './config.js';

// =====================================================================
//  TOURNOI (coupe à élimination directe, 8 équipes) avec sauvegarde
//  Quarts -> demi-finales -> finale. Les autres matchs sont simulés.
//  En cas d'égalité : tirs au but (simulés).
// =====================================================================

const KEY = 'footlegend.tournament.v1';
export const ROUND_NAMES = ['Quarts de finale', 'Demi-finales', 'Finale'];

const rating = id => (TEAMS.find(t => t.id === id) || { rating: 78 }).rating;
export const teamOf = id => TEAMS.find(t => t.id === id);

function poisson(lambda) {
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= Math.random(); } while (p > L);
  return k - 1;
}

export function simScore(a, b) {
  const d = (rating(a) - rating(b)) / 40;
  return [poisson(1.35 * Math.exp(d)), poisson(1.35 * Math.exp(-d))];
}

// tirs au but : 5 tirs chacun puis mort subite ; renvoie [butsA, butsB]
function shootout(a, b) {
  const bias = (rating(a) - rating(b)) / 500;
  const pa = 0.75 + bias, pb = 0.75 - bias;
  let sa = 0, sb = 0;
  for (let i = 0; i < 5; i++) {
    if (Math.random() < pa) sa++;
    if (Math.random() < pb) sb++;
  }
  while (sa === sb) {
    if (Math.random() < pa) sa++;
    if (Math.random() < pb) sb++;
  }
  return [sa, sb];
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function settle(m, score) {
  m.score = score;
  m.pen = null;
  if (score[0] === score[1]) m.pen = shootout(m.home, m.away);
  const homeWins = m.pen ? m.pen[0] > m.pen[1] : score[0] > score[1];
  m.winner = homeWins ? m.home : m.away;
}

export const Tournament = {
  load() {
    try {
      const t = JSON.parse(localStorage.getItem(KEY) || 'null');
      return t && t.v === 1 && Array.isArray(t.rounds) ? t : null;
    } catch { return null; }
  },

  save(t) {
    try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* stockage indisponible */ }
  },

  clear() {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  },

  create(userId) {
    const ids = shuffle(TEAMS.map(t => t.id));
    const matches = [];
    for (let i = 0; i < ids.length; i += 2) {
      matches.push({ home: ids[i], away: ids[i + 1], score: null, pen: null, winner: null });
    }
    const t = { v: 1, user: userId, roundIndex: 0, status: 'playing', rounds: [{ matches }] };
    this.save(t);
    return t;
  },

  /** Prochain match du joueur (ou null si éliminé / champion). */
  userMatch(t) {
    if (t.status !== 'playing') return null;
    return t.rounds[t.roundIndex].matches.find(m =>
      !m.winner && (m.home === t.user || m.away === t.user)) || null;
  },

  opponent(t) {
    const m = this.userMatch(t);
    return m ? (m.home === t.user ? m.away : m.home) : null;
  },

  roundName(t) {
    return ROUND_NAMES[Math.min(t.roundIndex, ROUND_NAMES.length - 1)];
  },

  /**
   * Enregistre le résultat du match du joueur, simule les autres matchs du tour
   * et passe au tour suivant. Sauvegarde aussitôt.
   */
  report(t, userGoals, oppGoals) {
    const m = this.userMatch(t);
    if (!m) return null;
    const userHome = m.home === t.user;
    settle(m, userHome ? [userGoals, oppGoals] : [oppGoals, userGoals]);
    const userWon = m.winner === t.user;
    const info = { match: m, userWon, round: this.roundName(t) };

    this.finishRound(t);
    if (!userWon) {
      t.status = 'eliminated';
      // on simule la suite pour que le tableau soit complet
      while (t.rounds[t.roundIndex].matches.length > 1 || !t.rounds[t.roundIndex].matches[0].winner) {
        this.finishRound(t);
        if (t.rounds[t.roundIndex].matches.length === 1 && t.rounds[t.roundIndex].matches[0].winner) break;
      }
      t.champion = t.rounds[t.rounds.length - 1].matches[0].winner;
    } else if (t.rounds[t.roundIndex].matches.length === 1 && t.rounds[t.roundIndex].matches[0].winner) {
      t.status = 'champion';
      t.champion = t.user;
    }
    info.status = t.status;
    this.save(t);
    return info;
  },

  // simule les matchs restants du tour courant, puis ouvre le tour suivant
  finishRound(t) {
    const round = t.rounds[t.roundIndex];
    for (const m of round.matches) {
      if (!m.winner) settle(m, simScore(m.home, m.away));
    }
    if (round.matches.length === 1) return;     // finale jouée
    const next = [];
    for (let i = 0; i < round.matches.length; i += 2) {
      next.push({
        home: round.matches[i].winner, away: round.matches[i + 1].winner,
        score: null, pen: null, winner: null
      });
    }
    t.rounds.push({ matches: next });
    t.roundIndex++;
  }
};
