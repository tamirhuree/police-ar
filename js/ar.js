import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildCharacter, loadCharacterAssets } from './character.js';
import { sparkleTexture, starTexture, haloTexture, rng } from './textures.js';

// ---------- timeline (seconds after the logo is found) ----------
const POP = { boy: 0.0, girl: 0.25 };
const VOICE_AT = 1.1;
const VOICE_SKIP = 1.5; // silence at the start of voice.m4a, skipped on playback
// The times below are seconds of the voice, counted after the skipped silence.
const VOICE_END = 27.05;
const WAVE_START = VOICE_AT + VOICE_END + 0.05;
const WAVE_END = WAVE_START + 2.9;
const SEGS = [['boy', 0.0, 8.0], ['girl', 8.0, 13.3], ['boy', 13.3, 19.38], ['girl', 19.38, 27.3]];
const GREET = { boy: [0.15, 1.9], girl: [8.25, 9.9] };                          // outer arm up
const EXPLAIN = { boy: [[5.16, 7.75], [14.86, 19.2]], girl: [[21.52, 24.75]] };  // inner arm forward
const AUDIO = { appear: 'appear.mp3', voice: 'voice.m4a' };
const CONFETTI_AT = 1.0; // small burst once both have landed; a big one at WAVE_START
const SLOT = { boy: new THREE.Vector3(-0.4, 0, 0.0), girl: new THREE.Vector3(0.4, 0, 0.0) };
const BASE_YAW = { boy: 0.1, girl: -0.1 };
const GIRL_SCALE = 1.0;
const STAGE_SCALE = 0.48;
const LOST_RESET = 2.5;

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t) => { const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

// ---------- state ----------
let cb = {};
let actx = null, gainNode = null;
const buffers = {};
let sources = [];
let mindar, renderer, scene, camera, anchor, stage, turn, boy, girl, fx, blobs, deco, ENV, sparkMats = [];
let playing = false, tStart = 0, visible = false, lostAt = 0, endedSent = false, captureCb = null;

const clock = () => (actx && actx.state === 'running' ? actx.currentTime : performance.now() / 1000);

// ---------- audio ----------
async function loadAudio(name) {
  const r = await fetch(`assets/${AUDIO[name]}`);
  const ab = await r.arrayBuffer();
  return await new Promise((res, rej) => actx.decodeAudioData(ab, res, rej));
}
function play(name, when, offset = 0) {
  if (!actx || !buffers[name]) return;
  const s = actx.createBufferSource();
  s.buffer = buffers[name]; s.connect(gainNode); s.start(when, offset);
  sources.push(s);
}
function stopAudio() { for (const s of sources) { try { s.stop(); } catch (e) {} } sources = []; }

function beginSequence() {
  stopAudio();
  playing = true; endedSent = false;
  tStart = clock();
  if (actx && actx.state === 'running') {
    play('appear', actx.currentTime + 0.02);
    play('voice', actx.currentTime + VOICE_AT, VOICE_SKIP);
  }
}

// ---------- FX ----------
const addMat = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
function gradCanvas(stops) {
  const c = document.createElement('canvas'); c.width = 8; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256); stops.forEach(([o, a]) => gr.addColorStop(o, `rgba(255,255,255,${a})`));
  g.fillStyle = gr; g.fillRect(0, 0, 8, 256); return new THREE.CanvasTexture(c);
}
// Sprites sized in world units (uScale is set every frame in loop()). Additive by
// default; `over` draws them as ordinary see-through sprites, visible on light backgrounds too.
function spritePoints(n, map, color, over = false) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute('aSize', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  geo.setAttribute('aAlpha', new THREE.Float32BufferAttribute(new Float32Array(n), 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uScale: { value: 1000 }, color: { value: color } },
    vertexShader: 'attribute float aSize; attribute float aAlpha; varying float vA; uniform float uScale;\nvoid main(){ vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*uScale/max(0.001,-mv.z); gl_Position=projectionMatrix*mv; }',
    fragmentShader: over
      ? 'uniform sampler2D map; uniform vec3 color; varying float vA;\nvoid main(){ vec4 c=texture2D(map, gl_PointCoord); float a=c.a*vA; gl_FragColor=vec4(color*c.rgb*a, a); }'
      : 'uniform sampler2D map; uniform vec3 color; varying float vA;\nvoid main(){ vec4 c=texture2D(map, gl_PointCoord); gl_FragColor=vec4(color*c.rgb*vA, c.a*vA); }',
    transparent: true, depthWrite: false,
    ...(over
      ? { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }
      : { blending: THREE.AdditiveBlending }),
  });
  sparkMats.push(mat);
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  return { geo, pts };
}
function makeFX(parent, slot, seed, spark, columnTex) {
  const grp = new THREE.Group(); grp.position.copy(slot); parent.add(grp);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 72), addMat(0x9fe6ff)); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; grp.add(ring);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.42, 64), addMat(0x5cc8ff)); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.008; grp.add(disc);
  const colMat = addMat(0x8fd8ff); colMat.map = columnTex; colMat.side = THREE.DoubleSide;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 2.6, 48, 1, true), colMat); grp.add(column);
  const N = 120, R = rng(seed);
  const P = Array.from({ length: N }, () => ({ r: 0.1 + R() * 0.5, th: R() * Math.PI * 2, v: 0.8 + R() * 1.6, d: R() * 0.55, L: 0.6 + R() * 0.7, s: 0.03 + R() * 0.06, tw: R() * 6 }));
  const { geo, pts } = spritePoints(N, spark, new THREE.Color(1.0, 0.95, 0.8));
  grp.add(pts);
  return {
    update(t, t0) {
      const k = t - t0;
      const rp = clamp(k / 0.8);
      ring.scale.setScalar(0.4 + 2.2 * easeOutCubic(rp));
      ring.material.opacity = k < 0 ? 0 : (1 - rp) * 0.9;
      disc.material.opacity = k < -0.25 || t < 0 ? 0 : 0.5 * smooth(-0.25, 0.05, k) * (1 - smooth(0.2, 0.9, k));
      column.material.opacity = k < 0 ? 0 : smooth(0, 0.12, k) * (1 - smooth(0.25, 1.0, k)) * 0.85;
      const sxz = 1 - 0.35 * smooth(0, 1, k), sy = 0.25 + 0.75 * easeOutCubic(clamp(k / 0.35));
      column.scale.set(sxz, sy, sxz); column.position.y = 1.3 * sy;
      const pos = geo.attributes.position.array, sz = geo.attributes.aSize.array, al = geo.attributes.aAlpha.array;
      P.forEach((p, i) => {
        const tau = k - p.d;
        if (tau < 0 || tau > p.L) { sz[i] = 0; al[i] = 0; return; }
        const f = tau / p.L, rr = p.r * (1 + 0.5 * f), th = p.th + tau * 2.2;
        pos[i * 3] = Math.cos(th) * rr; pos[i * 3 + 1] = 0.05 + p.v * tau * 1.3; pos[i * 3 + 2] = Math.sin(th) * rr;
        sz[i] = p.s * (0.6 + 0.4 * Math.sin(tau * 18 + p.tw)); al[i] = Math.sin(Math.PI * f);
      });
      geo.attributes.position.needsUpdate = geo.attributes.aSize.needsUpdate = geo.attributes.aAlpha.needsUpdate = true;
    },
  };
}

