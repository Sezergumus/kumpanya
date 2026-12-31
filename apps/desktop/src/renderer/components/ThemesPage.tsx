import React, { useEffect, useRef, useState } from 'react';
import { Check, Play, SlidersHorizontal } from 'lucide-react';
import type { ThemeId } from '@kumpanya/protocol';
import { THEMES, THEME_GROUPS, useShownLook } from '../lib/look';
import { createMotion, type SceneInfo } from '../lib/scene';
import { Button } from './Button';

/** What moves in a scene, over its picture on the card. */
function MovingPicture({ scene }: { scene: SceneInfo }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !scene.motion) return;
    const { motion, pixel, picture } = scene;
    let timer: number | undefined;
    const image = new Image();
    image.onload = () => {
      const layer = createMotion(motion, pixel, image);
      canvas.width = layer.width;
      canvas.height = layer.height;
      context.imageSmoothingEnabled = !pixel;
      let ticks = 0;
      const draw = () => {
        context.clearRect(0, 0, layer.width, layer.height);
        layer.draw(context, ticks / layer.rate);
        ticks += 1;
      };
      draw();
      timer = window.setInterval(draw, 1000 / layer.rate);
    };
    image.src = picture;
    return () => {
      image.onload = null;
      window.clearInterval(timer);
    };
  }, [scene]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full object-cover" />;
}

/** The window in small: sidebar, message box and the accent on the button. */
function ThemePreview({ id, moves }: { id: ThemeId; moves: boolean }) {
  const { scene, side, bg, accent, mode, font } = THEMES[id];
  const line = mode === 'dark' ? '#ffffff' : '#1b1c1f';
  return (
    <span
      aria-hidden="true"
      className="relative block aspect-[16/10] w-full overflow-hidden rounded-[8px] bg-cover bg-center"
      style={{ backgroundColor: bg, backgroundImage: scene ? `url(${scene.picture})` : undefined }}
    >
      {scene && moves && <MovingPicture scene={scene} />}
      {scene?.motion && !moves && (
        <span
          className="absolute top-2 right-2 grid h-6 w-6 place-items-center rounded-full"
          style={{ backgroundColor: '#000000a6', color: '#ffffff' }}
        >
          <Play size={12} strokeWidth={1.7} fill="currentColor" />
        </span>
      )}
      <span
        className="absolute inset-y-0 left-0 flex w-[22%] flex-col gap-1.5 px-2.5 pt-3"
        style={{ backgroundColor: scene ? `color-mix(in srgb, ${side} 62%, transparent)` : side }}
      >
        {[70, 100, 82, 92].map((width) => (
          <span
            key={width}
            className="h-1 rounded-full"
            style={{ width: `${width}%`, backgroundColor: line, opacity: 0.28 }}
          />
        ))}
      </span>
      {font && (
        <span className="absolute top-3 left-[32%] text-[28px] leading-none" style={{ fontFamily: font, color: accent }}>
          Aa
        </span>
      )}
      <span
        className="absolute bottom-3 left-[32%] flex h-7 w-[58%] items-center justify-between rounded-[6px] pr-1.5 pl-2.5"
        style={{ backgroundColor: bg, boxShadow: `0 0 0 1px color-mix(in srgb, ${line} 14%, transparent)` }}
      >
        <span className="h-1 w-2/5 rounded-full" style={{ backgroundColor: line, opacity: 0.28 }} />
        <span className="h-4 w-4 rounded-[4px]" style={{ backgroundColor: accent }} />
      </span>
    </span>
  );
}

/** Every theme. A click puts it on the window and keeps it. */
export function ThemesPage({
  theme,
  onSelect,
  onAdjust,
}: {
  theme: ThemeId;
  onSelect: (theme: ThemeId) => void;
  onAdjust: () => void;
}) {
  const { look } = useShownLook();
  const [hovered, setHovered] = useState<ThemeId | null>(null);
  const canMove = look.motion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-10 [scrollbar-gutter:stable]">
      <div className="mx-auto max-w-[1120px]" role="radiogroup" aria-label="Theme">
        <div className="flex items-center justify-between gap-4">
          <p className="text-[13px]" style={{ color: 'var(--mu)' }}>
            A click changes the window at once.
          </p>
          <Button variant="secondary" onClick={onAdjust}>
            <SlidersHorizontal size={14} strokeWidth={1.7} />
            <span>Adjust…</span>
          </Button>
        </div>
        {THEME_GROUPS.map(({ title, ids }) => (
          <section key={title} className="mt-6">
            <h3 className="mb-3 text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
              {title}
            </h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
              {ids.map((id) => {
                const active = id === theme;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={THEMES[id].scene?.motion ? 'Animated' : undefined}
                    onClick={() => onSelect(id)}
                    onMouseEnter={() => setHovered(id)}
                    onMouseLeave={() => setHovered(null)}
                    className="cursor-pointer rounded-[12px] p-2 text-left transition-colors hover:bg-[var(--hv)]"
                    style={{
                      backgroundColor: 'var(--in)',
                      boxShadow: active ? '0 0 0 2px var(--ac)' : '0 0 0 1px var(--l2)',
                    }}
                  >
                    <ThemePreview id={id} moves={canMove && hovered === id} />
                    <span
                      className="flex h-8 items-center justify-between px-1 pt-1 text-[13px] font-medium"
                      style={{ color: 'var(--ink)' }}
                    >
                      {THEMES[id].label}
                      {active && <Check size={14} strokeWidth={2} style={{ color: 'var(--ac-fg)' }} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
