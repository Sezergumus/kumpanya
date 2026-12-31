import React, { useEffect, useState } from 'react';
import type { OwnTheme } from '@kumpanya/protocol';
import { getMiddle, onMiddleChange } from '../lib/middle';

function readView() {
  const { left, right } = getMiddle();
  return { width: window.innerWidth, height: window.innerHeight, free: right - left };
}

/** The picture of a theme with a frame around what the window shows of it. The frame can be dragged. */
export function PicturePlace({
  picture,
  focus,
  zoom,
  onChange,
}: {
  picture: string;
  focus: OwnTheme['focus'];
  zoom: number;
  onChange: (focus: OwnTheme['focus']) => void;
}) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [view, setView] = useState(readView);
  useEffect(() => {
    const update = () => setView(readView());
    window.addEventListener('resize', update);
    const stop = onMiddleChange(update);
    return () => {
      window.removeEventListener('resize', update);
      stop();
    };
  }, []);

  // The same sum as in placeScene, as shares of the picture.
  const scale = size ? Math.max(view.width / size.width, view.height / size.height) * (zoom / 100) : 1;
  const wide = size ? Math.min(1, view.free / (size.width * scale)) : 1;
  const high = size ? Math.min(1, view.height / (size.height * scale)) : 1;

  /** Where the frame has to stand so that its middle is at this share of the picture. */
  const toFocus = (at: number, part: number, old: number) =>
    part > 0.995 ? old : Math.round(Math.min(1, Math.max(0, (at - part / 2) / (1 - part))) * 100);
  const moveTo = (e: React.PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    onChange({
      x: toFocus((e.clientX - box.left) / box.width, wide, focus.x),
      y: toFocus((e.clientY - box.top) / box.height, high, focus.y),
    });
  };

  return (
    <div
      tabIndex={0}
      role="slider"
      aria-label="Part of the picture that shows"
      aria-valuenow={focus.x}
      aria-valuetext={`${focus.x}% from the left, ${focus.y}% from the top`}
      className="relative cursor-move touch-none overflow-hidden rounded-[8px] select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ac-fg)]"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        moveTo(e);
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) moveTo(e);
      }}
      onKeyDown={(e) => {
        const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key];
        if (!step) return;
        e.preventDefault();
        const clamp = (value: number) => Math.min(100, Math.max(0, value));
        onChange({ x: clamp(focus.x + step[0]!), y: clamp(focus.y + step[1]!) });
      }}
    >
      <img
        src={picture}
        alt=""
        draggable={false}
        className="block w-full"
        onLoad={(e) => setSize({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })}
      />
      <span
        className="pointer-events-none absolute rounded-[4px]"
        style={{
          left: `${(1 - wide) * focus.x}%`,
          top: `${(1 - high) * focus.y}%`,
          width: `${wide * 100}%`,
          height: `${high * 100}%`,
          boxShadow: 'inset 0 0 0 2px #ffffff, 0 0 0 400px #000000a6',
        }}
      />
    </div>
  );
}
