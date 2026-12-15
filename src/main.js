import * as THREE from 'three';
import { TEAMS, PITCH } from './config.js';
import { Match } from './game/match.js';
import { HumanController } from './game/human.js';
import { GameScene } from './render/scene.js';
import { createStadium } from './render/stadium.js';
import { createPlayerModel, animatePlayerModel, createRefereeModel } from './render/playerModel.js';
import { createBallModel } from './render/ballModel.js';
import { GameCamera } from './render/camera.js';
import { GameAudio } from './audio.js';
import { Commentary } from './commentary.js';
import { Input } from './ui/input.js';
import { Hud } from './ui/hud.js';
import { Menu } from './ui/menu.js';
import { CareerMode } from './careermode.js';
import { Career } from './career.js';
import { League } from './league.js';
import { Tournament, teamOf } from './tournament.js';
import { showMenuBanner, removeBanner } from './ads.js';

// =====================================================================
//  POINT D'ENTRÉE : menu -> création du match -> boucle de jeu
// =====================================================================

const $ = id => document.getElementById(id);
const STEP = 1 / 60;

function showError(err) {
  console.error(err);
  const e = $('error');
  e.innerHTML = `<div><h2>Oups, une erreur est survenue</h2><p>${String(err && err.message || err)}</p>
    <p><button class="big" onclick="location.reload()">RECHARGER</button></p></div>`;
  e.classList.add('show');
}
window.addEventListener('error', e => showError(e.error || e.message));
window.addEventListener('unhandledrejection', e => showError(e.reason));

const audio = new GameAudio();
let game = null;

const menu = new Menu($('menu'), settings => {
  audio.start();
  removeBanner();
  menu.hide();
  $('loading').classList.add('show');
  // laisse le navigateur afficher l'écran de chargement avant la construction
  setTimeout(() => {
    try {
      game = new Game(settings);
      window.footlegend = game;        // accès pour le débogage depuis la console
      $('loading').classList.remove('show');
      document.body.classList.add('playing');
      tryFullscreen();
    } catch (err) { showError(err); }
  }, 50);
});

showMenuBanner();

// ---------- installation (application sur l'écran d'accueil, hors ligne) ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.warn('Service worker :', err));
  });
}
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  menu.canInstall = true;
  menu.onInstall = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    menu.canInstall = false;
    menu.render();
  };
  menu.render();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  menu.canInstall = false;
  menu.render();
});

function tryFullscreen() {
  const el = document.documentElement;
  const touch = matchMedia('(pointer: coarse)').matches;
  if (!touch || document.fullscreenElement || !el.requestFullscreen) return;
  el.requestFullscreen().then(() => {
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
  }).catch(() => {});
}

