import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PITCH } from '../config.js';

// =====================================================================
//  STADE : pelouse, lignes, buts et filets, panneaux LED, tribunes,
//  supporters animés, projecteurs
// =====================================================================

const L = PITCH.halfL;
const W = PITCH.halfW;
const MARGIN = 6;                 // herbe autour des lignes

export function createStadium(scene, opts) {
  const group = new THREE.Group();
  const night = opts.weather === 'nuit';
  const wet = opts.weather === 'pluie';

  group.add(createPitch(opts.grassPx, wet));
  group.add(createGoal(1));
  group.add(createGoal(-1));
  createCornerFlags(group);
  const boards = createBoards(group);
  createStands(group, opts);
  const crowd = createCrowd(group, opts);
  createFloodlights(group, night);
  createDugouts(group);

  scene.add(group);

  let t = 0;
  return {
    group,
    crowd,
    update(dt, excitement) {
      t += dt;
      boards.offset.x = (t * 0.03) % 1;
      crowd.material.userData.uniforms.uTime.value = t;
      const u = crowd.material.userData.uniforms.uExcite;
      u.value += (excitement - u.value) * Math.min(1, dt * 2);
    }
  };
}

// ---------------------------------------------------------------------
//  PELOUSE (texture dessinée : bandes de tonte + toutes les lignes)
// ---------------------------------------------------------------------
function createPitch(px, wet) {
  const totalL = PITCH.length + MARGIN * 2;
  const totalW = PITCH.width + MARGIN * 2;
  const c = document.createElement('canvas');
  c.width = Math.round(totalL * px);
  c.height = Math.round(totalW * px);
  const g = c.getContext('2d');

  // bandes de tonte
  const stripes = 18;
  const sw = (PITCH.length * px) / stripes;
  g.fillStyle = wet ? '#2f6e2a' : '#3b8a33';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < stripes; i++) {
    g.fillStyle = i % 2 ? (wet ? '#2a6526' : '#358030') : (wet ? '#33762e' : '#409238');
    g.fillRect(MARGIN * px + i * sw, 0, sw + 1, c.height);
  }
  // irrégularités de l'herbe
  const n = Math.round(c.width * c.height / 60);
  for (let i = 0; i < n; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,230,0.035)' : 'rgba(0,30,0,0.05)';
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 2);
  }

  // lignes (coordonnées terrain -> pixels)
  const X = x => (x + L + MARGIN) * px;
  const Z = z => (z + W + MARGIN) * px;
  g.strokeStyle = 'rgba(255,255,255,0.92)';
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.lineWidth = Math.max(2, 0.12 * px);

  g.strokeRect(X(-L), Z(-W), PITCH.length * px, PITCH.width * px);
  g.beginPath(); g.moveTo(X(0), Z(-W)); g.lineTo(X(0), Z(W)); g.stroke();
  g.beginPath(); g.arc(X(0), Z(0), PITCH.centerRadius * px, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(X(0), Z(0), 0.25 * px, 0, Math.PI * 2); g.fill();

  for (const s of [-1, 1]) {
    const gx = s * L;
    // surface de réparation
    const bx = gx - s * PITCH.boxDepth;
    g.strokeRect(Math.min(X(gx), X(bx)), Z(-PITCH.boxHalfWidth), PITCH.boxDepth * px, PITCH.boxHalfWidth * 2 * px);
    // surface de but
    const sx = gx - s * PITCH.smallBoxDepth;
    g.strokeRect(Math.min(X(gx), X(sx)), Z(-PITCH.smallBoxHalfWidth), PITCH.smallBoxDepth * px, PITCH.smallBoxHalfWidth * 2 * px);
    // point de penalty
    const ps = gx - s * PITCH.penaltySpot;
    g.beginPath(); g.arc(X(ps), Z(0), 0.22 * px, 0, Math.PI * 2); g.fill();
    // arc de la surface
    const a = Math.acos((PITCH.boxDepth - PITCH.penaltySpot) / PITCH.centerRadius);
    g.beginPath();
    if (s > 0) g.arc(X(ps), Z(0), PITCH.centerRadius * px, Math.PI - a, Math.PI + a);
    else g.arc(X(ps), Z(0), PITCH.centerRadius * px, -a, a);
    g.stroke();
    // arcs de corner
    for (const zs of [-1, 1]) {
      g.beginPath();
      const start = s > 0 ? (zs > 0 ? Math.PI : Math.PI / 2) : (zs > 0 ? -Math.PI / 2 : 0);
      g.arc(X(gx), Z(zs * W), 1 * px, start, start + Math.PI / 2);
      g.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  // relief fin de l'herbe (texture de bruit répétée)
  const nc = document.createElement('canvas');
  nc.width = nc.height = 128;
  const ng = nc.getContext('2d');
  const img = ng.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + Math.random() * 145;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ng.putImageData(img, 0, 0);
  const bump = new THREE.CanvasTexture(nc);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(totalL / 1.5, totalW / 1.5);

  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    bumpMap: bump,
    bumpScale: 0.6,
    roughness: wet ? 0.55 : 0.92,
    metalness: 0
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(totalL, totalW), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;

  // sol autour (piste)
  const outer = new THREE.Mesh(
    new THREE.PlaneGeometry(totalL + 40, totalW + 40),
    new THREE.MeshStandardMaterial({ color: wet ? 0x2c5a27 : 0x2f6b29, roughness: 1 })
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.02;
  outer.receiveShadow = true;

  const grp = new THREE.Group();
  grp.add(mesh, outer);
  return grp;
}

// ---------------------------------------------------------------------
//  BUTS (poteaux ronds, barre, filets)
// ---------------------------------------------------------------------
function netTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 7;
  g.strokeRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function createGoal(side) {
  const grp = new THREE.Group();
  const gw = PITCH.goalHalfWidth;
  const gh = PITCH.goalHeight;
  const depth = PITCH.goalDepth;
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.2 });
  const r = 0.06;

  for (const z of [-gw, gw]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(r, r, gh + r, 14), white);
    post.position.set(0, (gh + r) / 2, z);
    post.castShadow = true;
    grp.add(post);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, gw * 2 + r * 2, 14), white);
  bar.rotation.x = Math.PI / 2;
  bar.position.y = gh;
  bar.castShadow = true;
  grp.add(bar);

  // armature arrière
  const frame = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.5 });
  for (const z of [-gw, gw]) {
    const back = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, gh * 0.8, 8), frame);
    back.position.set(side * depth, gh * 0.4, z);
    grp.add(back);
  }

  // filets
  const tex = netTexture();
  const netMat = (rx, ry) => {
    const t = tex.clone();
    t.needsUpdate = true;
    t.repeat.set(rx, ry);
    return new THREE.MeshStandardMaterial({
      map: t, transparent: true, opacity: 0.9, side: THREE.DoubleSide, roughness: 0.8, depthWrite: false
    });
  };
  const cell = 0.18;
  // fond (incliné)
  const backH = Math.hypot(gh * 0.8, 0.4);
  const backNet = new THREE.Mesh(new THREE.PlaneGeometry(gw * 2, backH), netMat(gw * 2 / cell, backH / cell));
  backNet.rotation.y = Math.PI / 2;
  backNet.position.set(side * (depth - 0.2), gh * 0.4, 0);
  grp.add(backNet);
  // toit
  const top = new THREE.Mesh(new THREE.PlaneGeometry(depth, gw * 2), netMat(depth / cell, gw * 2 / cell));
  top.rotation.x = -Math.PI / 2;
  top.position.set(side * depth / 2, gh - 0.02, 0);
  grp.add(top);
  // côtés
  for (const z of [-gw, gw]) {
    const sideNet = new THREE.Mesh(new THREE.PlaneGeometry(depth, gh), netMat(depth / cell, gh / cell));
    sideNet.position.set(side * depth / 2, gh / 2, z);
    grp.add(sideNet);
  }

  grp.position.x = side * L;
  return grp;
}

