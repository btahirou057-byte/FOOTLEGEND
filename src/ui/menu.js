import { TEAMS, FORMATIONS, DEFAULTS } from '../config.js';
import { CareerMode, LINES, MAX_LEVEL, MAX_SEASONS, careerSummary } from '../careermode.js';
import { Career, ACHIEVEMENTS } from '../career.js';
import { League } from '../league.js';
import { Tournament, ROUND_NAMES, teamOf } from '../tournament.js';

// =====================================================================
//  MENU : match rapide (choix des équipes, formation, réglages)
// =====================================================================

const STORE = 'footlegend.settings.v2';
const hex = c => '#' + c.toString(16).padStart(6, '0');

export function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '{}');
    return { ...DEFAULTS, homeTeam: 'azur', awayTeam: 'rubis', ...saved };
  } catch {
    return { ...DEFAULTS, homeTeam: 'azur', awayTeam: 'rubis' };
  }
}

export function saveSettings(s) {
  try { localStorage.setItem(STORE, JSON.stringify(s)); } catch { /* stockage indisponible */ }
}

const OPTIONS = {
  formation: Object.keys(FORMATIONS),
  difficulty: ['facile', 'normal', 'difficile'],
  halfMinutes: [2, 3, 5, 8],
  weather: ['clair', 'nuageux', 'pluie', 'nuit'],
  quality: ['auto', 'basse', 'moyenne', 'haute'],
  commentary: [true, false],
  voice: [false, true]
};

const LABELS = {
  formation: 'Formation',
  difficulty: 'Difficulté',
  halfMinutes: 'Durée d\'une mi-temps',
  weather: 'Météo',
  quality: 'Graphismes',
  commentary: 'Commentaires',
  voice: 'Voix du commentateur'
};

const fmt = (key, v) => {
  if (key === 'halfMinutes') return `${v} min`;
  if (typeof v === 'boolean') return v ? 'Oui' : 'Non';
  return String(v).charAt(0).toUpperCase() + String(v).slice(1);
};

export class Menu {
  constructor(root, onStart) {
    this.root = root;
    this.onStart = onStart;
    this.settings = loadSettings();
    this.canInstall = false;      // vrai quand le navigateur propose l'installation
    this.onInstall = null;
    this.view = 'quick';          // 'quick' = match rapide, 'tour' = tournoi
    this.tourTeam = this.settings.homeTeam;
    try {
      const f = sessionStorage.getItem('fl.tour');
      if (f) { this.view = f === 'league' ? 'league' : f === 'cm' ? 'cm' : 'tour'; sessionStorage.removeItem('fl.tour'); }
    } catch { /* ignore */ }
    this.render();
  }

  teamCard(id, side) {
    const t = TEAMS.find(x => x.id === id);
    return `<div class="team-pick" data-side="${side}">
      <button class="arrow" data-move="-1" data-side="${side}">‹</button>
      <div class="team-card">
        <div class="kit" style="--shirt:${hex(t.kit.shirt)};--sleeve:${hex(t.kit.sleeve)};--shorts:${hex(t.kit.shorts)}">
          <span class="shirt"></span><span class="shorts"></span>
        </div>
        <div class="team-name">${t.name}</div>
        <div class="team-rating">Note ${t.rating} · ★ ${t.star.name}</div>
        <div class="team-side">${side === 'home' ? 'TON ÉQUIPE' : 'ADVERSAIRE'}</div>
      </div>
      <button class="arrow" data-move="1" data-side="${side}">›</button>
    </div>`;
  }

