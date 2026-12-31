/** Where a theme picture lies in the window, and what moves in it. */

import type { Middle } from './middle';

export interface SceneInfo {
  picture: string;
  /** Drawn with hard pixels. The number is the size of one of them in the picture. */
  pixel?: number;
  /** Where the middle of the subject is, as a share of the picture's height. */
  subjectMiddle: number;
  /** The point the user chose, in percent. It replaces the line above. */
  focus?: { x: number; y: number };
  /** Percent. Left out, the picture just fills the window. */
  zoom?: number;
  /** Left out for a picture that stands still. */
  motion?: SceneMotion;
}

export type SceneMotion = 'drops' | 'stars' | 'disk' | 'canal' | 'strait' | 'clouds' | 'snow' | 'shadowPlay' | 'desertNight' | 'sand' | 'aurora' | 'embers' | 'dust' | 'petals' | 'cloudShadows' | 'lantern' | 'mist' | 'canalDay' | 'straitDay' | 'nightHills' | 'nightVillage';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the middle of the subject lies, as a share of the height: above the start form. */
const SUBJECT_LINE = 0.34;
const CENTER = { x: 50, y: 50 };

/**
 * Lays a picture into the free area between the panels. Its size comes from the whole window, so a
 * panel that opens moves the picture to the new middle but never zooms it. A picture without a
 * scene, the user's own, is just centred.
 */
export function placeScene(
  view: { width: number; height: number },
  { left, right }: Middle,
  picture: { width: number; height: number },
  { subjectMiddle, focus = subjectMiddle === undefined ? CENTER : undefined, zoom = 100 }: Partial<SceneInfo>,
): Box {
  const free = right - left;
  const scale = Math.max(view.width / picture.width, view.height / picture.height) * (zoom / 100);
  const width = picture.width * scale;
  const height = picture.height * scale;
  if (focus) {
    return { x: left + ((free - width) * focus.x) / 100, y: ((view.height - height) * focus.y) / 100, width, height };
  }
  const y = SUBJECT_LINE * view.height - (subjectMiddle ?? 0.5) * height;
  return {
    x: left + (free - width) / 2,
    y: Math.min(0, Math.max(view.height - height, y)),
    width,
    height,
  };
}

/** The same numbers on every start, so that a scene always looks the same. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export interface MotionLayer {
  /** Size of the layer. It is stretched over the picture. */
  width: number;
  height: number;
  /** Pictures per second. */
  rate: number;
  draw: (context: CanvasRenderingContext2D, seconds: number) => void;
}

type Draw = MotionLayer['draw'];

/** Drops that run down the window pane. Each one shows the scene upside down, as real ones do. */
function drops(width: number, height: number, image: HTMLImageElement): Draw {
  const random = randomFrom(7);
  const all = Array.from({ length: 20 }, () => ({
    x: random() * width,
    size: 2 + random() * 2.4,
    time: 9 + random() * 16,
    start: random(),
    sway: random() * 6,
  }));
  const zoom = image.naturalWidth / width;
  return (context, seconds) => {
    for (const drop of all) {
      const run = (seconds / drop.time + drop.start) % 1;
      // A drop waits, slips, and waits again.
      const steps = run * 5;
      const slip = Math.min(1, (steps % 1) * 1.8);
      const y = ((Math.floor(steps) + slip * slip * (3 - 2 * slip)) / 5) * (height + 40) - 20;
      const at = (h: number) => drop.x + Math.sin(h / 23 + drop.sway) * 1.6;
      const x = at(y);
      const tail = context.createLinearGradient(0, y - 60, 0, y);
      tail.addColorStop(0, 'rgba(190, 215, 225, 0)');
      tail.addColorStop(1, 'rgba(190, 215, 225, 0.08)');
      context.strokeStyle = tail;
      context.lineWidth = drop.size * 0.7;
      context.beginPath();
      for (let h = y - 60; h <= y; h += 6) context.lineTo(at(h), h);
      context.stroke();

      context.save();
      context.beginPath();
      context.ellipse(x, y, drop.size, drop.size * 1.3, 0, 0, Math.PI * 2);
      context.clip();
      context.translate(x, y);
      context.scale(1, -1);
      const wide = drop.size * 14;
      context.drawImage(
        image,
        (x - wide) * zoom,
        (y - wide) * zoom,
        2 * wide * zoom,
        2 * wide * zoom,
        -drop.size,
        -drop.size * 1.3,
        2 * drop.size,
        2.6 * drop.size,
      );
      context.restore();
      context.fillStyle = 'rgba(235, 245, 250, 0.5)';
      context.fillRect(x - drop.size * 0.4, y - drop.size * 0.7, 1, 1);
    }
  };
}

