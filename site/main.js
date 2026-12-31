// Fill these in at the release. Until then the download buttons do nothing.
const DOWNLOAD_URL = '';
const SOURCE_URL = '';

for (const el of document.querySelectorAll('[data-download]')) {
  if (DOWNLOAD_URL) el.href = DOWNLOAD_URL;
  else el.addEventListener('click', (event) => event.preventDefault());
}
for (const el of document.querySelectorAll('[data-source]')) {
  if (SOURCE_URL) el.href = SOURCE_URL;
  else el.remove();
}

/* ---- The camera over the painting ----
   Everything is measured in widths of the painting. The picture file has some extra sky above it. */
const TALL = 2342 / 3200;
const SKY = 234 / 3200;
const TORN = 24; // the painting goes on this far behind the torn edge of the page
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

const BAR = 56; // the bar at the top covers this much of the painting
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

/* ---- The page under the painting ----
   Each headline starts with a painted capital, as in an early printed book. */
const curl = (cx, cy, r, turn, dir) => {
  let d = '';
  for (let i = 0; i <= 46; i++) { const a = turn + dir * (i / 46) * Math.PI * 3.1; const q = r * (1 - (i / 46) * 0.86); d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * q).toFixed(1)},${(cy + Math.sin(a) * q).toFixed(1)}`; }
  return d;
};
const leaf = (x, y, a, s = 1) => `<path d="M0,0C5,-7 13,-7 18,0C13,4 5,4 0,0Z" transform="translate(${x},${y}) rotate(${a}) scale(${s})"/>`;
const tile = (letter, color, face) => `<svg class="initial" viewBox="0 0 150 150" aria-hidden="true">
  <rect width="150" height="150" fill="${color}"/><rect x="5" y="5" width="140" height="140" fill="none" stroke="#d9b056" stroke-width="2.2"/><rect x="9.5" y="9.5" width="131" height="131" fill="none" stroke="#d9b056" stroke-width=".8"/>
  <g fill="none" stroke="#e9d9a8" stroke-width="2.3" stroke-linecap="round" opacity=".62">
    <path d="${curl(40, 40, 25, 0.6, -1)}"/><path d="${curl(110, 40, 25, 2.5, 1)}"/><path d="${curl(40, 110, 25, -0.6, 1)}"/><path d="${curl(110, 110, 25, -2.5, -1)}"/>
    <path d="M61,54C70,62 70,88 61,96M89,54C80,62 80,88 89,96M54,24C66,14 84,14 96,24M54,126C66,136 84,136 96,126"/></g>
  <g fill="#e9d9a8" opacity=".62">${leaf(75, 18, -90, .7)}${leaf(18, 75, 180, .45)}${leaf(132, 75, 0, .45)}${leaf(17, 17, 45, .6)}${leaf(133, 17, 135, .6)}${leaf(17, 133, -45, .6)}${leaf(133, 133, -135, .6)}</g>
  <text x="75" y="105" text-anchor="middle" stroke="${color}" stroke-width="7" paint-order="stroke">${letter}</text>
  <image href="art/${face}.webp" x="-20" y="91" width="78" height="65"/></svg>`;
const CAPITALS = [['#7d1f2b', 'glorp'], ['#27476b', 'blimbo'], ['#1f4a43', 'mumph'], ['#27476b', 'snorp']];
CAPITALS.forEach(([color, face], i) => {
  const headline = scenes[i].el.querySelector('h2');
  const text = headline.textContent;
  headline.setAttribute('aria-label', text);
  headline.textContent = text.slice(1);
  scenes[i].words.insertAdjacentHTML('afterbegin', tile(text[0], color, face));
});

// Bubbles and labels are drawn with a pen, with the hatched shadow of an engraving.
function pen(p) {
  const pin = p.parentElement;
  p.querySelector('.ink')?.remove();
  const w = p.offsetWidth, h = p.offsetHeight, tag = pin.classList.contains('tag');
  let seed = w * 7 + h;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const r = tag ? 4 : Math.min(24, h / 2);
  const pts = [];
  const arc = (cx, cy, a) => { for (let i = 0; i <= 5; i++) { const t = a + (i / 5) * Math.PI / 2; pts.push([cx + Math.cos(t) * r, cy + Math.sin(t) * r]); } };
  const line = (x0, y0, x1, y1) => { const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 26)); for (let i = 1; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n + rnd() * 0.9, y0 + ((y1 - y0) * i) / n + rnd() * 0.9]); };
  const shift = parseFloat(pin.style.getPropertyValue('--shift')) || 0;
  const drop = pin.classList.contains('high') && isNarrow() ? 112 : 24;
  line(r, 0, w - r, 0); arc(w - r, r, -Math.PI / 2); line(w, r, w, h - r); arc(w - r, h - r, 0);
  if (pin.classList.contains('up')) { const x = 42 - shift; line(w - r, h, x + 24, h); pts.push([x + 24, h], [x + 9, h + drop * 0.55], [x - 3, h + drop], [x + 1, h + drop * 0.5], [x + 3, h]); line(x + 3, h, r, h); }
  else if (pin.classList.contains('left')) { const x = w - 42 - shift; line(w - r, h, x - 2, h); pts.push([x - 2, h], [x - 1, h + drop * 0.5], [x + 3, h + drop], [x - 10, h + drop * 0.55], [x - 24, h]); line(x - 24, h, r, h); }
  else line(w - r, h, r, h);
  arc(r, h - r, Math.PI / 2);
  if (pin.classList.contains('right')) { line(0, h - r, 0, h / 2 + 12); pts.push([0, h / 2 + 11], [-12, h / 2 + 12], [-24, h / 2 + 17], [-10, h / 2 + 2], [0, h / 2 - 7]); }
  arc(r, r, Math.PI);
  // round off through the midpoints
  const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${m(pts.at(-1), pts[0])}`;
  pts.forEach((q, i) => { d += `Q${q.map((v) => v.toFixed(1))} ${m(q, pts[(i + 1) % pts.length]).map((v) => v.toFixed(1))}`; });
  d += 'Z';
  const id = `h${Math.round(Math.abs(rnd()) * 1e9)}`;
  const o = tag ? 4 : 7;
  p.insertAdjacentHTML('afterbegin', `<svg class="ink" width="${w}" height="${h}" aria-hidden="true"><defs><pattern id="${id}" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(-38)"><path d="M0,1H4" stroke="#24170c" stroke-width="1.7"/></pattern></defs>
    <path d="${d}" fill="#24170c" opacity=".35" transform="translate(${o},${o})"/><path d="${d}" fill="url(#${id})" transform="translate(${o},${o})"/><path d="${d}" fill="#f6eed8" stroke="#24170c" stroke-width="${tag ? 1.7 : 2.4}" stroke-linejoin="round"/></svg>`);
}
/** The words stand under the painting, so the camera aims at the part above them. */
function sceneCamera({ el, words }) {
  const { w, h } = view;
  const free = h - words.offsetHeight;
  const { near, tablet, look } = el.dataset;
  const [fx, fy, fw] = numbers(!isNarrow() ? look : w > 520 && tablet ? tablet : near);
  // In a low window the camera steps back, so that the scene still fits.
  const wanted = isNarrow() ? w / fw : Math.min(w / fw, (free - BAR) / (fw * 0.64 * TALL));
  const scale = Math.max(wanted, w, free / TALL);
  return {
    scale,
    x: clamp(fx, w / 2 / scale, 1 - w / 2 / scale),
    y: clamp(fy * TALL + (h - free - BAR) / 2 / scale, h / 2 / scale - SKY, TALL - (free + TORN - h / 2) / scale),
  };
}