  render() {
    if (this.view === 'tour') return this.renderTour();
    if (this.view === 'league') return this.renderLeague();
    if (this.view === 'career') return this.renderCareer();
    if (this.view === 'cm') return this.renderCareerMode();
    const s = this.settings;
    const opts = Object.keys(OPTIONS).map(k => `
      <div class="opt" data-key="${k}">
        <span>${LABELS[k]}</span>
        <button class="opt-val">${fmt(k, s[k])}</button>
      </div>`).join('');

    this.root.innerHTML = `
      <div class="menu-bg"></div>
      <div class="menu">
        <h1>FOOT <span>LEGEND</span></h1>
        <p class="tagline">Match rapide</p>
        <div class="teams">
          ${this.teamCard(s.homeTeam, 'home')}
          <div class="vs">VS</div>
          ${this.teamCard(s.awayTeam, 'away')}
        </div>
        <div class="opts">${opts}</div>
        <div class="row">
          <button id="btn-start" class="big">JOUER</button>
          <button id="btn-tour" class="big gold">🏆 TOURNOI</button>
          <button id="btn-league" class="big gold">📋 CHAMPIONNAT</button>
          <button id="btn-cm" class="big gold">⭐ CARRIÈRE</button>
          <button id="btn-career" class="big alt">📊 STATS</button>
          ${this.canInstall ? '<button id="btn-install" class="big alt">INSTALLER</button>' : ''}
        </div>
        <p class="small">Paysage recommandé · Clavier : flèches + Espace / K / L / I / Maj</p>
      </div>`;

    this.root.querySelectorAll('.arrow').forEach(b => {
      b.onclick = () => this.cycleTeam(b.dataset.side, Number(b.dataset.move));
    });
    this.root.querySelectorAll('.opt').forEach(o => {
      o.querySelector('button').onclick = () => this.cycleOpt(o.dataset.key);
    });
    this.root.querySelector('#btn-tour').onclick = () => { this.view = 'tour'; this.render(); };
    this.root.querySelector('#btn-league').onclick = () => { this.view = 'league'; this.render(); };
    this.root.querySelector('#btn-cm').onclick = () => { this.view = 'cm'; this.render(); };
    this.root.querySelector('#btn-career').onclick = () => { this.view = 'career'; this.render(); };
    const inst = this.root.querySelector('#btn-install');
    if (inst) inst.onclick = () => this.onInstall && this.onInstall();
    this.root.querySelector('#btn-start').onclick = () => {
      saveSettings(this.settings);
      this.onStart(this.settings);
    };
  }

  // ---------- tournoi ----------
  bracketHtml(t) {
    const cell = (id, score, pen, win) => {
      if (!id) return '<div class="bt empty">?</div>';
      const tm = teamOf(id);
      const me = id === t.user ? ' me' : '';
      return `<div class="bt${me}${win ? ' win' : ''}"><i style="background:${hex(tm.kit.shirt)}"></i><span>${tm.short}</span><b>${score === null ? '' : score}${pen ? ` (${pen})` : ''}</b></div>`;
    };
    const cols = [];
    for (let r = 0; r < 3; r++) {
      const round = t.rounds[r];
      const n = 4 >> r;
      let html = '';
      for (let i = 0; i < n; i++) {
        const m = round && round.matches[i];
        if (!m) { html += `<div class="bm">${cell(null)}${cell(null)}</div>`; continue; }
        const done = !!m.winner;
        html += `<div class="bm">${cell(m.home, done ? m.score[0] : null, m.pen && m.pen[0], done && m.winner === m.home)}${cell(m.away, done ? m.score[1] : null, m.pen && m.pen[1], done && m.winner === m.away)}</div>`;
      }
      cols.push(`<div class="bc"><h4>${ROUND_NAMES[r]}</h4>${html}</div>`);
    }
    return `<div class="bracket">${cols.join('')}</div>`;
  }

