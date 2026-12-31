/** Draws again and again, but only while somebody can see the window and uses it. */
export function drawWhileSeen(draw: (seconds: number) => void, clear: () => void, rate: number): () => void {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer: number | undefined;
  let ticks = 0;
  const update = () => {
    window.clearInterval(timer);
    timer = undefined;
    if (still.matches) clear();
    else if (!document.hidden && document.hasFocus()) {
      timer = window.setInterval(() => {
        ticks += 1;
        draw(ticks / rate);
      }, 1000 / rate);
    }
  };
  if (!still.matches) draw(0);
  update();
  window.addEventListener('focus', update);
  window.addEventListener('blur', update);
  document.addEventListener('visibilitychange', update);
  still.addEventListener('change', update);
  return () => {
    window.clearInterval(timer);
    window.removeEventListener('focus', update);
    window.removeEventListener('blur', update);
    document.removeEventListener('visibilitychange', update);
    still.removeEventListener('change', update);
  };
}