/** Stars that breathe, and a shooting star twice a minute. */
function stars(width: number, height: number, clear = { x: 0.5, y: 0.5, wide: 0.3, high: 0.26 }): Draw {
  const random = randomFrom(21);
  const all: { x: number; y: number; time: number; start: number; size: number }[] = [];
  while (all.length < 46) {
    const x = random();
    const y = random();
    // Not in front of the planet and its rings.
    if (((x - clear.x) / clear.wide) ** 2 + ((y - clear.y) / clear.high) ** 2 < 1) continue;
    all.push({ x: x * width, y: y * height, time: 3 + random() * 6, start: random() * 9, size: 0.6 + random() * 0.6 });
  }
  return (context, seconds) => {
    for (const star of all) {
      const light = 0.5 + 0.5 * Math.sin((seconds / star.time + star.start) * Math.PI * 2);
      context.fillStyle = `rgba(200, 232, 242, ${(light * light * 0.8).toFixed(3)})`;
      context.beginPath();
      context.arc(star.x, star.y, star.size, 0, Math.PI * 2);
      context.fill();
    }
    const turn = Math.floor(seconds / 30);
    const age = (seconds % 30) - 14;
    if (age < 0 || age > 1.1) return;
    const pick = randomFrom(turn + 1);
    const x = (0.1 + pick() * 0.6) * width + age * 170;
    const y = (0.05 + pick() * 0.12) * height + age * 55;
    const trail = context.createLinearGradient(x - 62, y - 20, x, y);
    trail.addColorStop(0, 'rgba(200, 235, 245, 0)');
    trail.addColorStop(1, `rgba(220, 242, 248, ${(0.8 * Math.sin((age / 1.1) * Math.PI)).toFixed(3)})`);
    context.strokeStyle = trail;
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(x - 62, y - 20);
    context.lineTo(x, y);
    context.stroke();
  };
}

/** Gas that circles the black hole: in front of it along the disk, behind it over the bent arch. */
function disk(width: number, height: number): Draw {
  const drawStars = stars(width, height, { x: 0.5, y: 0.34, wide: 0.42, high: 0.2 });
  const random = randomFrom(17);
  const [centerX, shadowY, diskY] = [479, 215, 231];
  const front = Array.from({ length: 90 }, () => {
    const radius = 90 + random() ** 1.5 * 200;
    return { radius, start: random(), lift: (random() - 0.5) * 2, speed: 8 / radius };
  });
  const arch = Array.from({ length: 46 }, () => ({ radius: 90 + random() * 26, start: random(), speed: 0.05 + random() * 0.03 }));
  const colorAt = (radius: number) => (radius < 130 ? '255, 236, 196' : radius < 200 ? '255, 190, 112' : radius < 250 ? '255, 142, 78' : '222, 98, 72');
  return (context, seconds) => {
    drawStars(context, seconds);
    context.lineCap = 'round';
    for (const { radius, start, lift, speed } of front) {
      const share = (start + seconds * speed) % 1;
      const angle = Math.PI * (1 - share);
      const reach = (r: number) => centerX + Math.cos(r) * radius;
      // The disk is thickest near the hole and ends in a point.
      const y = diskY + Math.sin(angle) * 4 + lift * 12 * (1 - radius / 340);
      context.strokeStyle = `rgba(${colorAt(Math.abs(reach(angle) - centerX))}, ${(0.5 * Math.sin(angle)).toFixed(3)})`;
      context.lineWidth = 0.9;
      context.beginPath();
      context.moveTo(reach(angle + 0.07), y);
      context.lineTo(reach(angle), y);
      context.stroke();
    }
    for (const { radius, start, speed } of arch) {
      const share = (start + seconds * speed) % 1;
      const angle = -Math.PI * share;
      context.strokeStyle = `rgba(255, 204, 150, ${(0.42 * Math.sin(Math.PI * share)).toFixed(3)})`;
      context.lineWidth = 0.8;
      context.beginPath();
      context.arc(centerX, shadowY, radius, angle, angle + 0.09);
      context.stroke();
    }
  };
}