  pickerHtml(text) {
    const s = this.settings;
      const tm = teamOf(this.tourTeam) || TEAMS[0];
    return `
        <p class="small">${text}</p>
        <div class="teams">
          <div class="team-pick">
            <button class="arrow" data-move="-1">‹</button>
            <div class="team-card">
              <div class="kit" style="--shirt:${hex(tm.kit.shirt)};--sleeve:${hex(tm.kit.sleeve)};--shorts:${hex(tm.kit.shorts)}">
                <span class="shirt"></span><span class="shorts"></span>
              </div>
              <div class="team-name">${tm.name}</div>
              <div class="team-rating">Note ${tm.rating} · ★ ${tm.star.name}</div>
              <div class="team-side">CHOISIS TON ÉQUIPE</div>
            </div>
            <button class="arrow" data-move="1">›</button>
          </div>
        </div>
        <div class="opts">
          <div class="opt" data-key="difficulty"><span>${LABELS.difficulty}</span><button class="opt-val">${fmt('difficulty', s.difficulty)}</button></div>
          <div class="opt" data-key="halfMinutes"><span>${LABELS.halfMinutes}</span><button class="opt-val">${fmt('halfMinutes', s.halfMinutes)}</button></div>
        </div>
        <div class="row"><button id="btn-new" class="big gold">COMMENCER</button><button id="btn-back" class="big alt">RETOUR</button></div>`;
  }

  renderTour() {
    const s = this.settings;
    const t = Tournament.load();
    let body;
    if (!t) {
      body = this.pickerHtml('Coupe à élimination directe : 8 équipes, 3 tours. Ta progression est sauvegardée.');
    } else {
      let status = '';
      let actions;
      if (t.status === 'playing') {
        const opp = teamOf(Tournament.opponent(t));
        status = `<p class="tour-status">${Tournament.roundName(t)} · contre <b>${opp.name}</b></p>`;
        actions = `<button id="btn-continue" class="big gold">JOUER LE MATCH</button>`;
      } else if (t.status === 'champion') {
        status = `<p class="tour-status champ">🏆 CHAMPION ! Tu as gagné le tournoi avec ${teamOf(t.user).name}.</p>`;
        actions = `<button id="btn-reset" class="big gold">NOUVEAU TOURNOI</button>`;
      } else {
        status = `<p class="tour-status out">Éliminé. Vainqueur du tournoi : <b>${teamOf(t.champion).name}</b></p>`;
        actions = `<button id="btn-reset" class="big gold">NOUVEAU TOURNOI</button>`;
      }
      body = `${status}${this.bracketHtml(t)}
        <div class="row">${actions}${t.status === 'playing' ? '<button id="btn-reset" class="big alt">ABANDONNER</button>' : ''}<button id="btn-back" class="big alt">RETOUR</button></div>`;
    }

    this.root.innerHTML = `<div class="menu-bg"></div><div class="menu"><h1>FOOT <span>LEGEND</span></h1><p class="tagline">Tournoi</p>${body}</div>`;
    const $ = sel => this.root.querySelector(sel);
    this.root.querySelectorAll('.arrow').forEach(b => {
      b.onclick = () => {
        const d = Number(b.dataset.move);
        const i = TEAMS.findIndex(x => x.id === this.tourTeam);
        this.tourTeam = TEAMS[(i + d + TEAMS.length) % TEAMS.length].id;
        this.render();
      };
    });
    this.root.querySelectorAll('.opt').forEach(o => {
      o.querySelector('button').onclick = () => { this.cycleOpt(o.dataset.key); saveSettings(this.settings); };
    });
    if ($('#btn-back')) $('#btn-back').onclick = () => { this.view = 'quick'; this.render(); };
    if ($('#btn-new')) $('#btn-new').onclick = () => { Tournament.create(this.tourTeam); this.render(); };
    if ($('#btn-reset')) $('#btn-reset').onclick = () => {
      if (t.status !== 'playing' || confirm('Abandonner ce tournoi ?')) { Tournament.clear(); this.render(); }
    };
    if ($('#btn-continue')) $('#btn-continue').onclick = () => {
      this.onStart({ ...this.settings, homeTeam: t.user, awayTeam: Tournament.opponent(t), tournament: true });
    };
  }

