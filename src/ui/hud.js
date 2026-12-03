import { PITCH } from '../config.js';

// =====================================================================
//  AFFICHAGE EN JEU : score, chrono, commentaires, radar, jauge de tir,
//  aides, écrans de mi-temps / fin de match
// =====================================================================

const hex = c => '#' + c.toString(16).padStart(6, '0');

export class Hud {
  constructor(root) {
    this.root = root;
    this.$ = sel => root.querySelector(sel);
    this.el = {
      homeName: this.$('#sb-home'),
      awayName: this.$('#sb-away'),
      homeColor: this.$('#sb-home-color'),
      awayColor: this.$('#sb-away-color'),
      score: this.$('#sb-score'),
      clock: this.$('#sb-clock'),
      half: this.$('#sb-half'),
      comment: this.$('#comment'),
      toast: this.$('#toast'),
      hint: this.$('#hint'),
      power: this.$('#power'),
      powerFill: this.$('#power-fill'),
      radar: this.$('#radar'),
      player: this.$('#player-tag'),
      overlay: this.$('#overlay'),
      fade: this.$('#fade')
    };
    this.radarCtx = this.el.radar.getContext('2d');
    this.commentTimer = 0;
    this.toastTimer = 0;
    this.labels = {};
    for (const b of root.querySelectorAll('[data-btn]')) this.labels[b.dataset.btn] = b.querySelector('span');
  }

  setup(match) {
    const h = match.home.def;
    const a = match.away.def;
    this.el.homeName.textContent = h.short;
    this.el.awayName.textContent = a.short;
    this.el.homeColor.style.background = hex(h.kit.shirt);
    this.el.awayColor.style.background = hex(a.kit.shirt);
    this.homeColor = hex(h.kit.shirt);
    this.awayColor = hex(a.kit.shirt);
  }

  update(dt, match, human) {
    // score et chrono
    this.el.score.textContent = `${match.home.score} - ${match.away.score}`;
    const min = match.minute;
    const mm = Math.floor(min);
    const ss = Math.floor((min - mm) * 60);
    this.el.clock.textContent = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    if (match.shootout) {
      const g = l => l.filter(Boolean).length;
      this.el.half.textContent = `TAB ${g(match.shootout.kicks.home)}-${g(match.shootout.kicks.away)}`;
    } else {
      this.el.half.textContent = match.half === 1 ? '1re MT' : '2e MT';
    }

    // étiquettes des boutons selon la situation
    if (human) {
      const lab = human.labels;
      for (const [k, span] of Object.entries(this.labels)) {
        const txt = lab[k] || '';
        if (span.textContent !== txt) span.textContent = txt;
        span.parentElement.classList.toggle('off', txt === '—');
      }
      // jauge de tir
      const show = human.charging;
      this.el.power.classList.toggle('show', show);
      if (show) {
        const c = human.charge;
        this.el.powerFill.style.width = `${Math.round(c * 100)}%`;
        this.el.powerFill.style.background = c < 0.6 ? '#3ee07a' : c < 0.88 ? '#ffc83d' : '#ff4d4d';
      }
      // joueur contrôlé
      const p = human.player;
      if (p) {
        const txt = `${p.number} · ${p.name}`;
        if (this.el.player.textContent !== txt) this.el.player.textContent = txt;
      }
      this.updateHint(match, human);
    }

    // commentaires et annonces
    if (this.commentTimer > 0) {
      this.commentTimer -= dt;
      if (this.commentTimer <= 0) this.el.comment.classList.remove('show');
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('show');
    }

    this.drawRadar(match, human);
  }

