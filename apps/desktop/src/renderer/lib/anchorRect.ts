export interface AnchorRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * The resting box of a menu's trigger, on whole pixels. A pressed button is scaled around its
 * center, so its plain bounding box is smaller during the click that opens the menu than later.
 */
export function anchorRect(el: HTMLElement): AnchorRect {
  const box = el.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  // Rounding to 1/64 px first keeps a value near .5 from flipping between two measurements.
  const snap = (value: number) => Math.round(Math.round(value * 64) / 64);
  const left = snap(box.left + (box.width - width) / 2);
  const top = snap(box.top + (box.height - height) / 2);
  return { left, top, width, height, right: left + width, bottom: top + height };
}