/** Rows of text as pixels: each letter is a color of the table. */
function sprite(context: CanvasRenderingContext2D, rows: readonly string[], colors: Record<string, string>, x: number, y: number) {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx += 1) {
      const color = colors[row[dx]!];
      if (!color) continue;
      context.fillStyle = color;
      context.fillRect(Math.round(x) + dx, Math.round(y) + dy, 1, 1);
    }
  });
}

const GONDOLA = [
  '.............p........',
  '.............p........',
  'k...........hh........',
  'k...........hh........',
  'kk..l......bbbb.......',
  '.kk.l.......bb......kk',
  '..kkkkkkkkkkkkkkkkkkk.',
  '...rrrrrrrrrrrrrrrrr..',
  '....kkkkkkkkkkkkkkk...',
];

/** Water below the shore line: its rows shift, and some places glint. */
function water(
  width: number,
  height: number,
  image: HTMLImageElement,
  shore: number,
  [bright, dim]: readonly [string, string],
): Draw {
  const zoom = image.naturalWidth / width;
  const random = randomFrom(5);
  const glints = Array.from({ length: 60 }, () => ({
    x: random() * width,
    y: shore + 5 + random() * (height - shore - 8),
    size: 3 + random() * 8,
    start: random() * 7,
  }));
  return (context, seconds) => {
    for (let y = shore + 1; y < height; y += 1) {
      const depth = (y - shore) / (height - shore);
      const shift = Math.round(Math.sin(y * 0.9 + seconds * 1.3) * (0.7 + depth * 1.8));
      context.drawImage(image, 0, (y + 0.25) * zoom, width * zoom, zoom * 0.5, shift, y, width, 1);
    }
    // The shifted rows leave a gap at the edges.
    context.clearRect(0, shore, 3, height);
    context.clearRect(width - 3, shore, 3, height);
    for (const glint of glints) {
      const light = Math.sin(seconds * 0.7 + glint.start);
      if (light < 0.35) continue;
      context.fillStyle = light > 0.8 ? bright : dim;
      context.fillRect(Math.round(glint.x), Math.round(glint.y), Math.round(glint.size * light), 1);
    }
  };
}

/** A gondola crosses the canal. */
function canal(width: number, height: number, image: HTMLImageElement, day = false): Draw {
  const shore = 115;
  const drawWater = water(width, height, image, shore, day ? ['#c4ecf2', '#58aecb'] : ['#1c5f7a', '#0f4a64']);
  return (context, seconds) => {
    drawWater(context, seconds);
    const x = ((seconds * 2.2 + 210) % (width + 60)) - 40;
    const y = shore + 11 + Math.round(Math.sin(seconds * 0.9) * 0.6);
    const lamp = Math.sin(seconds * 5) > -0.6 ? '#ffd27a' : '#f0a94e';
    sprite(context, GONDOLA, { k: '#0a0818', r: '#7a2438', p: '#c9a27a', h: '#2a2348', b: '#e8e0d0', l: lamp }, x, y);
    context.fillStyle = day ? '#0a5878' : '#05202f';
    context.fillRect(Math.round(x) + 3, y + 9, 17, 1);
    context.fillStyle = day ? '#a8dde8' : '#b87a3c';
    for (const [dy, w] of [[11, 3], [13, 2], [16, 2]] as const) {
      context.fillRect(Math.round(x + 3 + Math.sin(seconds * 2 + dy)), y + dy, w, 1);
    }
  };
}

const FERRY = [
  '................kk...................',
  '................yy...................',
  '................yy.........w.........',
  '................yy........www........',
  '..........wwwwwwwwwwwwwwwwwwww.......',
  '.........wlwlwlwlwlwlwlwlwlwlww......',
  '......wwwwwwwwwwwwwwwwwwwwwwwwwwww...',
  '.....wlwlwlwlwlwlwlwlwlwlwlwlwlwlw...',
  'wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww',
  '.kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk.',
  '..rrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrrr..',
];

