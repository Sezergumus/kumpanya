import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useShownLook } from '../lib/look';
import { getMiddle, onMiddleChange } from '../lib/middle';
import { createMotion, placeScene } from '../lib/scene';
import { lightSidebar } from '../lib/sideLight';
import { drawWhileSeen } from '../lib/whileSeen';
import { Weather } from './Weather';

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

/** The theme picture behind the window, centred between the panels, under a veil in the background color. */
export function Backdrop({ quiet = false }: { quiet?: boolean }) {
  const shown = useShownLook();
  const { look, picture, scene, weather, dark } = shown;
  const image = useImage(picture);
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const motionRef = useRef<HTMLCanvasElement>(null);
  const pixels = look.pixels && !scene;
  const moves = look.motion && Boolean(scene?.motion);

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
      const [width, height] = [Math.round(view.width * ratio), Math.round(view.height * ratio)];
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const box = placeScene(view, getMiddle(), size, scene ?? {});
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, view.width, view.height);
      context.imageSmoothingEnabled = !pixels;
      context.imageSmoothingQuality = 'high';
      context.drawImage(source, box.x, box.y, box.width, box.height);
      // Centred between the panels, the picture can end behind the sidebar or in the title bar above
      // the right panel. It goes on there as in a mirror, so no edge shows.
      const mirror = (edge: number) => {
        context.save();
        context.translate(2 * edge, 0);
        context.scale(-1, 1);
        context.drawImage(source, box.x, box.y, box.width, box.height);
        context.restore();
      };
      if (box.x > 0) mirror(box.x);
      if (box.x + box.width < view.width) mirror(box.x + box.width);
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
    const stop = onMiddleChange(place);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [image, scene, pixels, moves]);

  // Every change of the look counts here, also a new sidebar color in the theme editor.
  useLayoutEffect(() => {
    lightSidebar(picture && !look.sidebarPicture ? image : null, 1 - look.sidebarTint / 100);
  }, [shown, image, picture, look.sidebarPicture, look.sidebarTint]);

  useEffect(() => {
    const canvas = motionRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !image || !scene?.motion || !moves) return;
    const layer = createMotion(scene.motion, scene.pixel, image);
    canvas.width = layer.width;
    canvas.height = layer.height;
    context.imageSmoothingEnabled = !scene.pixel;

    const clear = () => context.clearRect(0, 0, layer.width, layer.height);
    return drawWhileSeen(
      (seconds) => {
        clear();
        layer.draw(context, seconds);
      },
      clear,
      layer.rate,
    );
  }, [image, scene, moves]);

  if (!picture && weather === 'none') return null;
  return (
    <div ref={rootRef} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {picture && <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />}
      {moves && (
        <canvas
          ref={motionRef}
          className="absolute top-0 left-0 max-w-none"
          style={{ imageRendering: scene?.pixel ? 'pixelated' : 'auto' }}
        />
      )}
      {picture && <div className="kumpanya-veil absolute inset-0" data-quiet={quiet || undefined} />}
      {weather !== 'none' && (
        <div className="kumpanya-weather absolute inset-0" data-quiet={quiet || undefined}>
          <Weather kind={weather} dark={dark} />
        </div>
      )}
    </div>
  );
}
