import { useLayoutEffect, useRef, useState } from 'react';

// Same values as --dur-panel and --ease-drawer. element.animate() cannot read CSS variables.
const DURATION_MS = 200;
const EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';

/**
 * Slides a docked panel in and out of the window edge while its neighbor takes or gives the room.
 * It moves the outer margin, not the width, so the panel's own content is never laid out again.
 * The panel's parent needs overflow-clip: a hidden-overflow parent scrolls when something inside
 * the panel takes focus while it is still outside the window.
 */
export function useSlide(
  open: boolean,
  side: 'left' | 'right',
  {
    instant = false,
    scope = '',
  }: {
    instant?: boolean;
    /** What the panel belongs to. Moving to another scope shows its state without a slide. */
    scope?: string;
  } = {},
) {
  const ref = useRef<HTMLElement>(null);
  const [present, setPresent] = useState(open);
  const last = useRef({ open, scope });
  const running = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const before = last.current;
    last.current = { open, scope };
    if (before.open === open && before.scope === scope) return;

    const el = ref.current;
    const property = side === 'left' ? 'marginLeft' : 'marginRight';
    // Read before cancelling, so a second click turns the panel around where it is.
    const current = el && running.current ? parseFloat(getComputedStyle(el)[property]) : null;
    running.current?.cancel();
    running.current = null;
    if (el) delete el.dataset.sliding;

    const still =
      instant ||
      before.scope !== scope ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!el || still) {
      setPresent(open);
      return;
    }

    setPresent(true);
    const hidden = -el.offsetWidth;
    const slide = el.animate(
      { [property]: [`${current ?? (open ? hidden : 0)}px`, `${open ? 0 : hidden}px`] },
      { duration: DURATION_MS, easing: EASING, fill: 'forwards' },
    );
    el.dataset.sliding = '';
    running.current = slide;
    slide.onfinish = () => {
      running.current = null;
      delete el.dataset.sliding;
      if (open) slide.cancel();
      else setPresent(false);
    };
  }, [open, scope, side, instant]);

  return { ref, present: open || present };
}
