import { pick } from './utils.js';

// =====================================================================
//  COMMENTAIRES EN FRANÇAIS (texte + voix optionnelle)
// =====================================================================

const LINES = {
  start: ['Bienvenue pour ce match entre {home} et {away} !', 'L\'arbitre siffle, c\'est parti entre {home} et {away} !'],
  kickoff2: ['La seconde période est lancée !', 'C\'est reparti pour la deuxième mi-temps.'],
  goal: ['BUUUT ! {player} trompe le gardien !', 'BUT ! Quelle frappe de {player} !', 'Il l\'a fait ! {player} fait trembler les filets !', 'BUT pour {team} ! {player} ne tremble pas !'],
  ownGoal: ['Oh non ! Contre son camp de {player} !', 'Catastrophe pour {team}, un but contre son camp !'],
  shot: ['{player} tente sa chance !', 'Frappe de {player} !', '{player} déclenche !'],
  headerShot: ['Tête de {player} !', '{player} s\'élève et place sa tête !'],
  longShot: ['{player} tente de loin !', 'Une frappe lointaine de {player} !'],
  save: ['Superbe arrêt de {player} !', '{player} s\'interpose !', 'Le gardien {player} veille au grain !'],
  catch: ['{player} capte le ballon sans problème.', 'Ballon bloqué par {player}.'],
  miss: ['C\'est à côté !', 'Ça passe au-dessus !', 'Pas cadré, dommage pour {player}.'],
  woodwork: ['SUR LE POTEAU !', 'La barre ! Quelle malchance !', 'Le montant repousse le ballon !'],
  foul: ['Faute de {player}.', 'L\'arbitre siffle une faute de {player}.', 'Coup de sifflet, {player} est fautif.'],
  yellow: ['Carton jaune pour {player} !', '{player} est averti.'],
  red: ['CARTON ROUGE ! {player} est expulsé !', 'Rouge direct pour {player}, son équipe à dix !'],
  red2: ['Deuxième jaune, {player} doit quitter le terrain !'],
  penalty: ['PENALTY ! L\'arbitre désigne le point de penalty !', 'Penalty pour {team} !'],
  corner: ['Corner pour {team}.', 'Le ballon sort, corner.'],
  freekick: ['Coup franc pour {team}.', 'Coup franc intéressant pour {team}.'],
  goalkick: ['Six mètres.', 'Dégagement aux six mètres.'],
  throw: ['Touche pour {team}.'],
  tackle: ['Beau tacle de {player} !', '{player} récupère le ballon !', 'Intervention parfaite de {player}.'],
  skill: ['Joli geste technique de {player} !', '{player} efface son adversaire !'],
  cross: ['Centre de {player} !', '{player} centre dans la surface !'],
  halftime: ['C\'est la mi-temps ! {home} {hs} - {as} {away}.'],
  fulltime: ['C\'est terminé ! Score final : {home} {hs} - {as} {away}.'],
  interception: ['Interception de {player}.', 'Bien lu par {player}.'],
  shootoutStart: ['Égalité ! Tout va se jouer aux tirs au but !', 'Place à la séance de tirs au but !'],
  shootGoal: ['{player} transforme son tir au but !', 'Pas de pitié, {player} marque !'],
  shootSave: ['ARRÊT ! Le gardien sort le tir de {player} !', 'Le gardien a deviné ! {player} manque !'],
  shootMiss: ['{player} rate le cadre !', 'À côté ! {player} manque sa chance !'],
  shootWin: ['{team} remporte la séance de tirs au but !']
};

export class Commentary {
  constructor(match, hud, settings) {
    this.match = match;
    this.hud = hud;
    this.enabled = settings.commentary;
    this.voice = settings.voice && 'speechSynthesis' in window;
    this.last = -10;
    this.voiceFr = null;
    if (this.voice) {
      const pickVoice = () => {
        const vs = speechSynthesis.getVoices();
        this.voiceFr = vs.find(v => v.lang && v.lang.startsWith('fr')) || null;
      };
      pickVoice();
      speechSynthesis.onvoiceschanged = pickVoice;
    }
    this.bind();
  }

  say(key, vars = {}, important = false) {
    if (!this.enabled) return;
    const now = performance.now() / 1000;
    if (!important && now - this.last < 2.6) return;
    this.last = now;
    const m = this.match;
    const all = {
      home: m.home.def.name, away: m.away.def.name,
      hs: m.home.score, as: m.away.score, ...vars
    };
    const text = pick(LINES[key]).replace(/\{(\w+)\}/g, (_, k) => all[k] ?? '');
    this.hud.comment(text);
    if (this.voice) {
      if (important) speechSynthesis.cancel();
      if (!speechSynthesis.speaking || important) {
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'fr-FR';
        if (this.voiceFr) u.voice = this.voiceFr;
        u.rate = 1.08;
        speechSynthesis.speak(u);
      }
    }
  }

  bind() {
    const m = this.match;
    m.on('start', () => this.say('start', {}, true));
    m.on('kickoff', d => { if (d.half === 2 && m.time < 1) this.say('kickoff2', {}, true); });
    m.on('goal', d => {
      if (d.own) this.say('ownGoal', { player: d.scorer ? d.scorer.name : '', team: d.team.opponent.def.name }, true);
      else this.say('goal', { player: d.scorer ? d.scorer.name : '', team: d.team.def.name }, true);
    });
    m.on('shot', d => {
      if (d.header) this.say('headerShot', { player: d.player.name });
      else if (d.distance > 24) this.say('longShot', { player: d.player.name });
      else this.say('shot', { player: d.player.name });
    });
    m.on('save', d => this.say(d.caught ? 'catch' : 'save', { player: d.gk.name }, !d.caught));
    m.on('miss', d => this.say('miss', { player: d.player.name }, true));
    m.on('woodwork', () => this.say('woodwork', {}, true));
    m.on('foul', d => {
      if (d.penalty) this.say('penalty', { team: d.victim.team.def.name }, true);
      else this.say('foul', { player: d.offender.name }, true);
    });
    m.on('card', d => this.say(d.type === 'yellow' ? 'yellow' : d.type === 'red2' ? 'red2' : 'red', { player: d.player.name }, true));
    m.on('corner', d => this.say('corner', { team: d.team.def.name }));
    m.on('freekick', d => this.say('freekick', { team: d.team.def.name }));
    m.on('goalkick', () => this.say('goalkick'));
    m.on('throw', d => this.say('throw', { team: d.team.def.name }));
    m.on('tackle', d => { if (d.success) this.say('tackle', { player: d.tackler.name }); });
    m.on('skill', d => this.say('skill', { player: d.player.name }));
    m.on('pass', d => { if (d.kind === 'centre') this.say('cross', { player: d.player.name }); });
    m.on('halftime', () => this.say('halftime', {}, true));
    m.on('fulltime', () => {
      if (m.shootout && m.shootout.winner) {
        this.say('shootWin', { team: (m.shootout.winner === 'home' ? m.home : m.away).def.name }, true);
      } else this.say('fulltime', {}, true);
    });
    m.on('interception', d => this.say('interception', { player: d.player.name }));
    m.on('shootoutStart', () => this.say('shootoutStart', {}, true));
    m.on('shootoutKick', d => this.say(d.result === 'goal' ? 'shootGoal' : d.result === 'save' ? 'shootSave' : 'shootMiss',
      { player: d.taker.name }, true));
  }
}
