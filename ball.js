
export function createBall(scene, THREE) {

  // GROUPE DU BALLON
  const ball = new THREE.Group();

  // DIMENSIONS
  const radius = 0.38;

  // CORPS BLANC
  const whiteMaterial =
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.65
    });

  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 32),
    whiteMaterial
  );

  sphere.castShadow = true;
  sphere.receiveShadow = true;

  ball.add(sphere);

  // MOTIFS NOIRS
  const blackMaterial =
    new THREE.MeshStandardMaterial({
      color: 0x111111,
      roughness: 0.7
    });

  const spots = [
    [0, 1, 0],
    [0, -1, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
    [0, 0, -1],
    [0.7, 0.7, 0],
    [-0.7, 0.7, 0],
    [0.7, -0.7, 0],
    [-0.7, -0.7, 0]
  ];

  spots.forEach(direction => {

    const normal = new THREE.Vector3(
      direction[0],
      direction[1],
      direction[2]
    ).normalize();

    const patch = new THREE.Mesh(
      new THREE.SphereGeometry(0.105, 12, 12),
      blackMaterial
    );

    patch.position.copy(
      normal.clone().multiplyScalar(radius * 0.96)
    );

    patch.scale.set(1, 1, 0.25);

    patch.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      normal
    );

    ball.add(patch);
  });

  // POSITION INITIALE
  ball.position.set(0, radius, 0);

  // PHYSIQUE
  ball.velocity = new THREE.Vector3(0, 0, 0);

  ball.radius = radius;
  ball.isMoving = false;
  ball.lastTouch = null;
  ball.lastKicker = null;

  // TIR DU BALLON
  // power : vitesse (m/s), lift : vitesse verticale, team : 'home' / 'away',
  // kicker : joueur qui frappe (pour la célébration du but)
  ball.kick = function(power, direction, lift, team, kicker) {

    const dir = direction.clone().setY(0).normalize();

    ball.velocity.x = dir.x * power;
    ball.velocity.z = dir.z * power;
    ball.velocity.y = lift ?? Math.min(power * 0.12, 3);

    if (team) ball.lastTouch = team;
    if (kicker) ball.lastKicker = kicker;
    ball.isMoving = true;
  };

  // vitesse a donner pour que le ballon roule jusqu'a une distance donnee
  // (frottement 0.985 par image a 60 i/s => decroissance k = 0.907 /s)
  ball.passSpeed = function(distance) {
    return Math.min(distance * 0.907 * 1.15 + 3, 22);
  };

  // MISE A JOUR
  ball.update = function(delta) {

    if (ball.velocity.length() < 0.03) {

      ball.velocity.set(0, 0, 0);
      ball.isMoving = false;

      return;
    }

    // DEPLACEMENT
    ball.position.x += ball.velocity.x * delta;
    ball.position.z += ball.velocity.z * delta;
    ball.position.y += ball.velocity.y * delta;

    // GRAVITE
    ball.velocity.y -= 9.8 * delta;

    // REBOND AU SOL
    if (ball.position.y < radius) {

      ball.position.y = radius;

      if (Math.abs(ball.velocity.y) > 0.8) {
        ball.velocity.y *= -0.35;
      } else {
        ball.velocity.y = 0;
      }
    }

    // FROTTEMENT
    ball.velocity.x *= Math.pow(0.985, delta * 60);
    ball.velocity.z *= Math.pow(0.985, delta * 60);

    // ROTATION
    ball.rotation.x += ball.velocity.z * delta * 2;
    ball.rotation.z -= ball.velocity.x * delta * 2;

    ball.isMoving = true;
  };

  // AJOUT A LA SCENE
  scene.add(ball);

  console.log("Ballon FOOT LEGEND créé !");

  return ball;
    }
                                    
