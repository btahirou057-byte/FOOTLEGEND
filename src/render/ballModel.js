import * as THREE from 'three';
import { BALL_RADIUS } from '../config.js';

// =====================================================================
//  BALLON 3D : texture à panneaux, rotation selon la vitesse, ombre
// =====================================================================

function ballTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f7f7f7';
  g.fillRect(0, 0, 512, 256);
  // panneaux style ballon moderne
  const colors = ['#141414', '#d4202c', '#141414', '#1b56c9'];
  for (let i = 0; i < 12; i++) {
    const x = (i % 6) * 86 + (i < 6 ? 20 : 62);
    const y = i < 6 ? 70 : 186;
    g.fillStyle = colors[i % colors.length];
    g.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 - Math.PI / 2;
      const px = x + Math.cos(a) * 26;
      const py = y + Math.sin(a) * 30;
      if (k === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.fill();
  }
  // coutures
  g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.lineWidth = 2;
  for (let y = 0; y < 256; y += 32) {
    g.beginPath(); g.moveTo(0, y); g.lineTo(512, y + 16); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createBallModel(scene) {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS, 24, 16),
    new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.45, metalness: 0 })
  );
  mesh.castShadow = true;
  scene.add(mesh);

  // ombre ronde toujours visible (repère de hauteur pour les ballons aériens)
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(BALL_RADIUS * 1.2, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  const axis = new THREE.Vector3();
  const q = new THREE.Quaternion();

  return {
    mesh,
    update(ball, dt) {
      mesh.position.copy(ball.pos);
      // roulement : axe perpendiculaire au déplacement
      const sp = Math.hypot(ball.vel.x, ball.vel.z);
      if (sp > 0.05) {
        axis.set(ball.vel.z, 0, -ball.vel.x).normalize();
        q.setFromAxisAngle(axis, (sp * dt) / BALL_RADIUS);
        mesh.quaternion.premultiply(q);
      }
      // effet visible en l'air
      if (ball.spin.lengthSq() > 1) {
        q.setFromAxisAngle(axis.copy(ball.spin).normalize(), ball.spin.length() * dt * 0.3);
        mesh.quaternion.premultiply(q);
      }
      shadow.position.set(ball.pos.x, 0.02, ball.pos.z);
      const h = Math.max(0, ball.pos.y - BALL_RADIUS);
      const s = 1 + h * 0.25;
      shadow.scale.set(s, s, s);
      shadow.material.opacity = Math.max(0.08, 0.35 - h * 0.05);
    }
  };
}