function createCornerFlags(group) {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const flagMat = new THREE.MeshStandardMaterial({ color: 0xffd400, side: THREE.DoubleSide });
  for (const x of [-L, L]) {
    for (const z of [-W, W]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 6), poleMat);
      pole.position.set(x, 0.8, z);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), flagMat);
      flag.position.set(x + 0.2 * -Math.sign(x), 1.45, z);
      group.add(pole, flag);
    }
  }
}

// ---------------------------------------------------------------------
//  PANNEAUX PUBLICITAIRES LED (marques fictives, défilement)
// ---------------------------------------------------------------------
function createBoards(group) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 64;
  const g = c.getContext('2d');
  const ads = [
    ['FOOT LEGEND', '#0b3d91'], ['LEGEND CUP', '#c8102e'], ['VOLTA ÉNERGIE', '#111111'],
    ['KORA MOBILE', '#f2a900'], ['AZUR AIRLINES', '#0a7d8c'], ['STADIUM TV', '#5b2a86'],
    ['BOLT SPORT', '#e4572e'], ['FOOT LEGEND', '#16803c']
  ];
  ads.forEach(([txt, col], i) => {
    g.fillStyle = col;
    g.fillRect(i * 256, 0, 256, 64);
    g.fillStyle = '#ffffff';
    g.font = 'italic bold 30px Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(txt, i * 256 + 128, 34);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;

  const mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.5 });
  const h = 0.9;
  const off = 4.2;
  const add = (len, x, z, ry) => {
    const geo = new THREE.BoxGeometry(len, h, 0.12);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * len / 32);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, h / 2, z);
    m.rotation.y = ry;
    m.castShadow = true;
    group.add(m);
  };
  add(PITCH.length + 2 * off, 0, -(W + off), 0);
  add(PITCH.length + 2 * off, 0, W + off, Math.PI);
  add(PITCH.width + 2 * off, L + off + 1, 0, -Math.PI / 2);
  add(PITCH.width + 2 * off, -(L + off + 1), 0, Math.PI / 2);
  return tex;
}

