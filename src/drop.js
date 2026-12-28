// Дробный номер → место и ширина; точка под пальцем → дробный номер.
export function placeAt(rects, p) {
  const i = Math.max(0, Math.min(rects.length - 1, Math.floor(p))), a = rects[i], b = rects[Math.min(rects.length - 1, i + 1)], k = p - i;
  return p < 0 ? { x: a.x + p * a.w, w: a.w } : { x: a.x + (b.x - a.x) * k + (a === b ? k * a.w : 0), w: a.w + (b.w - a.w) * k };
}
export function indexAt(rects, x) {
  const mid = rects.map((r) => r.x + r.w / 2), n = mid.length - 1;
  if (x <= mid[0]) return Math.max(-0.12, (x - mid[0]) / rects[0].w / 3);
  if (x >= mid[n]) return Math.min(n + 0.12, n + (x - mid[n]) / rects[n].w / 3);
  const i = mid.findIndex((m) => m > x) - 1;
  return i + (x - mid[i]) / (mid[i + 1] - mid[i]);
}
