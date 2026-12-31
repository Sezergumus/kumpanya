import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { anchorRect } from '../lib/anchorRect';
import { toHex, toRgb, type Rgb } from '../lib/color';
import { Slider } from './Slider';

const WIDTH = 232;
const HEIGHT = 236;
const GAP = 6;
const MARGIN = 12;

/** Hue in degrees, the others from 0 to 1. */
interface Hsv {
  h: number;
  s: number;
  v: number;
}

function toHsv(hex: string): Hsv {
  const [r, g, b] = toRgb(hex).map((c) => c / 255) as Rgb;
  const v = Math.max(r, g, b);
  const range = v - Math.min(r, g, b);
  const h = range === 0 ? 0 : v === r ? (g - b) / range : v === g ? 2 + (b - r) / range : 4 + (r - g) / range;
  return { h: (h * 60 + 360) % 360, s: v === 0 ? 0 : range / v, v };
}

function fromHsv({ h, s, v }: Hsv): string {
  const part = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return toHex([part(5), part(3), part(1)]);
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** A button that opens a field of colors. Its children are what the button shows. */
export function ColorPicker({
  label,
  value,
  onChange,
  children,
  className = '',
  style,
}: {
  label: string;
  /** `#rrggbb` */
  value: string;
  onChange: (color: string) => void;
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; plainMode?: string } | null>(null);
  const open = place !== null;

  const close = () => {
    setPlace(null);
    triggerRef.current?.focus();
  };
  const toggle = () => {
    const trigger = triggerRef.current;
    if (open || !trigger) return close();
    const rect = anchorRect(trigger);
    const below = rect.bottom + GAP;
    setPlace({
      left: Math.max(MARGIN, Math.min(rect.right - WIDTH, window.innerWidth - WIDTH - MARGIN)),
      top: below + HEIGHT + MARGIN <= window.innerHeight ? below : Math.max(MARGIN, rect.top - GAP - HEIGHT),
      // Opened from the theme editor, it keeps the colors of the editor.
      plainMode: trigger.closest<HTMLElement>('[data-plain]')?.dataset.theme,
    });
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`${label}, ${value}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={toggle}
        className={`cursor-pointer ${className}`}
        style={style}
      >
        {children}
      </button>
      {place &&
        createPortal(
          <ColorField label={label} value={value} place={place} onChange={onChange} onClose={close} />,
          document.body,
        )}
    </>
  );
}

function ColorField({
  label,
  value,
  place,
  onChange,
  onClose,
}: {
  label: string;
  value: string;
  place: { left: number; top: number; plainMode?: string };
  onChange: (color: string) => void;
  onClose: () => void;
}) {
  // Kept here, because grey has no hue and black has no strength to read back.
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [typed, setTyped] = useState<string | null>(null);
  const fieldRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => fieldRef.current?.focus(), []);
  useLayoutEffect(() => {
    if (fromHsv(hsv) !== value.toLowerCase()) setHsv(toHsv(value));
  }, [value]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  const set = (patch: Partial<Hsv>) => {
    const next = { ...hsv, ...patch };
    setHsv(next);
    setTyped(null);
    onChange(fromHsv(next));
  };
  const setAt = (e: React.PointerEvent) => {
    const box = fieldRef.current!.getBoundingClientRect();
    set({ s: clamp((e.clientX - box.left) / box.width), v: 1 - clamp((e.clientY - box.top) / box.height) });
  };

  const { plainMode, ...position } = place;
  return (
    <>
      <div className="fixed inset-0 z-[70]" onClick={onClose} />
      <div
        role="dialog"
        aria-label={label}
        data-plain={plainMode && ''}
        data-theme={plainMode}
        className="kumpanya-popover fixed z-[80] space-y-3 rounded-[12px] border p-3"
        style={{
          ...position,
          width: WIDTH,
          backgroundColor: 'var(--in)',
          borderColor: 'var(--l2)',
          color: 'var(--ink)',
          boxShadow: 'var(--shadow-popover)',
        }}
      >
        <div
          ref={fieldRef}
          tabIndex={0}
          role="slider"
          aria-label="Strength and brightness"
          aria-valuenow={Math.round(hsv.s * 100)}
          aria-valuetext={`${Math.round(hsv.s * 100)}% strong, ${Math.round(hsv.v * 100)}% bright`}
          className="relative h-[136px] cursor-crosshair touch-none rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ac-fg)]"
          style={{
            background: `linear-gradient(transparent, #000000), linear-gradient(90deg, #ffffff, hsl(${hsv.h} 100% 50%))`,
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            setAt(e);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) setAt(e);
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.1 : 0.02;
            const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
            if (!move) return;
            e.preventDefault();
            set({ s: clamp(hsv.s + move[0]!), v: clamp(hsv.v + move[1]!) });
          }}
        >
          <span
            className="pointer-events-none absolute h-4 w-4 -translate-1/2 rounded-full"
            style={{
              left: `${hsv.s * 100}%`,
              top: `${(1 - hsv.v) * 100}%`,
              backgroundColor: value,
              border: '2px solid #ffffff',
              boxShadow: '0 0 0 1px #00000066',
            }}
          />
        </div>
        <Slider aria-label="Hue" min={0} max={359} value={Math.round(hsv.h)} onChange={(h) => set({ h })} className="kumpanya-slider-hue w-full" />
        <div className="flex items-center gap-2">
          <span className="h-8 w-8 shrink-0 rounded-[8px]" style={{ backgroundColor: value, boxShadow: 'inset 0 0 0 1px var(--l2)' }} />
          <input
            type="text"
            aria-label="Color code"
            spellCheck={false}
            value={typed ?? value}
            maxLength={7}
            onChange={(e) => {
              setTyped(e.target.value);
              const code = e.target.value.trim().replace(/^#?/, '#').toLowerCase();
              if (/^#[0-9a-f]{6}$/.test(code)) onChange(code);
            }}
            onBlur={() => setTyped(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onClose();
            }}
            className="h-8 min-w-0 flex-1 rounded-[8px] border bg-transparent px-2.5 font-mono text-[12px] outline-none focus:border-[var(--ac-fg)]"
            style={{ borderColor: 'var(--l2)' }}
          />
        </div>
      </div>
    </>
  );
}