// ---------- decorations ----------
// Paper confetti fired from two cannons at the sides of the logo. Positions are a
// closed-form function of time (drag + gravity), so replays and pauses stay exact.
const CONFETTI_COLORS = [0xc8392d, 0xf2c14e, 0x3a4fd0, 0xffffff, 0x8fd8ff, 0xff8fb1];
function makeConfetti(parent, n, seed, power = 1) {
  const R = rng(seed);
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.05, 0.03), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), n);
  mesh.frustumCulled = false; mesh.visible = false; parent.add(mesh);
  const P = Array.from({ length: n }, (_, i) => {
    const side = i % 2 ? 1 : -1;
    return {
      x: side * (0.95 + R() * 0.1), z: -0.05 + R() * 0.2,
      vx: -side * (0.3 + R() * 1.3) * power, vy: (5.5 + R() * 2.5) * power, vz: (R() - 0.3) * 1.2,
      d: R() * 0.18, life: 3.2 + R() * 1.0, ph: R() * 6.28, sw: 0.04 + R() * 0.07, sf: 3 + R() * 4,
      spin: [4 + R() * 8, (R() - 0.5) * 8, (R() - 0.5) * 6],
      col: new THREE.Color(CONFETTI_COLORS[Math.floor(R() * CONFETTI_COLORS.length)]),
    };
  });
  P.forEach((o, i) => mesh.setColorAt(i, o.col));
  const K = 2.2, G = 2.6; // air drag and gravity, stage units
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
  return {
    update(t, t0) {
      if (t < t0 || t > t0 + 4.5) { mesh.visible = false; return; }
      let any = false;
      P.forEach((o, i) => {
        const tau = t - t0 - o.d;
        if (tau < 0 || tau > o.life) { s.setScalar(0); m4.compose(p, q, s); mesh.setMatrixAt(i, m4); return; }
        any = true;
        const f = (1 - Math.exp(-K * tau)) / K;
        const y = 0.05 + (o.vy + G / K) * f - (G / K) * tau;
        p.set(o.x + o.vx * f + smooth(0.3, 1.0, tau) * o.sw * Math.sin(tau * o.sf + o.ph), y, o.z + o.vz * f);
        const a = o.spin[0] * tau + o.ph;
        e.set(a, o.spin[1] * tau, o.spin[2] * tau); q.setFromEuler(e);
        s.setScalar(Math.min(1, tau / 0.06) * (1 - smooth(o.life - 0.5, o.life, tau)) * smooth(0.0, 0.3, y));
        m4.compose(p, q, s); mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, c.copy(o.col).multiplyScalar(0.6 + 0.4 * Math.abs(Math.cos(a))));
      });
      mesh.visible = any;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    },
  };
}
// Gold stars drifting slowly upwards around the pair, twinkling: two thirds behind
// them, the rest at the sides in front, never in front of a face.
function makeStars(parent, n, seed, tex) {
  const R = rng(seed);
  const S = Array.from({ length: n }, (_, i) => {
    const back = i % 3 !== 0;
    const x = back ? (R() * 2 - 1) * 1.15 : (R() < 0.5 ? -1 : 1) * (0.8 + R() * 0.35);
    const z = back ? -0.3 - R() * 0.35 : R() * 0.3;
    return { x, z, u: R(), s: 0.1 + R() * 0.07, ph: R() * 6.28, sp: 0.7 + R() * 0.9, rise: 0.035 + R() * 0.04 };
  });
  const { geo, pts } = spritePoints(n, tex, new THREE.Color(1, 1, 1), true);
  parent.add(pts);
  const pos = geo.attributes.position.array, sz = geo.attributes.aSize.array, al = geo.attributes.aAlpha.array;
  return {
    update(show, now, boost) {
      pts.visible = show > 0.001;
      if (!pts.visible) return;
      S.forEach((o, i) => {
        const u = (o.u + o.rise * now) % 1, tw = 0.5 + 0.5 * Math.sin(now * o.sp * 2.6 + o.ph);
        pos[i * 3] = o.x + 0.05 * Math.sin(now * o.sp + o.ph); pos[i * 3 + 1] = 0.35 + u * 1.95; pos[i * 3 + 2] = o.z;
        sz[i] = o.s * (0.65 + 0.55 * tw) * (1 + 0.5 * boost);
        al[i] = show * smooth(0, 0.12, u) * (1 - smooth(0.82, 1, u)) * (0.35 + 0.65 * tw);
      });
      geo.attributes.position.needsUpdate = geo.attributes.aSize.needsUpdate = geo.attributes.aAlpha.needsUpdate = true;
    },
  };
}
// Turning dashed ring on the floor under whoever is speaking.
function makeHalo(parent, slot, tex, color) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95), new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(slot.x, 0.006, slot.z); m.renderOrder = -1; m.visible = false; parent.add(m);
  return {
    update(w, now) {
      m.visible = w > 0.01;
      if (!m.visible) return;
      m.material.opacity = 0.75 * w * (0.8 + 0.2 * Math.sin(now * 5));
      m.rotation.z = now * 0.7;
      m.scale.setScalar(0.85 + 0.15 * w);
    },
  };
}

