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
  peak: [0.32, 0.03, 0.4, 0.3],
  crane: [0.56, 0.54, 0.42, 0.36],
  harbour: [0.56, 0.62, 0.44, 0.38],
};
// Picture, where the monster stands (its feet) and how tall it is.
const MONSTERS = [
  ['glorp', 0.193, 0.957, 0.052],
  ['blimbo', 0.468, 0.551, 0.04],
  ['glorp', 0.531, 0.366, 0.042],
  ['mumph-left', 0.574, 0.366, 0.042],
  ['snorp', 0.575, 0.204, 0.036],
  ['kumpa', 0.848, 0.921, 0.044],
];
// Those high up on the tower are drawn once more in front of it, because the tower covers the headline.
const HIGH = MONSTERS.filter(([, , y]) => y < 0.45);

const numbers = (text) => text.split(' ').map(Number);
const stage = document.querySelector('.stage');
const [back, front] = stage.querySelectorAll('canvas');
const title = stage.querySelector('h1');
const legs = [...document.querySelectorAll('.leg')];
const scenes = [...stage.querySelectorAll('.scene')].map((el) => ({ el, words: el.querySelector('.words'), pins: [...el.querySelectorAll('.pin')].map((pin) => ({ el: pin, spot: numbers(pin.dataset.at), when: Number(pin.dataset.when) })) }));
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

/** The words stand under the painting, so the camera aims at the part above them. */
function sceneCamera({ el, words }) {
  const { w, h } = view;
  const free = h - words.offsetHeight;
  const [fx, fy, fw] = numbers(isNarrow() ? el.dataset.near : el.dataset.look);
  // In a low window the camera steps back, so that the scene still fits.
  const wanted = isNarrow() ? w / fw : Math.min(w / fw, free / (fw * 0.64 * TALL));
  const scale = Math.max(wanted, w, free / TALL);
  return {
    scale,
    x: clamp(fx, w / 2 / scale, 1 - w / 2 / scale),
    y: clamp(fy * TALL + (h - free) / 2 / scale, h / 2 / scale - SKY, TALL - (free - h / 2) / scale),
  };
}

/** Makes a bubble as wide as its longest line and keeps it inside the window. Its tail stays with the one who speaks. */
function fit({ el, spot }, cam) {
  const box = el.firstElementChild;
  if (el.classList.contains('say')) {
    box.style.width = '';
    const text = document.createRange();
    text.selectNodeContents(box);
    const now = box.getBoundingClientRect().width / box.offsetWidth;
    const style = getComputedStyle(box);
    box.style.width = `${Math.ceil(text.getBoundingClientRect().width / now + parseFloat(style.paddingLeft) * 2) + 1}px`;
  }
  el.style.setProperty('--shift', '0px');
  const x = view.w / 2 + (spot[0] - cam.x) * cam.scale + box.offsetLeft - (el.classList.contains('tag') ? box.offsetWidth / 2 : 0);
  el.style.setProperty('--shift', `${clamp(x, 12, Math.max(12, view.w - 12 - box.offsetWidth)) - x}px`);
}

function measure() {
  view = { w: stage.clientWidth, h: stage.clientHeight, dpr: Math.min(devicePixelRatio || 1, MOST_PIXELS) };
  for (const c of [back, front]) {
    c.width = Math.round(view.w * view.dpr);
    c.height = Math.round(view.h * view.dpr);
  }
  const top = (el) => el.getBoundingClientRect().top + scrollY;
  const start = top(stage.parentElement);
  keys = [{ from: start, to: start + view.h * 0.05, cam: heroCamera() }];
  // All words get the height of the longest, so that the edge of the painting stays where it is.
  stage.style.removeProperty('--strip');
  stage.style.setProperty('--strip', `${Math.max(...scenes.map(({ words }) => words.offsetHeight))}px`);
  scenes.forEach((scene, i) => {
    const from = top(legs[i]);
    const cam = sceneCamera(scene);
    keys.push({ from, to: from + legs[i].offsetHeight, cam, detail: scene.el.dataset.detail });
    for (const pin of scene.pins) {
      pin.spot = numbers((view.w <= 520 && pin.el.dataset.nearAt) || pin.el.dataset.at);
      if (pin.el.classList.contains('scroll')) drawScroll(pin.el, scene.el.querySelector('h2').textContent);
      else fit(pin, cam);
    }
  });
  camera = null;
  wake();
}

