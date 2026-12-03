import { TEAMS } from './config.js';

// =====================================================================
//  TOURNOI À 8 ÉQUIPES
//  - 2 groupes de 4 (3 journées, victoire 3 pts, nul 1 pt)
//  - les 2 premiers de chaque groupe en demi-finales (1A-2B, 1B-2A)
//  - finale ; tirs au but en cas d'égalité à élimination directe
//  Les matchs du joueur se jouent en 3D, les autres sont simulés.
//  La progression est sauvegardée sur l'appareil.
// =====================================================================

const STORE = 'footlegend.tournament.v1';
export const STAGE_NAMES = { A: 'Groupe A', B: 'Groupe B', SF: 'Demi-finale', F: 'Finale' };

const teamDef = id => TEAMS.find(t => t.id === id);

// ---------- sauvegarde ----------
export function loadTournament() {
  try {
    const t = JSON.parse(localStorage.getItem(STORE) || 'null');
    return t && t.version === 1 ? t : null;
  } catch {
    return null;
  }
}

export function saveTournament(t) {
  try { localStorage.setItem(STORE, JSON.stringify(t)); } catch { /* stockage indisponible */ }
}

export function deleteTournament() {
  try { localStorage.removeItem(STORE); } catch { /* rien */ }
}

// ---------- création ----------
export function createTournament(userId, rng = Math.random) {
  const others = TEAMS.map(t => t.id).filter(id => id !== userId);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const groups = { A: [userId, ...others.slice(0, 3)], B: others.slice(3, 7) };
  const matches = [];
  // calendrier : chaque équipe rencontre les 3 autres de son groupe
  const pairs = [[[0, 1], [2, 3]], [[0, 2], [3, 1]], [[3, 0], [1, 2]]];
  for (const g of ['A', 'B']) {
    pairs.forEach((day, r) => {
      for (const [i, j] of day) {
        matches.push({ id: `${g}${r + 1}-${i}${j}`, stage: g, round: r + 1, home: groups[g][i], away: groups[g][j], played: false });
      }
    });
  }
  return { version: 1, user: userId, groups, matches, round: 1, champion: null, created: Date.now() };
}

// ---------- classement d'un groupe ----------
export function standings(t, g) {
  const rows = {};
  for (const id of t.groups[g]) rows[id] = { id, j: 0, g: 0, n: 0, p: 0, bp: 0, bc: 0, pts: 0 };
  for (const m of t.matches) {
    if (m.stage !== g || !m.played) continue;
    const h = rows[m.home];
    const a = rows[m.away];
    h.j++; a.j++;
    h.bp += m.hs; h.bc += m.as;
    a.bp += m.as; a.bc += m.hs;
    if (m.hs > m.as) { h.g++; a.p++; h.pts += 3; }
    else if (m.hs < m.as) { a.g++; h.p++; a.pts += 3; }
    else { h.n++; a.n++; h.pts++; a.pts++; }
  }
  return Object.values(rows).sort((x, y) =>
    y.pts - x.pts || (y.bp - y.bc) - (x.bp - x.bc) || y.bp - x.bp ||
    teamDef(y.id).rating - teamDef(x.id).rating);
}

// vainqueur d'un match joué (tirs au but compris)
export function matchWinner(m) {
  if (!m.played) return null;
  if (m.hs !== m.as) return m.hs > m.as ? m.home : m.away;
  if (m.pens) return m.pens.h > m.pens.a ? m.home : m.away;
  return null;
}

const isKnockout = m => m.stage === 'SF' || m.stage === 'F';

// ---------- match du joueur à jouer ----------
export function nextUserMatch(t) {
  if (t.champion) return null;
  return t.matches.find(m => !m.played && m.round === t.round && (m.home === t.user || m.away === t.user)) || null;
}

// le joueur est-il encore en course ?
export function userAlive(t) {
  if (t.round <= 3) return true;
  return t.matches.some(m => m.round === t.round && (m.home === t.user || m.away === t.user));
}

// ---------- simulation d'un match entre deux équipes de l'IA ----------
function poisson(lambda, rng) {
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do { k++; p *= rng(); } while (p > L);
  return k - 1;
}

export function simulateScore(homeId, awayId, knockout, rng = Math.random) {
  const rh = teamDef(homeId).rating;
  const ra = teamDef(awayId).rating;
  const lh = 1.35 * Math.exp((rh - ra) / 14);
  const la = 1.35 * Math.exp((ra - rh) / 14);
  const r = { hs: poisson(lh, rng), as: poisson(la, rng), pens: null };
  if (knockout && r.hs === r.as) {
    // séance de tirs au but rapide
    let h = 0;
    let a = 0;
    for (let i = 0; i < 5; i++) { if (rng() < 0.75) h++; if (rng() < 0.75) a++; }
    while (h === a) { if (rng() < 0.75) h++; if (rng() < 0.75) a++; }
    r.pens = { h, a };
  }
  return r;
}

// ---------- enregistrement d'un résultat et avancement ----------
export function recordResult(t, matchId, hs, as, pens = null) {
  const m = t.matches.find(x => x.id === matchId);
  if (!m || m.played) return t;
  Object.assign(m, { hs, as, pens, played: true });
  return t;
}

// simule les matchs restants de la journée en cours puis passe à la suivante
export function finishRound(t, rng = Math.random) {
  for (const m of t.matches) {
    if (m.round !== t.round || m.played) continue;
    if (m.home === t.user || m.away === t.user) continue;
    const r = simulateScore(m.home, m.away, isKnockout(m), rng);
    Object.assign(m, r, { played: true });
  }
  const pending = t.matches.some(m => m.round === t.round && !m.played);
  if (pending) return t;

  if (t.round === 3) {
    const A = standings(t, 'A');
    const B = standings(t, 'B');
    t.matches.push({ id: 'SF1', stage: 'SF', round: 4, home: A[0].id, away: B[1].id, played: false });
    t.matches.push({ id: 'SF2', stage: 'SF', round: 4, home: B[0].id, away: A[1].id, played: false });
  } else if (t.round === 4) {
    const w1 = matchWinner(t.matches.find(m => m.id === 'SF1'));
    const w2 = matchWinner(t.matches.find(m => m.id === 'SF2'));
    t.matches.push({ id: 'F', stage: 'F', round: 5, home: w1, away: w2, played: false });
  } else if (t.round === 5) {
    t.champion = matchWinner(t.matches.find(m => m.id === 'F'));
    return t;
  }
  t.round++;
  return t;
}

// joueur éliminé : on simule tout jusqu'au champion
export function simulateToEnd(t, rng = Math.random) {
  let guard = 0;
  while (!t.champion && guard++ < 10) {
    const mine = nextUserMatch(t);
    if (mine) {
      const r = simulateScore(mine.home, mine.away, isKnockout(mine), rng);
      recordResult(t, mine.id, r.hs, r.as, r.pens);
    }
    finishRound(t, rng);
  }
  return t;
}

export function isKnockoutMatch(m) { return isKnockout(m); }

export function roundLabel(round) {
  if (round <= 3) return `Phase de groupes · Journée ${round}`;
  if (round === 4) return 'Demi-finales';
  return 'Finale';
}
