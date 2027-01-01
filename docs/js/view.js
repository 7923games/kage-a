import * as THREE from 'three';
import { WALL_HALF, FOV } from '../shared/stage.js';
import { BONES, BLOCKS, CAPSULES, boxOf, isBars, isPlain } from '../shared/poses.js';

const V = (a) => new THREE.Vector3(...a);
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color('#ffffff'), GREY = new THREE.Color('#aaa5b2');

const ball = new THREE.SphereGeometry(1, 24, 16);
const tube = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);
const cube = new THREE.BoxGeometry(2, 2, 2);
const glow = (props) => new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide, ...props });

/** A soft upright sliver of light on black: what gets through the gap in the shutter. */
function sliver(core, haze) {
  return paint((x, y) => {
    const dx = x - 0.5, fade = 1 - THREE.MathUtils.smoothstep(Math.abs(y - 0.5) * 2, 0.45, 1); // dies away towards both ends
    return (Math.exp(-((dx / core) ** 2)) + 0.16 * Math.max(0, 1 - Math.abs(dx) / haze) ** 2) * fade;
  });
}

/** Dusty air just in front of the gap: strongest at the left middle, gone before any edge. */
const haze = () => paint((x, y) => {
  const a = (y - 0.5) / (0.06 + x * 0.44);
  return Math.max(0, 1 - a * a) ** 2 * (1 - x) ** 2.5;
});

/** Grey picture from brightness(x, y), all in 0-1. */
function paint(brightness) {
  const n = 512, c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d'), img = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = brightness((x + 0.5) / n, (y + 0.5) / n);
    img.data.set([255 * Math.min(1, k), 255 * Math.min(1, k), 255 * Math.min(1, k), 255], (y * n + x) * 4);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const skin = () => new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.9, shadowSide: THREE.DoubleSide });

const INKY = new THREE.MeshStandardMaterial({ color: '#17121b', roughness: 0.6 });
/** Eyes and a mouth on the front (+Z) of a plain shape, to tell which way it looks. They cast no shadow. */
function face(type, form) {
  const bars = isBars(type), [r, half] = CAPSULES[form], [w, h, d] = BLOCKS[form];
  const z = Math.min(1, (bars ? w : r) / 0.27); // smaller on thin bodies
  const front = bars ? () => d : (x) => Math.sqrt(r * r - x * x); // surface at x
  const g = new THREE.Group(), y = bars ? h - 0.34 * z : half * 0.72, dot = new THREE.SphereGeometry(1, 16, 12);
  for (const x of [-0.135 * z, 0.135 * z]) {
    const eye = new THREE.Mesh(dot, INKY);
    eye.position.set(x, y, front(x));
    eye.scale.set(0.048 * z, 0.07 * z, 0.02);
    eye.rotation.y = bars ? 0 : Math.asin(x / r);
    g.add(eye);
  }
  const smile = Array.from({ length: 13 }, (_, k) => {
    const a = Math.PI * (1.15 + 0.7 * k / 12), x = Math.cos(a) * 0.115 * z;
    return new THREE.Vector3(x, y + (Math.sin(a) * 0.115 - 0.06) * z, front(x));
  });
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(smile), 24, 0.019 * Math.max(z, 0.75), 8), INKY));
  return g;
}

const FACES = BONES.map((forms, type) => (isPlain(type) ? forms.map((_, form) => face(type, form)) : []));

/** A white player with every type of body; only the chosen one is shown and scored. */
class Human {
  constructor(material) {
    this.root = new THREE.Group();
    this.p = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.i = this.b = 0;
    this.bodies = BONES.map((poses, type) => {
      const group = new THREE.Group(), bars = isBars(type);
      this.root.add(group);
      const faces = FACES[type].map((f) => f.clone());
      for (const f of faces) group.add(f);
      const bones = poses[0].map(([a, b, r]) => ({
        a: V(a),
        b: V(b),
        size: [r].flat(), // radius, or half width and half depth
        meshes: (bars ? [cube] : [ball, ball, tube]).map((g) => {
          const m = new THREE.Mesh(g, material);
          m.castShadow = m.receiveShadow = true;
          group.add(m);
          return m;
        }),
      }));
      return { group, bones, faces };
    });
  }