  updateHint(match, human) {
    let txt = '';
    const sp = match.setPiece;
    switch (sp ? human.context : 'none') {
      case 'setpiece':
        if (sp.type === 'kickoff') txt = 'Appuie sur PASSE pour donner le coup d\'envoi';
        else if (sp.type === 'throw') txt = 'Joystick : viser · PASSE : lancer la touche';
        else if (sp.type === 'corner') txt = 'Joystick : viser · CENTRE : centrer · PASSE : jouer court';
        else txt = 'Joystick : viser · PASSE / LOBÉE · maintiens TIR pour frapper';
        break;
      case 'penalty':
        txt = 'Vise avec le joystick · maintiens TIR pour la puissance';
        break;
      case 'penaltySave':
        txt = 'Choisis un côté avec le joystick et appuie pour plonger';
        break;
      default:
        txt = '';
    }
    if (this.el.hint.textContent !== txt) {
      this.el.hint.textContent = txt;
      this.el.hint.classList.toggle('show', !!txt);
    }
  }

  comment(text) {
    this.el.comment.textContent = text;
    this.el.comment.classList.add('show');
    this.commentTimer = 3.4;
  }

  toast(text, cls = '', dur = 2.2) {
    const t = this.el.toast;
    t.className = '';
    t.textContent = text;
    void t.offsetWidth;
    t.className = `show ${cls}`;
    this.toastTimer = dur;
  }

  fade() {
    const f = this.el.fade;
    f.classList.remove('go');
    void f.offsetWidth;
    f.classList.add('go');
  }

  // mini-carte du terrain
  drawRadar(match, human) {
    const c = this.el.radar;
    const g = this.radarCtx;
    const w = c.width;
    const h = c.height;
    const sx = w / (PITCH.length + 4);
    const sz = h / (PITCH.width + 4);
    const X = x => (x + PITCH.halfL + 2) * sx;
    const Z = z => (z + PITCH.halfW + 2) * sz;
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(20, 70, 30, 0.55)';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 1;
    g.strokeRect(X(-PITCH.halfL), Z(-PITCH.halfW), PITCH.length * sx, PITCH.width * sz);
    g.beginPath(); g.moveTo(X(0), Z(-PITCH.halfW)); g.lineTo(X(0), Z(PITCH.halfW)); g.stroke();
    for (const s of [-1, 1]) {
      const bx = s * PITCH.halfL;
      g.strokeRect(Math.min(X(bx), X(bx - s * PITCH.boxDepth)), Z(-PITCH.boxHalfWidth), PITCH.boxDepth * sx, PITCH.boxHalfWidth * 2 * sz);
    }
    for (const team of match.teams) {
      g.fillStyle = team === match.home ? this.homeColor : this.awayColor;
      for (const p of team.active) {
        g.beginPath();
        g.arc(X(p.pos.x), Z(p.pos.z), p.controlled ? 3.6 : 2.6, 0, Math.PI * 2);
        g.fill();
        if (p.controlled) {
          g.strokeStyle = '#ffe600';
          g.lineWidth = 1.5;
          g.stroke();
        }
      }
    }
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(X(match.ball.pos.x), Z(match.ball.pos.z), 2.2, 0, Math.PI * 2);
    g.fill();
    void human;
  }

  // ---------- écrans ----------
  statsTable(match, possession) {
    const H = match.home.stats;
    const Aw = match.away.stats;
    const row = (label, a, b) => `<tr><td>${a}</td><th>${label}</th><td>${b}</td></tr>`;
    const pct = (ok, n) => (n ? Math.round((ok / n) * 100) : 0) + ' %';
    return `<table class="stats">
      ${row('Possession', possession + ' %', (100 - possession) + ' %')}
      ${row('Tirs', H.shots, Aw.shots)}
      ${row('Tirs cadrés', H.onTarget, Aw.onTarget)}
      ${row('Passes réussies', pct(H.passesOk, H.passes), pct(Aw.passesOk, Aw.passes))}
      ${row('Arrêts', H.saves, Aw.saves)}
      ${row('Tacles', H.tackles, Aw.tackles)}
      ${row('Fautes', H.fouls, Aw.fouls)}
      ${row('Corners', H.corners, Aw.corners)}
      ${row('Cartons jaunes', H.yellow, Aw.yellow)}
      ${row('Cartons rouges', H.red, Aw.red)}
    </table>`;
  }