// ---------- character animation ----------
const envAt = (vt) => {
  const x = vt * ENV.rate, i = Math.floor(x);
  if (i < 0 || i + 1 >= ENV.env.length) return 0;
  return lerp(ENV.env[i], ENV.env[i + 1], x - i);
};
const speakW = (who, vt) => {
  let w = 0;
  for (const [s, a, b] of SEGS) if (s === who) w = Math.max(w, smooth(a - 0.15, a + 0.05, vt) * (1 - smooth(b - 0.05, b + 0.2, vt)));
  return w;
};
function blinkAt(isBoy, now) {
  const per = isBoy ? 3.4 : 3.9, ph = (now + (isBoy ? 0.6 : 1.9)) % per;
  return ph < 0.18 ? 1 - Math.abs(ph - 0.09) / 0.09 : 0;
}
function animateChar(who, rig, t, now) {
  const isBoy = who === 'boy';
  const t0 = POP[who];
  const p = clamp((t - t0) / 0.8);
  const scale = (t < t0 ? 0 : easeOutBack(p)) * (isBoy ? 1 : GIRL_SCALE);
  rig.root.visible = scale > 0.01;
  rig.root.rotation.set(-0.16 * lookUp, BASE_YAW[who] - (1 - easeOutCubic(p)) * Math.PI * 2, 0, 'YXZ');
  const lift = t < t0 + 0.8 ? 0.25 * Math.sin(Math.PI * p) : 0;
  rig.root.position.y = lift;
  const land = (t - t0 - 0.8) / 0.5; // squash a little on landing
  const sq = land > 0 && land < 1 ? 0.09 * Math.sin(Math.PI * land) * (1 - land) : 0;
  const sc = Math.max(0.001, scale);
  rig.root.scale.set(sc * (1 + 0.6 * sq), sc * (1 - sq), sc * (1 + 0.6 * sq));
  blobs[who].scale.setScalar(Math.max(0.001, scale));
  blobs[who].material.opacity = rig.root.visible ? 0.75 * (1 - lift * 2.5) : 0;
  if (!rig.root.visible) return;

  const vt = t - VOICE_AT;
  const env = envAt(vt);
  const me = speakW(who, vt), other = speakW(isBoy ? 'girl' : 'boy', vt);
  const toward = isBoy ? 1 : -1, ph = isBoy ? 0 : 1.7;
  const waveW = smooth(WAVE_START, WAVE_START + 0.4, t) * (1 - smooth(WAVE_END - 0.5, WAVE_END, t));
  const s = { arms: { '-1': {}, '1': {} } };
  s.breath = Math.sin(now * 2.3 + ph);
  s.sway = 0.012 * Math.sin(now * 0.9 + ph);
  s.blink = blinkAt(isBoy, now);
  const talk = clamp(env * 1.25) * me;
  s.mouth = Math.max(lerp(0.75, 0.2 + 0.85 * clamp(env * 1.3), me), lerp(0.75, 0.88, waveW));
  s.headYaw = 0.22 * toward * other * (1 - waveW) + 0.05 * Math.sin(now * 0.7 + ph);
  s.headPitch = -0.02 - 0.06 * talk + 0.02 * Math.sin(now * 1.3 + ph) - 0.32 * lookUp;
  s.lookY = 0.15 + 0.6 * lookUp;
  s.headRoll = 0.05 * Math.sin(vt * 2.4 + ph) * me + 0.06 * toward * other + 0.07 * Math.sin(now * 5.5) * waveW;
  s.lookX = 0.8 * toward * other;
  s.torsoYaw = 0.08 * toward * other;
  const outer = isBoy ? -1 : 1, inner = -outer;
  const rest = (sx) => ({ raise: 0.02 * Math.sin(now * 1.1 + sx + ph), elbow: 0.12, fwd: 0.06, elbowFwd: 0.18 });
  s.arms[outer] = rest(outer); s.arms[inner] = rest(inner);
  const span = ([a, b], ramp) => smooth(a, a + 0.35, vt) * (1 - smooth(b - ramp, b, vt));
  const gw = span(GREET[who], 0.35);
  const ew = Math.max(...EXPLAIN[who].map((s) => span(s, 0.4)));
  const wv = (f) => Math.sin(2 * Math.PI * f * now + ph);
  {
    const a = s.arms[outer], g = Math.max(gw, waveW);
    a.raise = lerp(a.raise, 1.95 + (waveW > gw ? 0.15 : 0), g);
    a.elbow = lerp(a.elbow, 1.0 + 0.38 * wv(waveW > gw ? 2.1 : 2.4), g);
    a.fwd = lerp(a.fwd, 0.25, g);
    a.elbowFwd = lerp(a.elbowFwd, 0.1, g);
  }
  {
    const a = s.arms[inner];
    a.raise = lerp(a.raise, 0.25, ew);
    a.fwd = lerp(a.fwd, 0.55 + 0.08 * Math.sin(now * 3 + ph), ew);
    a.elbowFwd = lerp(a.elbowFwd, 1.25, ew);
    a.elbow = lerp(a.elbow, 0.2, ew);
  }
  const hk = (vt - GREET[who][0]) / 0.45; // small hop as the greeting starts
  const hop = hk > 0 && hk < 1 ? 0.06 * Math.sin(Math.PI * hk) : 0;
  rig.body.position.y = 0.025 * Math.abs(Math.sin(now * Math.PI * 2.1 + ph)) * waveW + hop + 0.01 * talk;
  rig.pose(s);
}