  set(s, snap) {
    const swapped = this.b !== s.b;
    this.p.set(...s.p);
    this.q.set(...s.q);
    this.i = s.i;
    this.b = s.b;
    if (snap) {
      this.root.position.copy(this.p);
      this.root.quaternion.copy(this.q);
    }
    if (snap || swapped) this.move(1);
  }

  /** Eases the visible body towards its pose or form; k = 1 jumps there. */
  move(k) {
    const target = BONES[this.b][this.i];
    this.bodies.forEach(({ group }, type) => { group.visible = type === this.b; });
    this.bodies[this.b].faces.forEach((f, form) => { f.visible = form === this.i; });
    this.bodies[this.b].bones.forEach(({ a, b, size, meshes }, n) => {
      a.lerp(V(target[n][0]), k);
      b.lerp(V(target[n][1]), k);
      [target[n][2]].flat().forEach((x, j) => { size[j] += (x - size[j]) * k; });
      if (isBars(this.b)) {
        const { c, axes, half } = boxOf([a.toArray(), b.toArray(), size, ...target[n].slice(3)]);
        meshes[0].position.set(...c);
        meshes[0].quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...axes.map(V)));
        meshes[0].scale.set(...half);
        return;
      }
      const [s0, s1, t] = meshes, d = b.clone().sub(a), l = Math.max(d.length(), 1e-4);
      s0.position.copy(a);
      s1.position.copy(b);
      t.position.copy(a).addScaledVector(d, 0.5);
      t.quaternion.setFromUnitVectors(UP, d.divideScalar(l));
      for (const m of meshes) m.scale.setScalar(size[0]);
      t.scale.y = l;
    });
  }

  update(dt, follow) {
    const k = 1 - Math.exp(-dt * follow);
    this.root.position.lerp(this.p, k);
    this.root.quaternion.slerp(this.q, k);
    this.move(1 - Math.exp(-dt * 16));
  }
}

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#131017');
    this.scene.fog = new THREE.Fog('#131017', 16, 34); // the floor simply fades out
    this.camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 80);
    this.mySkin = skin();
    this.otherSkin = skin(); // slightly darker in the dark, so you can find yourself without labels
    this.humans = new Map();
    this.world = new THREE.Group();
    this.scene.add(this.world);

    this.hemi = new THREE.HemisphereLight('#f0eeff', '#57505f', 1);
    this.fill = new THREE.DirectionalLight('#ffffff', 1);
    this.spot = new THREE.SpotLight('#ffe2b0', 0, 0, 0.5, 0.2, 0);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(4096, 4096);
    this.spot.shadow.camera.near = 0.3;
    this.spot.shadow.camera.far = 35;
    this.spot.shadow.bias = -0.0004;
    this.spot.shadow.normalBias = 0.02;
    this.spot.shadow.radius = 1.5;
    this.scene.add(this.hemi, this.fill, this.fill.target, this.spot, this.spot.target);
    // With the shutter closed only this one shines: a real light seen through a slit, so it falls on
    // whatever is there and people block it.
    this.slit = new THREE.SpotLight('#ffcf85', 0, 0, 0.5, 0.1, 0);
    this.slit.map = sliver(0.011, 0.05);
    this.slit.castShadow = true;
    this.slit.shadow.mapSize.set(1024, 1024);
    this.slit.shadow.camera.near = 0.3;
    this.slit.shadow.camera.far = 35;
    this.slit.shadow.bias = -0.0008;
    this.slit.shadow.normalBias = 0.02;
    this.scene.add(this.slit, this.slit.target);
    this.gapGlow = sliver(0.05, 0.2);
    this.haze = haze();
    this.shift = 0; // slides the picture sideways, to clear the title menu
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    const cam = this.camera, aspect = innerWidth / innerHeight;
    // Keep the 16:9 horizontal view on narrower screens so the stage never gets cropped.
    const t = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
    cam.aspect = aspect;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t * Math.max(1, 16 / 9 / aspect)));
    if (this.shift) cam.setViewOffset(innerWidth, innerHeight, -this.shift * innerWidth, 0, innerWidth, innerHeight);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
  }

  /** A floor, a square wall and a lamp. The wall is the picture. */
  setStage(st) {
    this.world.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.world.clear();
    this.guide = null;
    this.stage = st;
    const wall = V(st.wall), light = V(st.light);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48), new THREE.MeshStandardMaterial({ color: '#5a5363', roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;

    const screen = new THREE.Mesh(new THREE.BoxGeometry(WALL_HALF * 2, WALL_HALF * 2, 0.12), new THREE.MeshStandardMaterial({ color: '#f5ead6', roughness: 1 }));
    screen.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(st.u), V(st.v), V(st.n)));
    screen.position.copy(wall).addScaledVector(V(st.n), -0.061);
    screen.receiveShadow = true;

    const lamp = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.36, 0.5, 24, 1, true), new THREE.MeshStandardMaterial({ color: '#ffb43c', emissive: '#7a4a0c', roughness: 0.6, side: THREE.DoubleSide }));
    housing.rotation.x = -Math.PI / 2;
    housing.position.z = -0.1;
    const shutter = new THREE.MeshStandardMaterial({ color: '#ffb43c', emissive: '#5a360a', roughness: 0.6, side: THREE.DoubleSide });
    const back = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), housing.material);
    back.position.z = -0.35;
    this.bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 20, 14), new THREE.MeshBasicMaterial());
    // Two shutter doors hinged on the outside, not quite closed
    this.doors = [-1, 1].map((side) => {
      const hinge = new THREE.Group();
      const door = new THREE.Mesh(new THREE.CircleGeometry(0.36, 24, side > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI), shutter);
      door.position.x = -0.36 * side;
      hinge.position.set(0.37 * side, 0, 0.16);
      hinge.add(door);
      return hinge;
    });
    lamp.add(housing, back, this.bulb, ...this.doors);
    lamp.position.copy(light);
    lamp.lookAt(wall);
    this.world.add(floor, screen, lamp);

    // The gap itself glows, with a breath of haze in front of it that is gone well before the wall
    const seam = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.7), glow({ map: this.gapGlow, color: '#ffc266' }));
    seam.position.z = 0.175;
    const reach = light.distanceTo(wall) * 0.4;
    const air = new THREE.Mesh(new THREE.PlaneGeometry(reach, reach * 0.7), glow({ map: this.haze, color: '#5c3d1c' }));
    air.rotation.y = -Math.PI / 2; // picture's left edge at the gap, right edge towards the wall
    air.position.z = 0.17 + reach / 2;
    this.leak = new THREE.Group();
    this.leak.add(seam, air);
    lamp.add(this.leak);

    // Wide enough to light the wall right into its corners
    const axis = wall.clone().sub(light);
    let half = 0;
    for (const c of this.corners()) half = Math.max(half, c.sub(light).angleTo(axis));
    for (const l of [this.spot, this.slit]) {
      l.angle = Math.min(1.3, half * 1.25);
      l.position.copy(light);
      l.target.position.copy(wall);
    }

    this.camera.position.copy(V(st.camera));
    this.camera.lookAt(V(st.target));
    this.fill.position.copy(this.camera.position).add(new THREE.Vector3(0, 6, 0));
    this.fill.target.position.copy(V(st.target));
    this.setLight(0);
    this.setDoors(0);
  }

  /** Lays a picture over the wall: the guide. setStage takes it away again. */
  setGuide(canvas) {
    const st = this.stage;
    this.guideMap?.dispose();
    this.guideMap = new THREE.CanvasTexture(canvas);
    this.guideMap.colorSpace = THREE.SRGBColorSpace;
    this.guideMap.anisotropy = 8;
    this.guide = new THREE.Mesh(new THREE.PlaneGeometry(WALL_HALF * 2, WALL_HALF * 2), new THREE.MeshBasicMaterial({ map: this.guideMap, transparent: true, depthWrite: false, fog: false }));
    this.guide.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(st.u), V(st.v), V(st.n)));
    this.guide.position.copy(V(st.wall)).addScaledVector(V(st.n), 0.01);
    this.world.add(this.guide);
  }

  corners() {
    const st = this.stage, H = WALL_HALF;
    return [[-H, -H], [H, -H], [H, H], [-H, H]].map(([x, y]) => V(st.wall).addScaledVector(V(st.u), x).addScaledVector(V(st.v), y));
  }

  /** 0 = dark, 1 = lamp fully on. */
  setLight(k) {
    this.level = k;
    this.leak.visible = this.slit.visible = k === 0;
    this.slit.intensity = 1.6;
    this.spot.visible = k > 0;
    this.hemi.intensity = 1 - 0.75 * k;
    this.fill.intensity = 1 - 0.88 * k;
    // Keep the people white in the photo while their shadows stay properly dark
    for (const s of [this.mySkin, this.otherSkin]) s.emissive.setScalar(0.22 * k);
    this.otherSkin.color.copy(k ? WHITE : GREY);
    this.bulb.material.color.set('#e8a94a').lerp(new THREE.Color('#fff3d6'), k);
  }

  /** open: 0 = shut, 1 = wide open. The lamp floods the wall as the doors swing. */
  setDoors(open) {
    this.open = open;
    this.spot.intensity = 5 * this.level * open;
    this.doors.forEach((d, k) => { d.rotation.y = (k ? 1 : -1) * open * 1.9; });
  }

  setHumans(states, myId, snap = true) {
    const ids = new Set(states.map((s) => s.id));
    for (const [id, h] of this.humans) if (!ids.has(id)) { h.root.removeFromParent(); this.humans.delete(id); }
    for (const s of states) {
      let h = this.humans.get(s.id);
      const fresh = !h;
      if (fresh) {
        h = new Human(s.id === myId ? this.mySkin : this.otherSkin);
        this.humans.set(s.id, h);
        this.scene.add(h.root);
      }
      h.set(s, snap || fresh);
    }
  }

  update(dt, myId) {
    for (const [id, h] of this.humans) h.update(dt, id === myId ? 40 : 12);
    if (this.level) this.setDoors(Math.min(1, this.open + dt * 7));
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /** Screen position just above a player's head. */
  above(h) {
    const p = h.root.position.clone();
    p.y += 1.05;
    p.project(this.camera);
    return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight];
  }

  /** Renders to a separate 2D canvas at the requested size, without the guide. */
  photo(cam, w, h) {
    if (this.level) this.setDoors(1);
    if (this.guide) this.guide.visible = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.renderer.render(this.scene, cam);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(this.canvas, 0, 0);
    if (this.guide) this.guide.visible = true;
    this.resize();
    this.render();
    return c;
  }

  /** The finished picture: the wall seen straight on, without the people in front of it. */
  photoShadow(size) {
    const st = this.stage, H = WALL_HALF;
    // The near plane sits just in front of the wall, which clips everybody out but keeps their shadows.
    const cam = new THREE.OrthographicCamera(-H, H, H, -H, 9.9, 11);
    cam.up.copy(V(st.v));
    cam.position.copy(V(st.wall)).addScaledVector(V(st.n), 10);
    cam.lookAt(V(st.wall));
    return this.photo(cam, size, size);
  }

  /** The play camera, zoomed in on the wall and the people. */
  photoScene(w, h) {
    const pts = this.corners();
    for (const m of this.humans.values()) {
      for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        pts.push(m.root.position.clone().add(new THREE.Vector3(x, y, z)));
      }
    }
    const cam = new THREE.PerspectiveCamera(FOV, w / h, 0.1, 80);
    cam.position.copy(this.camera.position);
    cam.lookAt(new THREE.Box3().setFromPoints(pts).getCenter(new THREE.Vector3()));
    cam.updateMatrixWorld();
    let t = 0.1;
    for (const p of pts) {
      const q = cam.worldToLocal(p);
      if (q.z < -0.5) t = Math.max(t, Math.abs(q.y / q.z), Math.abs(q.x / q.z) / cam.aspect);
    }
    cam.fov = Math.min(80, THREE.MathUtils.radToDeg(2 * Math.atan(t * 1.03)));
    cam.updateProjectionMatrix();
    return this.photo(cam, w, h);
  }
}
