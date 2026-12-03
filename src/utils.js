// Petites fonctions mathématiques partagées

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = list => list[Math.floor(Math.random() * list.length)];
export const chance = p => Math.random() < p;

// distance horizontale (x, z)
export const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// angle (radians) normalisé dans [-PI, PI]
export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// cap (heading) : 0 = vers +Z, PI/2 = vers +X
export const headingOf = (x, z) => Math.atan2(x, z);

// distance d'un point P au segment AB (plan x/z)
export function distToSegment(p, a, b) {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const len2 = abx * abx + abz * abz || 1e-6;
  let t = ((p.x - a.x) * abx + (p.z - a.z) * abz) / len2;
  t = clamp(t, 0, 1);
  const x = a.x + abx * t;
  const z = a.z + abz * t;
  return { d: Math.hypot(p.x - x, p.z - z), t };
}

// amortissement indépendant du nombre d'images par seconde
export const damp = (current, target, lambda, dt) =>
  lerp(current, target, 1 - Math.exp(-lambda * dt));

// courbe lissée définie par des points [t, valeur] (t de 0 à 1)
export function curve(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      const k = (t - t0) / (t1 - t0 || 1);
      const s = k * k * (3 - 2 * k);
      return v0 + (v1 - v0) * s;
    }
  }
  return keys[keys.length - 1][1];
}