/** The camera stands still while a scene plays, then travels to the next one. */
function target() {
  const y = scrollY;
  const n = keys.findIndex((k) => y < k.to);
  if (n < 0) return keys.at(-1).cam;
  const b = keys[n];
  if (y >= b.from || n === 0) return b.cam;
  const a = keys[n - 1];
  const part = clamp((y - a.to) / (b.from - a.to), 0, 1);
  if (calm.matches) return part < 0.5 ? a.cam : b.cam;
  const t = ease(part);
  const far = Math.hypot(a.cam.x - b.cam.x, a.cam.y - b.cam.y);
  const lift = n === 1 ? 0 : Math.sin(Math.PI * t) * (far > 0.45 ? 0.95 : Math.min(0.4, far));
  const straight = Math.exp(Math.log(a.cam.scale) * (1 - t) + Math.log(b.cam.scale) * t);
  const scale = Math.max(Math.min(Math.max(view.w, view.h / TALL), a.cam.scale, b.cam.scale), straight * Math.exp(-lift));
  // Move in step with the zoom, so that the way looks straight.
  const s = Math.abs(a.cam.scale - b.cam.scale) < 1 ? t : (1 / a.cam.scale - 1 / straight) / (1 / a.cam.scale - 1 / b.cam.scale);
  const halfW = view.w / 2 / scale;
  const halfH = view.h / 2 / scale;
  return {
    scale,
    x: clamp(a.cam.x + (b.cam.x - a.cam.x) * s, halfW, 1 - halfW),
    y: clamp(a.cam.y + (b.cam.y - a.cam.y) * s, halfH - SKY, TALL - halfH + (scenes[0].words.offsetHeight * (n === 1 ? t : 1)) / scale),
  };
}

/** Shows the words and the bubbles of the scene on screen, and keeps the bubbles on their place in the painting. */
function play(left, top, scale) {
  const y = scrollY;
  const said = keys.findLastIndex((k, i) => i > 0 && y > k.from - view.h * 0.45) - 1;
  scenes.forEach(({ el, pins }, i) => {
    const k = keys[i + 1];
    el.classList.toggle('on', i === said);
    el.classList.toggle('past', i < said);
    const last = i === scenes.length - 1;
    const here = y > k.from - view.h * 0.28 && (last || y < k.to + view.h * 0.22);
    const close = y > k.from - view.h * 1.5 && y < k.to + view.h * 1.5;
    for (const pin of pins) {
      pin.el.classList.toggle('on', here && (y - k.from) / (k.to - k.from) >= pin.when - 0.12);
      if (close) pin.el.style.transform = `translate(${left + pin.spot[0] * scale}px, ${top + pin.spot[1] * TALL * scale}px)`;
    }
  });
}

