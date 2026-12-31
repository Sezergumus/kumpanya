/** The free area between the sidebar and an open panel on the right. The picture stands in its middle. */

export interface Middle {
  left: number;
  right: number;
}

const areas = new Set<HTMLElement>();
const listeners = new Set<() => void>();
const observer = new ResizeObserver(() => tell());

function tell(): void {
  for (const listener of listeners) listener();
}

/** Put it as `ref` on an area that lies between the panels. Areas may lie in each other. */
export function middleRef(area: HTMLElement | null) {
  if (!area) return;
  areas.add(area);
  observer.observe(area);
  tell();
  return () => {
    areas.delete(area);
    observer.unobserve(area);
    tell();
  };
}

/** The narrowest area on screen, or the whole window when there is none. */
export function getMiddle(): Middle {
  let middle: Middle = { left: 0, right: window.innerWidth };
  for (const area of areas) {
    const { left, right } = area.getBoundingClientRect();
    if (right > left && right - left < middle.right - middle.left) middle = { left, right };
  }
  return middle;
}

/** Also called while a panel slides. */
export function onMiddleChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
