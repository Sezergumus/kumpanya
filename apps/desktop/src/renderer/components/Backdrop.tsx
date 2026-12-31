import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShownLook } from '../lib/look';
import {
  createMotion,
  drawScene,
  getMarkedParts,
  getSceneFrame,
  placeScene,
  useSceneMarks,
  type Box,
} from '../lib/scene';

const PIXEL_COLUMNS = 480;
const COLOR_STEP = 22;
/** Ordered dithering: the order in which the pixels of a 4 by 4 tile turn on. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** The user's own picture as large dithered pixels. */
function dither(image: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PIXEL_COLUMNS;
  canvas.height = Math.max(1, Math.round((canvas.width * image.naturalHeight) / image.naturalWidth));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return canvas;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < frame.data.length; i += 4) {
    const x = (i / 4) % canvas.width;
    const y = Math.floor(i / 4 / canvas.width);
    const offset = ((BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16 - 0.5) * COLOR_STEP;
    for (let c = i; c < i + 3; c += 1) {
      frame.data[c] = Math.round((frame.data[c]! + offset) / COLOR_STEP) * COLOR_STEP;
    }
  }
  context.putImageData(frame, 0, 0);
  return canvas;
}

function coverBox(view: { width: number; height: number }, picture: { width: number; height: number }): Box {
  const scale = Math.max(view.width / picture.width, view.height / picture.height);
  const width = picture.width * scale;
  const height = picture.height * scale;
  return { x: (view.width - width) / 2, y: (view.height - height) / 2, width, height };
}

/** The last loaded picture. The start frame and the app each mount a backdrop. */
let loaded: { picture: string; image: HTMLImageElement } | null = null;

function useImage(picture: string | null): HTMLImageElement | null {
  const [image, setImage] = useState(() => (loaded && loaded.picture === picture ? loaded.image : null));
  useEffect(() => {
    if (!picture) return;
    if (loaded && loaded.picture === picture) {
      setImage(loaded.image);
      return;
    }
    let stale = false;
    const next = new Image();
    next.onload = () => {
      loaded = { picture, image: next };
      if (!stale) setImage(next);
    };
    next.src = picture;
    return () => {
      stale = true;
    };
  }, [picture]);
  return image;
}

/** The theme picture behind the whole window, under a veil in the background color. */
export function Backdrop({ quiet = false }: { quiet?: boolean }) {
  const { look, picture, scene } = useShownLook();
  const image = useImage(picture);
  const marks = useSceneMarks();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motionRef = useRef<HTMLCanvasElement>(null);
  const pixels = look.pixels && !scene;
  const moves = look.motion && scene !== null;

  useLayoutEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!root || !canvas || !context || !image) return;
    const source = pixels ? dither(image) : image;
    const size = { width: image.naturalWidth, height: image.naturalHeight };

    const place = () => {
      const view = { width: root.clientWidth, height: root.clientHeight };
      if (view.width === 0 || view.height === 0) return;
      const ratio = window.devicePixelRatio;
      canvas.width = Math.round(view.width * ratio);
      canvas.height = Math.round(view.height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      if (!scene) {
        const box = coverBox(view, size);
        context.imageSmoothingEnabled = !pixels;
        context.imageSmoothingQuality = 'high';
        context.drawImage(source, box.x, box.y, box.width, box.height);
        return;
      }
      const box = placeScene(view, getSceneFrame(view), size, scene.subject);
      drawScene(context, image, box, view, true);
      const layer = motionRef.current;
      if (layer) {
        layer.style.transform = `translate(${box.x}px, ${box.y}px)`;
        layer.style.width = `${box.width}px`;
        layer.style.height = `${box.height}px`;
      }
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(root);
    for (const part of getMarkedParts()) observer.observe(part);
    return () => observer.disconnect();
  }, [image, scene, pixels, marks, moves]);

  useEffect(() => {
    const canvas = motionRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !image || !scene || !moves) return;
    const layer = createMotion(scene, image);
    canvas.width = layer.width;
    canvas.height = layer.height;
    context.imageSmoothingEnabled = !scene.pixel;

    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    let ticks = 0;
    const draw = () => {
      context.clearRect(0, 0, layer.width, layer.height);
      layer.draw(context, ticks / layer.rate);
    };
    // It moves only while somebody can see it and uses this window.
    const update = () => {
      window.clearInterval(timer);
      timer = undefined;
      if (still.matches) context.clearRect(0, 0, layer.width, layer.height);
      else if (!document.hidden && document.hasFocus()) {
        timer = window.setInterval(() => {
          ticks += 1;
          draw();
        }, 1000 / layer.rate);
      }
    };
    if (!still.matches) draw();
    update();
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    still.addEventListener('change', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
      still.removeEventListener('change', update);
    };
  }, [image, scene, moves]);

  if (!picture) return null;
  return (
    <div ref={rootRef} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {moves && (
        <canvas
          ref={motionRef}
          className="absolute top-0 left-0 max-w-none"
          style={{ imageRendering: scene?.pixel ? 'pixelated' : 'auto' }}
        />
      )}
      <div className="kumpanya-veil absolute inset-0" data-quiet={quiet || undefined} />
    </div>
  );
}
