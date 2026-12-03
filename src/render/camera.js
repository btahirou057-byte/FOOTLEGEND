import * as THREE from 'three';
import { PITCH } from '../config.js';
import { clamp, damp } from '../utils.js';

// =====================================================================
//  CAMERA DYNAMIQUE
//  - vue TV latérale qui suit le ballon (anticipe sa trajectoire)
//  - derrière le tireur pour les penalties
//  - gros plan sur le buteur pendant la célébration
// =====================================================================

export class GameCamera {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3(0, 20, 30);
    this.look = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.zoom = 1;
    // repères écran -> terrain (pour le joystick)
    this.right = { x: 1, z: 0 };
    this.down = { x: 0, z: 1 };
    this.shake = 0;
  }

  update(dt, match, human) {
    const cam = this.camera;
    const ball = match.ball;
    const portrait = cam.aspect < 1;
    const sp = match.setPiece;
    let mode = 'tv';
    let focus = null;

    if (sp && sp.type === 'penalty' && (match.state === 'setpiece' || match.state === 'shootkick' || match.state === 'shootwait')) mode = 'penalty';
    if (match.state === 'dead' && match.pending && match.pending.type === 'goal') {
      const scorer = ball.lastTouch;
      if (scorer && !scorer.sentOff) { mode = 'goal'; focus = scorer; }
    }

    const wantPos = new THREE.Vector3();
    const wantLook = new THREE.Vector3();

    if (mode === 'penalty') {
      const dir = sp.team.dir;
      wantPos.set(sp.spot.x - dir * 9, 3.2, sp.spot.z + 1.5);
      wantLook.set(sp.team.attackGoalX, 1.2, 0);
      cam.fov = damp(cam.fov, portrait ? 62 : 42, 6, dt);
    } else if (mode === 'goal') {
      wantPos.set(focus.pos.x - Math.sign(focus.pos.x) * 3, 3.5, focus.pos.z + 9);
      wantLook.set(focus.pos.x, 1.2, focus.pos.z);
      cam.fov = damp(cam.fov, portrait ? 60 : 40, 3, dt);
    } else {
      // vue TV : suit le ballon avec un peu d'anticipation
      const lead = ball.owner ? 0.5 : 0.35;
      this.target.set(
        ball.pos.x + ball.vel.x * lead,
        0,
        ball.pos.z + ball.vel.z * lead * 0.5
      );
      // le joueur contrôlé reste dans le cadre
      if (human && human.player && !human.player.sentOff) {
        const p = human.player.pos;
        this.target.x = this.target.x * 0.8 + p.x * 0.2;
        this.target.z = this.target.z * 0.8 + p.z * 0.2;
      }
      const tx = clamp(this.target.x, -PITCH.halfL + 8, PITCH.halfL - 8);
      const tz = clamp(this.target.z * 0.6, -PITCH.halfW + 10, PITCH.halfW - 6);
      const near = match.state === 'setpiece' && sp && (sp.type === 'corner' || sp.type === 'freekick');
      const dist = (portrait ? 36 : 27) * (near ? 0.85 : 1) * this.zoom;
      const height = (portrait ? 24 : 17) * (near ? 0.9 : 1) * this.zoom;
      wantPos.set(tx, height, tz + dist);
      wantLook.set(tx, 0, tz - (portrait ? 4 : 2));
      cam.fov = damp(cam.fov, portrait ? 58 : 38, 3, dt);
    }

    const lambda = mode === 'tv' ? 3.2 : 2.2;
    // changement brusque (coup d'envoi, penalty) : coupe directe
    if (this.pos.distanceTo(wantPos) > 45) {
      this.pos.copy(wantPos);
      this.look.copy(wantLook);
    }
    this.pos.x = damp(this.pos.x, wantPos.x, lambda, dt);
    this.pos.y = damp(this.pos.y, wantPos.y, lambda, dt);
    this.pos.z = damp(this.pos.z, wantPos.z, lambda, dt);
    this.look.x = damp(this.look.x, wantLook.x, lambda * 1.5, dt);
    this.look.y = damp(this.look.y, wantLook.y, lambda * 1.5, dt);
    this.look.z = damp(this.look.z, wantLook.z, lambda * 1.5, dt);

    cam.position.copy(this.pos);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.6;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.6;
    }
    cam.lookAt(this.look);
    cam.updateProjectionMatrix();

    // repères pour le joystick
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    this.down = { x: -fwd.x, z: -fwd.z };
    this.right = { x: -fwd.z, z: fwd.x };
  }
}