  possession(match) {
    const t = match.home.stats.possession + match.away.stats.possession || 1;
    return Math.round((match.home.stats.possession / t) * 100);
  }

  showPanel(html) {
    this.el.overlay.innerHTML = `<div class="panel">${html}</div>`;
    this.el.overlay.classList.add('show');
  }

  hidePanel() {
    this.el.overlay.classList.remove('show');
    this.el.overlay.innerHTML = '';
  }

  header(match) {
    return `<div class="final-score">
      <span class="team"><i style="background:${this.homeColor}"></i>${match.home.def.name}</span>
      <b>${match.home.score} - ${match.away.score}</b>
      <span class="team">${match.away.def.name}<i style="background:${this.awayColor}"></i></span>
    </div>`;
  }

  eventsList(events) {
    if (!events.length) return '';
    const icon = { goal: '⚽', yellow: '🟨', red: '🟥' };
    return `<ul class="events">${events.map(e =>
      `<li class="${e.team}">${e.minute}' ${icon[e.type]} ${e.name}${e.own ? ' (c.s.c.)' : ''}</li>`).join('')}</ul>`;
  }

  showHalftime(match) {
    this.showPanel(`<h2>MI-TEMPS</h2>${this.header(match)}${this.eventsList(match.events)}${this.statsTable(match, this.possession(match))}`);
  }

  // tour = { text, button } pour un match de tournoi (un seul bouton)
  showFulltime(match, data, onReplay, onMenu, tour = null) {
    const motm = data.motm;
    const buttons = tour
      ? `<div class="row"><button id="btn-replay" class="big">${tour.button}</button></div>`
      : '<div class="row"><button id="btn-replay" class="big">REJOUER</button><button id="btn-menu" class="big alt">MENU</button></div>';
    this.showPanel(`<h2>FIN DU MATCH</h2>${this.header(match)}${this.shootoutLine(match)}
      ${tour ? `<p class="outcome">${tour.text}</p>` : ''}
      ${this.eventsList(match.events)}
      ${this.statsTable(match, data.possession)}
      <p class="motm">Homme du match : <b>${motm.name}</b> (${motm.team.def.name})</p>
      ${buttons}`);
    this.$('#btn-replay').onclick = onReplay;
    const menuBtn = this.$('#btn-menu');
    if (menuBtn) menuBtn.onclick = onMenu;
  }

  shootoutLine(match) {
    const so = match.shootout;
    if (!so) return '';
    const marks = l => l.map(g => (g ? '●' : '○')).join(' ');
    const goals = l => l.filter(Boolean).length;
    return `<div class="tab">Tirs au but : <b>${goals(so.kicks.home)} - ${goals(so.kicks.away)}</b>
      <div><span>${marks(so.kicks.home)}</span> · <span>${marks(so.kicks.away)}</span></div></div>`;
  }

  showPause(match, onResume, onMenu) {
    this.showPanel(`<h2>PAUSE</h2>${this.header(match)}${this.statsTable(match, this.possession(match))}
      <div class="help">
        <p><b>Joystick</b> : se déplacer · <b>SPRINT</b> : courir vite</p>
        <p><b>PASSE</b> : appui court = passe au sol, long = passe lobée · en défense = changer de joueur (maintenir = gardien)</p>
        <p><b>TIR</b> : maintenir = tir puissant, appui bref = tir placé · en défense = tacle glissé</p>
        <p><b>LOBÉE</b> : passe longue / centre · en défense = <b>TACLE</b></p>
        <p><b>DRIBBLE</b> : maintenir = conduite serrée, appui bref = crochet · en défense = pressing</p>
        <p>Clavier : flèches/ZQSD · Espace tir · K passe · L lobée/tacle · I dribble · Maj sprint</p>
      </div>
      <div class="row"><button id="btn-resume" class="big">REPRENDRE</button><button id="btn-quit" class="big alt">QUITTER</button></div>`);
    this.$('#btn-resume').onclick = onResume;
    this.$('#btn-quit').onclick = onMenu;
  }
}
