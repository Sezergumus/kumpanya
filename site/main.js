// Fill these in at the release. Without a download link the page says "coming soon".
const DOWNLOAD_URL = '';
const SOURCE_URL = '';

for (const el of document.querySelectorAll('[data-download]')) {
  if (!DOWNLOAD_URL) continue;
  const link = document.createElement('a');
  link.className = 'state';
  link.href = DOWNLOAD_URL;
  link.textContent = 'Download for Windows';
  el.replaceWith(link);
}
for (const el of document.querySelectorAll('[data-source]')) {
  if (SOURCE_URL) el.href = SOURCE_URL;
  else el.remove();
}

/* ---- The camera over the painting ----
   Everything is measured in widths of the painting. The picture file has some extra sky above it. */
const TALL = 2342 / 3200;
const SKY = 234 / 3200;
const MOST_PIXELS = 2; // more device pixels than this cost time and show nothing new

// x, y, w, h as parts of the painting. Sharper pictures of the places where the camera stops.
const DETAILS = {
  king: [0, 0.62, 0.46, 0.38],
  wall: [0.22, 0.34, 0.44, 0.36],
  talk: [0.42, 0.12, 0.44, 0.38],
  crane: [0.56, 0.54, 0.42, 0.36],
  harbour: [0.56, 0.62, 0.44, 0.38],
};
// Picture, where the monster stands (its feet) and how tall it is.
const MONSTERS = [
  ['glorp', 0.193, 0.957, 0.052],
  ['blimbo', 0.468, 0.551, 0.04],
  ['snorp', 0.792, 0.66, 0.04],
  ['kumpa', 0.848, 0.921, 0.044],
];
// These two talk to each other high up on the tower, so they are drawn in front of it as well.
const TALKERS = [
  ['glorp', 0.531, 0.366, 0.042],
  ['mumph-left', 0.574, 0.366, 0.042],
];

const stage = document.querySelector('.stage');
const [back, front] = stage.querySelectorAll('canvas');
const title = stage.querySelector('h1');
const stops = [...document.querySelectorAll('.stop')];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const pictures = {};
let view = { w: 0, h: 0, dpr: 1 };
let keys = [];
let camera = null;
let frame = 0;

