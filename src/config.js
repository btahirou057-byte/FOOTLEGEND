// =====================================================================
//  CONFIGURATION GENERALE : terrain, équipes, formations, réglages
// =====================================================================

// Terrain aux dimensions réelles (mètres). Longueur sur l'axe X, largeur sur Z.
export const PITCH = {
  length: 105,
  width: 68,
  halfL: 52.5,
  halfW: 34,
  goalHalfWidth: 3.66,
  goalHeight: 2.44,
  goalDepth: 2.2,
  boxDepth: 16.5,
  boxHalfWidth: 20.16,
  smallBoxDepth: 5.5,
  smallBoxHalfWidth: 9.16,
  penaltySpot: 11,
  centerRadius: 9.15
};

// Ballon un peu plus gros que le vrai (0,11 m) pour rester lisible sur mobile
export const BALL_RADIUS = 0.16;
export const GRAVITY = 9.81;

// Durées par défaut
export const DEFAULTS = {
  halfMinutes: 3,          // durée réelle d'une mi-temps (minutes)
  difficulty: 'normal',    // facile | normal | difficile
  weather: 'clair',        // clair | nuageux | pluie | nuit
  quality: 'auto',         // auto | basse | moyenne | haute
  commentary: true,        // commentaires écrits
  voice: false,            // commentaires lus à voix haute
  formation: '4-3-3'
};

export const DIFFICULTY = {
  facile:    { reaction: 0.55, decision: 0.65, stat: 0.85, aggression: 0.6 },
  normal:    { reaction: 0.38, decision: 0.85, stat: 1.0,  aggression: 0.9 },
  difficile: { reaction: 0.24, decision: 1.0,  stat: 1.08, aggression: 1.1 }
};

// ---------------------------------------------------------------------
//  FORMATIONS
//  depth : 0 = sa propre ligne de but, 1 = ligne de but adverse
//  side  : -1 .. 1 (largeur du terrain)
// ---------------------------------------------------------------------
export const FORMATIONS = {
  '4-3-3': [
    { role: 'GK',  depth: 0.02, side: 0 },
    { role: 'DEF', depth: 0.2,  side: -0.72 },
    { role: 'DEF', depth: 0.17, side: -0.25 },
    { role: 'DEF', depth: 0.17, side: 0.25 },
    { role: 'DEF', depth: 0.2,  side: 0.72 },
    { role: 'MID', depth: 0.38, side: -0.45 },
    { role: 'MID', depth: 0.34, side: 0 },
    { role: 'MID', depth: 0.38, side: 0.45 },
    { role: 'ATT', depth: 0.58, side: -0.68 },
    { role: 'ATT', depth: 0.62, side: 0 },
    { role: 'ATT', depth: 0.58, side: 0.68 }
  ],
  '4-4-2': [
    { role: 'GK',  depth: 0.02, side: 0 },
    { role: 'DEF', depth: 0.2,  side: -0.72 },
    { role: 'DEF', depth: 0.17, side: -0.25 },
    { role: 'DEF', depth: 0.17, side: 0.25 },
    { role: 'DEF', depth: 0.2,  side: 0.72 },
    { role: 'MID', depth: 0.4,  side: -0.7 },
    { role: 'MID', depth: 0.36, side: -0.22 },
    { role: 'MID', depth: 0.36, side: 0.22 },
    { role: 'MID', depth: 0.4,  side: 0.7 },
    { role: 'ATT', depth: 0.6,  side: -0.2 },
    { role: 'ATT', depth: 0.6,  side: 0.2 }
  ],
  '4-2-3-1': [
    { role: 'GK',  depth: 0.02, side: 0 },
    { role: 'DEF', depth: 0.2,  side: -0.72 },
    { role: 'DEF', depth: 0.17, side: -0.25 },
    { role: 'DEF', depth: 0.17, side: 0.25 },
    { role: 'DEF', depth: 0.2,  side: 0.72 },
    { role: 'MID', depth: 0.32, side: -0.25 },
    { role: 'MID', depth: 0.32, side: 0.25 },
    { role: 'MID', depth: 0.48, side: -0.65 },
    { role: 'MID', depth: 0.5,  side: 0 },
    { role: 'MID', depth: 0.48, side: 0.65 },
    { role: 'ATT', depth: 0.63, side: 0 }
  ]
};

// Positions au coup d'envoi (chacun dans son camp)
export const KICKOFF_DEPTH = {
  GK: 0.02, DEF: 0.2, MID: 0.36, ATT: 0.47
};