/* A speech scroll, as people in old paintings hold when they say something. */
function drawScroll(el, full) {
  const text = isNarrow() ? el.dataset.short : full;
  const size = clamp(view.w / 1480, 0.66, 1.35);
  el.style.setProperty('--size', size);
  if (el.dataset.text === text) return;
  el.dataset.text = text;
  const way = Number(el.dataset.way);
  const [dx, dy] = numbers(el.dataset.by);
  const wide = text.length * 25 + 90;
  const H = 82;
  const wave = (t) => Math.sin(t * Math.PI * 2 - 0.5) * 17 - t * 26 * way;
  const edge = (from, to, shift) => Array.from({ length: 41 }, (_, n) => {
    const t = from + ((to - from) * n) / 40;
    return `${(t * wide).toFixed(1)},${(wave(t) + shift).toFixed(1)}`;
  });
  const near = way > 0 ? 0 : 1;
  const far = 1 - near;
  // The far end folds back and flies out behind. The near end runs thin towards the speaker.
  const f0 = way > 0 ? 0.93 : -0.12;
  const f1 = way > 0 ? 1.12 : 0.07;
  const out = way > 0 ? f1 : f0;
  const notch = `${((out - 0.045 * way) * wide).toFixed(1)},${(wave(out) + 30 + H / 2).toFixed(1)}`;
  const upper = edge(f0, f1, 30);
  const lower = edge(f0, f1, 30 + H).reverse();
  const tail = way > 0 ? [...upper, notch, ...lower] : [notch, ...upper, ...lower];
  const t = way > 0 ? 0.93 : 0.07;
  const fold = `M${t * wide},${wave(t) + H}L${far * wide},${wave(far) + H}L${t * wide},${wave(t) + H + 30}Z`;
  const sx = near * wide;
  const sy = wave(near) + H;
  const mx = way > 0 ? -dx : wide - dx;
  const my = -dy + H / 2;
  const string = `M${sx + 46 * way},${sy - 2}C${sx + 20 * way},${sy + 34} ${mx + 34 * way},${my - 34} ${mx},${my}C${mx + 10 * way},${my - 40} ${sx - 14 * way},${sy + 20} ${sx},${sy - 2}Z`;
  const x = wide * 0.15;
  el.classList.toggle('to-right', way > 0);
  el.innerHTML = `<div><svg width="${wide * 1.3}" height="330" viewBox="${-x} -70 ${wide * 1.3} 330" style="left:${(way > 0 ? dx : dx - wide) - x}px;top:${dy - H / 2 - 70}px">
    <defs><linearGradient id="paper"><stop offset="0" stop-color="#e2d3a6"/><stop offset=".16" stop-color="#f7efd6"/><stop offset=".42" stop-color="#e9dcb6"/><stop offset=".66" stop-color="#fbf5e1"/><stop offset=".9" stop-color="#eadfba"/><stop offset="1" stop-color="#d3c292"/></linearGradient><path id="line" d="M${edge(0, 1, 56).join('L')}"/></defs>
    <path class="behind" d="M${tail.join('L')}Z"/><path class="fold" d="${fold}"/><path class="behind" d="${string}"/>
    <path fill="url(#paper)" d="M${[...edge(0, 1, 0), ...edge(0, 1, H).reverse()].join('L')}Z"/>
    <path class="rule" d="M${edge(0.006, 0.994, 7).join('L')}M${edge(0.006, 0.994, H - 7).join('L')}"/>
    <text text-anchor="middle"><textPath href="#line" startOffset="50%">${text}</textPath></text></svg></div>`;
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
    g.fillStyle = '#f5f5ee'; // the colour of the words, which come up here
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
  const stand = (on, [name, mx, my, tall]) => {
    const p = pictures[name];
    if (!p?.ready) return;
    const height = tall * scale;
    const width = height * 1.2;
    on.drawImage(p.img, left + mx * scale - width * 0.458, top + my * TALL * scale - height * 0.9, width, height);
  };
  for (const monster of MONSTERS) stand(g, monster);

  play(left, top, scale);

  // The headline stands in the sky, behind the tower.
  const hero = keys[0].cam;
  const k = scale / hero.scale;
  const gone = scrollY > keys[1].from ? 1 : clamp((k - 1) / 1.1, 0, 1);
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
      for (const monster of HIGH) stand(f, monster);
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
  const near = keys.findIndex((k) => scrollY < k.to + view.h);
  for (const k of keys.slice(Math.max(0, near), near + 2)) if (k.detail) load(k.detail);
  if (draw(now) || moving) wake();
}

function wake() {
  if (!frame && view.w && stage.getBoundingClientRect().bottom > 0) frame = requestAnimationFrame(tick);
}

for (const name of ['babel', 'tower', ...MONSTERS.map(([picture]) => picture)]) load(name);
addEventListener('scroll', wake, { passive: true });
new ResizeObserver(measure).observe(stage);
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
