import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, curve, damp } from '../utils.js';

// =====================================================================
//  MODELE 3D D'UN JOUEUR : corps humain articulé + animations
//  Chaque segment du corps = 1 maillage (couleurs par sommet, un seul
//  matériau partagé) pour rester rapide sur mobile.
//  Le joueur regarde vers +Z (local), sa gauche est +X.
// =====================================================================

const sharedMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
const numberCache = new Map();

// colore une géométrie (attribut de couleur par sommet)
function colored(geo, color) {
  const g = geo.index ? geo : geo;
  g.deleteAttribute('uv');
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function capsule(r, len, color, sx = 1, sz = 1, y = 0, seg = 10) {
  const g = new THREE.CapsuleGeometry(r, len, 4, seg);
  g.scale(sx, 1, sz);
  g.translate(0, y, 0);
  return colored(g, color);
}

function sphere(r, color, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 12) {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2));
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return colored(g, color);
}

function box(w, h, d, color, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return colored(g, color);
}

function cyl(rt, rb, h, color, y = 0, seg = 10) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(0, y, 0);
  return colored(g, color);
}

function mesh(parts, shadow) {
  const m = new THREE.Mesh(mergeGeometries(parts), sharedMaterial);
  m.castShadow = shadow;
  m.receiveShadow = false;
  return m;
}

// texture du numéro et du nom dans le dos
function backTexture(number, name, color) {
  const key = `${number}|${name}|${color}`;
  if (numberCache.has(key)) return numberCache.get(key);
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 160;
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#' + new THREE.Color(color).getHexString();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 20px Arial';
  g.fillText(name.split(' ').pop().toUpperCase(), 64, 22);
  g.font = 'bold 96px Arial';
  g.fillText(String(number), 64, 98);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  numberCache.set(key, t);
  return t;
}

