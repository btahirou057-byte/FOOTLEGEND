import { TEAMS, FORMATIONS, DEFAULTS } from '../config.js';
import {
  loadTournament, saveTournament, deleteTournament, createTournament, standings,
  nextUserMatch, userAlive, simulateToEnd, isKnockoutMatch, roundLabel, matchWinner, STAGE_NAMES
} from '../tournament.js';

// =====================================================================
//  MENUS : accueil (choix du mode), match rapide, tournoi
// =====================================================================

const STORE = 'footlegend.settings.v2';
const VIEW_KEY = 'footlegend.view';          // écran à rouvrir après un match
const hex = c => '#' + c.toString(16).padStart(6, '0');
const team = id => TEAMS.find(t => t.id === id);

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

// demande au menu de rouvrir un écran après le rechargement de la page
export function setReturnView(view) {
  try { sessionStorage.setItem(VIEW_KEY, view); } catch { /* rien */ }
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

const kit = t => `<div class="kit" style="--shirt:${hex(t.kit.shirt)};--sleeve:${hex(t.kit.sleeve)};--shorts:${hex(t.kit.shorts)}">
  <span class="shirt"></span><span class="shorts"></span></div>`;
const dot = t => `<i class="dot" style="background:${hex(t.kit.shirt)}"></i>`;

export class Menu {
  constructor(root, onStart) {
    this.root = root;
    this.onStart = onStart;
    this.settings = loadSettings();
    this.canInstall = false;      // vrai quand le navigateur propose l'installation
    this.onInstall = null;
    this.confirmQuit = false;
    let view = 'home';
    try {
      view = sessionStorage.getItem(VIEW_KEY) || 'home';
      sessionStorage.removeItem(VIEW_KEY);
    } catch { /* rien */ }
    this.view = view;
    this.render();
  }

  go(view) {
    this.view = view;
    this.confirmQuit = false;
    this.render();
    this.root.scrollTop = 0;
  }

  render() {
    const html = {
      home: () => this.homeView(),
      quick: () => this.quickView(),
      tournament: () => (loadTournament() ? this.hubView() : this.tourSetupView())
    }[this.view] || (() => this.homeView());
    this.root.innerHTML = `<div class="menu-bg"></div><div class="menu">${html()}</div>`;
    this.bind();
  }

  // ---------- éléments communs ----------
  teamCard(id, side, label) {
    const t = team(id);
    return `<div class="team-pick">
      <button class="arrow" data-move="-1" data-side="${side}">‹</button>
      <div class="team-card">
        ${kit(t)}
        <div class="team-name">${t.name}</div>
        <div class="team-rating">Note ${t.rating} · ★ ${t.star.name}</div>
        <div class="team-side">${label}</div>
      </div>
      <button class="arrow" data-move="1" data-side="${side}">›</button>
    </div>`;
  }

  optionsGrid(keys = Object.keys(OPTIONS)) {
    const s = this.settings;
    return `<div class="opts">${keys.map(k => `
      <div class="opt" data-key="${k}">
        <span>${LABELS[k]}</span>
        <button class="opt-val">${fmt(k, s[k])}</button>
      </div>`).join('')}</div>`;
  }

  bind() {
    const r = this.root;
    r.querySelectorAll('.arrow').forEach(b => {
      b.onclick = () => this.cycleTeam(b.dataset.side, Number(b.dataset.move));
    });
    r.querySelectorAll('.opt').forEach(o => {
      o.querySelector('button').onclick = () => this.cycleOpt(o.dataset.key);
    });
    r.querySelectorAll('[data-go]').forEach(b => { b.onclick = () => this.go(b.dataset.go); });
    const on = (sel, fn) => { const el = r.querySelector(sel); if (el) el.onclick = fn; };
    on('#btn-install', () => this.onInstall && this.onInstall());
    on('#btn-start', () => {
      saveSettings(this.settings);
      this.onStart(this.settings, null);
    });
    on('#btn-tour-new', () => {
      saveSettings(this.settings);
      saveTournament(createTournament(this.settings.homeTeam));
      this.render();
    });
    on('#btn-tour-play', () => {
      const t = loadTournament();
      const m = t && nextUserMatch(t);
      if (!m) return;
      saveSettings(this.settings);
      const opp = m.home === t.user ? m.away : m.home;
      this.onStart({ ...this.settings, homeTeam: t.user, awayTeam: opp },
        { matchId: m.id, knockout: isKnockoutMatch(m), stage: m.stage, round: m.round });
    });
    on('#btn-tour-sim', () => {
      const t = loadTournament();
      saveTournament(simulateToEnd(t));
      this.render();
    });
    on('#btn-tour-quit', () => {
      if (!this.confirmQuit) { this.confirmQuit = true; this.render(); return; }
      deleteTournament();
      this.go('tournament');
    });
  }

  // ---------- accueil ----------
  homeView() {
    const t = loadTournament();
    const tourLabel = t ? (t.champion ? 'TOURNOI (terminé)' : 'TOURNOI (en cours)') : 'TOURNOI';
    return `
      <h1>FOOT <span>LEGEND</span></h1>
      <p class="tagline">Football 3D</p>
      <div class="modes">
        <button class="mode" data-go="quick"><b>⚽</b><span>MATCH RAPIDE</span><small>Un match contre l'équipe de ton choix</small></button>
        <button class="mode" data-go="tournament"><b>🏆</b><span>${tourLabel}</span><small>8 équipes · groupes, demi-finales, finale</small></button>
      </div>
      ${this.canInstall ? '<div class="row"><button id="btn-install" class="big alt">INSTALLER LE JEU</button></div>' : ''}
      <p class="small">Paysage recommandé · Clavier : flèches + Espace / K / L / I / Maj</p>`;
  }

  // ---------- match rapide ----------
  quickView() {
    const s = this.settings;
    return `
      <div class="topbar"><button class="back" data-go="home">‹ Retour</button><h2>MATCH RAPIDE</h2><span></span></div>
      <div class="teams">
        ${this.teamCard(s.homeTeam, 'home', 'TON ÉQUIPE')}
        <div class="vs">VS</div>
        ${this.teamCard(s.awayTeam, 'away', 'ADVERSAIRE')}
      </div>
      ${this.optionsGrid()}
      <div class="row"><button id="btn-start" class="big">JOUER</button></div>`;
  }

  // ---------- tournoi : création ----------
  tourSetupView() {
    return `
      <div class="topbar"><button class="back" data-go="home">‹ Retour</button><h2>NOUVEAU TOURNOI</h2><span></span></div>
      <p class="intro">8 équipes réparties en 2 groupes de 4. Les deux premiers de chaque groupe
        vont en demi-finale. Tirs au but en cas d'égalité à partir des demi-finales.</p>
      <div class="teams">${this.teamCard(this.settings.homeTeam, 'home', 'TON ÉQUIPE')}</div>
      ${this.optionsGrid()}
      <div class="row"><button id="btn-tour-new" class="big">LANCER LE TOURNOI</button></div>`;
  }

  // ---------- tournoi : tableau de bord ----------
  hubView() {
    const t = loadTournament();
    const me = team(t.user);
    const next = nextUserMatch(t);
    const alive = userAlive(t);
    let main = '';

    if (t.champion) {
      const c = team(t.champion);
      main = `<div class="champion ${t.champion === t.user ? 'mine' : ''}">
        <div class="trophy">🏆</div>
        <div>${t.champion === t.user ? 'TU ES CHAMPION !' : 'Champion du tournoi'}</div>
        <b>${dot(c)} ${c.name}</b>
      </div>
      <div class="row"><button id="btn-tour-quit" class="big">NOUVEAU TOURNOI</button></div>`;
    } else if (next) {
      const opp = team(next.home === t.user ? next.away : next.home);
      main = `<div class="next">
        <div class="next-label">${roundLabel(t.round)}${next.stage === 'A' || next.stage === 'B' ? ' · ' + STAGE_NAMES[next.stage] : ''}</div>
        <div class="next-teams">
          <div>${kit(me)}<b>${me.name}</b></div>
          <span class="vs">VS</span>
          <div>${kit(opp)}<b>${opp.name}</b><small>Note ${opp.rating}</small></div>
        </div>
        ${isKnockoutMatch(next) ? '<p class="small">Match à élimination directe : tirs au but en cas d\'égalité</p>' : ''}
        <button id="btn-tour-play" class="big">JOUER LE MATCH</button>
      </div>`;
    } else if (!alive) {
      main = `<div class="next out">
        <div class="next-label">Tu es éliminé</div>
        <p>${me.name} s'arrête là. Tu peux voir la fin du tournoi.</p>
        <button id="btn-tour-sim" class="big alt">VOIR LA SUITE</button>
      </div>`;
    }

    return `
      <div class="topbar"><button class="back" data-go="home">‹ Accueil</button><h2>TOURNOI</h2><span></span></div>
      ${main}
      ${this.bracket(t)}
      <div class="groups">${['A', 'B'].map(g => this.groupTable(t, g)).join('')}</div>
      ${this.myResults(t)}
      ${t.champion ? '' : `<div class="row"><button id="btn-tour-quit" class="link">${this.confirmQuit ? 'Confirmer : abandonner le tournoi ?' : 'Abandonner le tournoi'}</button></div>`}`;
  }

  groupTable(t, g) {
    const rows = standings(t, g).map((r, i) => {
      const tm = team(r.id);
      const diff = r.bp - r.bc;
      return `<tr class="${r.id === t.user ? 'me' : ''} ${i < 2 ? 'q' : ''}">
        <td>${i + 1}</td><td class="tn">${dot(tm)}${tm.name}</td>
        <td>${r.j}</td><td>${r.g}</td><td>${r.n}</td><td>${r.p}</td>
        <td>${diff > 0 ? '+' + diff : diff}</td><td><b>${r.pts}</b></td></tr>`;
    }).join('');
    return `<table class="table">
      <caption>${STAGE_NAMES[g]}</caption>
      <tr><th></th><th class="tn">Équipe</th><th>J</th><th>G</th><th>N</th><th>P</th><th>Diff</th><th>Pts</th></tr>
      ${rows}</table>`;
  }

  scoreLine(m) {
    const h = team(m.home);
    const a = team(m.away);
    const w = matchWinner(m);
    const score = m.played ? `${m.hs} - ${m.as}${m.pens ? ` <small>(t.a.b. ${m.pens.h}-${m.pens.a})</small>` : ''}` : '–';
    return `<div class="match ${m.home === this.userId || m.away === this.userId ? 'me' : ''}">
      <span class="${w === m.home ? 'win' : ''}">${dot(h)}${h.short}</span>
      <b>${score}</b>
      <span class="${w === m.away ? 'win' : ''}">${a.short}${dot(a)}</span></div>`;
  }

  bracket(t) {
    this.userId = t.user;
    const ko = t.matches.filter(m => m.stage === 'SF' || m.stage === 'F');
    if (!ko.length) return '';
    const sf = ko.filter(m => m.stage === 'SF');
    const f = ko.find(m => m.stage === 'F');
    return `<div class="bracket">
      <div><h3>Demi-finales</h3>${sf.map(m => this.scoreLine(m)).join('')}</div>
      <div><h3>Finale</h3>${f ? this.scoreLine(f) : '<div class="match">À venir</div>'}</div>
    </div>`;
  }

  myResults(t) {
    this.userId = t.user;
    const mine = t.matches.filter(m => m.played && (m.home === t.user || m.away === t.user));
    if (!mine.length) return '';
    return `<div class="results"><h3>Tes matchs</h3>${mine.map(m =>
      `<div class="res-row"><small>${STAGE_NAMES[m.stage]}</small>${this.scoreLine(m)}</div>`).join('')}</div>`;
  }

  // ---------- réglages ----------
  cycleTeam(side, d) {
    const key = side === 'home' ? 'homeTeam' : 'awayTeam';
    const other = this.view === 'quick' ? (side === 'home' ? this.settings.awayTeam : this.settings.homeTeam) : null;
    let i = TEAMS.findIndex(t => t.id === this.settings[key]);
    do { i = (i + d + TEAMS.length) % TEAMS.length; } while (TEAMS[i].id === other);
    this.settings[key] = TEAMS[i].id;
    // le match rapide ne peut pas opposer une équipe à elle-même
    if (this.settings.awayTeam === this.settings.homeTeam) {
      const j = TEAMS.findIndex(t => t.id === this.settings.homeTeam);
      this.settings.awayTeam = TEAMS[(j + 1) % TEAMS.length].id;
    }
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