// ---------- stage placement ----------
// The logo hangs on a wall or shows on a screen: the characters always stand upright in front of it.
const P_WALL = new THREE.Vector3(0, -0.5, 0.28);
const camLocal = new THREE.Vector3(), tmpScale = new THREE.Vector3();
let lookUp = 0; // 0..1, how far above the characters the camera is
function faceCamera() {
  stage.updateMatrixWorld(true);
  camLocal.set(0, 0, 0); stage.worldToLocal(camLocal);
  const want = Math.atan2(camLocal.x, camLocal.z);
  let d = want - turn.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  turn.rotation.y += d * 0.1;
  const horiz = Math.hypot(camLocal.x, camLocal.z);
  const elev = Math.atan2(camLocal.y - 1.3, Math.max(0.01, horiz));
  lookUp += (clamp(elev / 1.0) - lookUp) * 0.1;
}

// ---------- main loop ----------
function loop() {
  const now = clock();
  if (!visible && playing && now - lostAt > LOST_RESET) { stopAudio(); playing = false; }
  const t = playing ? now - tStart : -10;
  scene.updateMatrixWorld();
  faceCamera();
  animateChar('boy', boy, t, now);
  animateChar('girl', girl, t, now);
  fx.boy.update(t, POP.boy); fx.girl.update(t, POP.girl);
  deco.update(t, now);
  tmpScale.setFromMatrixScale(stage.matrixWorld);
  const us = renderer.domElement.height / 2 * camera.projectionMatrix.elements[5] * tmpScale.x;
  for (const m of sparkMats) m.uniforms.uScale.value = us;
  renderer.render(scene, camera);
  if (playing && !endedSent && t > WAVE_END + 0.4) { endedSent = true; cb.onEnd && cb.onEnd(); }
  if (captureCb) { const f = captureCb; captureCb = null; f(); }
}


