// =====================================================================
//  COMMANDES : joystick virtuel (moitié gauche de l'écran), 5 boutons
//  à droite, et clavier pour jouer sur ordinateur
// =====================================================================

const BUTTONS = ['pass', 'shoot', 'sprint', 'action', 'dribble'];

const KEYS = {
  pass: ['KeyK', 'KeyE'],
  shoot: ['Space', 'KeyJ'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  action: ['KeyL', 'KeyQ'],
  dribble: ['KeyI', 'KeyR']
};

export class Input {
  constructor(root) {
    this.root = root;
    this.moveX = 0;          // -1..1 (droite)
    this.moveY = 0;          // -1..1 (bas de l'écran)
    this.amount = 0;
    this.buttons = {};
    for (const b of BUTTONS) this.buttons[b] = { down: false, pressed: false, released: false, held: 0 };
    this.keys = new Set();
    this.joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.radius = 60;

    this.base = root.querySelector('#joy-base');
    this.knob = root.querySelector('#joy-knob');
    this.zone = root.querySelector('#joy-zone');
    this.bindTouch();
    this.bindKeyboard();
  }

  // ---------- joystick tactile (apparaît sous le pouce) ----------
  bindTouch() {
    const zone = this.zone;
    zone.addEventListener('pointerdown', e => {
      if (this.joy.id !== null) return;
      e.preventDefault();
      zone.setPointerCapture(e.pointerId);
      this.joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY };
      this.base.style.left = `${e.clientX}px`;
      this.base.style.top = `${e.clientY}px`;
      this.base.classList.add('active');
      this.updateJoy();
    });
    zone.addEventListener('pointermove', e => {
      if (e.pointerId !== this.joy.id) return;
      e.preventDefault();
      this.joy.x = e.clientX;
      this.joy.y = e.clientY;
      this.updateJoy();
    });
    const end = e => {
      if (e.pointerId !== this.joy.id) return;
      this.joy.id = null;
      this.joy.x = this.joy.ox;
      this.joy.y = this.joy.oy;
      this.base.classList.remove('active');
      this.updateJoy();
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);

    // boutons d'action
    for (const name of BUTTONS) {
      const el = this.root.querySelector(`[data-btn="${name}"]`);
      if (!el) continue;
      el.addEventListener('pointerdown', e => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        this.press(name);
        el.classList.add('down');
      });
      const up = e => {
        e.preventDefault();
        if (this.buttons[name].down) this.release(name);
        el.classList.remove('down');
      };
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('lostpointercapture', up);
      el.addEventListener('contextmenu', e => e.preventDefault());
    }
  }

  updateJoy() {
    let dx = this.joy.x - this.joy.ox;
    let dy = this.joy.y - this.joy.oy;
    const d = Math.hypot(dx, dy);
    if (d > this.radius) {
      dx = (dx / d) * this.radius;
      dy = (dy / d) * this.radius;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    this.touchX = dx / this.radius;
    this.touchY = dy / this.radius;
  }

  // ---------- clavier ----------
  bindKeyboard() {
    window.addEventListener('keydown', e => {
      if (e.repeat) return;
      this.keys.add(e.code);
      for (const [name, codes] of Object.entries(KEYS)) {
        if (codes.includes(e.code)) { this.press(name); e.preventDefault(); }
      }
    });
    window.addEventListener('keyup', e => {
      this.keys.delete(e.code);
      for (const [name, codes] of Object.entries(KEYS)) {
        if (codes.includes(e.code) && this.buttons[name].down) this.release(name);
      }
    });
  }

  press(name) {
    const b = this.buttons[name];
    b.down = true;
    b.pressed = true;
    b.held = 0;
  }

  release(name) {
    const b = this.buttons[name];
    b.down = false;
    b.released = true;
  }

  // à appeler au début de chaque image
  poll() {
    let x = this.touchX || 0;
    let y = this.touchY || 0;
    const k = this.keys;
    const kx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    if (kx || ky) {
      const l = Math.hypot(kx, ky);
      x = kx / l;
      y = ky / l;
    }
    const len = Math.hypot(x, y);
    // zone morte
    this.amount = len < 0.12 ? 0 : Math.min(1, (len - 0.12) / 0.75);
    this.moveX = len > 0 ? x / len : 0;
    this.moveY = len > 0 ? y / len : 0;
  }

  // à appeler à la fin de chaque pas de jeu
  endStep(dt) {
    for (const b of Object.values(this.buttons)) {
      b.pressed = false;
      if (b.released) {
        b.released = false;
        b.held = 0;
      }
      if (b.down) b.held += dt;
    }
  }

  reset() {
    for (const b of Object.values(this.buttons)) Object.assign(b, { down: false, pressed: false, released: false, held: 0 });
    this.keys.clear();
    this.touchX = this.touchY = 0;
  }
}
