import { runSpeed } from './players.js';

export function setupControls({
  THREE,
  camera,
  renderer,
  players,
  ball
}) {

  const joystick = document.getElementById("joystick");
  const stick = document.getElementById("stick");

  const passButton = document.getElementById("pass");
  const shootButton = document.getElementById("shoot");
  const sprintButton = document.getElementById("sprint");
  const switchButton = document.getElementById("switch");

  const powerBar = document.getElementById("power-bar");
  const powerFill = document.getElementById("power-fill");
  const playerLabel = document.getElementById("player-name");

  const UP = new THREE.Vector3(0, 1, 0);

  let player = players.controlled;

  let moveX = 0;
  let moveZ = 0;
  let sprinting = false;

  let joystickActive = false;
  let pointerId = null;

  const maxDistance = 35;

  // TIR CHARGE
  const MAX_CHARGE = 1; // secondes pour une frappe a pleine puissance
  let charging = false;
  let charge = 0;

  // CHANGEMENT AUTOMATIQUE DE JOUEUR
  let autoSwitchCooldown = 0;

  // CAMERA PLUS PROCHE, STYLE EA
  // réglages selon l'orientation de l'écran
  //  height / back : hauteur et recul de la caméra derrière l'action
  //  look          : décalage du point visé (positif = action plus haut à l'écran)
  const CAMERA_LANDSCAPE = { fov: 48, height: 8.5, back: 13, look: -2 };
  // portrait : vue plus large et action au-dessus des boutons
  const CAMERA_PORTRAIT = { fov: 60, height: 13, back: 15, look: 3.8 };
  let camSettings = null;

  function updateCameraSettings() {
    const next = camera.aspect < 0.9 ? CAMERA_PORTRAIT : CAMERA_LANDSCAPE;
    if (next === camSettings) return;
    camSettings = next;
    camera.fov = next.fov;
    camera.updateProjectionMatrix();
  }
  updateCameraSettings();

  const camTarget = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const lookAtPoint = new THREE.Vector3();

  // ---------- JOUEUR CONTROLE ----------
  function updateLabel() {
    const s = player.stats;
    playerLabel.textContent =
      `#${player.number} ${player.name.toUpperCase()}  ` +
      `VIT ${s.speed} · TIR ${s.shot} · PAS ${s.pass} · DRI ${s.dribble}`;
  }

  function setControlled(next) {
    if (!next || next === player) return;
    player.isControlled = false;
    player.velocity.set(0, 0, 0);
    // l'ancien joueur ne refrappe pas tout de suite le ballon
    player.kickCooldown = 1;
    next.isControlled = true;
    player = next;
    players.controlled = next;
    updateLabel();
  }

  function dist2D(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  // joueur de champ bleu le plus proche du ballon
  function nearestToBall() {
    let best = null;
    let bestD = Infinity;
    players.home.forEach(p => {
      if (p.isGoalkeeper) return;
      const d = dist2D(p.group.position, ball.position);
      if (d < bestD) { bestD = d; best = p; }
    });
    return { player: best, distance: bestD };
  }

  function switchToNearest() {
    setControlled(nearestToBall().player);
  }

  // ---------- JOYSTICK ----------
  function moveJoystick(event) {
    const rect = joystick.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    let dx = event.clientX - centerX;
    let dy = event.clientY - centerY;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance > maxDistance) {
      dx = dx / distance * maxDistance;
      dy = dy / distance * maxDistance;
    }

    stick.style.left = `calc(50% + ${dx}px)`;
    stick.style.top = `calc(50% + ${dy}px)`;

    moveX = dx / maxDistance;
    moveZ = dy / maxDistance;
  }

  function resetJoystick() {
    joystickActive = false;
    pointerId = null;
    moveX = 0;
    moveZ = 0;
    stick.style.left = "50%";
    stick.style.top = "50%";
  }

  joystick.addEventListener("pointerdown", event => {
    event.preventDefault();
    joystickActive = true;
    pointerId = event.pointerId;
    joystick.setPointerCapture(pointerId);
    moveJoystick(event);
  });

  joystick.addEventListener("pointermove", event => {
    if (!joystickActive || event.pointerId !== pointerId) return;
    event.preventDefault();
    moveJoystick(event);
  });

  joystick.addEventListener("pointerup", resetJoystick);
  joystick.addEventListener("pointercancel", resetJoystick);

  // ---------- SPRINT ----------
  sprintButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    sprinting = true;
  });
  sprintButton.addEventListener("pointerup", () => { sprinting = false; });
  sprintButton.addEventListener("pointercancel", () => { sprinting = false; });
  sprintButton.addEventListener("lostpointercapture", () => { sprinting = false; });

  // ---------- DIRECTION VISEE ----------
  // joystick s'il est utilise, sinon la direction ou regarde le joueur
  function getDirection() {
    const direction = new THREE.Vector3(moveX, 0, moveZ);
    if (direction.length() < 0.15) {
      direction.set(Math.sin(player.facing), 0, Math.cos(player.facing));
    }
    return direction.normalize();
  }

  function nearBall(range = 1.5) {
    return dist2D(player.group.position, ball.position) < range;
  }

  // ---------- TIR (maintenir pour charger) ----------
  function shoot(c) {
    if (!nearBall()) return;

    const s = player.stats.shot / 100;
    const power = 11 + c * (6 + s * 8);

    // imprecision : plus la stat est basse et la frappe forte, plus ca devie
    const dir = getDirection();
    const error = (1 - s) * 0.35 * (0.4 + c) * (Math.random() * 2 - 1);
    dir.applyAxisAngle(UP, error);

    const lift = 1.5 + c * 3.5 + Math.random() * c * 1.5;

    ball.kick(power, dir, lift, 'home', player);
    players.playAction(player, 'kick');
  }

  function releaseShot() {
    if (!charging) return;
    charging = false;
    powerBar.style.display = "none";
    shoot(Math.min(charge / MAX_CHARGE, 1));
  }

  shootButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    shootButton.setPointerCapture(event.pointerId);
    charging = true;
    charge = 0;
    powerFill.style.width = "0%";
    powerBar.style.display = "block";
  });
  shootButton.addEventListener("pointerup", releaseShot);
  shootButton.addEventListener("pointercancel", () => {
    charging = false;
    powerBar.style.display = "none";
  });

  // ---------- PASSE INTELLIGENTE ----------
  const toMate = new THREE.Vector3();
  const target = new THREE.Vector3();

  // meilleur coequipier dans la direction visee (cone d'environ 50°)
  function findReceiver(dir) {
    let best = null;
    let bestScore = -Infinity;

    players.home.forEach(mate => {
      if (mate === player) return;

      toMate.set(
        mate.group.position.x - player.group.position.x,
        0,
        mate.group.position.z - player.group.position.z
      );
      const d = toMate.length();
      if (d < 2 || d > 35) return;

      const cos = toMate.dot(dir) / d;
      if (cos < 0.62) return;

      const score = cos * 2 - d / 25 - (mate.isGoalkeeper ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = mate; }
    });

    return best;
  }

  function pass() {
    if (!nearBall()) return;

    const aim = getDirection();
    const mate = findReceiver(aim);
    const p = player.stats.pass / 100;

    let speed = 9;
    const dir = aim.clone();

    if (mate) {
      // vise un peu devant le coequipier s'il court
      target.copy(mate.group.position).addScaledVector(mate.velocity, 0.35);
      dir.set(
        target.x - ball.position.x,
        0,
        target.z - ball.position.z
      );
      speed = ball.passSpeed(dir.length());
    }

    const error = (1 - p) * 0.18 * (Math.random() * 2 - 1);
    dir.normalize().applyAxisAngle(UP, error);

    ball.kick(speed, dir, 0.4, 'home', player);
    players.playAction(player, 'pass');

    // on prend le controle du receveur
    if (mate) setControlled(mate);
  }

  passButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    pass();
  });

  // ---------- CHANGER DE JOUEUR ----------
  switchButton.addEventListener("pointerdown", event => {
    event.preventDefault();
    switchToNearest();
  });

  // ---------- DRIBBLE ----------
  // le joueur pousse le ballon devant lui ; meilleur dribbleur = ballon plus pres
  const toBall = new THREE.Vector3();
  const moveDir = new THREE.Vector3();

  function dribble() {
    if (ball.position.y > ball.radius + 0.15) return; // ballon en l'air

    toBall.set(
      ball.position.x - player.group.position.x,
      0,
      ball.position.z - player.group.position.z
    );
    const dist = toBall.length();
    if (dist > 0.9) return;

    moveDir.copy(player.velocity).normalize();

    // seulement si le ballon est devant le joueur
    if (dist > 0.01 && toBall.dot(moveDir) / dist < -0.2) return;

    const touch = 1.45 - player.stats.dribble / 100 * 0.35;
    const speed = player.velocity.length();
    ball.velocity.x = moveDir.x * speed * touch;
    ball.velocity.z = moveDir.z * speed * touch;
    ball.lastTouch = 'home';
    ball.lastKicker = player;
    ball.isMoving = true;
  }

  // ---------- MISE A JOUR ----------
  function update(delta) {

    // jauge de puissance
    if (charging) {
      charge = Math.min(charge + delta, MAX_CHARGE);
      const c = charge / MAX_CHARGE;
      powerFill.style.width = `${c * 100}%`;
      powerFill.style.background = c < 0.6 ? "#39e75f" : c < 0.9 ? "#f1bd22" : "#e52b2b";
    }

    // changement auto quand l'adversaire a le ballon et qu'on est loin
    autoSwitchCooldown -= delta;
    if (autoSwitchCooldown <= 0 && ball.lastTouch === 'away') {
      const nearest = nearestToBall();
      const myDist = dist2D(player.group.position, ball.position);
      if (nearest.player !== player && myDist > 10 && myDist - nearest.distance > 5) {
        setControlled(nearest.player);
        autoSwitchCooldown = 1.5;
      }
    }

    const moving = Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05;

    if (moving) {
      const speed = runSpeed(player) * (sprinting ? 1.6 : 1);

      player.group.position.x += moveX * speed * delta;
      player.group.position.z += moveZ * speed * delta;

      player.velocity.set(moveX * speed, 0, moveZ * speed);

      dribble();
    } else {
      player.velocity.set(0, 0, 0);
    }

    // LIMITES DU TERRAIN
    player.group.position.x = THREE.MathUtils.clamp(player.group.position.x, -14, 14);
    player.group.position.z = THREE.MathUtils.clamp(player.group.position.z, -22, 22);

    players.animatePlayers(delta);

    // CAMERA : SUIT LE JOUEUR ET UN PEU LE BALLON
    camTarget.set(
      player.group.position.x * 0.7 + ball.position.x * 0.3,
      0,
      player.group.position.z * 0.7 + ball.position.z * 0.3
    );

    updateCameraSettings();

    camPos.set(
      camTarget.x * 0.9,
      camSettings.height,
      camTarget.z + camSettings.back
    );

    camera.position.lerp(camPos, 1 - Math.exp(-4 * delta));
    lookAtPoint.lerp(camTarget, 1 - Math.exp(-6 * delta));
    camera.lookAt(lookAtPoint.x, 1, lookAtPoint.z + camSettings.look);
  }

  updateLabel();

  console.log("Commandes tactiles activées !");

  return { update };
}
