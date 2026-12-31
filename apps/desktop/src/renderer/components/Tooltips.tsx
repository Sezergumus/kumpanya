import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

const DELAY_MS = 500;
/** Moving from one button to the next shows the next hint at once. */
const WARM_MS = 400;
const GAP = 6;
const MARGIN = 8;

interface Hint {
  text: string;
  anchor: DOMRect;
}

/**
 * Draws every `title` of the window in our own look. While the mouse is on an element its title is
 * put aside, or the system would draw its own hint as well.
 */
export function Tooltips() {
  const [hint, setHint] = useState<Hint | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    let owner: HTMLElement | null = null;
    let text = '';
    let timer: number | undefined;
    let isShown = false;
    let hiddenAt = 0;

    const hide = () => {
      window.clearTimeout(timer);
      if (isShown) hiddenAt = Date.now();
      isShown = false;
      setHint(null);
    };
    const leave = () => {
      // A new title that came meanwhile wins over the old one.
      if (owner && !owner.hasAttribute('title')) owner.setAttribute('title', text);
      owner = null;
      hide();
    };
    const take = (element: HTMLElement) => {
      owner = element;
      text = element.getAttribute('title') ?? '';
      element.removeAttribute('title');
    };
    const onMove = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const found = target?.closest<HTMLElement>('[title]:not(iframe)') ?? null;
      if (owner && !owner.isConnected) leave();
      if (owner?.contains(target)) {
        // Its title changed, or something inside has one of its own.
        if (!found || (found !== owner && !owner.contains(found))) return;
        if (found === owner) {
          take(owner);
          if (isShown) setHint({ text, anchor: owner.getBoundingClientRect() });
          return;
        }
      }
      if (owner) leave();
      if (!found || e.buttons > 0) return;
      take(found);
      if (!text.trim()) return;
      timer = window.setTimeout(
        () => {
          if (!owner?.isConnected) return;
          isShown = true;
          setHint({ text, anchor: owner.getBoundingClientRect() });
        },
        Date.now() - hiddenAt < WARM_MS ? 0 : DELAY_MS,
      );
    };

    document.addEventListener('pointermove', onMove, true);
    document.documentElement.addEventListener('pointerleave', leave);
    window.addEventListener('pointerdown', hide, true);
    window.addEventListener('keydown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', leave);
    return () => {
      leave();
      document.removeEventListener('pointermove', onMove, true);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('pointerdown', hide, true);
      window.removeEventListener('keydown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', leave);
    };
  }, []);

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!hint || !box) return setPlace(null);
    const { anchor } = hint;
    const left = anchor.left + anchor.width / 2 - box.offsetWidth / 2;
    const below = anchor.bottom + GAP;
    const fits = below + box.offsetHeight + MARGIN <= window.innerHeight;
    setPlace({
      left: Math.round(Math.max(MARGIN, Math.min(left, window.innerWidth - box.offsetWidth - MARGIN))),
      top: Math.round(fits ? below : Math.max(MARGIN, anchor.top - GAP - box.offsetHeight)),
    });
  }, [hint]);

  if (!hint) return null;
  return (
    <div
      ref={boxRef}
      role="tooltip"
      className="pointer-events-none fixed z-[120] w-max max-w-[320px] rounded-[8px] border px-2 py-1 text-[12px] leading-[1.45] break-words whitespace-pre-line"
      style={{
        left: place?.left ?? 0,
        top: place?.top ?? 0,
        visibility: place ? 'visible' : 'hidden',
        backgroundColor: 'var(--in)',
        borderColor: 'var(--l2)',
        color: 'var(--ink)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      {hint.text}
    </div>
  );
}