// ---------------------------------------------------------------------
//  TRIBUNES
// ---------------------------------------------------------------------
const STAND = { start: 9, rows: 22, rowDepth: 0.85, rowHeight: 0.45 };

function standFrames() {
  // 4 tribunes : longueur, position, rotation (face au terrain)
  return [
    { len: PITCH.length + 14, x: 0, z: -(W + STAND.start), ry: 0 },
    { len: PITCH.length + 14, x: 0, z: W + STAND.start, ry: Math.PI },
    { len: PITCH.width + 10, x: L + STAND.start, z: 0, ry: -Math.PI / 2 },
    { len: PITCH.width + 10, x: -(L + STAND.start), z: 0, ry: Math.PI / 2 }
  ];
}

function createStands(group, opts) {
  const concrete = new THREE.MeshStandardMaterial({ color: 0x80868f, roughness: 0.9 });
  const seats = new THREE.MeshStandardMaterial({ color: opts.seatColor || 0x1d3f7a, roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.45, metalness: 0.4, side: THREE.DoubleSide });

  for (const f of standFrames()) {
    const s = new THREE.Group();
    const steps = [];
    for (let i = 0; i < STAND.rows; i++) {
      const h = (i + 1) * STAND.rowHeight;
      const geo = new THREE.BoxGeometry(f.len, h, STAND.rowDepth);
      geo.translate(0, h / 2, -(i * STAND.rowDepth + STAND.rowDepth / 2));
      steps.push(geo);
    }
    const stepMesh = new THREE.Mesh(mergeGeometries(steps), seats);
    stepMesh.receiveShadow = true;
    s.add(stepMesh);

    // mur du fond et toit
    const depth = STAND.rows * STAND.rowDepth;
    const topH = STAND.rows * STAND.rowHeight;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(f.len, topH + 6, 0.6), concrete);
    wall.position.set(0, (topH + 6) / 2, -depth - 0.3);
    s.add(wall);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(f.len + 2, 0.4, depth + 4), roofMat);
    roof.position.set(0, topH + 6.5, -depth / 2 + 1);
    roof.rotation.x = -0.08;
    roof.castShadow = false;
    s.add(roof);
    // mur avant (bord du terrain)
    const front = new THREE.Mesh(new THREE.BoxGeometry(f.len, 1.2, 0.3), concrete);
    front.position.set(0, 0.6, 0.15);
    s.add(front);

    s.position.set(f.x, 0, f.z);
    s.rotation.y = f.ry;
    group.add(s);
  }
}