/** A city ferry passes the tower, and a few gulls circle around it. */
function strait(width: number, height: number, image: HTMLImageElement, day = false): Draw {
  const shore = 124;
  const drawWater = water(width, height, image, shore, day ? ['#d2ecff', '#4a9cec'] : ['#a8407a', '#5c3478']);
  const gulls = [
    { x: 150, y: 62, wide: 34, high: 9, speed: 0.32, start: 0 },
    { x: 222, y: 50, wide: 40, high: 12, speed: -0.26, start: 2 },
    { x: 205, y: 78, wide: 26, high: 7, speed: 0.4, start: 4 },
  ];
  return (context, seconds) => {
    drawWater(context, seconds);
    const x = ((seconds * 3.4 + 290) % (width + 90)) - 50;
    const y = shore + 1 + Math.round(Math.sin(seconds * 0.8) * 0.6);
    for (let i = 0; i < 6; i += 1) {
      const age = (seconds / 5 + i / 6) % 1;
      const size = 1 + Math.floor(age * 3);
      context.fillStyle = `rgba(${day ? '240, 246, 252' : '214, 170, 196'}, ${(0.4 * (1 - age)).toFixed(3)})`;
      context.fillRect(Math.round(x + 16 - age * 15), Math.round(y - 2 - age * 9), size, size);
    }
    const colors = day ? { w: '#ffffff', l: '#3a5f8c' } : { w: '#f3dccf', l: '#ffb84a' };
    sprite(context, FERRY, { k: '#1c1030', y: '#f0b43c', r: '#8c2438', ...colors }, x, y);
    context.fillStyle = day ? '#e4f3ff' : '#c9789a';
    context.fillRect(Math.round(x) - 7, y + 10, 8, 1);
    context.fillStyle = day ? '#a9d4fa' : '#d98a5c';
    for (const [dy, w] of [[13, 16], [15, 10], [18, 6]] as const) {
      context.fillRect(Math.round(x + 10 + Math.sin(seconds * 2 + dy) * 1.5), y + dy, w, 1);
    }
    context.fillStyle = day ? '#ffffff' : '#f6d8dc';
    for (const gull of gulls) {
      const turn = seconds * gull.speed + gull.start;
      const gx = Math.round(gull.x + Math.cos(turn) * gull.wide);
      const gy = Math.round(gull.y + Math.sin(turn) * gull.high);
      const wing = Math.sin(seconds * 6 + gull.start) > 0 ? -1 : 1;
      context.fillRect(gx - 1, gy, 3, 1);
      context.fillRect(gx - 3, gy + wing, 2, 1);
      context.fillRect(gx + 2, gy + wing, 2, 1);
    }
  };
}

/** Where the puppets are in the picture of 1536 by 1024. Their feet stay on the ground. */
const PUPPETS = [
  { x: 758, y: 180, width: 220, height: 336, start: 0 },
  { x: 538, y: 180, width: 140, height: 336, start: 5 },
] as const;

/** The two talk in turns, each one nods while it speaks, and the oil lamp flickers. */
function shadowPlay(width: number, height: number, image: HTMLImageElement): Draw {
  return (context, seconds) => {
    for (const puppet of PUPPETS) {
      const time = (seconds + puppet.start) % 10;
      if (time > 4) continue;
      const lean = Math.sin(time * 5.5) * Math.sin((time / 4) * Math.PI) * 7;
      for (let row = 0; row < puppet.height; row += 2) {
        // Still at the feet and at the upper edge, so that the cloth has no seam.
        const share = Math.min(row / 14, 1 - row / puppet.height);
        const y = puppet.y + row;
        context.drawImage(image, puppet.x, y, puppet.width, 2, puppet.x + lean * share, y, puppet.width, 2);
      }
    }
    const flicker = 0.5 + 0.25 * Math.sin(seconds * 2.3) + 0.15 * Math.sin(seconds * 7.1) + 0.1 * Math.sin(seconds * 12.7);
    context.fillStyle = `rgba(8, 3, 0, ${(0.2 * flicker).toFixed(3)})`;
    context.fillRect(0, 0, width, height);
  };
}

