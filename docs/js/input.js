// Keyboard / mouse control of the local player. Movement is relative to the camera.
import { quatAxis, quatMul, quatNorm, norm, cross, sub, mad, len } from '../shared/vec.js';
import { clampPos } from '../shared/stage.js';
import { BONES, BODY_COUNT } from '../shared/poses.js';

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight']);
const SPEED = 3.8, LIFT = 3, TURN = 0.011;

export class Input {
  constructor(canvas, hooks) {
    this.keys = new Set();
    this.hooks = hooks;
    this.active = false;
    this.vel = [0, 0, 0];
    const body = parseInt(localStorage.getItem('kage.body'), 10);
    this.body = body >= 0 && body < BODY_COUNT ? body : null; // null = never chosen
    let wheel = 0, lastWheel = 0;

    addEventListener('keydown', (e) => {
      if (!this.active || e.ctrlKey || e.metaKey || e.altKey) return;
      if (KEYS.has(e.code)) { this.keys.add(e.code); e.preventDefault(); }
      if (e.repeat) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); hooks.ok(); }
      if (e.code === 'KeyE' && this.me && !hooks.locked()) {
        this.me.b = this.body = (this.me.b + 1) % BODY_COUNT;
        this.me.i = this.forms[this.body];
        localStorage.setItem('kage.body', String(this.body));
        hooks.pose();
      }
      if (e.code === 'KeyR' && this.me && !hooks.locked()) this.me.q = [...this.home];
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (this.active && KEYS.has(e.code)) e.preventDefault();
    });
    addEventListener('blur', () => this.keys.clear());

    let drag = [0, 0];
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      canvas.setPointerCapture(e.pointerId);
      drag = [e.clientX, e.clientY];
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.active || !this.me || !e.buttons) return;
      const dx = (e.clientX - drag[0]) * TURN, dy = (e.clientY - drag[1]) * TURN;
      drag = [e.clientX, e.clientY];
      if (hooks.locked()) return;
      const turn = (axis, a) => { this.me.q = quatNorm(quatMul(quatAxis(axis, a), this.me.q)); };
      if (e.buttons & 2) turn(this.fwd, dx + dy);
      else { turn([0, 1, 0], dx); turn(this.right, dy); }
    });
    addEventListener('wheel', (e) => {
      if (!this.active) return;
      e.preventDefault();
      if (hooks.locked() || !this.me) return;
      const now = performance.now();
      if (now - lastWheel > 250) wheel = 0;
      lastWheel = now;
      // One mouse notch is about 100px; trackpads send many small steps.
      wheel += e.deltaMode === 1 ? e.deltaY * 34 : e.deltaY;
      if (Math.abs(wheel) < 50) return;
      const step = Math.sign(wheel);
      wheel = 0;
      const n = BONES[this.me.b].length;
      this.me.i = this.forms[this.me.b] = (this.me.i + step + n) % n;
      hooks.pose();
    }, { passive: false });
  }

  begin(stage, state) {
    this.stage = stage;
    this.me = { p: [...state.p], q: [...state.q], i: state.i, b: this.body ?? state.b };
    this.forms = BONES.map(() => 0); // the pose or form last used with each body
    this.home = [...state.q];
    this.vel = [0, 0, 0];
    this.fwd = norm(sub(stage.target, stage.camera));
    this.ahead = norm([this.fwd[0], 0, this.fwd[2]]);
    this.right = norm(cross(this.fwd, [0, 1, 0]));
  }

  update(dt) {
    if (!this.me) return;
    const k = (c) => (this.keys.has(c) ? 1 : 0);
    let want = [0, 0, 0];
    if (this.active && !this.hooks.locked()) {
      want = mad(want, this.ahead, k('KeyW') - k('KeyS'));
      want = mad(want, this.right, k('KeyD') - k('KeyA'));
      if (len(want) > 1) want = norm(want);
      want = want.map((x) => x * SPEED);
      want[1] = LIFT * (k('Space') - Math.max(k('ShiftLeft'), k('ShiftRight')));
      const e = 1 - Math.exp(-dt * 12);
      this.vel = this.vel.map((x, i) => x + (want[i] - x) * e);
      this.me.p = clampPos(this.stage, mad(this.me.p, this.vel, dt));
    } else this.vel = [0, 0, 0];
  }
}
