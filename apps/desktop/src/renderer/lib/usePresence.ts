import { useLayoutEffect, useRef, useState } from 'react';

// Same curves as --ease-drawer and --ease-out. element.animate() cannot read CSS variables.
const MOTION = {
  marginLeft: { duration: 200, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
  marginRight: { duration: 200, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
  height: { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
} as const;

/**
 * Opens and closes an element, and keeps it mounted until it has closed.
 *
 * `marginLeft` and `marginRight` slide a docked panel past that window edge while its neighbor
 * takes or gives the room. The panel keeps its width, so its content is never laid out again. Its
 * parent needs overflow-clip: a hidden-overflow parent scrolls when something inside the panel
 * takes focus while it is still outside the window. `height` folds a section.
 */
export function usePresence<T extends HTMLElement>(
  open: boolean,
  property: keyof typeof MOTION,
  {
    instant = false,
    scope = '',
  }: {
    instant?: boolean;
    /** What the element belongs to. Moving to another scope shows its state without motion. */
    scope?: string;
  } = {},
) {
  const ref = useRef<T>(null);
  const [present, setPresent] = useState(open);
  const last = useRef({ open, scope });
  const running = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const before = last.current;
    last.current = { open, scope };
    if (before.open === open && before.scope === scope) return;

    const el = ref.current;
    // Read before cancelling, so a second click turns the motion around where it is.
    const current = el && running.current ? getComputedStyle(el)[property] : null;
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
    const folds = property === 'height';
    const shown = folds ? `${el.offsetHeight}px` : '0px';
    const hidden = folds ? '0px' : `${-el.offsetWidth}px`;
    const motion = el.animate(
      {
        [property]: [current ?? (open ? hidden : shown), open ? shown : hidden],
        ...(folds ? { overflow: ['hidden', 'hidden'] } : {}),
      },
      { ...MOTION[property], fill: 'forwards' },
    );
    el.dataset.sliding = '';
    running.current = motion;
    motion.onfinish = () => {
      running.current = null;
      delete el.dataset.sliding;
      if (open) motion.cancel();
      else setPresent(false);
    };
  }, [open, scope, property, instant]);

  return { ref, present: open || present };
}