/** Pixel clouds over the village, and now and then a few birds. */
function clouds(width: number): Draw {
  const random = randomFrom(12);
  const makeCloud = (size: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = Math.round(size * 0.4);
    const context = canvas.getContext('2d')!;
    const puffs = Array.from({ length: 9 }, (_, i) => {
      const across = (i + 0.5) / 9;
      return { x: across * size, r: size * (0.06 + 0.13 * Math.sin(across * Math.PI) * (0.6 + random() * 0.5)) };
    });
    const base = canvas.height - 2;
    for (const [color, lift, shrink] of [['#d3e9fb', 0, 0], ['#f3faff', 2, 1.5], ['#ffffff', 4, 3]] as const) {
      context.fillStyle = color;
      for (const { x, r } of puffs) {
        // Whole rows instead of circles, so the edge stays hard.
        for (let dy = -Math.floor(r); dy <= 0; dy += 1) {
          const half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) - shrink);
          if (half > 0) context.fillRect(Math.round(x) - half, Math.round(base + dy - lift), half * 2, 1);
        }
      }
    }
    return canvas;
  };
  const all = [
    { image: makeCloud(74), y: 12, speed: 1.5, start: 30 },
    { image: makeCloud(50), y: 40, speed: 1, start: 250 },
    { image: makeCloud(96), y: 4, speed: 1.9, start: 200 },
    { image: makeCloud(38), y: 48, speed: 0.8, start: 110 },
  ];
  return (context, seconds) => {
    for (const cloud of all) {
      const x = ((cloud.start + seconds * cloud.speed) % (width + 120)) - 110;
      context.drawImage(cloud.image, Math.round(x), cloud.y);
    }
    const flight = (seconds % 48) * 9 - 20;
    if (flight > width + 30) return;
    context.fillStyle = '#4a6a8c';
    for (const [dx, dy] of [[0, 0], [-9, 4], [-16, -2]] as const) {
      const x = Math.round(flight + dx);
      const y = Math.round(34 + dy + Math.sin(seconds * 0.8 + dx) * 2);
      const up = Math.sin(seconds * 9 + dx) > 0 ? -1 : 1;
      context.fillRect(x, y, 1, 1);
      context.fillRect(x - 1, y + up, 1, 1);
      context.fillRect(x + 1, y + up, 1, 1);
    }
  };
}

/** Falling snow and smoke from the chimney. */
function snow(width: number, height: number): Draw {
  const random = randomFrom(3);
  const flakes = Array.from({ length: 95 }, (_, i) => ({
    x: random() * width,
    y: random() * height,
    speed: i % 3 === 0 ? 9 + random() * 4 : 4 + random() * 3,
    sway: random() * 6,
    color: i % 3 === 0 ? '#ffffff' : '#9fb2e2',
  }));
  return (context, seconds) => {
    for (let i = 0; i < 9; i += 1) {
      const age = (seconds / 9 + i / 9) % 1;
      const size = 1 + Math.floor(age * 4);
      context.fillStyle = `rgba(150, 165, 205, ${(0.5 * (1 - age)).toFixed(3)})`;
      const x = 136 + age * 9 + Math.sin(age * 9 + i) * 1.5;
      context.fillRect(Math.round(x), Math.round(72 - age * 30), size, size);
    }
    for (const flake of flakes) {
      const y = (flake.y + seconds * flake.speed) % height;
      const x = (flake.x + Math.sin(seconds * 0.6 + flake.sway) * 3 + seconds * 1.2) % width;
      context.fillStyle = flake.color;
      context.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  };
}

/** Veils of sand that the wind carries over the slopes. */
function sand(width: number, height: number): Draw {
  const random = randomFrom(5);
  const veils = Array.from({ length: 70 }, () => ({
    x: random(),
    y: 0.45 + random() ** 1.6 * 0.5,
    length: 30 + random() * 90,
    speed: 0.02 + random() * 0.035,
    sway: random() * 6,
  }));
  return (context, seconds) => {
    context.lineCap = 'round';
    context.lineWidth = 1.2;
    for (const { x, y, length, speed, sway } of veils) {
      const share = (x + seconds * speed) % 1;
      const left = share * (width + length) - length;
      const top = y * height + Math.sin(seconds * 0.5 + sway) * 4;
      const light = Math.sin(share * Math.PI) * (0.6 + 0.4 * Math.sin(seconds * 0.8 + sway));
      const veil = context.createLinearGradient(left, 0, left + length, 0);
      veil.addColorStop(0, 'rgba(255, 244, 222, 0)');
      veil.addColorStop(0.6, `rgba(255, 244, 222, ${(0.5 * light).toFixed(3)})`);
      veil.addColorStop(1, 'rgba(255, 244, 222, 0)');
      context.strokeStyle = veil;
      context.beginPath();
      context.moveTo(left, top);
      context.quadraticCurveTo(left + length / 2, top - 5, left + length, top + 2);
      context.stroke();
    }
  };
}

/**
 * The picture itself, only brighter. Drawn faintly over it, a place in the picture lights up. Only
 * where `where` is solid, so the rest of the scene stands still.
 */
function brighten(
  image: HTMLImageElement,
  width: number,
  height: number,
  by: number,
  where: (context: CanvasRenderingContext2D) => CanvasGradient,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context) {
    context.filter = `brightness(${by})`;
    context.drawImage(image, 0, 0, width, height);
    context.filter = 'none';
    context.globalCompositeOperation = 'destination-in';
    context.fillStyle = where(context);
    context.fillRect(0, 0, width, height);
  }
  return canvas;
}

