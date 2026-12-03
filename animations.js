import { FBXLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';

// ---------- ANIMATIONS D'ACTION ----------
// Mets les fichiers Mixamo dans le dossier animations/ (voir animations/README.md).
// Si un fichier manque, une animation de remplacement est générée par le code.
//
//  file        : fichier Mixamo (.fbx, ou .glb)
//  start       : moment (en s) du clip où l'animation commence dans le jeu
//                (ex. pour sauter l'élan et frapper au bon moment)
//  speed       : vitesse de lecture
//  duration    : durée de l'animation de remplacement
//  maxDuration : durée max d'un clip Mixamo (coupé au-delà)
//  lockMove    : le joueur IA reste sur place pendant l'animation
//  clipSide    : plongeon uniquement : 1 si le clip plonge vers la gauche
//                du gardien, -1 vers sa droite (le jeu inverse pour l'autre côté)
export const ANIMATIONS = {
  kick:      { file: 'animations/kick.fbx',      start: 0, speed: 1.3, duration: 0.5, maxDuration: 1.0 },
  pass:      { file: 'animations/pass.fbx',      start: 0, speed: 1.3, duration: 0.4, maxDuration: 0.9 },
  tackle:    { file: 'animations/tackle.fbx',    start: 0, speed: 1.2, duration: 0.6, maxDuration: 1.2, lockMove: true },
  dive:      { file: 'animations/dive.fbx',      start: 0, speed: 1.3, duration: 0.9, maxDuration: 1.4, lockMove: true, clipSide: 1 },
  celebrate: { file: 'animations/celebrate.fbx', start: 0, speed: 1.0, duration: 2.2, maxDuration: 2.5, lockMove: true }
};

// ---------- CHARGEMENT DES FICHIERS ----------
export async function loadAnimationClips() {
  const fbx = new FBXLoader();
  const gltf = new GLTFLoader();
  const clips = {};

  await Promise.all(Object.entries(ANIMATIONS).map(async ([name, cfg]) => {
    // vérifie d'abord que le fichier existe (évite les erreurs du chargeur)
    try {
      const head = await fetch(cfg.file, { method: 'HEAD' });
      if (!head.ok) return;
    } catch {
      return;
    }

    try {
      const loader = /\.(glb|gltf)$/i.test(cfg.file) ? gltf : fbx;
      const result = await loader.loadAsync(cfg.file);
      const clip = result.animations && result.animations[0];
      if (clip) clips[name] = clip;
    } catch (err) {
      console.warn(`Animation "${name}" illisible (${cfg.file})`, err);
    }
  }));

  const found = Object.keys(clips);
  console.log(found.length
    ? `Animations Mixamo chargées : ${found.join(', ')}`
    : 'Aucune animation Mixamo trouvée : animations de remplacement utilisées');

  return clips;
}

// nom d'os sans préfixe Mixamo ("mixamorig:RightUpLeg" -> "RightUpLeg")
export function boneKey(name) {
  return name.replace(/^mixamorig\d*[:_]?/i, '');
}

// ---------- ADAPTATION D'UN CLIP MIXAMO AU MODELE ----------
// - renomme les pistes vers les os du modèle
// - garde les rotations, et seulement la hauteur/le mouvement des hanches
//   (mis à l'échelle du modèle, sans déplacement sur le terrain)
export function prepareClip(THREE, clip, bones, hipsRestY) {
  const tracks = [];

  clip.tracks.forEach(track => {
    const dot = track.name.lastIndexOf('.');
    const node = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    const bone = bones[boneKey(node.split('/').pop())];
    if (!bone) return;

    if (prop === 'quaternion') {
      tracks.push(new THREE.QuaternionKeyframeTrack(
        `${bone.name}.quaternion`, track.times, track.values));
    } else if (prop === 'position' && boneKey(bone.name) === 'Hips') {
      const v = Float32Array.from(track.values);
      const x0 = v[0];
      const z0 = v[2];
      const ratio = v[1] ? hipsRestY / v[1] : 1;
      for (let i = 0; i < v.length; i += 3) {
        v[i] = (v[i] - x0) * ratio;
        v[i + 1] *= ratio;
        v[i + 2] = (v[i + 2] - z0) * ratio;
      }
      tracks.push(new THREE.VectorKeyframeTrack(
        `${bone.name}.position`, track.times, v));
    }
  });

  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

// ---------- ANIMATIONS DE REMPLACEMENT (code) ----------
// courbe définie par des points [t (0..1), valeur], lissée entre les points
function curve(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      const k = (t - t0) / (t1 - t0);
      const s = k * k * (3 - 2 * k);
      return v0 + (v1 - v0) * s;
    }
  }
  return keys[keys.length - 1][1];
}

