// =====================================================================
//  CARRIÈRE : statistiques cumulées et succès, sauvegardés sur l'appareil
//  Alimenté à la fin de chaque match (match rapide, tournoi, championnat).
// =====================================================================

const KEY = 'footlegend.career.v1';

const EMPTY = {
  matches: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, cleanSheets: 0,
  shots: 0, onTarget: 0, passes: 0, passesOk: 0, tackles: 0, saves: 0,
  yellow: 0, red: 0, streak: 0, bestStreak: 0, biggestWin: 0,
  tournamentsWon: 0, leaguesWon: 0, careersDone: 0, bestCareerTitles: 0
};

// c = contexte du match qui vient de finir : { gf, ga, diff, cards, saves, difficulty }
export const ACHIEVEMENTS = [
  { id: 'first_match', icon: '⚽', name: 'Premier coup d\'envoi', desc: 'Jouer un match', test: s => s.matches >= 1 },
  { id: 'matches25', icon: '📅', name: 'Habitué', desc: 'Jouer 25 matchs', test: s => s.matches >= 25 },
  { id: 'first_win', icon: '✌️', name: 'Première victoire', desc: 'Gagner un match', test: s => s.wins >= 1 },
  { id: 'wins10', icon: '🔟', name: 'Série gagnante', desc: 'Gagner 10 matchs', test: s => s.wins >= 10 },
  { id: 'wins50', icon: '👑', name: 'Légende', desc: 'Gagner 50 matchs', test: s => s.wins >= 50 },
  { id: 'goals10', icon: '🎯', name: 'Buteur', desc: 'Marquer 10 buts en carrière', test: s => s.gf >= 10 },
  { id: 'goals100', icon: '💯', name: 'Machine à buts', desc: 'Marquer 100 buts en carrière', test: s => s.gf >= 100 },
  { id: 'big_win', icon: '🔥', name: 'Festival', desc: 'Gagner avec 3 buts d\'écart ou plus', test: (s, c) => c && c.diff >= 3 },
  { id: 'manita', icon: '🖐️', name: 'Manita', desc: 'Marquer 5 buts dans un match', test: (s, c) => c && c.gf >= 5 },
  { id: 'clean1', icon: '🧤', name: 'Porte fermée', desc: 'Garder sa cage inviolée', test: s => s.cleanSheets >= 1 },
  { id: 'clean5', icon: '🧱', name: 'Mur de béton', desc: '5 matchs sans encaisser de but', test: s => s.cleanSheets >= 5 },
  { id: 'streak3', icon: '📈', name: 'Lancé', desc: '3 victoires de suite', test: s => s.bestStreak >= 3 },
  { id: 'streak5', icon: '🚀', name: 'Intouchable', desc: '5 victoires de suite', test: s => s.bestStreak >= 5 },
  { id: 'hard_win', icon: '💪', name: 'Défi relevé', desc: 'Gagner en difficulté « difficile »', test: (s, c) => c && c.diff > 0 && c.difficulty === 'difficile' },
  { id: 'fairplay', icon: '🤝', name: 'Fair-play', desc: 'Gagner sans aucun carton', test: (s, c) => c && c.diff > 0 && c.cards === 0 },
  { id: 'saves8', icon: '🦸', name: 'Gardien en état de grâce', desc: 'Faire 8 arrêts dans un match', test: (s, c) => c && c.saves >= 8 },
  { id: 'tackles50', icon: '🛡️', name: 'Récupérateur', desc: 'Réussir 50 tacles en carrière', test: s => s.tackles >= 50 },
  { id: 'tour_win', icon: '🏆', name: 'Roi de la coupe', desc: 'Gagner un tournoi', test: s => s.tournamentsWon >= 1 },
  { id: 'career_end', icon: '🎓', name: 'Carrière accomplie', desc: 'Terminer une carrière de 10 saisons', test: s => s.careersDone >= 1 },
  { id: 'dynasty', icon: '🏛️', name: 'Dynastie', desc: 'Gagner 5 titres dans une même carrière', test: s => s.bestCareerTitles >= 5 },
  { id: 'league_win', icon: '🥇', name: 'Champion', desc: 'Gagner un championnat', test: s => s.leaguesWon >= 1 }
];

export const Career = {
  load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (d && d.v === 1) return { v: 1, stats: { ...EMPTY, ...d.stats }, unlocked: d.unlocked || {} };
    } catch { /* ignore */ }
    return { v: 1, stats: { ...EMPTY }, unlocked: {} };
  },

  save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* ignore */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* ignore */ } },

  /**
   * Enregistre un match terminé. extra : { tournamentWon, leagueWon }.
   * Renvoie la liste des succès débloqués par ce match.
   */
  record(match, extra = {}) {
    const d = this.load();
    const s = d.stats;
    const mine = match.humanTeam, opp = mine.opponent;
    const gf = mine.score, ga = opp.score;
    const st = mine.stats;

    s.matches++;
    s.gf += gf; s.ga += ga;
    if (ga === 0) s.cleanSheets++;
    s.shots += st.shots; s.onTarget += st.onTarget;
    s.passes += st.passes; s.passesOk += st.passesOk;
    s.tackles += st.tackles; s.saves += st.saves;
    s.yellow += st.yellow; s.red += st.red;
    if (gf > ga) {
      s.wins++; s.streak++;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      s.biggestWin = Math.max(s.biggestWin, gf - ga);
    } else {
      if (gf === ga) s.draws++; else s.losses++;
      s.streak = 0;
    }
    if (extra.tournamentWon) s.tournamentsWon++;
    if (extra.leagueWon) s.leaguesWon++;
    if (extra.careerDone) {
      s.careersDone++;
      s.bestCareerTitles = Math.max(s.bestCareerTitles, extra.careerTitles || 0);
    }

    const ctx = {
      gf, ga, diff: gf - ga, cards: st.yellow + st.red, saves: st.saves,
      difficulty: match.settings && match.settings.difficulty
    };
    const fresh = [];
    for (const a of ACHIEVEMENTS) {
      if (!d.unlocked[a.id] && a.test(s, ctx)) {
        d.unlocked[a.id] = Date.now();
        fresh.push(a);
      }
    }
    this.save(d);
    return fresh;
  }
};