// ---------------------------------------------------------------------
//  SUPPORTERS : instanciés, animés dans le shader (sautent sur les buts)
// ---------------------------------------------------------------------
function createCrowd(group, opts) {
  // silhouette simple : corps + tête
  const body = new THREE.BoxGeometry(0.42, 0.62, 0.28);
  body.translate(0, 0.31, 0);
  const head = new THREE.SphereGeometry(0.12, 8, 6);
  head.translate(0, 0.75, 0);
  const geo = mergeGeometries([body, head]);

  const frames = standFrames();
  const seatsPerRow = frames.map(f => Math.floor(f.len / 0.62));
  const totalSeats = seatsPerRow.reduce((a, n) => a + n * STAND.rows, 0);
  const count = Math.min(opts.crowd, totalSeats);
  const fill = count / totalSeats;

  const colorsHome = [opts.homeColor, opts.homeColor, 0xffffff, opts.homeColor];
  const colorsAway = [opts.awayColor, opts.awayColor, 0xffffff];
  const neutral = [0x2b2b2b, 0xe8e8e8, 0x3a5ba0, 0x8a2a2a, 0xd9b44a, 0x4a7a3a];

  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const uniforms = { uTime: { value: 0 }, uExcite: { value: 0 } };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uExcite = uniforms.uExcite;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPhase;\nuniform float uTime;\nuniform float uExcite;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float bounce = abs(sin(uTime * (3.0 + aPhase * 2.0) + aPhase * 30.0));
        float sway = sin(uTime * 1.3 + aPhase * 20.0) * 0.04;
        transformed.y += bounce * (0.03 + uExcite * 0.45 * step(0.35, aPhase));
        transformed.x += sway;`);
  };

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const phases = new Float32Array(count);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  let i = 0;

  frames.forEach((f, fi) => {
    const n = seatsPerRow[fi];
    const rot = new THREE.Quaternion().setFromAxisAngle(up, f.ry);
    for (let r = 0; r < STAND.rows; r++) {
      for (let k = 0; k < n; k++) {
        if (i >= count) return;
        if (Math.random() > fill * 1.02) continue;
        // position locale dans la tribune puis rotation
        pos.set(-f.len / 2 + (k + 0.5) * (f.len / n) + (Math.random() - 0.5) * 0.15,
          (r + 1) * STAND.rowHeight,
          -(r * STAND.rowDepth + STAND.rowDepth * 0.45));
        pos.applyQuaternion(rot).add(new THREE.Vector3(f.x, 0, f.z));
        q.copy(rot);
        const sc = 0.9 + Math.random() * 0.2;
        scl.set(sc, sc, sc);
        m4.compose(pos, q, scl);
        mesh.setMatrixAt(i, m4);
        // couleurs : tribune côté domicile / extérieur
        const homeSide = fi === 0 || fi === 3;
        const r0 = Math.random();
        const list = r0 < 0.6 ? (homeSide ? colorsHome : colorsAway) : neutral;
        col.setHex(list[Math.floor(Math.random() * list.length)]);
        mesh.setColorAt(i, col);
        phases[i] = Math.random();
        i++;
      }
    }
  });
  mesh.count = i;
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  group.add(mesh);
  return mesh;
}

// ---------------------------------------------------------------------
//  PROJECTEURS ET BANCS
// ---------------------------------------------------------------------
function createFloodlights(group, night) {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.6, metalness: 0.5 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, emissive: 0xfffbe8, emissiveIntensity: night ? 3 : 0.6
  });
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = sx * (L + 22);
    const z = sz * (W + 24);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 42, 10), poleMat);
    pole.position.set(x, 21, z);
    group.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(8, 5, 0.8), lampMat);
    head.position.set(x, 43, z);
    head.lookAt(0, 0, 0);
    group.add(head);
    if (night) {
      // halo lumineux
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTexture(), color: 0xfff6dd, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      }));
      halo.scale.set(26, 26, 1);
      halo.position.set(x, 43, z);
      group.add(halo);
    }
  }
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,250,220,0.5)');
  grd.addColorStop(1, 'rgba(255,250,220,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

function createDugouts(group) {
  const glass = new THREE.MeshStandardMaterial({ color: 0xaad4ff, transparent: true, opacity: 0.35, roughness: 0.1 });
  const seat = new THREE.MeshStandardMaterial({ color: 0x222831 });
  for (const x of [-14, 14]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(9, 0.9, 1.4), seat);
    bench.position.set(x, 0.45, W + 6.6);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.1, 2), glass);
    roof.position.set(x, 2.1, W + 6.6);
    group.add(bench, roof);
  }
}