function load(name) {
  if (pictures[name]) return;
  const picture = { img: null, ready: false, since: 0 };
  pictures[name] = picture;
  // Decoded away from the page's own thread, so that scrolling does not stop for it.
  fetch(`art/${name}.webp`)
    .then((answer) => answer.blob())
    .then((blob) => createImageBitmap(blob))
    .then((bitmap) => {
      picture.img = bitmap;
      picture.ready = true;
      picture.since = performance.now();
      if (name === 'babel') stage.classList.add('ready');
      wake();
    })
    .catch(() => {});
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = (t) => t * t * (3 - 2 * t);
const isNarrow = () => view.w <= 820 || view.w / view.h <= 1;

/** The camera is the point of the painting in the middle of the window, and the painting's width in pixels. */
function heroCamera() {
  const { w, h } = view;
  if (isNarrow()) {
    const scale = Math.max(w * 1.45, (h * 0.8) / TALL);
    return { scale, x: 0.5, y: TALL - h / 2 / scale };
  }
  const scale = Math.max(w, h / (TALL + SKY));
  return { scale, x: 0.5, y: h / 2 / scale - Math.min(SKY, 64 / scale) };
}

function stopCamera(el) {
  const { w, h } = view;
  const narrow = isNarrow();
  const [fx, fy, fw] = el.dataset.look.split(' ').map(Number);
  const free = narrow ? w : w * 0.58;
  const scale = Math.max(free / fw, w, h / TALL);
  const middleX = narrow ? w / 2 : el.classList.contains('on-left') ? w - free / 2 : free / 2;
  const middleY = narrow ? Math.max(100, (h - el.offsetHeight - 16) / 2) : h / 2;
  return {
    scale,
    x: clamp(fx + (w / 2 - middleX) / scale, w / 2 / scale, 1 - w / 2 / scale),
    // On a phone the card covers the lower half, so the camera may look past the lower edge.
    y: clamp(fy * TALL + (h / 2 - middleY) / scale, h / 2 / scale, TALL + (narrow ? 0.12 : -0.5) * (h / scale)),
  };
}

function measure() {
  view = { w: stage.clientWidth, h: stage.clientHeight, dpr: Math.min(devicePixelRatio || 1, MOST_PIXELS) };
  for (const c of [back, front]) {
    c.width = Math.round(view.w * view.dpr);
    c.height = Math.round(view.h * view.dpr);
  }
  const top = (el) => el.getBoundingClientRect().top + scrollY;
  const start = top(stage.parentElement);
  keys = [{ at: start, cam: heroCamera() }];
  for (const el of stops) {
    const at = isNarrow() ? top(el) + el.offsetHeight - view.h + 16 : top(el) + el.offsetHeight / 2 - view.h / 2;
    keys.push({ at, cam: stopCamera(el), detail: el.dataset.detail });
  }
  camera = null;
  wake();
}

function target() {
  const y = scrollY;
  let i = keys.findIndex((k) => y < k.at);
  if (i === 0) return keys[0].cam;
  if (i < 0) return keys.at(-1).cam;
  const a = keys[i - 1];
  const b = keys[i];
  const part = (y - a.at) / (b.at - a.at);
  if (calm.matches) return part < 0.5 ? a.cam : b.cam;
  // Stand still while a card is being read, then travel.
  const from = i === 1 ? 0.04 : 0.2;
  const t = ease(clamp((part - from) / (0.84 - from), 0, 1));
  const far = Math.hypot(a.cam.x - b.cam.x, a.cam.y - b.cam.y);
  const lift = i === 1 ? 0 : Math.sin(Math.PI * t) * Math.min(0.5, far * 1.2);
  const least = Math.min(Math.max(view.w, view.h / TALL), a.cam.scale, b.cam.scale);
  const scale = Math.max(least, Math.exp(Math.log(a.cam.scale) * (1 - t) + Math.log(b.cam.scale) * t - lift));
  // Move in step with the zoom, so that the way looks straight.
  const s = Math.abs(a.cam.scale - b.cam.scale) < 1 ? t : (1 / a.cam.scale - 1 / Math.exp(Math.log(a.cam.scale) * (1 - t) + Math.log(b.cam.scale) * t)) / (1 / a.cam.scale - 1 / b.cam.scale);
  const x = a.cam.x + (b.cam.x - a.cam.x) * s;
  const yy = a.cam.y + (b.cam.y - a.cam.y) * s;
  const halfW = view.w / 2 / scale;
  const halfH = view.h / 2 / scale;
  return { scale, x: clamp(x, halfW, 1 - halfW), y: clamp(yy, Math.min(halfH - SKY, a.cam.y, b.cam.y), Math.max(TALL - halfH, a.cam.y, b.cam.y)) };
}

function draw(now) {
  const { w, h, dpr } = view;
  const { scale, x, y } = camera;
  const left = w / 2 - x * scale;
  const top = h / 2 - y * scale;
  const g = back.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#c1c6bd';
  g.fillRect(0, 0, w, h);
  const bottom = top + TALL * scale;
  if (bottom < h - 1) {
    g.fillStyle = '#23281c';
    g.fillRect(0, bottom - 1, w, h - bottom + 1);
  }
  if (pictures.babel.ready) g.drawImage(pictures.babel.img, left, top - SKY * scale, scale, (TALL + SKY) * scale);
  let fading = false;
  for (const [name, [px, py, pw, ph]] of Object.entries(DETAILS)) {
    const p = pictures[name];
    const X = left + px * scale;
    const Y = top + py * TALL * scale;
    if (!p?.ready || scale < w * 1.25 || X > w || Y > h || X + pw * scale < 0 || Y + ph * TALL * scale < 0) continue;
    const alpha = Math.min(1, (now - p.since) / 300, (scale / w - 1.25) / 0.3);
    if (now - p.since < 300) fading = true;
    g.globalAlpha = alpha;
    g.drawImage(p.img, X, Y, pw * scale, ph * TALL * scale);
  }
  g.globalAlpha = 1;
  if (bottom < h - 1) {
    const fade = g.createLinearGradient(0, bottom - 70, 0, bottom);
    fade.addColorStop(0, 'rgb(35 40 28 / 0)');
    fade.addColorStop(1, 'rgb(35 40 28)');
    g.fillStyle = fade;
    g.fillRect(0, bottom - 70, w, 71);
  }
  const stand = (on, [name, mx, my, tall]) => {
    const p = pictures[name];
    if (!p?.ready) return;
    const height = tall * scale;
    const width = height * 1.2;
    on.drawImage(p.img, left + mx * scale - width * 0.458, top + my * TALL * scale - height * 0.9, width, height);
  };
  for (const monster of [...MONSTERS, ...TALKERS]) stand(g, monster);

  // The headline stands in the sky, behind the tower.
  const hero = keys[0].cam;
  const k = scale / hero.scale;
  const gone = clamp((k - 1) / 1.1, 0, 1);
  const f = front.getContext('2d');
  f.setTransform(dpr, 0, 0, dpr, 0, 0);
  f.clearRect(0, 0, w, h);
  title.style.visibility = gone >= 1 ? 'hidden' : 'visible';
  if (gone < 1) {
    const hx = w / 2 - hero.x * hero.scale;
    const hy = h / 2 - hero.y * hero.scale;
    title.style.transform = `translate(${left - hx * k}px, ${top - hy * k}px) scale(${k})`;
    document.documentElement.style.setProperty('--pitch', clamp(1 - gone * 5, 0, 1));
    title.style.setProperty('--in', `${gone * 26}vw`);
    if (pictures.tower.ready && !isNarrow()) {
      f.imageSmoothingQuality = 'high';
      f.drawImage(pictures.tower.img, left + 0.26 * scale, top + 0.05 * TALL * scale, 0.53 * scale, 0.38 * TALL * scale);
      for (const monster of TALKERS) stand(f, monster);
    }
  }
  return fading;
}

function tick(now) {
  frame = 0;
  const goal = target();
  let moving = false;
  if (!camera || calm.matches) camera = { ...goal };
  else {
    const pull = 0.16;
    for (const key of ['scale', 'x', 'y']) {
      const gap = goal[key] - camera[key];
      const small = key === 'scale' ? 0.2 : 0.00005;
      if (Math.abs(gap) < small) camera[key] = goal[key];
      else {
        camera[key] += gap * pull;
        moving = true;
      }
    }
  }
  const near = keys.findIndex((k) => scrollY < k.at + view.h);
  for (const k of keys.slice(Math.max(0, near), near + 2)) if (k.detail) load(k.detail);
  if (draw(now) || moving) wake();
}

function wake() {
  if (!frame && view.w && stage.getBoundingClientRect().bottom > 0) frame = requestAnimationFrame(tick);
}

for (const name of ['babel', 'tower', ...[...MONSTERS, ...TALKERS].map(([picture]) => picture)]) load(name);
addEventListener('scroll', wake, { passive: true });
new ResizeObserver(measure).observe(stage);
new ResizeObserver(measure).observe(document.querySelector('.steps'));
document.fonts.ready.then(measure);

/* ---- The monster on top of the finished tower ---- */
const last = document.querySelector('.finale');
const topView = last.querySelector('.view');
const topMonster = last.querySelector('.hero-monster');
function placeTopMonster() {
  const box = topView.getBoundingClientRect();
  const s = Math.max(box.width / 2816, box.height / 1170);
  const height = 190 * s;
  topMonster.style.width = `${height * 1.2}px`;
  topMonster.style.left = `${(box.width - 2816 * s) / 2 + 1452 * s - height * 1.2 * 0.458}px`;
  topMonster.style.top = `${topView.offsetTop + 306 * s - height * 0.9}px`;
}
new ResizeObserver(placeTopMonster).observe(topView);
addEventListener('resize', placeTopMonster);

/* ---- Themes ---- */
const themes = document.querySelector('.themes');
const frameEl = themes.querySelector('.window');
function preload(id) {
  let img = frameEl.querySelector(`[data-id="${id}"]`);
  if (!img) {
    img = new Image();
    img.dataset.id = id;
    img.alt = '';
    img.src = `app/theme-${id}.webp`;
    frameEl.append(img);
  }
  return img;
}
let wanted = '';
themes.querySelector('.looks').addEventListener('change', async ({ target: input }) => {
  wanted = input.value;
  const img = preload(input.value);
  await img.decode().catch(() => {});
  if (wanted !== input.value) return;
  for (const other of frameEl.children) other.classList.toggle('on', other === img);
  img.alt = `The Kumpanya window in the theme ${input.dataset.name}`;
  themes.style.setProperty('--bg', input.dataset.bg);
  themes.style.setProperty('--fg', input.dataset.fg);
});
for (const label of themes.querySelectorAll('.looks label')) {
  label.addEventListener('pointerenter', () => preload(label.querySelector('input').value));
}
