import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { jacketTexture, DrawnFace, loadFaceSet } from './textures.js';

// Proportions measured from the drawing (1 unit = 793 px of the 1230x1600 image).
const PARAMS = {
  boy: {
    hem: 0.725, jacketH: 0.49, torsoR: 0.18, shoulder: [0.165, 0.425], upper: 0.24, fore: 0.255, sleeveR: 0.05, handLen: 0.12,
    legs: { kind: 'trousers', top: 0.77, bottom: 0.105, r: 0.085, x: 0.082 },
    shoe: { x: 0.098, rx: 0.1, h: 0.118, rz: 0.15 },
    head: { y: 1.412, HX: 0.214, HY: 0.19, HYt: 0.27, HZ: 0.205 }, ear: { x: 0.238, y: -0.02, r: [0.032, 0.058, 0.028] },
    cap: [1, 1, 1],
  },
  girl: {
    hem: 0.78, jacketH: 0.386, torsoR: 0.172, shoulder: [0.16, 0.335], upper: 0.21, fore: 0.232, sleeveR: 0.047, handLen: 0.112,
    legs: { kind: 'skirt', skirtTop: 0.81, skirtHem: 0.53, skirtR: [0.168, 0.205], top: 0.57, bottom: 0.05, r: 0.055, x: 0.058 },
    shoe: { x: 0.072, rx: 0.074, h: 0.08, rz: 0.12 },
    head: { y: 1.356, HX: 0.208, HY: 0.185, HYt: 0.26, HZ: 0.2 }, ear: { x: 0.232, y: -0.01, r: [0.027, 0.05, 0.025] },
    cap: [0.9, 0.97, 0.9],
  },
};
const BOY_PROFILE = [[0.182, 0], [0.183, 0.06], [0.18, 0.2], [0.178, 0.3], [0.176, 0.37], [0.17, 0.41], [0.155, 0.44], [0.128, 0.462], [0.095, 0.478], [0.07, 0.49]];
const ZK = 0.66;

const loader = new THREE.TextureLoader();
const T = {}, FACES = {};
export async function loadCharacterAssets() {
  for (const k of ['capbadge', 'chestbadge']) {
    const t = await loader.loadAsync(`assets/${k}.png`);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; T[k] = t;
  }
  const meta = await (await fetch('assets/face/faces.json')).json();
  FACES.boy = await loadFaceSet('boy', meta.boy);
  FACES.girl = await loadFaceSet('girl', meta.girl);
}

// ---------- toon look ----------
function ramp(vals) {
  const d = new Uint8Array(vals.length * 4);
  vals.forEach((v, i) => d.set([v, v, v, 255], i * 4));
  const t = new THREE.DataTexture(d, vals.length, 1);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
const RAMP_CLOTH = ramp([120, 175, 225, 255]);
const RAMP_SKIN = ramp([190, 228, 255]);
const INK = 0x14121c;
const OUT = 0.0055;
const outlineCache = new Map();
function outlineMat(color = INK, thickness = OUT) {
  const k = color + ':' + thickness;
  if (!outlineCache.has(k)) {
    outlineCache.set(k, new THREE.ShaderMaterial({
      uniforms: { color: { value: new THREE.Color(color) }, thickness: { value: thickness } },
      vertexShader: 'uniform float thickness;\nvoid main(){ vec3 p = position + normal * thickness; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform vec3 color;\nvoid main(){ gl_FragColor = vec4(color, 1.0);\n#include <colorspace_fragment>\n}',
      side: THREE.BackSide,
    }));
  }
  return outlineCache.get(k);
}
function M(geo, mat, outline = true, oc = INK, ot = OUT) {
  const m = new THREE.Mesh(geo, mat);
  if (outline) m.add(new THREE.Mesh(geo, outlineMat(oc, ot)));
  return m;
}
function ellipsoid(rx, ry, rz, mat, outline = true, ws = 32, hs = 24) {
  const g = new THREE.SphereGeometry(1, ws, hs); g.scale(rx, ry, rz);
  return M(g, mat, outline);
}
function latheCyl(profile, zScale, seg = 72) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg, Math.PI, Math.PI * 2);
  const pos = g.attributes.position, uv = g.attributes.uv;
  const h = profile[profile.length - 1][1], y0 = profile[0][1];
  for (let i = 0; i < pos.count; i++) uv.setY(i, (pos.getY(i) - y0) / (h - y0));
  g.scale(1, 1, zScale); g.computeVertexNormals();
  return g;
}