/** Slow waves of light that run through the aurora and its reflection. */
function aurora(width: number, height: number, image: HTMLImageElement): Draw {
  // The sky and its reflection, not the snow between them.
  const bright = brighten(image, width, height, 1.5, (context) => {
    const area = context.createLinearGradient(0, 0, 0, height);
    for (const [at, solid] of [[0, 0.3], [0.2, 1], [0.38, 1], [0.48, 0], [0.62, 0], [0.76, 0.5], [1, 0]] as const) {
      area.addColorStop(at, `rgba(0, 0, 0, ${solid})`);
    }
    return area;
  });
  const strip = 3;
  return (context, seconds) => {
    for (let x = 0; x < width; x += strip) {
      const wave = Math.sin(x * 0.009 - seconds * 0.5) * Math.sin(x * 0.019 + seconds * 0.31);
      if (wave <= 0) continue;
      context.globalAlpha = wave * wave * (3 - 2 * wave) * 0.7;
      context.drawImage(bright, x, 0, strip, height, x, 0, strip, height);
    }
    context.globalAlpha = 1;
  };
}

/** Lava that glows up and down, and sparks over the crater. */
function embers(width: number, height: number, image: HTMLImageElement): Draw {
  const [craterX, craterY] = [0.497 * width, 0.27 * height];
  const bright = brighten(image, width, height, 1.6, (context) => {
    const area = context.createRadialGradient(craterX, craterY + 30, 20, craterX, craterY + 30, 190);
    area.addColorStop(0, 'rgba(0, 0, 0, 1)');
    area.addColorStop(1, 'rgba(0, 0, 0, 0)');
    return area;
  });
  const random = randomFrom(9);
  const sparks = Array.from({ length: 34 }, () => ({
    start: random(),
    time: 4 + random() * 5,
    aside: (random() - 0.5) * 22,
    rise: 50 + random() * 95,
    drift: 10 + random() * 60,
    size: 0.6 + random() * 0.8,
  }));
  return (context, seconds) => {
    context.globalAlpha = 0.3 + 0.3 * Math.sin(seconds * 0.9) * Math.sin(seconds * 0.37);
    context.drawImage(bright, 0, 0);
    context.globalAlpha = 1;
    for (const { start, time, aside, rise, drift, size } of sparks) {
      const age = (seconds / time + start) % 1;
      const x = craterX + aside * (0.4 + age) + drift * age * age + Math.sin(age * 9 + aside) * 2;
      const y = craterY - rise * (1 - (1 - age) ** 1.6);
      context.fillStyle = `rgba(255, ${Math.round(190 - 100 * age)}, ${Math.round(110 - 70 * age)}, ${(0.95 * (1 - age)).toFixed(3)})`;
      context.beginPath();
      context.arc(x, y, size, 0, Math.PI * 2);
      context.fill();
    }
  };
}