/** Makes a bubble as wide as its longest line and keeps it inside the window. Its tail stays with the one who speaks. */
function fit({ el, spot }, cam) {
  const box = el.firstElementChild;
  if (el.classList.contains('say')) {
    box.querySelector('.ink')?.remove();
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
  pen(box);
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
    y: clamp(a.cam.y + (b.cam.y - a.cam.y) * s, halfH - SKY, TALL - halfH + ((scenes[0].words.offsetHeight - TORN) * (n === 1 ? t : 1)) / scale),
  };
}

/** Shows the words and the bubbles of the scene on screen, and keeps the bubbles on their place in the painting. */
function play(left, top, scale) {
  const y = scrollY;
  const said = keys.findLastIndex((k, i) => i > 0 && y > k.from - view.h * 0.45) - 1;
  showWalk(said);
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

/* ---- Buttons that walk from scene to scene ---- */
const dock = document.querySelector('.dock');
const walk = stage.querySelector('.walk');
const [prev, next] = walk.querySelectorAll('button');
let shown = -1;
let walking = null; // the scene the page is on its way to
function showWalk(said) {
  if (said === shown) return;
  shown = said;
  walk.inert = said < 0;
  if (said < 0) return;
  next.setAttribute('aria-label', said === scenes.length - 1 ? 'On to the app' : 'Next scene');
}
function walkTo(n) {
  const y = n < 0 ? 0 : n >= scenes.length ? document.querySelector('.themes').offsetTop : keys[n + 1].from + (n === scenes.length - 1 ? 0.2 : 0.75) * view.h * 0.8;
  if (calm.matches) return scrollTo(0, y);
  const from = scrollY;
  const began = performance.now();
  const trip = { to: n };
  walking = trip;
  const step = (now) => {
    if (walking !== trip) return;
    const t = clamp((now - began) / 1500, 0, 1);
    scrollTo(0, from + (y - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(step);
    else walking = null;
  };
  requestAnimationFrame(step);
}
const here = () => walking?.to ?? shown;
prev.addEventListener('click', () => walkTo(Math.max(-1, here() - 1)));
next.addEventListener('click', () => walkTo(Math.min(scenes.length, here() + 1)));
document.querySelector('.down').addEventListener('click', (event) => { event.preventDefault(); walkTo(0); });
// The reader's own scrolling always wins.
for (const kind of ['wheel', 'touchmove', 'keydown']) addEventListener(kind, () => { walking = null; }, { passive: true });
const showDock = () => { dock.inert = scrollY < innerHeight * 0.45; };
addEventListener('scroll', showDock, { passive: true });
showDock();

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
    g.fillStyle = '#f3ead3'; // the colour of the page, which come up here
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

/* ---- The end: the last picture leaves room for the footer ---- */
const footer = document.querySelector('footer');
new ResizeObserver(() => document.documentElement.style.setProperty('--footer', `${footer.offsetHeight}px`)).observe(footer);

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

/* ---- Crew ---- */
document.querySelector('.picks').addEventListener('change', ({ target: input }) => {
  for (const bot of document.querySelectorAll('[data-bot]')) bot.hidden = bot.dataset.bot !== input.value;
});

/* ---- Workshop ---- */
const topics = [...document.querySelectorAll('.topics button')];
for (const topic of topics) {
  topic.addEventListener('click', () => {
    for (const other of topics) {
      other.setAttribute('aria-pressed', other === topic);
      document.getElementById(other.getAttribute('aria-controls')).classList.toggle('on', other === topic);
    }
  });
}
