// UI controller. Loads instantly; the heavy AR engine (three.js + MindAR) loads on demand.
{
const $ = (id) => document.getElementById(id);
const show = (el, on = true) => { el.hidden = !on; };
const isDesk = !matchMedia('(pointer: coarse)').matches && window.innerWidth >= 860;
if (isDesk) document.body.classList.add('desk');

// ---------- prefetch heavy files with real byte progress ----------
const FILES = [
  ['lib/three.module.js', 10], ['lib/mindar/controller-mGt1s8dJ.js', 32], ['lib/mindar/mindar-image-three.prod.js', 6],
  ['assets/targets.mind', 7], ['assets/capbadge.png', 9], ['assets/chestbadge.png', 3], ['assets/voice.m4a', 4], ['assets/appear.mp3', 1],
  ['js/ar.js', 1], ['js/character.js', 1], ['js/textures.js', 1], ['lib/mindar/ui-fBadYuor.js', 1],
  ['assets/face/boy_face.png', 2], ['assets/face/girl_face.png', 2], ['assets/env.json', 1],
];
const WSUM = FILES.reduce((s, f) => s + f[1], 0);
const got = new Map();
let prefetchP = null, onBytes = null;
async function fetchProgress(url, w) {
  try {
    const r = await fetch(url);
    const total = +r.headers.get('content-length') || 0;
    if (!r.body || !total) { await r.arrayBuffer(); got.set(url, w); onBytes && onBytes(); return; }
    const reader = r.body.getReader(); let n = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.length; got.set(url, w * Math.min(1, n / total)); onBytes && onBytes();
    }
    got.set(url, w); onBytes && onBytes();
  } catch (e) { got.set(url, w); onBytes && onBytes(); }
}
const prefetch = () => (prefetchP ||= Promise.all(FILES.map(([u, w]) => fetchProgress(u, w))));
const bytesFrac = () => [...got.values()].reduce((s, v) => s + v, 0) / WSUM;
if (!isDesk) setTimeout(prefetch, 1200); // warm up quietly while the person reads

// ---------- loading UI ----------
let shown = 0;
function setProgress(p) {
  shown = Math.max(shown, Math.min(1, p));
  $('fill').style.width = (shown * 100).toFixed(1) + '%';
  $('loadPct').textContent = Math.round(shown * 100) + '%';
}

// ---------- toast, status, tips ----------
let toastT;
function toast(text, icon = 'i-spark', ms = 2200) {
  const t = $('toast');
  t.innerHTML = `<svg class="i"><use href="#${icon}"/></svg><span></span>`;
  t.querySelector('span').textContent = text;
  t.classList.add('on'); clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), ms);
}
function setStatus(found) {
  $('status').classList.toggle('found', found);
  $('statusText').textContent = found ? 'Олдлоо' : 'Лого хайж байна';
}
const TIPS = [
  'Цагдаагийн логог дөрвөлжин дотор багтаагаарай',
  'Утсаа логоноос 20–40 см зайд бариарай',
  'Гэрэлтэй газар туршаад үзээрэй',
  'Логог бүтнээр нь, хөдөлгөөнгүй харуулаарай',
];
let tipT, tipI = 0;
function startTips() {
  stopTips(); tipI = 0; $('tip').textContent = TIPS[0];
  tipT = setTimeout(function next() { tipI = (tipI + 1) % TIPS.length; $('tip').textContent = TIPS[tipI]; tipT = setTimeout(next, 4000); }, 6000);
}
function stopTips() { clearTimeout(tipT); }

// ---------- AR session ----------
let ar = null, actx = null, muted = false, lostT, firstFind = true;
function errorText(e) {
  if (!window.isSecureContext) return 'Энэ хуудсыг https:// хаягаар нээх хэрэгтэй. Файлаас шууд нээвэл камер ажиллахгүй.';
  if (window.top !== window.self) return 'Хуудас өөр хуудасны дотор нээгдсэн байна. Хаягийг нь хуулж, хөтөч дээрээ шууд нээгээд дахин оролдоно уу.';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return 'Энэ хөтөч камер ашиглахыг дэмжихгүй байна. Chrome эсвэл Safari-аар нээж үзээрэй.';
  return 'Камер ашиглах зөвшөөрөл өгөөгүй эсвэл камер олдсонгүй. Хөтөчийн тохиргооноос энэ хуудсанд камерын зөвшөөрөл өгөөд дахин оролдоно уу.';
}