// ---------- public API ----------
export async function startAR({ container, audioContext, onProgress = () => {}, onStage = () => {}, ...callbacks }) {
  cb = callbacks;
  actx = audioContext || null;
  if (actx) { gainNode = actx.createGain(); gainNode.gain.value = 1; gainNode.connect(actx.destination); }
  onStage('assets');
  const audioP = actx ? Promise.all(['appear', 'voice'].map(async (n) => { try { buffers[n] = await loadAudio(n); } catch (e) {} })) : Promise.resolve();
  const [{ MindARThree }] = await Promise.all([
    import('../lib/mindar/mindar-image-three.prod.js'),
    loadCharacterAssets(),
    fetch('assets/env.json').then((r) => r.json()).then((j) => { ENV = j; }),
  ]);
  onProgress(0.9);
  mindar = new MindARThree({
    container, imageTargetSrc: 'assets/targets.mind',
    uiLoading: 'no', uiScanning: 'no', uiError: 'no',
    filterMinCF: 0.0008, filterBeta: 0.02, missTolerance: 8, warmupTolerance: 3,
  });
  renderer = mindar.renderer; scene = mindar.scene; camera = mindar.camera;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.toneMapping = THREE.NoToneMapping;
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb8b0a8, 1.45));
  const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(-1, 1.6, 2); scene.add(key);
  const rim = new THREE.DirectionalLight(0xe4ecff, 0.6); rim.position.set(1.2, 1, -2); scene.add(rim);

  anchor = mindar.addAnchor(0);
  stage = new THREE.Group(); stage.scale.setScalar(STAGE_SCALE); anchor.group.add(stage);
  turn = new THREE.Group(); stage.add(turn);
  boy = buildCharacter({ girl: false });
  girl = buildCharacter({ girl: true });
  boy.root.position.copy(SLOT.boy); girl.root.position.copy(SLOT.girl);
  turn.add(boy.root, girl.root);
  const spark = sparkleTexture();
  const colTex = gradCanvas([[0, 0], [0.7, 0.35], [1, 0.9]]);
  fx = { boy: makeFX(turn, SLOT.boy, 5, spark, colTex), girl: makeFX(turn, SLOT.girl, 9, spark, colTex) };
  const blobTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.7)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
  })();
  blobs = {};
  for (const who of ['boy', 'girl']) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.42), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0 }));
    m.rotation.x = -Math.PI / 2; m.position.copy(SLOT[who]); m.position.y = 0.004; m.renderOrder = -1;
    turn.add(m); blobs[who] = m;
  }
  {
    const confettiHello = makeConfetti(turn, 70, 11, 0.85), confettiBye = makeConfetti(turn, 150, 23);
    const stars = makeStars(turn, 21, 31, starTexture());
    const ring = haloTexture();
    const halos = { boy: makeHalo(turn, SLOT.boy, ring, 0xffcf5a), girl: makeHalo(turn, SLOT.girl, ring, 0xffcf5a) };
    deco = {
      update(t, now) {
        confettiHello.update(t, CONFETTI_AT); confettiBye.update(t, WAVE_START);
        const bye = smooth(WAVE_START, WAVE_START + 0.5, t) * (1 - smooth(WAVE_END, WAVE_END + 1, t));
        stars.update(smooth(1.0, 2.2, t), now, bye);
        for (const who of ['boy', 'girl']) halos[who].update(speakW(who, t - VOICE_AT), now);
      },
    };
  }
  stage.position.copy(P_WALL);

  anchor.onTargetFound = () => { visible = true; cb.onFound && cb.onFound(); if (!playing) beginSequence(); };
  anchor.onTargetLost = () => { visible = false; lostAt = clock(); cb.onLost && cb.onLost(); };

  onStage('camera');
  await mindar.start();
  await audioP;
  onProgress(1);
  renderer.setAnimationLoop(loop);
  window.__ar = { get visible() { return visible; }, get playing() { return playing; } };
}

