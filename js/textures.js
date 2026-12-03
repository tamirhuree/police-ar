import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// seeded random
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- jacket texture (cylindrical mapping, front centre at u = 0.5) ----------
// profile: [[r, y], ...] ascending y. k scales the feature heights (girl's jacket is shorter).
export function jacketTexture(profile, k = 1) {
  const W = 2048, H = 1024;
  const c = canvas(W, H), g = c.getContext('2d');
  const height = profile[profile.length - 1][1];
  const rOf = (Y) => {
    for (let i = 0; i < profile.length - 1; i++) {
      const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
      if (Y >= y0 && Y <= y1) return r0 + (r1 - r0) * (Y - y0) / Math.max(1e-6, y1 - y0);
    }
    return Y < profile[0][1] ? profile[0][0] : profile[profile.length - 1][0];
  };
  const P = (X, Y) => {
    const r = Math.max(0.02, rOf(Y));
    const s = Math.max(-0.999, Math.min(0.999, X / r));
    return [(0.5 + Math.asin(s) / (2 * Math.PI)) * W, (1 - Y / height) * H];
  };
  const path = (pts, closed = true, sub = 10) => {
    g.beginPath();
    const n = pts.length, segs = closed ? n : n - 1;
    let first = true;
    for (let i = 0; i < segs; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      for (let j = 0; j <= sub; j++) {
        if (j === 0 && !first) continue;
        const t = j / sub;
        const [x, y] = P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
        if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y);
      }
    }
    if (closed) g.closePath();
  };
  const mirror = (pts) => pts.map(([x, y]) => [-x, y]);
  const Y = (v) => v * k;              // feature heights measured on the boy's jacket
  const top = height;

  const NAVY = '#272e5f', LAPEL = '#2f376f', INK = '#10132a', HI = 'rgba(150,165,230,0.28)', RED = '#c8392d';
  g.fillStyle = NAVY; g.fillRect(0, 0, W, H);
  const R = rng(7);
  for (let i = 0; i < 18000; i++) {
    const a = R() * 0.05;
    g.fillStyle = R() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    g.fillRect(R() * W, R() * H, 2, 2);
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  // side and back seams
  g.strokeStyle = 'rgba(8,10,30,0.6)'; g.lineWidth = 5;
  for (const u of [0.0, 0.25, 0.75, 1.0]) { g.beginPath(); g.moveTo(u * W, 0); g.lineTo(u * W, H); g.stroke(); }

  const vY = Y(0.315);
  // shirt V
  g.fillStyle = '#9cc4ee';
  path([[-0.07, top], [0.07, top], [0.0, vY]]); g.fill();
  g.fillStyle = '#b4d4f6'; g.strokeStyle = '#4f72a8'; g.lineWidth = 4;
  const sc = [[-0.064, top], [-0.008, top - Y(0.04)], [-0.034, top - Y(0.085)]];
  path(sc); g.fill(); g.stroke(); path(mirror(sc)); g.fill(); g.stroke();
  // tie
  g.fillStyle = '#0d0e14';
  path([[-0.014, top - Y(0.035)], [0.014, top - Y(0.035)], [0.011, top - Y(0.058)], [-0.011, top - Y(0.058)]]); g.fill();
  path([[-0.012, top - Y(0.058)], [0.012, top - Y(0.058)], [0.022, vY + Y(0.035)], [0, vY + Y(0.006)], [-0.022, vY + Y(0.035)]]); g.fill();

  // lapels + collar with red edging
  const lap = [[-0.004, vY], [-0.072, top - 0.004], [-0.104, top - Y(0.014)], [-0.1, top - Y(0.07)], [-0.066, top - Y(0.085)], [-0.032, vY + Y(0.035)]];
  g.fillStyle = LAPEL; g.strokeStyle = INK; g.lineWidth = 6;
  path(lap); g.fill(); g.stroke(); path(mirror(lap)); g.fill(); g.stroke();
  g.strokeStyle = RED; g.lineWidth = 13;
  const col = [[-0.07, top - 0.002], [-0.103, top - Y(0.016)], [-0.099, top - Y(0.068)], [-0.07, top - Y(0.082)]];
  path(col, false); g.stroke(); path(mirror(col), false); g.stroke();
  g.fillStyle = RED; g.fillRect(0, 0, 0.37 * W, 12); g.fillRect(0.63 * W, 0, 0.37 * W, 12);

  // front opening
  g.strokeStyle = INK; g.lineWidth = 6;
  path([[0.006, vY], [0.006, 0.0]], false); g.stroke();
  g.strokeStyle = HI; g.lineWidth = 4;
  path([[0.016, vY - 0.01], [0.016, 0.0]], false); g.stroke();

  // pockets
  const flap = (cx, cy, w, h) => [[cx - w, cy], [cx + w, cy], [cx + w, cy - h], [cx, cy - h * 1.35], [cx - w, cy - h]];
  const pocket = (cx, cy, w, h, body) => {
    g.strokeStyle = 'rgba(10,12,32,0.85)'; g.lineWidth = 5;
    path([[cx - w, cy], [cx - w, cy - body], [cx + w, cy - body], [cx + w, cy]], false); g.stroke();
    g.fillStyle = LAPEL; g.strokeStyle = INK; g.lineWidth = 6;
    path(flap(cx, cy, w, h)); g.fill(); g.stroke();
    g.strokeStyle = HI; g.lineWidth = 4;
    path([[cx - w + 0.006, cy - 0.005], [cx + w - 0.006, cy - 0.005]], false); g.stroke();
  };
  pocket(-0.092, Y(0.334), 0.044, Y(0.03), Y(0.1));
  pocket(0.092, Y(0.334), 0.044, Y(0.03), Y(0.1));
  pocket(-0.112, Y(0.142), 0.05, Y(0.026), Y(0.08));
  pocket(0.112, Y(0.142), 0.05, Y(0.026), Y(0.08));

  g.fillStyle = INK; g.fillRect(0, H - 10, W, 10);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { tex, rOf };
}