// ---------------------------------------------------------------------
//  construction du joueur
// ---------------------------------------------------------------------
export function createPlayerModel(player, kit, opts = {}) {
  const look = player.look;
  const shadow = opts.shadows !== false;
  const isGK = player.isGK;
  const shirt = isGK ? kit.gk.shirt : kit.shirt;
  const sleeve = isGK ? kit.gk.shirt : kit.sleeve;
  const shorts = isGK ? kit.gk.shorts : kit.shorts;
  const socks = isGK ? kit.gk.socks : kit.socks;
  const skin = look.skin;
  const hair = look.hair;
  const boots = look.boots;
  const gloves = isGK ? 0xf2f2f2 : skin;
  const s = look.height;

  const root = new THREE.Group();
  root.scale.setScalar(s);

  // pivot du corps entier (chutes, plongeons, glissades)
  const body = new THREE.Group();
  body.position.y = 0.98;
  root.add(body);

  // bassin + short
  const hips = new THREE.Group();
  body.add(hips);
  hips.add(mesh([capsule(0.15, 0.1, shorts, 1.25, 0.82, -0.02)], shadow));

  // buste (maillot) : pivot au bas du dos
  const chest = new THREE.Group();
  chest.position.y = 0.08;
  hips.add(chest);
  chest.add(mesh([
    capsule(0.165, 0.3, shirt, 1.22, 0.78, 0.26),
    // col
    cyl(0.07, 0.08, 0.05, sleeve, 0.53, 10),
    // épaules
    sphere(0.085, shirt, 0.19, 0.44, 0, 1, 0.9, 1),
    sphere(0.085, shirt, -0.19, 0.44, 0, 1, 0.9, 1)
  ], shadow));

  // numéro et nom dans le dos
  const back = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.32),
    new THREE.MeshBasicMaterial({
      map: backTexture(player.number, player.name, kit.number || 0xffffff),
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4
    })
  );
  back.position.set(0, 0.3, -0.132);
  back.rotation.y = Math.PI;
  chest.add(back);

  // numéro devant (petit)
  const front = back.clone();
  front.scale.setScalar(0.45);
  front.position.set(0.07, 0.36, 0.132);
  front.rotation.y = 0;
  chest.add(front);

  // cou + tête
  const neck = new THREE.Group();
  neck.position.y = 0.55;
  chest.add(neck);
  const headParts = [
    cyl(0.052, 0.058, 0.1, skin, 0.04, 8),
    // crâne et visage
    sphere(0.108, skin, 0, 0.19, 0.005, 0.95, 1.12, 1.02, 16),
    // mâchoire
    sphere(0.085, skin, 0, 0.13, 0.03, 1, 0.8, 1.05, 12),
    // nez
    sphere(0.022, skin, 0, 0.18, 0.108, 0.8, 1.2, 1, 8),
    // oreilles
    sphere(0.028, skin, 0.1, 0.18, 0, 0.5, 1, 0.8, 8),
    sphere(0.028, skin, -0.1, 0.18, 0, 0.5, 1, 0.8, 8),
    // yeux
    sphere(0.014, 0xffffff, 0.037, 0.205, 0.093, 1, 0.8, 0.6, 8),
    sphere(0.014, 0xffffff, -0.037, 0.205, 0.093, 1, 0.8, 0.6, 8),
    sphere(0.008, 0x1a120c, 0.037, 0.205, 0.101, 1, 1, 0.6, 6),
    sphere(0.008, 0x1a120c, -0.037, 0.205, 0.101, 1, 1, 0.6, 6),
    // sourcils
    box(0.032, 0.008, 0.01, hair, 0.037, 0.228, 0.098),
    box(0.032, 0.008, 0.01, hair, -0.037, 0.228, 0.098),
    // bouche
    box(0.034, 0.006, 0.01, 0x6b3a2c, 0, 0.135, 0.105)
  ];
  // coupe de cheveux
  switch (look.hairStyle) {
    case 0: // ras
      headParts.push(sphere(0.111, hair, 0, 0.215, -0.005, 0.97, 0.85, 1.03, 14));
      break;
    case 1: // court
      headParts.push(sphere(0.116, hair, 0, 0.225, -0.012, 0.99, 0.88, 1.05, 14));
      break;
    case 2: // touffu
      headParts.push(sphere(0.13, hair, 0, 0.245, -0.015, 1.02, 0.9, 1.05, 14));
      break;
    case 3: // long attaché
      headParts.push(sphere(0.117, hair, 0, 0.225, -0.012, 0.99, 0.88, 1.05, 14));
      headParts.push(sphere(0.05, hair, 0, 0.19, -0.13, 1, 1.3, 1, 10));
      break;
    default: // crâne rasé : rien
      break;
  }
  if (look.beard) headParts.push(sphere(0.088, hair, 0, 0.12, 0.035, 1.02, 0.78, 1.04, 12));
  // on retire l'avant du crâne recouvert par les cheveux : les cheveux sont
  // placés légèrement en arrière, le visage reste visible
  const head = mesh(headParts, shadow);
  neck.add(head);

  // bras
  function makeArm(side) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.215, 0.43, 0);
    chest.add(shoulder);
    shoulder.add(mesh([
      cyl(0.062, 0.058, 0.17, sleeve, -0.06, 10),
      capsule(0.047, 0.16, skin, 1, 1, -0.17, 8)
    ], shadow));
    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);
    elbow.add(mesh([
      capsule(0.042, 0.18, isGK ? shirt : skin, 1, 1, -0.11, 8),
      sphere(isGK ? 0.058 : 0.045, gloves, 0, -0.25, 0.01, 1, 1.2, 0.8, 8)
    ], shadow));
    return { shoulder, elbow };
  }
  const armL = makeArm(1);
  const armR = makeArm(-1);

  // jambes
  function makeLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.05, 0);
    hips.add(hip);
    hip.add(mesh([
      cyl(0.09, 0.08, 0.2, shorts, -0.06, 10),
      capsule(0.068, 0.24, skin, 1, 1, -0.24, 8)
    ], shadow));
    const knee = new THREE.Group();
    knee.position.y = -0.44;
    hip.add(knee);
    knee.add(mesh([
      capsule(0.058, 0.28, socks, 1, 1.05, -0.2, 8),
      // protège-tibia (renflement)
      sphere(0.05, socks, 0, -0.16, 0.025, 1, 1.6, 0.8, 8),
      // chaussure
      box(0.085, 0.07, 0.24, boots, 0, -0.45, 0.05),
      sphere(0.045, boots, 0, -0.45, 0.16, 1, 0.75, 1, 8)
    ], shadow));
    return { hip, knee };
  }
  const legL = makeLeg(1);
  const legR = makeLeg(-1);

  // ombre ronde (qualité basse : pas d'ombres portées)
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.015;
  blob.visible = !shadow;
  root.add(blob);

  return {
    root, body, hips, chest, neck, head, armL, armR, legL, legR, blob,
    phase: Math.random() * 10,
    lean: 0,
    run: 0,
    bodyY: 0.98
  };
}