// ---------------------------------------------------------------------
//  EQUIPES FICTIVES
//  rating : niveau général (0-100), les stats des joueurs en découlent
// ---------------------------------------------------------------------
export const TEAMS = [
  {
    id: 'azur', name: 'Azur Étoile', short: 'AZU', rating: 84,
    kit: { shirt: 0x1d5fd6, sleeve: 0xffffff, shorts: 0xffffff, socks: 0x1d5fd6, number: 0xffffff },
    gk: { shirt: 0x1f9e55, shorts: 0x111111, socks: 0x1f9e55 },
    star: { index: 9, name: 'K. Malo', boost: 9 }
  },
  {
    id: 'rubis', name: 'Rubis Athletic', short: 'RUB', rating: 83,
    kit: { shirt: 0xd31b2a, sleeve: 0xd31b2a, shorts: 0x1a1a1a, socks: 0xd31b2a, number: 0xffffff },
    gk: { shirt: 0xf2c200, shorts: 0x111111, socks: 0xf2c200 },
    star: { index: 9, name: 'D. Okoro', boost: 9 }
  },
  {
    id: 'emeraude', name: 'Émeraude FC', short: 'EME', rating: 80,
    kit: { shirt: 0x138a4b, sleeve: 0xffffff, shorts: 0x138a4b, socks: 0xffffff, number: 0xffffff },
    gk: { shirt: 0x7a3fd1, shorts: 0x7a3fd1, socks: 0x7a3fd1 },
    star: { index: 10, name: 'S. Vidal', boost: 8 }
  },
  {
    id: 'soleil', name: 'Soleil United', short: 'SOL', rating: 79,
    kit: { shirt: 0xf3c11b, sleeve: 0x1a3f8f, shorts: 0x1a3f8f, socks: 0xf3c11b, number: 0x1a3f8f },
    gk: { shirt: 0x222222, shorts: 0x222222, socks: 0x222222 },
    star: { index: 8, name: 'A. Mbaye', boost: 8 }
  },
  {
    id: 'nuit', name: 'Nuit Noire FC', short: 'NUI', rating: 81,
    kit: { shirt: 0x1b1b22, sleeve: 0xe0a81e, shorts: 0x1b1b22, socks: 0x1b1b22, number: 0xe0a81e },
    gk: { shirt: 0xe94f9b, shorts: 0xe94f9b, socks: 0xe94f9b },
    star: { index: 9, name: 'L. Renard', boost: 8 }
  },
  {
    id: 'atlas', name: 'Atlas SC', short: 'ATL', rating: 77,
    kit: { shirt: 0xf6f6f6, sleeve: 0xc8102e, shorts: 0xc8102e, socks: 0xf6f6f6, number: 0xc8102e },
    gk: { shirt: 0x2a9fd6, shorts: 0x2a9fd6, socks: 0x2a9fd6 },
    star: { index: 7, name: 'Y. Haddad', boost: 8 }
  },
  {
    id: 'corail', name: 'Corail City', short: 'COR', rating: 76,
    kit: { shirt: 0xff6f4f, sleeve: 0x0f6f73, shorts: 0x0f6f73, socks: 0xff6f4f, number: 0xffffff },
    gk: { shirt: 0x444444, shorts: 0x444444, socks: 0x444444 },
    star: { index: 9, name: 'T. Lindqvist', boost: 7 }
  },
  {
    id: 'givre', name: 'Givre Royal', short: 'GIV', rating: 78,
    kit: { shirt: 0x8fd3ff, sleeve: 0x0d2b52, shorts: 0x0d2b52, socks: 0x8fd3ff, number: 0x0d2b52 },
    gk: { shirt: 0xff8a00, shorts: 0xff8a00, socks: 0xff8a00 },
    star: { index: 10, name: 'M. Costa', boost: 8 }
  }
];

// Noms fictifs pour composer les effectifs
export const FIRST_INITIALS = 'ABCDEFGHIJKLMNOPRSTVY'.split('');
export const SURNAMES = [
  'Moreau', 'Diallo', 'Benali', 'Mercier', 'Koné', 'Fofana', 'Lambert', 'Sylla',
  'Petit', 'Gomis', 'Novak', 'Rossi', 'Santos', 'Becker', 'Adeyemi', 'Lopes',
  'Ricci', 'Horvat', 'Mensah', 'Varga', 'Dupont', 'Camara', 'Silva', 'Keita',
  'Weber', 'Nilsen', 'Ortega', 'Bianchi', 'Kovač', 'Tanaka', 'Ibrahim', 'Leroy',
  'Fischer', 'Morales', 'Okafor', 'Haas', 'Duarte', 'Sow', 'Rey', 'Marchetti',
  'Jansen', 'Balde', 'Ferreira', 'Kaya', 'Roux', 'Traoré', 'Navarro', 'Lund'
];

export const SKIN_TONES = [0xf1c9a5, 0xe0ac82, 0xc68a5e, 0xa0673f, 0x7a4a2a, 0x5a3520];
export const HAIR_COLORS = [0x1a1410, 0x2b1d12, 0x4a3020, 0x7a5a32, 0xc9a25a, 0x0d0d0d];
