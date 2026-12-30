// The robot arm people can turn and move. Built into assets/arm/arm3d.js with:
//   npx esbuild tools/arm3d.js --bundle --minify --format=esm --outfile=assets/arm/arm3d.js   (needs three@0.180)
import {
  NeutralToneMapping, AmbientLight, BoxGeometry, CircleGeometry, Clock, Color, DirectionalLight, Fog, Group, Mesh, MeshBasicMaterial,
  MeshPhysicalMaterial, MeshStandardMaterial, PCFSoftShadowMap, PerspectiveCamera, Plane, PMREMGenerator, Raycaster, RingGeometry,
  Scene, SphereGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// Link lengths of the OpenMANIPULATOR-X, in units of 100 mm. The base turns about x = .12.
const BASE = .12, SHOULDER = .595, L1 = Math.hypot(.24, 1.28), L2 = 1.24, L3 = 1.26, BEND = Math.atan2(1.28, .24);
const LIMITS = [[-Math.PI, Math.PI], [-1.5, 1.5], [-1.5, 1.4], [-1.7, 1.97]];
const OPEN = .12, SHUT = -.062, R = .15;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* Inverse kinematics: where each joint has to be for the gripper tip to sit at (x, y, z).
   Three joints share one vertical plane, so the gripper's tilt is free. Take the tilt nearest the wanted one that every joint can reach. */
export function solve({ x, y, z }, want) {
  const yaw = Math.atan2(y, x - BASE), r = Math.hypot(x - BASE, y);
  for (let k = 0; k <= 120; k++) {
    const tilt = want + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * .035;
    const wx = r - L3 * Math.cos(tilt), wz = z + L3 * Math.sin(tilt) - SHOULDER, d = Math.hypot(wx, wz);
    if (d > L1 + L2 - .002 || d < .5) continue;
    const a1 = Math.atan2(wz, wx) + Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const a2 = Math.atan2(wz - L1 * Math.sin(a1), wx - L1 * Math.cos(a1));
    const q = [yaw, BEND - a1, -a2 - (BEND - a1), tilt + a2];
    if (q.every((v, i) => v >= LIMITS[i][0] && v <= LIMITS[i][1])) return { q, tilt };
  }
}

export async function start(box, { onAngles, onSay, calm }) {
  const canvas = box.querySelector('canvas');
  const gl = new WebGLRenderer({ canvas, antialias: true });
  gl.toneMapping = NeutralToneMapping; gl.toneMappingExposure = .95; gl.shadowMap.enabled = true; gl.shadowMap.type = PCFSoftShadowMap;
  const scene = new Scene(); scene.background = new Color('#0b1a2b'); scene.fog = new Fog('#0b1a2b', 21, 42);
  const pm = new PMREMGenerator(gl); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .38; pm.dispose();
  scene.add(new AmbientLight('#9fc4ff', .25));
  const sun = new DirectionalLight('#ffe6c4', 2.6); sun.position.set(-3, 7, 4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 16 }); sun.shadow.radius = 5; sun.shadow.bias = -.0004; sun.shadow.normalBias = .02; scene.add(sun);
  const rim = new DirectionalLight('#8fb8ff', 1.2); rim.position.set(4, 3, -5); scene.add(rim);

  // z is up in the robot's own frame
  const lab = new Group(); lab.rotation.x = -Math.PI / 2; scene.add(lab);
  const add = (geo, mat, x, y, z, parent = lab) => { const m = new Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  const bench = add(new CircleGeometry(40, 72), new MeshStandardMaterial({ color: '#0b1a2b', roughness: 1, envMapIntensity: .3 }), .8, 0, -.081); bench.castShadow = false;
  add(new BoxGeometry(4.4, 5.4, .08), new MeshPhysicalMaterial({ color: '#39454f', metalness: .85, roughness: .38, anisotropy: .7 }), .95, 0, -.04);
  const COLORS = ['#d3261c', '#ef7a16', '#f2c81e', '#2159c4'], NAMES = ['red', 'orange', 'yellow', 'blue'];
  const BINS = [[2.12, -2.05], [2.12, -1.4], [2.12, 1.4], [2.12, 2.05]];
  const paint = COLORS.map(color => new MeshPhysicalMaterial({ color, roughness: .4, clearcoat: .5, clearcoatRoughness: .2 }));
  BINS.forEach(([x, y], i) => {
    for (const [w, d, dx, dy] of [[.6, .02, 0, .26], [.6, .02, 0, -.26], [.02, .52, .29, 0], [.02, .52, -.29, 0]]) add(new BoxGeometry(w, d, .34), paint[i], x + dx, y + dy, .17);
    add(new BoxGeometry(.58, .52, .03), paint[i], x, y, .015);
  });
  const START = [[1.6, .8], [1.9, -.62], [1.45, -.95], [1.95, .3]];
  const balls = START.map(([x, y], i) => Object.assign(add(new SphereGeometry(R, 40, 24), paint[i], x, y, R), { color: i, home: [x, y], v: 0 }));

  const { scene: arm } = await new GLTFLoader().loadAsync(new URL('arm.glb', import.meta.url).href);
  lab.add(arm);
  const J = Object.fromEntries(['J1', 'J2', 'J3', 'J4', 'GL', 'GR'].map(n => [n, arm.getObjectByName(n)]));
  arm.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const n = o.material.name, m = new MeshPhysicalMaterial({ color: o.material.color, metalness: o.material.metalness, roughness: o.material.roughness });
    if (/frame|horn|bolt/.test(n)) Object.assign(m, { metalness: 1, roughness: .3, anisotropy: .8, anisotropyRotation: Math.PI / 2 });
    if (/motor|printed/.test(n)) Object.assign(m, { clearcoat: .6, clearcoatRoughness: .15, roughness: .5 });
    o.material = m;
  });

  // the handle people drag
  const handle = new Group(); lab.add(handle);
  const lime = new MeshBasicMaterial({ color: '#c8f073', transparent: true, opacity: .95, depthTest: false, toneMapped: false });
  const ring = new Mesh(new RingGeometry(.2, .235, 48), lime); ring.renderOrder = 5; handle.add(ring);

  const camera = new PerspectiveCamera(35, 1, .1, 60), orbit = new OrbitControls(camera, canvas);
  orbit.enableDamping = !calm; orbit.enablePan = false; orbit.minDistance = 4; orbit.maxDistance = 22; orbit.maxPolarAngle = 1.5; orbit.minPolarAngle = .15;
  const HOME = new Vector3(1.75, 0, 1.7);
  let goal = HOME.clone(), at = HOME.clone(), grip = OPEN, gripGoal = OPEN, held = null, tilt = .9, jobs = 0;
  const view = () => { const tall = camera.aspect < 1; orbit.target.set(1.1, tall ? .5 : .55, 0); camera.position.set(tall ? 17.4 : 7.4, tall ? 11.8 : 4.6, tall ? 2.2 : 4.9); orbit.update(); };

  // Point down when low so the gripper clears the bins, level off when high.
  const wanted = z => clamp(1.5 - (z - .2) * .55, .1, 1.5);
  const reach = p => {
    const r = Math.hypot(p.x - BASE, p.y), k = clamp(r, .75, 3.3) / (r || 1);
    p.set(BASE + (p.x - BASE) * k, p.y * k, clamp(p.z, .16, 3.6));
    if (r < 1e-3) p.x = BASE + .75;
    return p;
  };
  function moveTo(p) { reach(p); if (solve(p, wanted(p.z))) { goal.copy(p); return true; } return false; }

  function pose() {
    const s = solve(at, tilt += (wanted(at.z) - tilt) * .25);
    if (!s) return;
    const { q } = s; J.J1.rotation.z = q[0]; J.J2.rotation.y = q[1]; J.J3.rotation.y = q[2]; J.J4.rotation.y = q[3];
    J.GL.position.y = .21 + grip; J.GR.position.y = -.21 - grip;
    handle.position.copy(at); onAngles(q);
  }

  function toggle(shut = gripGoal > 0) {
    if (shut) {
      const b = balls.filter(b => b.position.distanceTo(at) < .24).sort((a, c) => a.position.distanceTo(at) - c.position.distanceTo(at))[0];
      gripGoal = b ? SHUT : -.16;
      if (b) { held = b; b.v = 0; onSay(`Holding the ${NAMES[b.color]} ball.`); } else onSay('Nothing there. Move the ring onto a ball first.');
    } else {
      gripGoal = OPEN;
      if (held) {
        const bin = BINS.findIndex(([x, y]) => Math.abs(held.position.x - x) < .27 && Math.abs(held.position.y - y) < .25);
        onSay(bin < 0 ? 'Dropped it.' : bin === held.color ? `The ${NAMES[bin]} ball is in its bin.` : `That is the ${NAMES[bin]} bin.`); held = null;
      }
    }
    return shut;
  }

  function fall(b, dt) {
    if (b === held) { b.position.lerp(at, .5); return true; }
    const inBin = BINS.some(([x, y]) => Math.abs(b.position.x - x) < .29 && Math.abs(b.position.y - y) < .26);
    let floor = inBin ? R + .03 : Math.abs(b.position.x - .95) < 2.2 && Math.abs(b.position.y) < 2.7 ? R : R - .08;
    for (const o of balls) if (o !== b && Math.hypot(o.position.x - b.position.x, o.position.y - b.position.y) < R * 1.6 && o.position.z < b.position.z) floor = Math.max(floor, o.position.z + R * 1.6);
    if (b.position.z <= floor + 1e-3 && !b.v) return false;
    b.v += 14 * dt; b.position.z -= b.v * dt;
    if (b.position.z <= floor) { b.position.z = floor; b.v = b.v > 1 ? -b.v * .3 : 0; }
    return true;
  }

  // Sort every ball by itself, the way the real arm did it.
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function go(x, y, z, job) { moveTo(new Vector3(x, y, z)); for (let n = 0; n < 200 && job === jobs && !dead && at.distanceTo(goal) > .03; n++) await wait(30); await wait(80); return job === jobs && !dead; }
  async function sort() {
    const job = ++jobs; if (held) toggle(false);
    for (const b of balls) {
      const [x, y] = BINS[b.color], p = b.position;
      if (Math.abs(p.x - x) < .29 && Math.abs(p.y - y) < .26) continue;
      gripGoal = OPEN;
      if (!await go(p.x, p.y, .9, job) || !await go(p.x, p.y, .17, job)) return;
      toggle(true); await wait(260);
      if (!await go(p.x, p.y, 1.1, job) || !await go(x, y, 1.0, job) || !await go(x, y, .62, job)) return;
      toggle(false); await wait(320);
      if (!await go(x, y, 1.1, job)) return;
    }
    if (job === jobs) { await go(HOME.x, HOME.y, HOME.z, job); onSay('All four sorted.'); }
  }

  function reset() { jobs++; held = null; gripGoal = OPEN; goal.copy(HOME); balls.forEach(b => { b.position.set(...b.home, R); b.v = 0; }); view(); onSay(''); }
  function nudge(dx, dy, dz) { jobs++; const p = goal.clone(); p.x += dx; p.y += dy; p.z += dz; moveTo(p); }

  /* dragging */
  const ray = new Raycaster(), plane = new Plane(), mouse = new Vector2(), tmp = new Vector3(), off = new Vector3(); let drag = null;
  const aim = e => { const r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(mouse, camera); return r; };
  const near = e => { const r = canvas.getBoundingClientRect(); handle.getWorldPosition(tmp).project(camera); return Math.hypot((tmp.x + 1) / 2 * r.width + r.left - e.clientX, (1 - tmp.y) / 2 * r.height + r.top - e.clientY) < (e.pointerType === 'touch' ? 48 : 34); };
  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary || !near(e)) return;
    e.stopImmediatePropagation(); jobs++; drag = e.pointerId; canvas.setPointerCapture(drag); aim(e);
    plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new Vector3()), handle.getWorldPosition(new Vector3()));
    ray.ray.intersectPlane(plane, tmp); off.copy(handle.getWorldPosition(new Vector3())).sub(tmp); canvas.style.cursor = 'grabbing';
  }, { capture: true });
  canvas.addEventListener('pointermove', e => {
    if (drag === null) { canvas.style.cursor = near(e) ? 'grab' : ''; return; }
    if (e.pointerId !== drag) return;
    aim(e); if (ray.ray.intersectPlane(plane, tmp)) moveTo(lab.worldToLocal(tmp.add(off)));
  });
  for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, e => { if (e.pointerId === drag) { drag = null; canvas.style.cursor = ''; } });

  let dead = false, wide = 0;
  const size = () => {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
    gl.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); gl.setSize(w, h, false);
    const flip = (camera.aspect < 1) !== (w < h) || !wide; camera.aspect = w / h; camera.updateProjectionMatrix(); if (flip) view(); wide = 1;
  };
  const watch = new ResizeObserver(size); watch.observe(box); size();
  const clock = new Clock();
  gl.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), .05), k = calm ? 1 : 1 - Math.exp(-dt * (jobs && drag === null ? 7 : 14));
    // Swing around the base instead of cutting across it.
    const a0 = Math.atan2(at.y, at.x - BASE), a1 = Math.atan2(goal.y, goal.x - BASE), r0 = Math.hypot(at.x - BASE, at.y), r1 = Math.hypot(goal.x - BASE, goal.y);
    const da = clamp((Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0))) * k, -3.2 * dt, 3.2 * dt), dr = clamp((r1 - r0) * k, -4 * dt, 4 * dt);
    if (calm) at.copy(goal); else at.set(BASE + (r0 + dr) * Math.cos(a0 + da), (r0 + dr) * Math.sin(a0 + da), at.z + clamp((goal.z - at.z) * k, -4 * dt, 4 * dt));
    grip += (gripGoal - grip) * (1 - Math.exp(-dt * 16));
    pose(); balls.forEach(b => fall(b, dt));
    handle.quaternion.copy(lab.getWorldQuaternion(handle.quaternion.clone()).invert().multiply(camera.quaternion));
    orbit.update(); gl.render(scene, camera);
  });
  return {
    toggle, sort, reset, nudge, holding: () => held?.color ?? -1, tip: () => at.toArray(), balls: () => balls.map(b => b.position.toArray()),
    screen: v => { const r = canvas.getBoundingClientRect(), p = lab.localToWorld(new Vector3(...v)).project(camera); return [(p.x + 1) / 2 * r.width + r.left, (1 - p.y) / 2 * r.height + r.top]; },
    stop() { dead = true; jobs++; gl.setAnimationLoop(null); watch.disconnect(); orbit.dispose(); gl.dispose(); },
  };
}
