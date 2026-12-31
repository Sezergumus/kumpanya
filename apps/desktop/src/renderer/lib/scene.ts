import { useSyncExternalStore } from 'react';

/** Where a theme picture lies in the window, and what moves in it. */

export interface SceneInfo {
  picture: string;
  /** Drawn with hard pixels. The number is the size of one of them in the picture. */
  pixel?: number;
  /** What has to stay visible, as shares of the picture. It is always in the middle from left to right. */
  subject: { width: number; height: number; middle: number };
  motion: SceneMotion;
}

export type SceneMotion = 'mist' | 'drops' | 'stars' | 'blink' | 'canal' | 'clouds' | 'snow';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Parts of the window that tell where the subject of the picture can be seen. */
const marks: Record<'page' | 'chat' | 'start', HTMLElement | null> = { page: null, chat: null, start: null };
let version = 0;
const watchers = new Set<() => void>();

function mark(name: keyof typeof marks) {
  return (element: HTMLElement | null) => {
    marks[name] = element;
    version += 1;
    for (const watcher of watchers) watcher();
  };
}

/** Refs: the part beside the sidebar, the conversation without its side panel, the start form. */
export const markPage = mark('page');
export const markChat = mark('chat');
export const markStart = mark('start');

/** Changes when one of the parts comes or goes. */
export function useSceneMarks(): number {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    () => version,
  );
}

export function getMarkedParts(): HTMLElement[] {
  return Object.values(marks).filter((element) => element !== null);
}

const TITLE_BAR = 48;
const MESSAGE_BOX = 120;
/** A strip above the start form that is lower than this shows nothing useful. */
const MIN_STRIP = 200;

/** The free part of the window: between the side panels and above the message box. */
export function getSceneFrame(view: { width: number; height: number }): Box {
  const column = (marks.chat ?? marks.page)?.getBoundingClientRect();
  const x = column && column.width > 0 ? column.left : 0;
  const width = column && column.width > 0 ? column.width : view.width;
  const form = marks.start?.getBoundingClientRect();
  const bottom =
    form && form.top - TITLE_BAR >= MIN_STRIP ? form.top - 12 : view.height - MESSAGE_BOX;
  return { x, y: TITLE_BAR, width, height: Math.max(MIN_STRIP, bottom - TITLE_BAR) };
}

/**
 * Puts the subject of a picture into the free part of the window. The picture covers the window as
 * long as its subject still fits between the side panels.
 */
export function placeScene(
  view: { width: number; height: number },
  frame: Box,
  picture: { width: number; height: number },
  subject: SceneInfo['subject'],
): Box {
  const middle = frame.x + frame.width / 2;
  const reach = Math.max(middle, view.width - middle);
  const cover = Math.max(view.height / picture.height, (2 * reach) / picture.width);
  const wide = frame.width / (subject.width * picture.width);
  const high = frame.height / (subject.height * picture.height);
  const least = Math.max(frame.width / picture.width, Math.min(wide, view.height / picture.height));
  const scale = Math.max(Math.min(cover, wide, high), least);
  const width = picture.width * scale;
  const height = picture.height * scale;
  // What is missing goes to the top, where the pictures are plain.
  const centered = frame.y + frame.height / 2 - subject.middle * height;
  const y = height < view.height ? view.height - height : Math.min(0, Math.max(view.height - height, centered));
  return { x: middle - width / 2, y, width, height };
}

