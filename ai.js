import { runSpeed } from './players.js';

export function setupAI({ THREE, players, ball }) {

  const LIMIT_X = 15;
  const LIMIT_Z = 23;
  const GOAL_Z = 25;
  const SHOOT_RANGE = 16;
  const clamp = THREE.MathUtils.clamp;
  const UP = new THREE.Vector3(0, 1, 0);

  const makeTeam = (list, goalZ, side) =>
    list.map(p => ({ p, goalZ, side, list, base: p.group.position.clone() }));

  // l'équipe bleue attaque vers -Z, la rouge vers +Z
  const teams = [
    makeTeam(players.home, -GOAL_Z, 'home'),
    makeTeam(players.away, GOAL_Z, 'away')
  ];

  const kickDir = new THREE.Vector3();

  // un seul contact avec le ballon par image (sinon la 2e équipe gagne toujours)
  let ballTouched = false;

  function dist2D(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }

  // coéquipier mieux placé (plus près du but adverse, pas trop loin)
  function findForwardMate(a) {
    const pos = a.p.group.position;
    const myGoalDist = Math.abs(a.goalZ - pos.z);
    let best = null;
    let bestScore = -Infinity;

    a.list.forEach(mate => {
      if (mate === a.p || mate.isGoalkeeper) return;
      const mp = mate.group.position;
      const d = dist2D(pos, mp);
      if (d < 4 || d > 22) return;
      const gain = myGoalDist - Math.abs(a.goalZ - mp.z);
      if (gain < 3) return;
      const score = gain - d * 0.3;
      if (score > bestScore) { bestScore = score; best = mate; }
    });

    return best;
  }

  // côté du ballon pour le plongeon du gardien (+1 = sa gauche)
  function diveSide(p) {
    const dx = ball.position.x - p.group.position.x;
    const dz = ball.position.z - p.group.position.z;
    const localX = dx * Math.cos(p.facing) - dz * Math.sin(p.facing);
    return { side: localX >= 0 ? 1 : -1, offset: Math.abs(localX) };
  }

  // animation de la frappe (sauf si un tacle vient d'être joué)
  function animate(p, name) {
    if (p.action && p.action.name === 'tackle') return;
    if (p.isGoalkeeper) {
      const { side, offset } = diveSide(p);
      if (offset > 0.6) {
        players.playAction(p, 'dive', side);
        return;
      }
    }
    players.playAction(p, name);
  }

  function aiKick(a) {
    const p = a.p;
    const pos = p.group.position;

    kickDir.set(
      (Math.random() - 0.5) * 6 - pos.x,
      0,
      a.goalZ - pos.z
    );
    const dGoal = kickDir.length();

    // TIR
    if (dGoal < SHOOT_RANGE) {
      const s = p.stats.shot / 100;
      kickDir.normalize().applyAxisAngle(UP, (1 - s) * 0.3 * (Math.random() * 2 - 1));
      ball.kick(11 + s * 8, kickDir, 1.5 + Math.random() * 2, a.side, p);
      animate(p, 'kick');
      return;
    }

    // PASSE vers l'avant (selon la stat PASSE)
    const mate = findForwardMate(a);
    if (mate && Math.random() < 0.35 + p.stats.pass / 200) {
      kickDir.set(
        mate.group.position.x - pos.x,
        0,
        mate.group.position.z - pos.z
      );
      const d = kickDir.length();
      kickDir.normalize().applyAxisAngle(UP, (1 - p.stats.pass / 100) * 0.2 * (Math.random() * 2 - 1));
      ball.kick(ball.passSpeed(d), kickDir, 0.4, a.side, p);
      animate(p, 'pass');
      mate.kickCooldown = 0; // le receveur peut jouer tout de suite
      return;
    }

    // CONDUITE DE BALLE vers l'avant
    kickDir.normalize();
    ball.kick(4 + p.stats.dribble / 100 * 3, kickDir, 0, a.side, p);
    if (p.isGoalkeeper) animate(p, 'pass');
  }

  function updateTeam(team, delta) {

    const controlled = team.find(a => a.p.isControlled);

    // pendant une passe de l'équipe, personne ne court après le ballon
    const ownPassInFlight =
      ball.lastTouch === team[0].side && ball.velocity.length() > 4;

    // le joueur de champ le plus proche du ballon va le chercher
    let chaser = null;
    let best = Infinity;
    team.forEach(a => {
      if (a.p.isGoalkeeper) return;
      const d = dist2D(a.p.group.position, ball.position);
      if (d < best) { best = d; chaser = a; }
    });
    if (chaser && (chaser.p.isControlled || ownPassInFlight)) chaser = null;

    // le joueur humain a le ballon : les coéquipiers IA ne le lui prennent pas
    const humanHasBall =
      controlled && dist2D(controlled.p.group.position, ball.position) < 1.6;

    // joueur humain adverse avec le ballon : il faut réussir un tacle
    const opponents = team === teams[0] ? teams[1] : teams[0];
    const humanOpponent = opponents.find(o => o.p.isControlled);
    const opponentDribbler =
      humanOpponent &&
      dist2D(humanOpponent.p.group.position, ball.position) < 1.2
        ? humanOpponent.p
        : null;

    team.forEach(a => {
      const p = a.p;
      if (p.isControlled) return;

      const pos = p.group.position;
      const run = runSpeed(p);
      let tx, tz, speed;

      // pendant une célébration ou un plongeon, le joueur reste sur place
      if (p.action && p.action.lockMove) {
        p.velocity.set(0, 0, 0);
        return;
      }

      if (p.isGoalkeeper) {
        tx = clamp(ball.position.x, -3.5, 3.5);
        tz = a.base.z;
        speed = run * 0.9;
      } else if (a === chaser) {
        tx = ball.position.x;
        tz = ball.position.z;
        speed = run * 1.1;
      } else {
        tx = a.base.x + (ball.position.x - a.base.x) * 0.25;
        tz = a.base.z + ball.position.z * 0.35;
        speed = run * 0.8;
      }

      tx = clamp(tx, -LIMIT_X, LIMIT_X);
      tz = clamp(tz, -LIMIT_Z, LIMIT_Z);

      // déplacement
      const dx = tx - pos.x;
      const dz = tz - pos.z;
      const d = Math.hypot(dx, dz);

      if (d > 0.4) {
        const step = Math.min(speed * delta, d);
        pos.x += dx / d * step;
        pos.z += dz / d * step;
        p.velocity.set(dx / d * speed, 0, dz / d * speed);
      } else {
        p.velocity.set(0, 0, 0);
      }

      // tir, passe ou conduite de balle
      p.kickCooldown -= delta;
      const dBall = dist2D(pos, ball.position);

      if (dBall < 1.3 && p.kickCooldown <= 0 && !humanHasBall && !ballTouched) {
        p.kickCooldown = 0.7;

        // chance de tacle : plus le dribbleur est bon, plus c'est dur
        if (opponentDribbler) {
          const chance = 0.5 * (1 - opponentDribbler.stats.dribble / 150);
          if (Math.random() > chance) return;
          players.playAction(p, 'tackle');
        }

        ballTouched = true;
        aiKick(a);
      }
    });
  }

  function update(delta) {
    ballTouched = false;
    // ordre aléatoire pour qu'aucune équipe ne soit avantagée
    if (Math.random() < 0.5) {
      updateTeam(teams[0], delta);
      updateTeam(teams[1], delta);
    } else {
      updateTeam(teams[1], delta);
      updateTeam(teams[0], delta);
    }
  }

  return { update };
}