// ---------------------------------------------------------------------
class Game {
  constructor(settings) {
    this.settings = settings;
    const homeDef = { ...(TEAMS.find(t => t.id === settings.homeTeam) || TEAMS[0]), roleBoost: settings.homeBoost };
    const awayDef = { ...(TEAMS.find(t => t.id === settings.awayTeam) || TEAMS[1]), roleBoost: settings.awayBoost };
    const aiFormations = ['4-3-3', '4-4-2', '4-2-3-1'];

    // ---- rendu ----
    this.gs = new GameScene($('game'), settings);
    const q = this.gs.q;
    this.stadium = createStadium(this.gs.scene, {
      grassPx: q.grassPx,
      weather: this.gs.weatherName,
      crowd: q.crowd,
      homeColor: homeDef.kit.shirt,
      awayColor: awayDef.kit.shirt
    });

    // ---- match ----
    this.match = new Match({
      homeDef, awayDef,
      humanSide: 'home',
      formation: settings.formation,
      aiFormation: aiFormations[Math.floor(Math.random() * aiFormations.length)],
      settings
    });
    const m = this.match;

    this.models = [];
    for (const team of m.teams) {
      const kit = { ...team.def.kit, gk: team.def.gk };
      for (const p of team.players) {
        const model = createPlayerModel(p, kit, { shadows: q.shadows });
        this.gs.scene.add(model.root);
        this.models.push({ model, player: p });
      }
    }
    // arbitre (modèle animé avec un "joueur" minimal)
    this.refModel = createRefereeModel(q.shadows);
    this.gs.scene.add(this.refModel.root);
    this.refProxy = {
      pos: m.referee.pos, vel: m.referee.vel, heading: 0,
      get speed() { return Math.hypot(this.vel.x, this.vel.z); },
      action: null, sentOff: false, isGK: false, controlled: false, sprinting: false
    };

    this.ballModel = createBallModel(this.gs.scene);
    this.cam = new GameCamera(this.gs.camera);
    this.input = new Input(document.body);
    this.human = new HumanController(m, this.input, this.cam);
    this.hud = new Hud($('hud'));
    this.hud.setup(m);
    $('hud').classList.add('show');
    this.commentary = new Commentary(m, this.hud, settings);

    this.buildIndicators();
    this.bindEvents();

    this.excitement = 0.2;
    this.acc = 0;
    this.time = 0;
    this.last = performance.now();
    this.running = true;

    $('pause-btn').onclick = () => this.pause();
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); });

    m.start();
    this.cam.update(1, m, this.human);
    requestAnimationFrame(t => this.frame(t));
  }

  // ---------- repères 3D : joueur contrôlé, visée, cible penalty ----------
  buildIndicators() {
    const scene = this.gs.scene;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.75, 32),
      new THREE.MeshBasicMaterial({ color: 0xffe600, transparent: true, opacity: 0.9, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 2;
    scene.add(ring);

    const marker = new THREE.Mesh(
      new THREE.ConeGeometry(0.22, 0.45, 4),
      new THREE.MeshBasicMaterial({ color: 0xffe600 })
    );
    marker.rotation.x = Math.PI;
    scene.add(marker);

    // flèche de visée (coups de pied arrêtés)
    const shape = new THREE.Shape();
    shape.moveTo(-0.25, 0); shape.lineTo(0.25, 0); shape.lineTo(0.25, 5);
    shape.lineTo(0.7, 5); shape.lineTo(0, 6.4); shape.lineTo(-0.7, 5); shape.lineTo(-0.25, 5);
    const arrowGeo = new THREE.ShapeGeometry(shape);
    arrowGeo.rotateX(Math.PI / 2);          // couché sur le sol, pointe vers +Z
    const arrow = new THREE.Mesh(arrowGeo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide
    }));
    arrow.renderOrder = 3;
    scene.add(arrow);

    // cible du penalty
    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.32, 24),
      new THREE.MeshBasicMaterial({ color: 0xff3b3b, side: THREE.DoubleSide, depthTest: false })
    );
    reticle.rotation.y = Math.PI / 2;
    reticle.renderOrder = 5;
    scene.add(reticle);

    // marqueur du point de chute des ballons aériens
    const landing = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.42, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false })
    );
    landing.rotation.x = -Math.PI / 2;
    scene.add(landing);

    this.ind = { ring, marker, arrow, reticle, landing };
  }

  updateIndicators() {
    const { ring, marker, arrow, reticle, landing } = this.ind;
    const m = this.match;
    const h = this.human;
    const p = h.player;
    const live = p && !p.sentOff && m.state !== 'fulltime';
    ring.visible = marker.visible = !!live;
    if (live) {
      ring.position.set(p.pos.x, 0.03, p.pos.z);
      marker.position.set(p.pos.x, 2.35 * p.look.height + Math.sin(this.time * 6) * 0.06, p.pos.z);
      const s = 1 + (h.charging ? h.charge * 0.5 : 0);
      ring.scale.set(s, s, s);
    }

    const sp = m.setPiece;
    const aiming = m.state === 'setpiece' && h.context === 'setpiece' && !!sp && sp.type !== 'kickoff';
    arrow.visible = aiming;
    if (aiming) {
      arrow.position.set(m.ball.pos.x, 0.04, m.ball.pos.z);
      arrow.rotation.y = Math.atan2(h.aim.x, h.aim.z);
    }

    reticle.visible = h.context === 'penalty';
    if (reticle.visible) {
      const gx = h.team.attackGoalX;
      reticle.position.set(gx - Math.sign(gx) * 0.05, h.penaltyAim.y, h.penaltyAim.z);
    }

    // point de chute : ballon haut et en l'air
    const b = m.ball;
    landing.visible = false;
    if (!b.owner && b.pos.y > 1.6 && b.vel.y > -20 && m.state === 'play') {
      const t = (b.vel.y + Math.sqrt(Math.max(0, b.vel.y * b.vel.y + 2 * 9.81 * (b.pos.y - 0.16)))) / 9.81;
      if (t > 0.25) {
        landing.visible = true;
        landing.position.set(b.pos.x + b.vel.x * t * 0.85, 0.03, b.pos.z + b.vel.z * t * 0.85);
      }
    }
  }

  // ---------- réactions aux événements du match ----------
  bindEvents() {
    const m = this.match;
    const hud = this.hud;
    m.on('fade', () => hud.fade());
    m.on('whistle', d => audio.whistle(d.triple ? 'triple' : d.short ? 'short' : 'long'));
    m.on('pass', () => audio.kick(0.35));
    m.on('shot', () => { audio.kick(0.9); this.excitement = Math.max(this.excitement, 0.7); });
    m.on('woodwork', () => { audio.post(); audio.ooh(); this.excitement = 0.8; });
    m.on('miss', () => { audio.ooh(); this.excitement = 0.5; });
    m.on('save', d => { if (!d.caught) audio.ooh(); });
    m.on('tackle', d => { if (d.success) audio.kick(0.25); });
    m.on('goal', d => {
      audio.roar();
      this.excitement = 1;
      this.cam.shake = 0.6;
      if (d.own) hud.toast('C.S.C. !', 'goal', 2.6);
      else hud.toast(d.team.human ? 'BUUUT !' : 'BUT', 'goal', 2.6);
    });
    m.on('foul', d => { if (d.penalty) hud.toast('PENALTY !', 'info', 2); });
    m.on('card', d => hud.toast(d.type === 'yellow' ? 'CARTON JAUNE' : 'CARTON ROUGE', d.type === 'yellow' ? 'yellow' : 'red', 2));
    m.on('corner', () => hud.toast('CORNER', 'info', 1.3));
    m.on('freekick', () => hud.toast('COUP FRANC', 'info', 1.3));
    m.on('halftime', () => {
      m.paused = true;
      hud.showHalftime(m);
      hud.el.overlay.querySelector('.panel').insertAdjacentHTML('beforeend',
        '<div class="row"><button id="btn-2nd" class="big">2e MI-TEMPS</button></div>');
      $('btn-2nd').onclick = () => {
        hud.hidePanel();
        this.input.reset();
        m.paused = false;
      };
    });
    m.on('fulltime', data => {
      setTimeout(() => {
        if (this.settings.careerMode) {
          const c = CareerMode.load();
          const res = c && CareerMode.report(c, m.home.score, m.away.score);
          const goCm = () => { try { sessionStorage.setItem('fl.tour', 'cm'); } catch { /* ignore */ } location.reload(); };
          hud.showFulltime(m, data, goCm, () => location.reload(), { replay: 'CONTINUER', menu: 'MENU' });
          this.recordCareer({
            leagueWon: !!res && res.status === 'finished' && res.rank === 1,
            careerDone: !!res && !!res.careerDone,
            careerTitles: c ? c.history.filter(h => h.rank === 1).length : 0
          });
          if (res) {
            const end = res.careerDone ? ` · 🎓 carrière terminée ! Découvre ton bilan` : res.status === 'finished'
              ? ` · saison terminée : ${res.rank}${res.rank === 1 ? 'er 🏆' : 'e'} (+${res.bonus} pts)`
              : ` · ${res.rank}${res.rank === 1 ? 'er' : 'e'} au classement`;
            hud.el.overlay.querySelector('.motm').insertAdjacentHTML('afterend',
              `<p class="motm tour-res"><b>Saison ${c.season}/10, journée ${res.day} · +${res.earned} points d'entraînement${end}</b></p>`);
          }
          return;
        }
        if (this.settings.league) {
          const l = League.load();
          const res = l && League.report(l, m.home.score, m.away.score);
          const goLeague = () => { try { sessionStorage.setItem('fl.tour', 'league'); } catch { /* ignore */ } location.reload(); };
          hud.showFulltime(m, data, goLeague, () => location.reload(), { replay: 'CONTINUER', menu: 'MENU' });
          this.recordCareer({ leagueWon: !!res && res.status === 'finished' && res.rank === 1 });
          if (res) {
            const out = { win: 'Victoire (+3 pts)', draw: 'Match nul (+1 pt)', loss: 'Défaite' }[res.result];
            const end = res.status === 'finished' ? (res.rank === 1 ? ' · 🏆 Champion !' : ` · saison terminée, ${res.rank}e`) : ` · tu es ${res.rank}${res.rank === 1 ? 'er' : 'e'} au classement`;
            hud.el.overlay.querySelector('.motm').insertAdjacentHTML('afterend', `<p class="motm tour-res"><b>Journée ${res.day} : ${out}${end}</b></p>`);
          }
          return;
        }
        if (!this.settings.tournament) {
          hud.showFulltime(m, data, () => location.reload(), () => location.reload());
          this.recordCareer();
          return;
        }
        // tournoi : on enregistre le résultat tout de suite (sauvegarde)
        const t = Tournament.load();
        const res = t && Tournament.report(t, m.home.score, m.away.score);
        const goTour = () => { try { sessionStorage.setItem('fl.tour', '1'); } catch { /* ignore */ } location.reload(); };
        hud.showFulltime(m, data, goTour, () => location.reload(), { replay: 'CONTINUER', menu: 'MENU' });
        this.recordCareer({ tournamentWon: !!res && res.status === 'champion' });
        if (res) {
          let msg;
          if (res.match.pen) {
            msg = `Égalité : tirs au but ${res.match.home === t.user ? res.match.pen.join(' - ') : res.match.pen.slice().reverse().join(' - ')} · ${res.userWon ? 'qualifié !' : 'éliminé'}`;
          } else {
            msg = res.userWon ? 'Qualifié pour le tour suivant !' : 'Éliminé du tournoi.';
          }
          if (res.status === 'champion') msg = '🏆 Tu remportes le tournoi !';
          hud.el.overlay.querySelector('.motm').insertAdjacentHTML('afterend', `<p class="motm tour-res"><b>${res.round} : ${msg}</b></p>`);
        }
      }, 600);
    });
  }

  // statistiques de carrière + succès débloqués, affichés sur l'écran de fin
  recordCareer(extra) {
    let fresh = [];
    try { fresh = Career.record(this.match, extra); } catch (err) { console.warn('Carrière :', err); }
    if (!fresh.length) return;
    const row = this.hud.el.overlay.querySelector('.row');
    const html = `<div class="unlocked"><b>🏅 Succès débloqué${fresh.length > 1 ? 's' : ''}</b>${fresh.map(a => `<span>${a.icon} ${a.name}</span>`).join('')}</div>`;
    if (row) row.insertAdjacentHTML('beforebegin', html);
  }

  pause() {
    const m = this.match;
    if (m.paused || m.state === 'fulltime') return;
    m.paused = true;
    this.hud.showPause(m, () => {
      this.hud.hidePanel();
      this.input.reset();
      m.paused = false;
      this.last = performance.now();
    }, () => location.reload());
  }

  // ---------- boucle ----------
  frame(now) {
    if (!this.running) return;
    requestAnimationFrame(t => this.frame(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = STEP;
    dt = Math.min(dt, 0.1);
    try {
      this.tick(dt);
      this.errors = 0;
    } catch (err) {
      // une erreur isolée ne doit pas arrêter le match : on ne s'arrête
      // que si elle se répète à chaque image
      console.error(err);
      this.errors = (this.errors || 0) + 1;
      if (this.errors > 30) {
        this.running = false;
        showError(err);
      }
    }
  }

  tick(dt) {
    const m = this.match;
    this.time += dt;
    this.input.poll();

    // simulation à pas fixe
    if (!m.paused) {
      this.acc += dt;
      let n = 0;
      while (this.acc >= STEP && n < 4) {
        m.update(STEP);
        this.input.endStep(STEP);
        this.acc -= STEP;
        n++;
      }
      if (n === 4) this.acc = 0;
    } else {
      this.acc = 0;
    }

    // ambiance du public : proximité du ballon avec les buts
    const b = m.ball.pos;
    const nearGoal = 1 - Math.min(1, (PITCH.halfL - Math.abs(b.x)) / 30);
    const target = m.state === 'play' ? 0.15 + nearGoal * 0.45 : 0.15;
    this.excitement += (target - this.excitement) * Math.min(1, dt * 0.6);
    audio.setExcitement(this.excitement);

    // rendu
    const animDt = m.paused ? 0 : dt;
    for (const { model, player } of this.models) animatePlayerModel(model, player, animDt, this.time);
    this.refProxy.heading = m.referee.heading;
    animatePlayerModel(this.refModel, this.refProxy, animDt, this.time);
    this.ballModel.update(m.ball, animDt);
    this.stadium.update(dt, this.excitement);
    this.cam.update(dt, m, this.human);
    this.gs.update(dt, m.ball.pos);
    this.updateIndicators();
    this.hud.update(dt, m, this.human);
    this.gs.render();
  }
}

export { Game };