/** Draws the picture and fills what it leaves empty: mirrored at the sides, plain at the top. */
export function drawScene(
  context: CanvasRenderingContext2D,
  image: CanvasImageSource,
  box: Box,
  view: { width: number; height: number },
  smooth: boolean,
): void {
  context.imageSmoothingEnabled = smooth;
  context.imageSmoothingQuality = 'high';
  if (box.y > 0) {
    // The first rows, pulled up to the edge of the window.
    const source = image as HTMLImageElement;
    context.drawImage(image, 0, 0, source.naturalWidth, 2, box.x - box.width, 0, box.width * 3, box.y + 1);
  }
  for (const side of [-1, 1]) {
    const x = box.x + side * box.width;
    if (x >= view.width || x + box.width <= 0) continue;
    context.save();
    context.translate(x + box.width, box.y);
    context.scale(-1, 1);
    context.drawImage(image, 0, 0, box.width, box.height);
    context.restore();
  }
  context.drawImage(image, box.x, box.y, box.width, box.height);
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

/** Thin banks of mist that drift through the valleys. */
function mist(width: number, height: number): Draw {
  const banks = [
    { y: 0.58, size: 0.5, speed: 0.0042, start: 0.1, alpha: 0.2 },
    { y: 0.66, size: 0.7, speed: -0.003, start: 0.6, alpha: 0.18 },
    { y: 0.74, size: 0.6, speed: 0.0055, start: 0.4, alpha: 0.14 },
  ];
  return (context, seconds) => {
    for (const { y, size, speed, start, alpha } of banks) {
      const w = size * width;
      const place = (((start + seconds * speed) % 1) + 1) % 1;
      const x = place * (width + 2 * w) - w;
      context.save();
      context.translate(x, y * height);
      context.scale(1, 0.07);
      const glow = context.createRadialGradient(0, 0, 0, 0, 0, w);
      glow.addColorStop(0, `rgba(190, 186, 205, ${alpha})`);
      glow.addColorStop(1, 'rgba(190, 186, 205, 0)');
      context.fillStyle = glow;
      context.fillRect(-w, -w, 2 * w, 2 * w);
      context.restore();
    }
  };
}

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
function stars(width: number, height: number): Draw {
  const random = randomFrom(21);
  const all: { x: number; y: number; time: number; start: number; size: number }[] = [];
  while (all.length < 46) {
    const x = random();
    const y = random();
    // Not in front of the planet and its rings.
    if (((x - 0.5) / 0.3) ** 2 + ((y - 0.5) / 0.26) ** 2 < 1) continue;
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

/** Places in the picture of 1536 by 1024 where the monsters have their eyes. */
const EYES = [
  { every: 9, start: 3, skin: '#c97a62', eyes: [[754, 393, 11], [782, 393, 11]] },
  { every: 13, start: 7, skin: '#829cc2', eyes: [[576, 355, 9.4]] },
  { every: 11, start: 1, skin: '#97aa7a', eyes: [[953, 355, 6.6], [970, 355, 6.6]] },
] as const;

/** The monsters on the wall blink from time to time. */
function blink(width: number): Draw {
  const scale = width / 1536;
  return (context, seconds) => {
    for (const { every, start, skin, eyes } of EYES) {
      if ((seconds + start) % every > 0.2) continue;
      for (const [x, y, r] of eyes) {
        context.fillStyle = skin;
        context.beginPath();
        context.arc(x * scale, y * scale, (r + 1.5) * scale, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = '#4b3b3a';
        context.lineWidth = 2.6 * scale;
        context.lineCap = 'round';
        context.beginPath();
        context.arc(x * scale, (y - r * 0.4) * scale, r * 0.8 * scale, 0.35, Math.PI - 0.35);
        context.stroke();
      }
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

/** The water moves in rows, and a gondola crosses the canal. */
function canal(width: number, height: number, image: HTMLImageElement): Draw {
  const zoom = image.naturalWidth / width;
  const shore = 170;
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
      context.fillStyle = light > 0.8 ? '#1c5f7a' : '#0f4a64';
      context.fillRect(Math.round(glint.x), Math.round(glint.y), Math.round(glint.size * light), 1);
    }
    const x = ((seconds * 2.2 + 210) % (width + 60)) - 40;
    const y = 197 + Math.round(Math.sin(seconds * 0.9) * 0.6);
    const lamp = Math.sin(seconds * 5) > -0.6 ? '#ffd27a' : '#f0a94e';
    sprite(context, GONDOLA, { k: '#0a0818', r: '#7a2438', p: '#c9a27a', h: '#2a2348', b: '#e8e0d0', l: lamp }, x, y);
    context.fillStyle = '#05202f';
    context.fillRect(Math.round(x) + 3, y + 9, 17, 1);
    context.fillStyle = '#b87a3c';
    for (const [dy, w] of [[11, 3], [13, 2], [16, 2]] as const) {
      context.fillRect(Math.round(x + 3 + Math.sin(seconds * 2 + dy)), y + dy, w, 1);
    }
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
      const x = 88 + age * 9 + Math.sin(age * 9 + i) * 1.5;
      context.fillRect(Math.round(x), Math.round(59 - age * 30), size, size);
    }
    for (const flake of flakes) {
      const y = (flake.y + seconds * flake.speed) % height;
      const x = (flake.x + Math.sin(seconds * 0.6 + flake.sway) * 3 + seconds * 1.2) % width;
      context.fillStyle = flake.color;
      context.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  };
}

export function createMotion({ motion, pixel }: SceneInfo, image: HTMLImageElement): MotionLayer {
  const width = Math.round(image.naturalWidth / (pixel ?? 1.6));
  const height = Math.round(image.naturalHeight / (pixel ?? 1.6));
  const draws: Record<SceneMotion, () => Draw> = {
    mist: () => mist(width, height),
    drops: () => drops(width, height, image),
    stars: () => stars(width, height),
    blink: () => blink(width),
    canal: () => canal(width, height, image),
    clouds: () => clouds(width),
    snow: () => snow(width, height),
  };
  return { width, height, rate: pixel ? 12 : 20, draw: draws[motion]() };
}
