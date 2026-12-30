import React, { useLayoutEffect, useRef } from 'react';
import { useShownLook } from '../lib/look';

const PIXEL_COLUMNS = 480;
const COLOR_STEP = 22;
/** Ordered dithering: the order in which the pixels of a 4 by 4 tile turn on. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function paint(image: HTMLImageElement, pixels: boolean): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = pixels ? PIXEL_COLUMNS : image.naturalWidth;
  canvas.height = Math.max(1, Math.round((canvas.width * image.naturalHeight) / image.naturalWidth));
  const context = canvas.getContext('2d', { willReadFrequently: pixels });
  if (!context) return canvas;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (!pixels) return canvas;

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

/** The last painted picture. The start frame and the app each mount a backdrop. */
let painted: { picture: string; pixels: boolean; canvas: HTMLCanvasElement } | null = null;

/** The theme picture behind the whole window, under a veil in the background color. */
export function Backdrop({ quiet = false }: { quiet?: boolean }) {
  const { look, picture } = useShownLook();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { pixels } = look;

  useLayoutEffect(() => {
    const target = canvasRef.current;
    if (!picture || !target) return;
    const show = (source: HTMLCanvasElement) => {
      target.width = source.width;
      target.height = source.height;
      target.getContext('2d')?.drawImage(source, 0, 0);
    };
    if (painted && painted.picture === picture && painted.pixels === pixels) {
      show(painted.canvas);
      return;
    }
    let stale = false;
    const image = new Image();
    image.onload = () => {
      if (stale) return;
      painted = { picture, pixels, canvas: paint(image, pixels) };
      show(painted.canvas);
    };
    image.src = picture;
    return () => {
      stale = true;
    };
  }, [picture, pixels]);

  if (!picture) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        className="h-full w-full object-cover"
        style={{ imageRendering: pixels ? 'pixelated' : 'auto' }}
      />
      <div className="kumpanya-veil absolute inset-0" data-quiet={quiet || undefined} />
    </div>
  );
}
