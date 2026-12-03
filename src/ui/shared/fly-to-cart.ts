/**
 * "Fly to cart" — a small round thumbnail of the product lifts off the image
 * and drifts into the header cart icon, which then bumps.
 *
 * RTL gotcha (learned the hard way): next/image renders its <img> with
 * `inset: 0`; a naive clone keeps that, and in an RTL document an
 * over-constrained left+right resolves to RIGHT — pinning the clone to the
 * wrong edge. `inset: 'auto'` must be set BEFORE top/left.
 *
 * Pure presentation; no-ops under prefers-reduced-motion or when either end
 * of the flight is missing.
 */
export function flyToCart(source: HTMLElement | null) {
  if (!source || typeof document === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const target = document.getElementById('cart-anchor');
  if (!target) return;

  const img = source.querySelector('img') ?? source;
  const from = img.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (from.width === 0 || to.width === 0) return;

  const SIZE = 64;
  const startX = from.left + from.width / 2 - SIZE / 2;
  const startY = from.top + from.height / 2 - SIZE / 2;

  const clone = img.cloneNode(true) as HTMLElement;
  Object.assign(clone.style, {
    inset: 'auto', // kill next/image's inset:0 BEFORE top/left (RTL right-wins)
    position: 'fixed',
    top: `${startY}px`,
    left: `${startX}px`,
    width: `${SIZE}px`,
    height: `${SIZE}px`,
    borderRadius: '9999px',
    objectFit: 'cover',
    zIndex: '9999',
    pointerEvents: 'none',
    margin: '0',
    border: '2px solid hsl(var(--background))',
    boxShadow: '0 10px 24px -10px hsl(var(--primary) / 0.5)',
    background: 'hsl(var(--background))',
  });
  document.body.appendChild(clone);

  const dx = to.left + to.width / 2 - (startX + SIZE / 2);
  const dy = to.top + to.height / 2 - (startY + SIZE / 2);

  const flight = clone.animate(
    [
      { transform: 'translate(0, 0) scale(0.6)', opacity: 0 },
      { transform: 'translate(0, -14px) scale(1)', opacity: 1, offset: 0.18 },
      {
        transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 56}px) scale(0.75)`,
        opacity: 1,
        offset: 0.62,
      },
      { transform: `translate(${dx}px, ${dy}px) scale(0.15)`, opacity: 0.4 },
    ],
    { duration: 750, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  );

  const land = () => {
    clone.remove();
    target.classList.add('cart-bump');
    window.setTimeout(() => target.classList.remove('cart-bump'), 450);
  };
  flight.onfinish = land;
  // Failsafe — never leave a stray clone in the DOM (tab switch, WAAPI hiccup)
  window.setTimeout(() => {
    if (clone.isConnected) land();
  }, 1100);
}

/** Picks the first visible element matching the selector — for pages that
 *  render separate mobile/desktop galleries. */
export function firstVisible(selector: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return el;
  }
  return null;
}