// ---------- face cut from the drawing, with blinking and a talking mouth ----------
const imgLoader = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
export async function loadFaceSet(name, meta) {
  const base = await imgLoader(`assets/face/${name}_face.png`);
  const eyes = await Promise.all([0, 1].map((i) => imgLoader(`assets/face/${name}_eye${i}.png`)));
  const mouth = await imgLoader(`assets/face/${name}_mouth.png`);
  return { base, eyes, mouth, meta };
}

export class DrawnFace {
  constructor(set) {
    this.set = set;
    this.S = set.meta.size;
    this.c = canvas(this.S, this.S);
    this.g = this.c.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    // Fade the drawing's face-edge shading on the cheeks into plain skin: without
    // sideburns that part of the head shows. Rows above the eyebrows are left as drawn.
    {
      const S = this.S, rx = 0.459 * S, ry = 0.393 * S;
      this.edge = canvas(S, S);
      const eg = this.edge.getContext('2d');
      eg.setTransform(1, 0, 0, ry / rx, 0.488 * S, 0.498 * S);
      const gr = eg.createRadialGradient(0, 0, 0.76 * rx, 0, 0, 0.91 * rx);
      gr.addColorStop(0, set.meta.skin + '00'); gr.addColorStop(1, set.meta.skin);
      eg.fillStyle = gr; eg.fillRect(-2 * rx, -2 * rx, 4 * rx, 4 * rx);
      eg.setTransform(1, 0, 0, 1, 0, 0);
      eg.globalCompositeOperation = 'destination-in';
      const top = eg.createLinearGradient(0, 0.2 * S, 0, 0.27 * S);
      top.addColorStop(0, '#0000'); top.addColorStop(1, '#000f');
      eg.fillStyle = top; eg.fillRect(0, 0, S, S);
    }
    this.key = null;
    this.draw({ mouth: 0.75, blink: 0 });
  }
  // mouth: 0 = closed smile, 0.75 = as drawn, 1 = wide open. blink: 0..1
  draw({ mouth = 0.75, blink = 0 }) {
    const m = Math.round(Math.max(0, Math.min(1, mouth)) * 24) / 24;
    const b = Math.round(Math.max(0, Math.min(1, blink)) * 6) / 6;
    const key = m + '|' + b;
    if (key === this.key) return;
    this.key = key;
    const { g, S } = this, { base, eyes, mouth: mimg, meta } = this.set;
    g.drawImage(base, 0, 0, S, S);
    g.drawImage(this.edge, 0, 0);
    meta.eyes.forEach((e, i) => {
      if (b < 0.95) {
        const lid = e.y + e.h * 0.92 * b;
        g.save(); g.beginPath(); g.rect(e.x - 2, lid, e.w + 4, e.h + 4 - (lid - e.y)); g.clip();
        g.drawImage(eyes[i], e.x, e.y, e.w, e.h);
        g.restore();
        if (b > 0.04) {
          g.strokeStyle = '#1a110d'; g.lineWidth = S * 0.011; g.lineCap = 'round';
          g.beginPath(); g.moveTo(e.x + e.w * 0.08, lid + e.h * 0.06); g.quadraticCurveTo(e.x + e.w * 0.5, lid - e.h * 0.08, e.x + e.w * 0.94, lid + e.h * 0.04); g.stroke();
        }
      } else {
        g.strokeStyle = '#1a110d'; g.lineWidth = S * 0.012; g.lineCap = 'round';
        g.beginPath(); g.moveTo(e.x + e.w * 0.08, e.y + e.h * 0.55); g.quadraticCurveTo(e.x + e.w * 0.5, e.y + e.h * 0.9, e.x + e.w * 0.94, e.y + e.h * 0.5); g.stroke();
      }
    });
    const mo = meta.mouth;
    const s = 0.3 + 0.93 * m;
    g.drawImage(mimg, mo.x, mo.y, mo.w, mo.h * s);
    this.tex.needsUpdate = true;
  }
}

