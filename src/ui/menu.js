import { TEAMS, FORMATIONS, DEFAULTS } from '../config.js';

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
    const inst = this.root.querySelector('#btn-install');
    if (inst) inst.onclick = () => this.onInstall && this.onInstall();
    this.root.querySelector('#btn-start').onclick = () => {
      saveSettings(this.settings);
      this.onStart(this.settings);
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