/** Dust that floats in the light of the lamp. */
function dust(width: number, height: number): Draw {
  const [lampX, lampY] = [0.515 * width, 0.38 * height];
  const random = randomFrom(13);
  const grains = Array.from({ length: 60 }, () => ({
    x: (random() - 0.5) * 420,
    y: (random() - 0.5) * 260,
    size: 0.5 + random() * 0.8,
    pace: 0.05 + random() * 0.09,
    sway: random() * 6,
  }));
  return (context, seconds) => {
    for (const { x, y, size, pace, sway } of grains) {
      const atX = x + Math.sin(seconds * pace + sway) * 26;
      const atY = y + Math.cos(seconds * pace * 1.3 + sway * 2) * 18;
      const near = Math.max(0, 1 - Math.hypot(atX / 230, atY / 150));
      const light = near * (0.55 + 0.45 * Math.sin(seconds * 0.7 + sway * 3));
      context.fillStyle = `rgba(255, 222, 165, ${(0.8 * light).toFixed(3)})`;
      context.beginPath();
      context.arc(lampX + atX, lampY + atY, size, 0, Math.PI * 2);
      context.fill();
    }
  };
}

/** Petals that come down from the cherry tree. */
function petals(width: number, height: number): Draw {
  const random = randomFrom(19);
  const all = Array.from({ length: 30 }, () => ({
    x: random() * 1.1 - 0.25,
    start: random(),
    time: 16 + random() * 14,
    size: 1.6 + random() * 1.5,
    sway: random() * 6,
    color: random() > 0.5 ? '244, 194, 208' : '232, 164, 186',
  }));
  return (context, seconds) => {
    for (const { x, start, time, size, sway, color } of all) {
      const age = (seconds / time + start) % 1;
      const atX = (x + age * 0.28) * width + Math.sin(seconds * 0.9 + sway) * 9;
      const atY = age * height * 0.92 - 8;
      const turn = Math.sin(seconds * 1.4 + sway);
      context.save();
      context.translate(atX, atY);
      context.rotate(sway + seconds * 0.4);
      context.fillStyle = `rgba(${color}, ${(0.85 * Math.min(1, (1 - age) * 5)).toFixed(3)})`;
      context.beginPath();
      context.ellipse(0, 0, size, size * (0.25 + 0.4 * Math.abs(turn)), 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  };
}

/** Shadows of clouds that travel slowly over the grass. */
function cloudShadows(width: number, height: number): Draw {
  const hills = 0.66 * height;
  const all = [
    { start: 0.1, y: 0.75, wide: 210, high: 34, time: 70 },
    { start: 0.55, y: 0.86, wide: 300, high: 54, time: 58 },
    { start: 0.8, y: 0.7, wide: 150, high: 20, time: 84 },
  ];
  return (context, seconds) => {
    for (const { start, y, wide, high, time } of all) {
      const x = ((seconds / time + start) % 1) * (width + 2 * wide) - wide;
      context.save();
      context.translate(x, y * height);
      context.scale(wide, high);
      const shadow = context.createRadialGradient(0, 0, 0, 0, 0, 1);
      shadow.addColorStop(0, 'rgba(14, 52, 8, 0.34)');
      shadow.addColorStop(0.5, 'rgba(14, 52, 8, 0.2)');
      shadow.addColorStop(1, 'rgba(14, 52, 8, 0)');
      context.fillStyle = shadow;
      context.fillRect(-1, -1, 2, 2);
      context.restore();
    }
    // None of it on the sky.
    context.clearRect(0, 0, width, hills);
  };
}

/** Fireflies over the grass, each one lights up for a moment. */
function fireflies(width: number, height: number, from: number, pixels: boolean): Draw {
  const random = randomFrom(29);
  const all = Array.from({ length: pixels ? 16 : 26 }, () => ({
    x: random() * width,
    y: (from + random() * (0.97 - from)) * height,
    pace: 0.12 + random() * 0.2,
    sway: random() * 6,
  }));
  const reach = pixels ? 9 : 24;
  return (context, seconds) => {
    for (const { x, y, pace, sway } of all) {
      const light = Math.max(0, Math.sin(seconds * pace * 4 + sway * 3)) ** 2;
      if (light < 0.05) continue;
      const atX = x + Math.sin(seconds * pace + sway) * reach;
      const atY = y + Math.cos(seconds * pace * 1.4 + sway) * reach * 0.5;
      if (pixels) {
        context.fillStyle = `rgba(240, 236, 130, ${light.toFixed(3)})`;
        context.fillRect(Math.round(atX), Math.round(atY), 1, 1);
        continue;
      }
      const glow = context.createRadialGradient(atX, atY, 0, atX, atY, 5);
      glow.addColorStop(0, `rgba(236, 244, 150, ${(0.95 * light).toFixed(3)})`);
      glow.addColorStop(0.3, `rgba(200, 224, 100, ${(0.4 * light).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(180, 210, 80, 0)');
      context.fillStyle = glow;
      context.fillRect(atX - 5, atY - 5, 10, 10);
    }
  };
}

function nightHills(width: number, height: number): Draw {
  const drawStars = stars(width, height, { x: 0.5, y: 1, wide: 5, high: 0.42 });
  const drawFireflies = fireflies(width, height, 0.7, false);
  return (context, seconds) => {
    drawStars(context, seconds);
    drawFireflies(context, seconds);
  };
}

/** A flame that breathes in the paper lantern, and mist that drifts over the water. By day only the mist. */
function lantern(width: number, height: number, image: HTMLImageElement, day = false): Draw {
  const [x, y] = [0.501 * width, 0.31 * height];
  const bright = brighten(image, width, height, 1.45, (context) => {
    const area = context.createRadialGradient(x, y, 10, x, y, 66);
    area.addColorStop(0, 'rgba(0, 0, 0, 1)');
    area.addColorStop(0.6, 'rgba(0, 0, 0, 0.8)');
    area.addColorStop(1, 'rgba(0, 0, 0, 0)');
    return area;
  });
  const color = day ? '250, 251, 250' : '176, 178, 200';
  const random = randomFrom(23);
  const mist = Array.from({ length: 7 }, (_, i) => ({
    start: i / 7 + random() * 0.08,
    y: 0.5 + random() * 0.24,
    wide: 190 + random() * 170,
    high: 22 + random() * 26,
    time: 80 + random() * 50,
  }));
  return (context, seconds) => {
    for (const { start, y: at, wide, high, time } of mist) {
      const share = (seconds / time + start) % 1;
      context.save();
      context.translate(share * (width + 2 * wide) - wide, at * height);
      context.scale(wide, high);
      const cloud = context.createRadialGradient(0, 0, 0, 0, 0, 1);
      cloud.addColorStop(0, `rgba(${color}, ${day ? 0.34 : 0.15})`);
      cloud.addColorStop(0.5, `rgba(${color}, ${day ? 0.16 : 0.07})`);
      cloud.addColorStop(1, `rgba(${color}, 0)`);
      context.fillStyle = cloud;
      context.fillRect(-1, -1, 2, 2);
      context.restore();
    }
    if (day) return;
    const flame = 0.5 + 0.28 * Math.sin(seconds * 1.1) + 0.14 * Math.sin(seconds * 2.7) + 0.08 * Math.sin(seconds * 6.1);
    context.globalAlpha = Math.max(0, flame) * 0.8;
    context.drawImage(bright, 0, 0);
    context.globalAlpha = 1;
  };
}

export function createMotion(motion: SceneMotion, pixel: number | undefined, image: HTMLImageElement): MotionLayer {
  // The puppets are parts of the picture, so they need all of its pixels.
  const size = pixel ?? (motion === 'shadowPlay' ? 1 : 1.6);
  const width = Math.round(image.naturalWidth / size);
  const height = Math.round(image.naturalHeight / size);
  const draws: Record<SceneMotion, () => Draw> = {
    drops: () => drops(width, height, image),
    stars: () => stars(width, height),
    disk: () => disk(width, height),
    canal: () => canal(width, height, image),
    strait: () => strait(width, height, image),
    shadowPlay: () => shadowPlay(width, height, image),
    clouds: () => clouds(width),
    snow: () => snow(width, height),
    // Only in the sky, above the slopes.
    desertNight: () => stars(width, height, { x: 0.5, y: 1, wide: 5, high: 0.7 }),
    sand: () => sand(width, height),
    aurora: () => aurora(width, height, image),
    embers: () => embers(width, height, image),
    dust: () => dust(width, height),
    petals: () => petals(width, height),
    cloudShadows: () => cloudShadows(width, height),
    lantern: () => lantern(width, height, image),
    mist: () => lantern(width, height, image, true),
    canalDay: () => canal(width, height, image, true),
    straitDay: () => strait(width, height, image, true),
    nightHills: () => nightHills(width, height),
    nightVillage: () => fireflies(width, height, 0.72, true),
  };
  return { width, height, rate: pixel ? 12 : 20, draw: draws[motion]() };
}