  renderCareer() {
    const { stats: s, unlocked } = Career.load();
    const pct = (a, b) => (b ? Math.round((a / b) * 100) + ' %' : '–');
    const cells = [
      ['Matchs', s.matches], ['Victoires', s.wins], ['Nuls', s.draws], ['Défaites', s.losses],
      ['Buts marqués', s.gf], ['Buts encaissés', s.ga], ['Cages inviolées', s.cleanSheets], ['Plus large victoire', s.biggestWin ? '+' + s.biggestWin : '–'],
      ['Tirs', s.shots], ['Tirs cadrés', pct(s.onTarget, s.shots)], ['Passes réussies', pct(s.passesOk, s.passes)], ['Tacles', s.tackles],
      ['Arrêts', s.saves], ['Cartons', `${s.yellow} 🟨 ${s.red} 🟥`], ['Meilleure série', s.bestStreak], ['Tournois / Titres', `${s.tournamentsWon} / ${s.leaguesWon}`]
    ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
    const done = ACHIEVEMENTS.filter(a => unlocked[a.id]).length;
    const list = ACHIEVEMENTS.map(a => `<div class="ach${unlocked[a.id] ? ' on' : ''}"><i>${unlocked[a.id] ? a.icon : '🔒'}</i><div><b>${a.name}</b><span>${a.desc}</span></div></div>`).join('');
    this.root.innerHTML = `<div class="menu-bg"></div><div class="menu"><h1>FOOT <span>LEGEND</span></h1><p class="tagline">Statistiques</p>
      <div class="stat-grid">${cells}</div>
      <p class="tour-status">Succès : <b>${done} / ${ACHIEVEMENTS.length}</b></p>
      <div class="ach-grid">${list}</div>
      <div class="row"><button id="btn-back" class="big">RETOUR</button><button id="btn-reset" class="big alt">EFFACER</button></div></div>`;
    this.root.querySelector('#btn-back').onclick = () => { this.view = 'quick'; this.render(); };
    this.root.querySelector('#btn-reset').onclick = () => {
      if (confirm('Effacer toutes les statistiques et les succès ?')) { Career.clear(); this.render(); }
    };
  }

  leagueRows(l) {
    return League.table(l).map((r, i) => {
      const tm = teamOf(r.id);
      return `<tr class="${r.id === l.user ? 'me' : ''}"><td>${i + 1}</td><td class="tn"><i style="background:${hex(tm.kit.shirt)}"></i>${tm.name}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}</td><td><b>${r.pts}</b></td></tr>`;
    }).join('');
  }

  renderCareerSummary(c) {
    const sm = careerSummary(c);
    const r = c.rec || { w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    const t = teamOf(c.user);
    const seasons = sm.ranks.map((rk, i) => `<div class="stat ${rk === 1 ? 'gold-stat' : ''}"><b>${rk === 1 ? '🏆' : rk + 'e'}</b><span>Saison ${i + 1}</span></div>`).join('');
    this.root.innerHTML = `<div class="menu-bg"></div><div class="menu"><h1>FOOT <span>LEGEND</span></h1><p class="tagline">Bilan de carrière</p>
      <p class="tour-status champ">${sm.title} · ${t.name}</p>
      <div class="stat-grid">
        <div class="stat"><b>${sm.titles}</b><span>Titres</span></div>
        <div class="stat"><b>${sm.podiums}</b><span>Podiums</span></div>
        <div class="stat"><b>${sm.best}e</b><span>Meilleur classement</span></div>
        <div class="stat"><b>${sm.avg.toFixed(1)}</b><span>Classement moyen</span></div>
        <div class="stat"><b>${r.w}-${r.d}-${r.l}</b><span>V-N-D</span></div>
        <div class="stat"><b>${r.gf}</b><span>Buts marqués</span></div>
        <div class="stat"><b>${r.ga}</b><span>Buts encaissés</span></div>
        <div class="stat"><b>${sm.levels}</b><span>Niveaux d'équipe</span></div>
      </div>
      <p class="tour-status">Tes ${MAX_SEASONS} saisons</p>
      <div class="stat-grid season-grid">${seasons}</div>
      <div class="row"><button id="btn-reset" class="big gold">NOUVELLE CARRIÈRE</button><button id="btn-back" class="big alt">RETOUR</button></div></div>`;
    this.root.querySelector('#btn-back').onclick = () => { this.view = 'quick'; this.render(); };
    this.root.querySelector('#btn-reset').onclick = () => { CareerMode.clear(); this.render(); };
  }

  renderCareerMode() {
    const c = CareerMode.load();
    let body;
    if (!c) {
      body = this.pickerHtml('Carrière : enchaîne les saisons, gagne des points d\'entraînement et améliore ton équipe. Les adversaires progressent aussi !');
    } else {
      const l = c.league;
      if (c.done) return this.renderCareerSummary(c);
      const ups = LINES.map(x => {
        const lv = c.up[x.id], max = lv >= MAX_LEVEL, cost = CareerMode.cost(c, x.id);
        const bar = '▮'.repeat(lv) + '▯'.repeat(MAX_LEVEL - lv);
        return `<div class="up"><span>${x.icon} ${x.name}</span><em>${bar}</em><button class="opt-val" data-up="${x.id}" ${max || c.points < cost ? 'disabled' : ''}>${max ? 'MAX' : '+1 · ' + cost + ' pts'}</button></div>`;
      }).join('');
      let status, actions;
      if (l.status === 'playing') {
        status = `Journée ${l.day + 1} / ${l.days.length} · contre <b>${teamOf(League.opponent(l)).name}</b>`;
        actions = '<button id="btn-continue" class="big gold">JOUER LE MATCH</button>';
      } else {
        const rk = League.rank(l);
        status = rk === 1 ? '🏆 Saison remportée !' : `Saison terminée : ${rk}e sur ${TEAMS.length}`;
        actions = '<button id="btn-next" class="big gold">SAISON SUIVANTE</button>';
      }
      const titles = c.history.filter(h => h.rank === 1).length;
      body = `<p class="tour-status">Saison <b>${c.season} / ${MAX_SEASONS}</b> · ${teamOf(c.user).name} · 🏆 ${titles} · Points d'entraînement : <b>${c.points}</b></p>
        <div class="ups">${ups}</div>
        <p class="tour-status">${status}</p>
        <table class="league-table"><tr><th>#</th><th class="tn">Équipe</th><th>J</th><th>V</th><th>N</th><th>D</th><th>+/-</th><th>Pts</th></tr>${this.leagueRows(l)}</table>
        <div class="row">${actions}<button id="btn-reset" class="big alt">ABANDONNER</button><button id="btn-back" class="big alt">RETOUR</button></div>`;
    }
    this.root.innerHTML = `<div class="menu-bg"></div><div class="menu"><h1>FOOT <span>LEGEND</span></h1><p class="tagline">Carrière</p>${body}</div>`;
    const $ = sel => this.root.querySelector(sel);
    this.root.querySelectorAll('.arrow').forEach(b => {
      b.onclick = () => {
        const i = TEAMS.findIndex(x => x.id === this.tourTeam);
        this.tourTeam = TEAMS[(i + Number(b.dataset.move) + TEAMS.length) % TEAMS.length].id;
        this.render();
      };
    });
    this.root.querySelectorAll('.opt').forEach(o => {
      o.querySelector('button').onclick = () => { this.cycleOpt(o.dataset.key); saveSettings(this.settings); };
    });
    this.root.querySelectorAll('[data-up]').forEach(b => {
      b.onclick = () => { CareerMode.upgrade(c, b.dataset.up); this.render(); };
    });
    if ($('#btn-back')) $('#btn-back').onclick = () => { this.view = 'quick'; this.render(); };
    if ($('#btn-new')) $('#btn-new').onclick = () => { CareerMode.create(this.tourTeam); this.render(); };
    if ($('#btn-next')) $('#btn-next').onclick = () => { CareerMode.nextSeason(c); this.render(); };
    if ($('#btn-reset')) $('#btn-reset').onclick = () => {
      if (confirm('Abandonner cette carrière ? Tout sera perdu.')) { CareerMode.clear(); this.render(); }
    };
    if ($('#btn-continue')) $('#btn-continue').onclick = () => {
      this.onStart({
        ...this.settings, homeTeam: c.user, awayTeam: League.opponent(c.league), careerMode: true,
        homeBoost: CareerMode.userBoost(c), awayBoost: CareerMode.oppBoost(c)
      });
    };
  }

  renderLeague() {
    const l = League.load();
    let body;
    if (!l) {
      body = this.pickerHtml('Championnat : 8 équipes, 7 journées, tous contre tous. Ta progression est sauvegardée.');
    } else {
      const rows = this.leagueRows(l);
      let status, actions;
      if (l.status === 'playing') {
        status = `<p class="tour-status">Journée ${l.day + 1} / ${l.days.length} · contre <b>${teamOf(League.opponent(l)).name}</b></p>`;
        actions = '<button id="btn-continue" class="big gold">JOUER LE MATCH</button><button id="btn-reset" class="big alt">ABANDONNER</button>';
      } else {
        const rk = League.rank(l);
        status = rk === 1
          ? `<p class="tour-status champ">🏆 CHAMPION ! Tu termines 1er avec ${teamOf(l.user).name}.</p>`
          : `<p class="tour-status out">Saison terminée : tu finis ${rk}${rk === 1 ? 'er' : 'e'} sur ${TEAMS.length}.</p>`;
        actions = '<button id="btn-reset" class="big gold">NOUVEAU CHAMPIONNAT</button>';
      }
      body = `${status}<table class="league-table"><tr><th>#</th><th class="tn">Équipe</th><th>J</th><th>V</th><th>N</th><th>D</th><th>+/-</th><th>Pts</th></tr>${rows}</table>
        <div class="row">${actions}<button id="btn-back" class="big alt">RETOUR</button></div>`;
    }
    this.root.innerHTML = `<div class="menu-bg"></div><div class="menu"><h1>FOOT <span>LEGEND</span></h1><p class="tagline">Championnat</p>${body}</div>`;
    const $ = sel => this.root.querySelector(sel);
    this.root.querySelectorAll('.arrow').forEach(b => {
      b.onclick = () => {
        const i = TEAMS.findIndex(x => x.id === this.tourTeam);
        this.tourTeam = TEAMS[(i + Number(b.dataset.move) + TEAMS.length) % TEAMS.length].id;
        this.render();
      };
    });
    this.root.querySelectorAll('.opt').forEach(o => {
      o.querySelector('button').onclick = () => { this.cycleOpt(o.dataset.key); saveSettings(this.settings); };
    });
    if ($('#btn-back')) $('#btn-back').onclick = () => { this.view = 'quick'; this.render(); };
    if ($('#btn-new')) $('#btn-new').onclick = () => { League.create(this.tourTeam); this.render(); };
    if ($('#btn-reset')) $('#btn-reset').onclick = () => {
      if (l.status !== 'playing' || confirm('Abandonner ce championnat ?')) { League.clear(); this.render(); }
    };
    if ($('#btn-continue')) $('#btn-continue').onclick = () => {
      this.onStart({ ...this.settings, homeTeam: l.user, awayTeam: League.opponent(l), league: true });
    };
  }

  cycleTeam(side, d) {
    const key = side === 'home' ? 'homeTeam' : 'awayTeam';
    const other = side === 'home' ? this.settings.awayTeam : this.settings.homeTeam;
    let i = TEAMS.findIndex(t => t.id === this.settings[key]);
    do { i = (i + d + TEAMS.length) % TEAMS.length; } while (TEAMS[i].id === other);
    this.settings[key] = TEAMS[i].id;
    this.render();
  }

  cycleOpt(key) {
    const list = OPTIONS[key];
    const i = list.indexOf(this.settings[key]);
    this.settings[key] = list[(i + 1) % list.length];
    this.render();
  }

  show() { this.root.classList.add('show'); }
  hide() { this.root.classList.remove('show'); }
}