const jacketCache = {};

export function buildCharacter({ girl = false } = {}) {
  const who = girl ? 'girl' : 'boy';
  const P = PARAMS[who];
  const k = P.jacketH / 0.49, rk = P.torsoR / 0.18;
  const profile = BOY_PROFILE.map(([r, y]) => [r * rk, y * k]);
  if (!jacketCache[who]) jacketCache[who] = jacketTexture(profile, k);
  const { tex: jTex, rOf } = jacketCache[who];

  const toon = (color, extra = {}, rampTex = RAMP_CLOTH) => new THREE.MeshToonMaterial({ color, gradientMap: rampTex, ...extra });
  const navy = toon(0x272e5e);
  const navyDS = toon(0x262d5b, { side: THREE.DoubleSide });
  const trouser = toon(0x21274f);
  const jacketMat = toon(0xffffff, { map: jTex, side: THREE.DoubleSide });
  const skin = toon(0xf7c2a2, {}, RAMP_SKIN);
  const skinDark = toon(0xe49e80, {}, RAMP_SKIN);
  const hairMat = toon(0x2a2a37, { side: THREE.DoubleSide });
  const capNavy = toon(0x181b34, { side: THREE.DoubleSide });
  const bandMat = toon(0x14162a, { side: THREE.DoubleSide });
  const red = toon(0xc8392d);
  const blue = toon(0x2f3cb4);
  const grey = toon(0x8f95a8);
  const shoeMat = new THREE.MeshPhongMaterial({ color: 0x0b0b10, shininess: 90, specular: 0x777777 });
  const soleMat = new THREE.MeshPhongMaterial({ color: 0x050506, shininess: 10 });
  const visorMat = new THREE.MeshPhongMaterial({ color: 0x060608, shininess: 70, specular: 0x5a5a5a, side: THREE.DoubleSide });
  const silver = new THREE.MeshStandardMaterial({ color: 0xe2e5ec, metalness: 0.85, roughness: 0.28 });
  const badgeMat = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });

  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const upper = new THREE.Group(); body.add(upper);
  const HEM = P.hem;

  // ---------- legs & shoes ----------
  const S = P.shoe;
  for (const sx of [-1, 1]) {
    const top = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2); top.scale(S.rx, S.h, S.rz);
    const sh = M(top, shoeMat); sh.position.set(sx * S.x, 0.014, 0.03); sh.rotation.y = sx * 0.12; body.add(sh);
    const sole = new THREE.CylinderGeometry(1, 1, 1, 32); sole.scale(S.rx * 1.03, 0.028, S.rz * 1.03);
    const so = M(sole, soleMat); so.position.set(sx * S.x, 0.014, 0.03); so.rotation.y = sx * 0.12; body.add(so);
  }
  const L = P.legs;
  if (L.kind === 'trousers') {
    for (const sx of [-1, 1]) {
      const leg = M(new THREE.CylinderGeometry(L.r, L.r * 0.97, L.top - L.bottom, 40), trouser);
      leg.position.set(sx * L.x, (L.top + L.bottom) / 2, 0); body.add(leg);
    }
    const hip = ellipsoid(0.17, 0.07, 0.11, trouser, false); hip.position.y = L.top - 0.02; body.add(hip);
  } else {
    for (const sx of [-1, 1]) {
      const len = L.top - L.bottom - 2 * L.r;
      const leg = M(new THREE.CapsuleGeometry(L.r, len, 8, 28), skin);
      leg.position.set(sx * L.x, (L.top + L.bottom) / 2, 0); body.add(leg);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.007, 8, 24, Math.PI), shoeMat);
      strap.position.set(sx * S.x, 0.06, 0.02); strap.rotation.y = Math.PI / 2; strap.scale.set(1, 0.9, 1.2); body.add(strap);
    }
    const [r0, r1] = L.skirtR, hgt = L.skirtTop - L.skirtHem;
    const skirt = M(latheCyl([[r1, 0], [r1 - 0.008, hgt * 0.2], [(r0 + r1) / 2, hgt * 0.55], [r0, hgt]], 0.76), navyDS);
    skirt.position.y = L.skirtHem; body.add(skirt);
  }

  // ---------- torso / jacket ----------
  const jacket = M(latheCyl(profile, ZK), jacketMat);
  jacket.position.y = HEM; upper.add(jacket);
  const filler = ellipsoid(P.torsoR - 0.005, 0.05, P.torsoR * ZK - 0.005, navy, false); filler.position.y = HEM + 0.01; upper.add(filler);

  const surf = (X, Y, out = 0) => {
    const r = rOf(Y);
    const phi = Math.asin(Math.max(-0.99, Math.min(0.99, X / r)));
    const nx = Math.sin(phi), nz = Math.cos(phi) / ZK, nl = Math.hypot(nx, nz);
    const p = new THREE.Vector3(r * Math.sin(phi), HEM + Y, ZK * r * Math.cos(phi));
    p.x += nx / nl * out; p.z += nz / nl * out;
    return { p, rotY: Math.atan2(nx, nz) };
  };
  for (const Yb of [0.252, 0.177, 0.09]) {
    const { p, rotY } = surf(0.006, Yb * k, 0.003);
    const b = ellipsoid(0.017, 0.017, 0.009, silver, true, 16, 12);
    b.position.copy(p); b.rotation.y = rotY; upper.add(b);
  }
  {
    const { p, rotY } = surf(0.113, 0.3 * k, 0.008);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(0.085, 0.114), badgeMat(T.chestbadge));
    b.position.copy(p); b.rotation.y = rotY; upper.add(b);
  }
  // shoulder boards with two pips
  for (const sx of [-1, 1]) {
    const sb = M(new RoundedBoxGeometry(0.085, 0.012, 0.058, 2, 0.005), navy);
    sb.position.set(sx * 0.14, HEM + P.jacketH - 0.035, 0); sb.rotation.z = -sx * 0.5; upper.add(sb);
    for (const j of [0, 1]) {
      const pip = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), silver);
      pip.position.set(sx * (0.118 + j * 0.034), HEM + P.jacketH - 0.022 - j * 0.018, 0); upper.add(pip);
    }
  }

  // ---------- arms ----------
  const arms = {};
  for (const sx of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * P.shoulder[0], HEM + P.shoulder[1], 0);
    upper.add(shoulder);
    const r = P.sleeveR;
    const ua = M(new THREE.CapsuleGeometry(r, P.upper - r, 8, 24), navy); ua.position.y = -P.upper / 2 + r * 0.3; shoulder.add(ua);
    const elbow = new THREE.Group(); elbow.position.y = -P.upper; shoulder.add(elbow);
    const fa = M(new THREE.CapsuleGeometry(r * 0.95, P.fore - r, 8, 24), navy); fa.position.y = -P.fore / 2 + r * 0.3; elbow.add(fa);
    const cuff = M(new THREE.CylinderGeometry(r * 1.02, r * 1.06, 0.06, 24, 1, true), navyDS); cuff.position.y = -P.fore + 0.03; elbow.add(cuff);
    const pip = new THREE.Mesh(new THREE.TorusGeometry(r * 1.06, 0.0095, 8, 32), red);
    pip.rotation.x = Math.PI / 2 + 0.12; pip.position.y = -P.fore + 0.07; elbow.add(pip);
    const wrist = new THREE.Group(); wrist.position.y = -P.fore; elbow.add(wrist);
    const hand = ellipsoid(0.027, P.handLen / 2, 0.023, skin); hand.position.y = -P.handLen / 2 + 0.005; wrist.add(hand);
    const thumb = ellipsoid(0.01, 0.022, 0.011, skin, true, 12, 10);
    thumb.position.set(-sx * 0.012, -0.03, 0.02); thumb.rotation.z = sx * 0.3; wrist.add(thumb);
    arms[sx] = { shoulder, elbow, wrist };
  }

  // ---------- neck & head ----------
  const Hd = P.head;
  const pivotY = HEM + P.jacketH;
  const headPivot = new THREE.Group(); headPivot.position.set(0, pivotY, 0); upper.add(headPivot);
  const head = new THREE.Group(); head.position.set(0, Hd.y - pivotY, 0.01); headPivot.add(head);
  const neck = M(new THREE.CylinderGeometry(0.056, 0.06, 0.12, 24), skin, false); neck.position.y = -Hd.HY + 0.01; head.add(neck);

  const face = new DrawnFace(FACES[who]);
  {
    const g = new THREE.SphereGeometry(1, 72, 54);
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const yy = pos.getY(i);
      let x = pos.getX(i) * Hd.HX, y = yy * (yy > 0 ? Hd.HYt : Hd.HY), z = pos.getZ(i) * Hd.HZ;
      if (y < 0) { const q = (-y / Hd.HY) ** 2; x *= 1 - 0.13 * q; z *= 1 - 0.05 * q; }
      pos.setXYZ(i, x, y, z);
      let u = x / (2 * Hd.HX) + 0.5;
      const v = y / (2 * Hd.HY) + 0.5;
      if (z < -0.02) u = x > 0 ? 0.997 : 0.003;
      uv.setXY(i, u, v);
    }
    g.computeVertexNormals();
    head.add(M(g, toon(0xffffff, { map: face.tex }, RAMP_SKIN)));
  }
  for (const sx of [-1, 1]) {
    const E = P.ear;
    const ear = ellipsoid(E.r[0], E.r[1], E.r[2], skin); ear.position.set(sx * E.x, E.y, -0.012); ear.rotation.y = sx * 0.35; head.add(ear);
    const inner = ellipsoid(E.r[0] * 0.45, E.r[1] * 0.55, E.r[2] * 0.35, skinDark, false, 12, 10);
    inner.position.set(sx * (E.x + 0.012), E.y, 0.0); inner.rotation.y = sx * 0.7; head.add(inner);
  }

  // ---------- hair ----------
  {
    // Shell open at the face. Under the cap the opening widens so the hair runs
    // behind the ears instead of coming down in front of them (no sideburns).
    // The girl's hair is also pulled close to the head there, following the jaw,
    // so none of it shows between her face and ears.
    const tl = girl ? 0.74 : 0.6;
    const SX = girl ? 1.1 : 1.06, SY = 1.06, SZ = girl ? 1.1 : 1.06, OY = 0.012;
    const g = new THREE.SphereGeometry(1, 56, 36, 0, Math.PI * 2, 0, Math.PI * tl);
    {
      const { lerp, smoothstep } = THREE.MathUtils;
      const pos = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const th = (1 - uv.getY(i)) * Math.PI * tl, cy = Math.cos(th), sy = Math.sin(th);
        const below = 1 - smoothstep(cy, 0.3, 0.55); // 0 under the cap, 1 below its line
        const open = lerp(0.95, girl ? 1.75 : 1.65, below);
        const phi = Math.PI / 2 + open + Math.min(1, uv.getX(i)) * (Math.PI * 2 - 2 * open);
        let x = -Math.cos(phi) * sy * Hd.HX * SX, z = Math.sin(phi) * sy * Hd.HZ * SZ;
        const y = cy * Hd.HYt * SY;
        if (girl) {
          x *= lerp(1, 1.03 / SX, below);
          if (y + OY < 0) { const q = ((y + OY) / Hd.HY) ** 2; x *= 1 - 0.13 * q; z *= 1 - 0.05 * q; }
        }
        pos.setXYZ(i, x, y, z);
      }
      g.computeVertexNormals();
    }
    const shell = M(g, hairMat); shell.position.set(0, OY, -0.014); head.add(shell);
    const lock = (x, y, z, rx, ry, rz, rotZ, rotY = 0) => {
      const m = ellipsoid(rx, ry, rz, hairMat, true, 18, 12);
      m.position.set(x, y, z); m.rotation.set(0, rotY, rotZ); head.add(m); return m;
    };
    const onHead = (x, y, out = 0.008) => {
      const ry = y > 0 ? Hd.HYt : Hd.HY;
      const q = 1 - (x / Hd.HX) ** 2 - (y / ry) ** 2;
      return Hd.HZ * Math.sqrt(Math.max(0.0, q)) + out;
    };
    const fringe = (xs, y, len, wid, swing) => xs.forEach((x, i) => {
      const m = lock(x, y, onHead(x, y), wid, len, 0.022, swing(x, i), x * 2.2);
      m.rotation.x = -0.25;
    });
    if (!girl) {
      fringe([-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15], 0.192, 0.042, 0.032, (x, i) => (i % 2 ? 0.18 : -0.18) - x * 1.2);
      for (const sx of [-1, 1]) lock(sx * 0.165, 0.15, 0.1, 0.03, 0.04, 0.03, sx * 0.4, sx * 0.4);   // temple lock under the cap
    } else {
      fringe([-0.14, -0.085, -0.03, 0.03, 0.085, 0.14], 0.185, 0.042, 0.04, (x) => -x * 3.2);
      for (const sx of [-1, 1]) {
        lock(sx * 0.17, -0.03, -0.1, 0.036, 0.1, 0.06, sx * 0.05);               // hair behind the ear
        // pom-pom hair tie + pigtail, tied behind the ear
        const pt = new THREE.Group(); pt.position.set(sx * 0.15, -0.15, -0.075); head.add(pt);
        const fib = [[0, 0, 0]];
        for (let j = 0; j < 7; j++) { const yv = 1 - (j + 0.5) / 7 * 2, rr = Math.sqrt(1 - yv * yv), th = j * 2.39996; fib.push([Math.cos(th) * rr, yv, Math.sin(th) * rr]); }
        fib.forEach(([fx, fy, fz]) => {
          const b = ellipsoid(0.03, 0.03, 0.03, blue, true, 14, 10);
          b.position.set(fx * 0.032, fy * 0.028, fz * 0.032); pt.add(b);
        });
        const tail = ellipsoid(0.034, 0.09, 0.04, hairMat); tail.position.set(sx * 0.04, -0.08, -0.04); tail.rotation.z = sx * 0.45; pt.add(tail);
        const tip = ellipsoid(0.022, 0.045, 0.026, hairMat, true, 14, 10); tip.position.set(sx * 0.085, -0.16, -0.05); tip.rotation.z = sx * 0.6; pt.add(tip);
      }
    }
  }

  // ---------- cap (Soviet-style crown, raised high at the front as in the drawing) ----------
  const cap = new THREE.Group(); head.add(cap);
  {
    const yb = 0.17, bandTop = 0.245, BX = 0.29, BZ = 0.255;
    const bandG = new THREE.CylinderGeometry(1, 1, 1, 72, 1, true); bandG.scale(BX, bandTop - yb, BZ);
    const band = M(bandG, bandMat); band.position.y = (yb + bandTop) / 2; cap.add(band);
    const under = new THREE.Mesh(new THREE.RingGeometry(0.1, 1, 64), bandMat);
    under.scale.set(BX, BZ, 1); under.rotation.x = Math.PI / 2; under.position.y = yb + 0.003; cap.add(under);

    // saddle-shaped rim: high at the front, lower at the sides, medium at the back
    const a = 0.36, b = 0.3, zc = -0.01, yF = 0.533, yS = 0.3, yB = 0.33;
    const C = new THREE.Vector3(0, (yF + 2 * yS + yB) / 4 + 0.02, zc);
    const nTop = new THREE.Vector3(0, 1, 0);
    const rimPt = (phi) => {
      const c = Math.cos(phi);
      const y = c >= 0 ? yS + (yF - yS) * Math.pow(c, 1.35) : yS + (yB - yS) * Math.pow(-c, 1.5);
      return new THREE.Vector3(Math.sin(phi) * a, y, zc + c * b);
    };
    const NP = 96, NT = 10, NR = 10;
    const verts = [], idx = [];
    for (let i = 0; i <= NP; i++) {
      const phi = -Math.PI + (2 * Math.PI * i) / NP;
      const bp = new THREE.Vector3(Math.sin(phi) * BX, bandTop, Math.cos(phi) * BZ);
      const rp = rimPt(phi);
      for (let j = 0; j <= NT; j++) {
        const t = j / NT;
        const p = bp.clone().lerp(rp, t);
        const bulge = 0.025 * Math.sin(Math.PI * t);
        p.x += Math.sin(phi) * bulge; p.z += Math.cos(phi) * bulge;
        verts.push(p.x, p.y, p.z);
      }
      for (let j = 1; j <= NR; j++) {
        const rho = 1 - j / NR;
        const p = C.clone().addScaledVector(rp.clone().sub(C), rho).addScaledVector(nTop, (1 - rho * rho) * 0.035);
        verts.push(p.x, p.y, p.z);
      }
    }
    const rows = NT + 1 + NR;
    for (let i = 0; i < NP; i++) for (let j = 0; j < rows - 1; j++) {
      const p0 = i * rows + j, p1 = p0 + rows;
      idx.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3)); cg.setIndex(idx); cg.computeVertexNormals();
    cap.add(M(cg, capNavy));
    const rimCurve = new THREE.CatmullRomCurve3(Array.from({ length: 64 }, (_, i) => rimPt(-Math.PI + (2 * Math.PI * i) / 64)), true);
    cap.add(M(new THREE.TubeGeometry(rimCurve, 160, 0.012, 10, true), red, true, INK, 0.004));

    // visor
    {
      const na = 64, nt = 6, a0 = 1.7, verts2 = [], idx2 = [];
      for (let i = 0; i <= na; i++) {
        const ang = -a0 + (2 * a0 * i) / na;
        const w = 0.095 * Math.pow(Math.cos((ang / a0) * Math.PI / 2), 0.8);
        for (let j = 0; j <= nt; j++) {
          const t = j / nt;
          verts2.push(Math.sin(ang) * (BX + w * t), -0.2 * w * t - 0.6 * (w * t) ** 2, Math.cos(ang) * (BZ + w * t));
        }
      }
      for (let i = 0; i < na; i++) for (let j = 0; j < nt; j++) { const p0 = i * (nt + 1) + j, p1 = p0 + nt + 1; idx2.push(p0, p1, p0 + 1, p1, p1 + 1, p0 + 1); }
      const vg = new THREE.BufferGeometry();
      vg.setAttribute('position', new THREE.Float32BufferAttribute(verts2, 3)); vg.setIndex(idx2); vg.computeVertexNormals();
      const visor = M(vg, visorMat); visor.position.y = yb + 0.004; cap.add(visor);
      const edge = [];
      for (let i = 0; i <= na; i++) { const q = i * (nt + 1) + nt; edge.push(new THREE.Vector3(verts2[q * 3], verts2[q * 3 + 1], verts2[q * 3 + 2])); }
      const e = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 96, 0.006, 8, false), visorMat);
      e.position.y = yb + 0.004; cap.add(e);
    }
    // side buttons, chin cord and the grey band edge
    for (const sx of [-1, 1]) { const sbt = ellipsoid(0.027, 0.027, 0.022, visorMat, true, 16, 12); sbt.position.set(sx * 0.292, yb + 0.012, 0.03); cap.add(sbt); }
    const cord = [];
    for (let i = 0; i <= 40; i++) { const ang = -1.42 + 2.84 * i / 40; cord.push(new THREE.Vector3(Math.sin(ang) * (BX + 0.006), yb + 0.03 + 0.012 * Math.cos(ang), Math.cos(ang) * (BZ + 0.006))); }
    cap.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cord), 60, 0.0065, 8, false), silver));
    const edgeTop = new THREE.Mesh(new THREE.TorusGeometry(1, 0.006 / BX, 6, 96), grey);
    edgeTop.rotation.x = Math.PI / 2; edgeTop.scale.set(BX + 0.002, BZ + 0.002, BX); edgeTop.position.y = bandTop - 0.004; cap.add(edgeTop);
    // badge on the front of the crown
    {
      const w = 0.255, h = 0.21, r = 0.3, th = w / r;
      const bg = new THREE.Group(); bg.position.set(0, 0.32, 0.292); bg.rotation.x = 0.12; cap.add(bg);
      const bm = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 40, 1, true, -th / 2, th), badgeMat(T.capbadge));
      bm.position.z = -r; bg.add(bm);
    }
    cap.scale.set(...P.cap);
    cap.rotation.x = -0.3; cap.position.y = -0.04;
  }

  // ---------- rig ----------
  const rig = {
    root, body, upper, headPivot, head, face, arms, cap,
    pose(s) {
      face.draw({ mouth: s.mouth ?? 0.75, blink: s.blink ?? 0 });
      headPivot.rotation.set(s.headPitch ?? 0, s.headYaw ?? 0, s.headRoll ?? 0, 'YXZ');
      upper.position.y = (s.breath ?? 0) * 0.005;
      upper.rotation.y = s.torsoYaw ?? 0;
      body.rotation.z = s.sway ?? 0;
      for (const sx of [-1, 1]) {
        const a = arms[sx], st = (s.arms && s.arms[sx]) || {};
        a.shoulder.rotation.set(-(st.fwd ?? 0.03), 0, sx * (0.12 + (st.raise ?? 0)));
        a.elbow.rotation.set(-(st.elbowFwd ?? 0.06), 0, sx * (st.elbow ?? 0));
        a.wrist.rotation.set(0, st.wristYaw ?? 0, sx * (st.wrist ?? 0));
      }
    },
  };
  root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
  rig.pose({});
  return rig;
}