// angles positifs autour de X = jambe vers l'arrière
const KICK = {
  upLeg: [[0, 0], [0.3, 0.7], [0.55, -1.2], [0.8, -0.4], [1, 0]],
  knee:  [[0, 0], [0.3, 1.3], [0.55, 0.1], [1, 0]],
  lean:  [[0, 0], [0.55, -0.2], [1, 0]],
  arm:   [[0, 0], [0.5, 0.8], [1, 0]]
};
const ENVELOPE = [[0, 0], [0.12, 1], [0.85, 1], [1, 0]];
const DIVE_ENV = [[0, 0], [0.3, 1], [0.75, 1], [1, 0]];

const AX = { x: null, z: null };
const _q = { q: null, pq: null, mq: null, qa: null };

// tourne un os autour d'un axe exprimé dans le repère du modèle
function rotateBone(THREE, model, bone, axis, angle) {
  if (!bone || !angle) return;
  _q.q ??= new THREE.Quaternion();
  _q.pq ??= new THREE.Quaternion();
  _q.mq ??= new THREE.Quaternion();
  _q.qa ??= new THREE.Quaternion();

  bone.parent.updateWorldMatrix(true, false);
  model.getWorldQuaternion(_q.mq).invert();
  bone.parent.getWorldQuaternion(_q.pq).premultiply(_q.mq);
  _q.qa.setFromAxisAngle(axis, angle);
  _q.q.copy(_q.pq).invert().multiply(_q.qa).multiply(_q.pq);
  bone.quaternion.premultiply(_q.q);
}

// applique la pose de remplacement ; t = progression 0..1
export function applyProceduralPose(THREE, p, name, t, side) {
  AX.x ??= new THREE.Vector3(1, 0, 0);
  AX.z ??= new THREE.Vector3(0, 0, 1);

  const strength = name === 'pass' ? 0.6 : name === 'tackle' ? 0.8 : 1;

  // ----- modèle 3D animé (os Mixamo) -----
  if (p.model) {
    const b = p.bones;
    const m = p.model;

    if (name === 'kick' || name === 'pass' || name === 'tackle') {
      rotateBone(THREE, m, b.RightUpLeg, AX.x, curve(KICK.upLeg, t) * strength);
      rotateBone(THREE, m, b.RightLeg, AX.x, curve(KICK.knee, t) * strength);
      rotateBone(THREE, m, b.Spine, AX.x, curve(KICK.lean, t) * strength);
      rotateBone(THREE, m, b.LeftArm, AX.z, curve(KICK.arm, t) * strength);
    }

    if (name === 'celebrate') {
      const env = curve(ENVELOPE, t);
      const pump = Math.sin(t * Math.PI * 6) * 0.25;
      rotateBone(THREE, m, b.LeftArm, AX.z, (2.4 + pump) * env);
      rotateBone(THREE, m, b.RightArm, AX.z, -(2.4 - pump) * env);
      m.position.y = Math.abs(Math.sin(t * Math.PI * 5)) * 0.35 * env;
    }

    if (name === 'dive') {
      const env = curve(DIVE_ENV, t);
      m.rotation.z = -side * 1.3 * env;
      m.position.x = side * 1.2 * env;
      m.position.y = Math.sin(Math.min(t * 2, 1) * Math.PI) * 0.4;
      rotateBone(THREE, m, b.LeftArm, AX.z, 2.6 * env);
      rotateBone(THREE, m, b.RightArm, AX.z, -2.6 * env);
    }
    return;
  }

  // ----- joueur simple (formes géométriques) -----
  if (name === 'kick' || name === 'pass' || name === 'tackle') {
    p.legs[1].rotation.x = curve(KICK.upLeg, t) * strength;
  }
  if (name === 'celebrate' || name === 'dive') {
    const env = curve(ENVELOPE, t);
    p.leftArm.rotation.z = -2.6 * env;
    p.rightArm.rotation.z = 2.6 * env;
  }
}

// remet le modèle en place après une animation qui le déplace
export function resetProceduralPose(p) {
  if (p.model) {
    p.model.position.set(0, 0, 0);
    p.model.rotation.z = 0;
    p.model.scale.x = Math.abs(p.model.scale.x);
  } else {
    p.leftArm.rotation.z = 0;
    p.rightArm.rotation.z = 0;
  }
}