async function begin() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) { actx = new AC(); actx.resume(); }
  } catch (e) { actx = null; }
  show($('start'), false); show($('loading'));
  $('loadMsg').textContent = 'Бэлдэж байна…';
  onBytes = () => setProgress(bytesFrac() * 0.82);
  onBytes();
  try {
    await prefetch();
    $('loadMsg').textContent = 'Бяцхан цагдаа нарыг бэлдэж байна…';
    ar = await import('./ar.js');
    let permT;
    await ar.startAR({
      container: $('ar'), audioContext: actx,
      onProgress: (p) => setProgress(0.82 + 0.18 * p),
      onStage: (s) => {
        if (s === 'camera') { $('loadMsg').textContent = 'Камер нээж байна…'; permT = setTimeout(() => show($('perm')), 700); }
      },
      onFound() {
        clearTimeout(lostT); setStatus(true); $('scan').classList.add('off'); stopTips();
        if (firstFind) { toast('Бяцхан цагдаа нар ирлээ!'); firstFind = false; }
        try { navigator.vibrate && navigator.vibrate(30); } catch (e) {}
      },
      onLost() {
        clearTimeout(lostT);
        lostT = setTimeout(() => { setStatus(false); $('scan').classList.remove('off'); startTips(); }, 700);
      },
      onEnd() { toast('Дахин үзэх бол «Дахин» дарна уу', 'i-replay', 3200); $('rep').classList.add('pulse'); },
    });
    clearTimeout(permT);
    show($('loading'), false); show($('hud')); setStatus(false); startTips();
  } catch (e) {
    console.error(e);
    show($('loading'), false);
    $('errMsg').textContent = errorText(e);
    show($('err'));
  }
}

// ---------- photo ----------
let shotUrl = null, shotFile = null;
function shutterSound() {
  if (!actx || muted) return;
  try {
    const n = actx.sampleRate * 0.08, b = actx.createBuffer(1, n, actx.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3) * 0.5;
    const s = actx.createBufferSource(); s.buffer = b; s.connect(actx.destination); s.start();
  } catch (e) {}
}
async function takePhoto() {
  if (!ar) return;
  const f = $('flash'); f.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.remove('on')));
  shutterSound();
  try { await document.fonts.load('800 20px Nunito'); } catch (e) {}
  const blob = await ar.capture('Инновац, дүн шинжилгээний хэлтэс');
  if (!blob) return;
  if (shotUrl) URL.revokeObjectURL(shotUrl);
  shotUrl = URL.createObjectURL(blob);
  shotFile = new File([blob], 'bytskhan-tsagdaa.jpg', { type: 'image/jpeg' });
  $('shotImg').src = shotUrl;
  const canShare = !!(navigator.canShare && navigator.canShare({ files: [shotFile] }));
  show($('shotShare'), canShare);
  $('shotSave').className = canShare ? 'btn ghost' : 'btn primary';
  show($('shot'));
}

// ---------- logo screen ----------
function showLogo() {
  show($('big'));
  if (isDesk && $('big').requestFullscreen) $('big').requestFullscreen().catch(() => {});
}
function hideLogo() {
  show($('big'), false);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// ---------- desktop QR ----------
if (isDesk) {
  const url = location.href.split('#')[0];
  $('url').textContent = url.replace(/^https?:\/\//, '').replace(/index\.html$/, '');
  const s = document.createElement('script');
  s.src = 'lib/qrcode.js';
  s.onload = () => {
    try {
      const q = window.qrcode(0, 'M'); q.addData(url); q.make();
      $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    } catch (e) {}
  };
  document.head.appendChild(s);
}

// ---------- wiring ----------
$('go').addEventListener('click', begin);
$('go2').addEventListener('click', begin);
$('show').addEventListener('click', showLogo);
$('show2').addEventListener('click', showLogo);
$('big').addEventListener('click', hideLogo);
$('retry').addEventListener('click', () => location.reload());
$('errBack').addEventListener('click', () => location.reload());
$('close').addEventListener('click', () => location.reload());
$('replay').addEventListener('click', () => {
  $('rep').classList.remove('pulse');
  if (!ar) return;
  ar.replay();
  if (!window.__ar || !window.__ar.visible) toast('Лого руу чиглүүлэхэд дахин эхэлнэ', 'i-scan');
});
$('sound').addEventListener('click', () => {
  muted = !muted;
  if (ar) ar.setMuted(muted);
  if (actx && actx.state !== 'running') actx.resume();
  const b = $('sound');
  b.setAttribute('aria-pressed', String(!muted));
  b.setAttribute('aria-label', muted ? 'Дууг нээх' : 'Дууг хаах');
  b.querySelector('use').setAttribute('href', muted ? '#i-mute' : '#i-sound');
});
$('shutter').addEventListener('click', takePhoto);
$('shotClose').addEventListener('click', () => show($('shot'), false));
$('shotShare').addEventListener('click', () => { navigator.share({ files: [shotFile], title: 'Инновац, дүн шинжилгээний хэлтэс' }).catch(() => {}); });
$('shotSave').addEventListener('click', () => {
  const a = document.createElement('a'); a.href = shotUrl; a.download = 'bytskhan-tsagdaa.jpg';
  document.body.appendChild(a); a.click(); a.remove();
  const btn = $('shotSave'), html = btn.innerHTML;
  btn.innerHTML = '<svg class="i"><use href="#i-badge"/></svg>Хадгаллаа';
  setTimeout(() => { btn.innerHTML = html; }, 1800);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { hideLogo(); show($('shot'), false); } });
window.__ready = true;
}