// ---------------------------------------------------------------------
//  animation : course + actions (frappe, tacle, plongeon…)
// ---------------------------------------------------------------------
export function animatePlayerModel(m, player, dt, time) {
  const sp = player.speed;
  const act = player.action;

  // position / orientation
  m.root.position.set(player.pos.x, 0, player.pos.z);
  m.root.rotation.y = player.heading;
  m.root.visible = !player.sentOff;
  if (player.sentOff) return;

  // ---- locomotion ----
  const run = clamp(sp / 8, 0, 1);
  m.run = damp(m.run, run, 10, dt);
  const r = m.run;
  // fréquence de pas proportionnelle à la vitesse
  m.phase += dt * (sp > 0.3 ? 2.4 + sp * 1.05 : 0);
  const ph = m.phase;
  const swing = Math.sin(ph);
  const amp = 0.12 + r * 0.75;

  let bodyY = 0.98 - r * 0.05 + Math.abs(Math.cos(ph)) * 0.05 * r;
  let bodyRx = 0;   // inclinaison avant (+) / arrière (-)
  let bodyRz = 0;   // inclinaison latérale
  let bodyX = 0;
  let chestRx = 0.04 + r * 0.22;
  let chestRy = -swing * 0.12 * r;
  let neckRx = -chestRx * 0.6;

  let hipL = -swing * amp;
  let hipR = swing * amp;
  let kneeL = r * (0.25 + 1.1 * Math.max(0, Math.cos(ph)));
  let kneeR = r * (0.25 + 1.1 * Math.max(0, -Math.cos(ph)));
  if (sp < 0.3) {
    // au repos : légère flexion, respiration
    kneeL = kneeR = 0.08;
    hipL = hipR = -0.04;
    chestRx = 0.03 + Math.sin(time * 2 + m.phase) * 0.015;
  }
  let shL = swing * (0.15 + r * 0.7);
  let shR = -swing * (0.15 + r * 0.7);
  let shLz = 0.12;
  let shRz = -0.12;
  let elL = -(0.35 + r * 1.0);
  let elR = -(0.35 + r * 1.0);

  // ---- actions ----
  if (act) {
    const t = clamp(act.t / act.dur, 0, 1);
    switch (act.name) {
      case 'kick':
      case 'pass':
      case 'lob': {
        const k = act.name === 'pass' ? 0.65 : 1;
        // jambe droite : élan arrière puis frappe vers l'avant
        hipR = curve([[0, hipR], [0.25, 0.75 * k], [0.5, -1.25 * k], [0.75, -0.55 * k], [1, hipR]], t);
        kneeR = curve([[0, kneeR], [0.25, 1.4 * k], [0.5, 0.1], [1, kneeR]], t);
        hipL = curve([[0, hipL], [0.4, 0.15], [1, hipL]], t);
        kneeL = curve([[0, kneeL], [0.4, 0.35], [1, kneeL]], t);
        chestRx = curve([[0, chestRx], [0.5, act.name === 'lob' ? -0.3 : -0.12], [1, chestRx]], t);
        shLz = curve([[0, 0.12], [0.45, 1.0], [1, 0.12]], t);
        shRz = curve([[0, -0.12], [0.45, -0.5], [1, -0.12]], t);
        shL = curve([[0, shL], [0.45, -0.4], [1, shL]], t);
        break;
      }
      case 'header': {
        const jump = Math.sin(Math.PI * t);
        bodyY += jump * 0.42;
        chestRx = curve([[0, -0.1], [0.4, -0.5], [0.6, 0.55], [1, 0.05]], t);
        neckRx = curve([[0, 0], [0.4, -0.3], [0.6, 0.45], [1, 0]], t);
        shLz = 0.9 * jump + 0.12;
        shRz = -0.9 * jump - 0.12;
        kneeL = kneeR = 0.5 * jump + 0.1;
        hipL = hipR = -0.2 * jump;
        break;
      }
      case 'tackle': {
        hipR = curve([[0, hipR], [0.35, -1.0], [1, hipR]], t);
        kneeR = curve([[0, kneeR], [0.35, 0.3], [1, kneeR]], t);
        kneeL = curve([[0, kneeL], [0.35, 0.8], [1, kneeL]], t);
        chestRx = curve([[0, chestRx], [0.35, 0.35], [1, chestRx]], t);
        bodyY -= curve([[0, 0], [0.35, 0.15], [1, 0]], t);
        break;
      }
      case 'slide': {
        // glissade : corps vers l'arrière, jambes devant
        const k = curve([[0, 0], [0.15, 1], [0.75, 1], [1, 0]], t);
        bodyY = 0.98 - 0.68 * k;
        bodyRx = -1.05 * k;
        hipR = -1.35 * k + hipR * (1 - k);
        hipL = -0.6 * k + hipL * (1 - k);
        kneeR = 0.1 * k + kneeR * (1 - k);
        kneeL = 1.3 * k + kneeL * (1 - k);
        chestRx = 0.35 * k;
        shL = 0.9 * k;
        shR = -0.4 * k;
        shLz = 0.6 * k + 0.12;
        elL = -0.2;
        break;
      }
      case 'fall': {
        // chute vers l'avant puis se relève
        const k = curve([[0, 0], [0.2, 1], [0.7, 1], [1, 0]], t);
        bodyY = 0.98 - 0.8 * k;
        bodyRx = 1.45 * k;
        shL = -2.6 * k;
        shR = -2.6 * k;
        elL = elR = -0.3 * k;
        kneeL = 0.3 + 0.4 * k;
        kneeR = 0.2 + 0.6 * k;
        hipL = hipR = 0.1 * k;
        break;
      }
      case 'dive': {
        // plongeon du gardien sur le côté
        const d = act.data.dir;
        // côté du plongeon par rapport à l'orientation (+1 = sa gauche)
        const left = d.x * Math.cos(player.heading) - d.z * Math.sin(player.heading);
        const side = left >= 0 ? 1 : -1;
        const k = curve([[0, 0], [0.25, 1], [0.7, 1], [1, 0]], t);
        const high = act.data.high ? 1 : 0;
        bodyY = 0.98 - 0.55 * k + Math.sin(Math.PI * clamp(t * 1.8, 0, 1)) * (0.25 + high * 0.35);
        bodyRz = -side * 1.35 * k;
        // bras tendus au-dessus de la tête
        shLz = (0.12 + 2.7 * k) * (side > 0 ? 1 : 0.85);
        shRz = -(0.12 + 2.7 * k) * (side < 0 ? 1 : 0.85);
        shL = shR = 0;
        elL = elR = -0.1;
        hipL = side > 0 ? -0.2 * k : 0.25 * k;
        hipR = side < 0 ? -0.2 * k : 0.25 * k;
        kneeL = kneeR = 0.25;
        break;
      }
      case 'catch': {
        // ballon serré contre la poitrine
        const k = curve([[0, 0], [0.3, 1], [1, 1]], t);
        shL = shR = -1.1 * k;
        elL = elR = -1.4 * k;
        shLz = 0.25;
        shRz = -0.25;
        chestRx = 0.25 * k;
        break;
      }
      case 'throw': {
        // touche : ballon au-dessus de la tête puis lancer
        shL = shR = curve([[0, -2.9], [0.45, -3.1], [0.7, -1.6], [1, -0.6]], t);
        elL = elR = curve([[0, -1.3], [0.45, -1.6], [0.7, -0.2], [1, -0.3]], t);
        chestRx = curve([[0, -0.25], [0.45, -0.35], [0.7, 0.25], [1, 0.05]], t);
        break;
      }
      case 'skill': {
        // crochet : déhanché + jambe qui enveloppe le ballon
        const side = act.data.side || 1;
        const k = Math.sin(Math.PI * t);
        bodyRz = side * 0.25 * k;
        hipR = -0.6 * k + hipR * (1 - k);
        kneeR = 0.6 * k + kneeR * (1 - k);
        shLz = 0.12 + 0.5 * k;
        shRz = -0.12 - 0.5 * k;
        break;
      }
      case 'celebrate': {
        // course bras écartés puis sauts poing levé
        const jump = t > 0.55 ? Math.abs(Math.sin(t * 22)) : 0;
        bodyY += jump * 0.35;
        shLz = 1.3 + (t > 0.55 ? 1.2 : 0);
        shRz = -(1.3 + (t > 0.55 ? 0.2 : 0));
        shL = 0;
        shR = t > 0.55 ? -2.8 : 0;
        elL = -0.15;
        elR = t > 0.55 ? -0.6 : -0.15;
        chestRx = -0.1;
        neckRx = -0.25;
        break;
      }
      case 'stunned': {
        chestRx = 0.15;
        break;
      }
      default:
        break;
    }
  }

  // tête tournée vers le ballon légèrement (contrôle)
  m.body.position.set(bodyX, bodyY, 0);
  m.body.rotation.set(bodyRx, 0, bodyRz);
  m.chest.rotation.set(chestRx, chestRy, 0);
  m.neck.rotation.set(neckRx, 0, 0);
  m.hips.rotation.y = -chestRy * 0.5;

  m.legL.hip.rotation.x = hipL;
  m.legR.hip.rotation.x = hipR;
  m.legL.knee.rotation.x = kneeL;
  m.legR.knee.rotation.x = kneeR;

  m.armL.shoulder.rotation.set(shL, 0, shLz);
  m.armR.shoulder.rotation.set(shR, 0, shRz);
  m.armL.elbow.rotation.x = elL;
  m.armR.elbow.rotation.x = elR;
}

// arbitre (tenue noire)
export function createRefereeModel(shadows) {
  const ref = {
    name: 'Arbitre', number: '', isGK: false,
    look: { skin: 0xc68a5e, hair: 0x1a1410, hairStyle: 4, beard: false, height: 1, boots: 0x111111 }
  };
  const kit = { shirt: 0x111111, sleeve: 0x111111, shorts: 0x111111, socks: 0x111111, number: 0x111111, gk: {} };
  return createPlayerModel(ref, kit, { shadows });
}