// gold five-point star with a soft glow, for the twinkling stars. Its colours are
// used as they are (no colour-space conversion in the sprite shader).
export function starTexture() {
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const glow = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  glow.addColorStop(0, 'rgba(255,225,140,0.55)'); glow.addColorStop(0.45, 'rgba(255,210,110,0.16)'); glow.addColorStop(1, 'rgba(255,210,110,0)');
  g.fillStyle = glow; g.fillRect(0, 0, S, S);
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = (i % 2 ? 0.15 : 0.36) * S, a = -Math.PI / 2 + (i * Math.PI) / 5;
    g.lineTo(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r);
  }
  g.closePath();
  const fill = g.createRadialGradient(S / 2, S * 0.47, 0, S / 2, S / 2, S * 0.36);
  fill.addColorStop(0, '#fffbe8'); fill.addColorStop(0.45, '#ffe07a'); fill.addColorStop(1, '#ffb52e');
  g.fillStyle = fill; g.fill();
  g.lineJoin = 'round'; g.lineWidth = S * 0.025; g.strokeStyle = '#d0860a'; g.stroke();
  return new THREE.CanvasTexture(c);
}

// dashed glowing ring for the floor under whoever is speaking
export function haloTexture() {
  const S = 256, c = canvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, S * 0.28, S / 2, S / 2, S * 0.5);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#fff'; g.lineCap = 'round';
  g.lineWidth = S * 0.035; g.setLineDash([S * 0.1, S * 0.06]);
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.4, 0, Math.PI * 2); g.stroke();
  g.lineWidth = S * 0.012; g.setLineDash([]);
  g.beginPath(); g.arc(S / 2, S / 2, S * 0.46, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// soft round sparkle sprite
export function sparkleTexture() {
  const S = 128, c = canvas(S, S), g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.18, 'rgba(255,250,220,0.9)');
  gr.addColorStop(0.45, 'rgba(255,220,140,0.25)');
  gr.addColorStop(1, 'rgba(255,220,140,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(S / 2, 8); g.lineTo(S / 2, S - 8); g.moveTo(8, S / 2); g.lineTo(S - 8, S / 2); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