export function replay() {
  if (actx && actx.state !== 'running') actx.resume();
  if (visible) beginSequence(); else { stopAudio(); playing = false; }
}
export function setMuted(m) { if (gainNode) gainNode.gain.value = m ? 0 : 1; }

// photo: camera frame + 3D layer + small label, composed right after a render
export function capture(label) {
  return new Promise((resolve) => {
    captureCb = () => {
      const cont = mindar.container, W = cont.clientWidth, H = cont.clientHeight;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const c = document.createElement('canvas'); c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      const g = c.getContext('2d');
      const v = mindar.video;
      if (v) {
        const vl = parseFloat(v.style.left) || 0, vt = parseFloat(v.style.top) || 0;
        const vw = parseFloat(v.style.width) || W, vh = parseFloat(v.style.height) || H;
        try { g.drawImage(v, vl * dpr, vt * dpr, vw * dpr, vh * dpr); } catch (e) {}
      }
      g.drawImage(renderer.domElement, 0, 0, c.width, c.height);
      if (label) {
        const s = dpr;
        g.font = `800 ${Math.round(17 * s)}px Nunito, system-ui, sans-serif`;
        const tw = g.measureText(label).width, ph = 38 * s, pw = tw + 34 * s, x = 16 * s, y = c.height - ph - 18 * s;
        g.fillStyle = 'rgba(12,17,53,0.62)'; g.beginPath(); g.roundRect(x, y, pw, ph, ph / 2); g.fill();
        g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(label, x + 17 * s, y + ph / 2 + s);
      }
      c.toBlob((b) => resolve(b), 'image/jpeg', 0.92);
    };
  });
}
