import React, { useRef, useState } from 'react';
import { fitPanel, savePanelShare, type PanelName } from '../lib/panelWidth';

const KEY_STEP = 24;

/** The edge between the conversation and the panel right after it. Drag it, or double-click to reset. */
export function PanelResizer({ name }: { name: PanelName }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const panel = () => ref.current?.nextElementSibling as HTMLElement | null;
  const shareOf = (width: number) => width / (panel()?.parentElement?.clientWidth || 1);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = panel();
    if (e.button !== 0 || !el) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    setDragging(true);
    // The page of the browser tab steps aside, it would take the pointer.
    el.dataset.sliding = '';
    const startX = e.clientX;
    const startWidth = el.offsetWidth;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (ev.clientX === startX && !moved) return;
      moved = true;
      // Straight to the element, so that a long diff is not drawn again for each step.
      el.style.width = fitPanel(name, `${startWidth + startX - ev.clientX}px`);
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('lostpointercapture', end);
      delete el.dataset.sliding;
      setDragging(false);
      if (moved) savePanelShare(name, shareOf(el.offsetWidth));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', end);
  };

  return (
    <div className="relative z-10 w-0 shrink-0">
      <div
        ref={(el) => {
          ref.current = el?.parentElement as HTMLDivElement | null;
        }}
        role="separator"
        aria-orientation="vertical"
        aria-label="Width of the panel"
        tabIndex={0}
        title="Drag to resize, double-click to reset"
        data-dragging={dragging || undefined}
        className="kumpanya-resizer"
        onPointerDown={onPointerDown}
        onDoubleClick={() => savePanelShare(name, undefined)}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowLeft' ? KEY_STEP : e.key === 'ArrowRight' ? -KEY_STEP : 0;
          const el = panel();
          if (!step || !el) return;
          e.preventDefault();
          el.style.width = fitPanel(name, `${el.offsetWidth + step}px`);
          savePanelShare(name, shareOf(el.offsetWidth));
        }}
      />
    </div>
  );
}
