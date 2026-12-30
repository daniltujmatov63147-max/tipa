/* Как дьяволёнок достаёт носитель из коробки и ставит в проигрыватель. Всё считается от времени t в секундах,
   сцена 360×440: коробка слева вверху, проигрыватель внизу. */
export const LONG = 4.1, START = 2.55; // вся сцена и момент, когда начинается музыка
const clamp = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, p) => a + (b - a) * p;
const ease = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
const out = (p) => 1 - (1 - p) ** 3;
const part = (t, a, b, f = ease) => f(clamp((t - a) / (b - a)));

// Куда ложится каждый носитель и каким становится: пластинка и диск ложатся плашмя, поэтому сплющиваются.
export const DOCK = {
  vinyl: { x: 160, y: 311, w: 184, flat: 0.27 }, cd: { x: 180, y: 345, w: 126, flat: 0.24 },
  cassette: { x: 180, y: 339, w: 104, flat: 1 }, usb: { x: 180, y: 300, w: 46, flat: 1 },
};
export const SIZE = { vinyl: 142, cd: 128, cassette: 132, usb: 52 };

export function pose(t, kind) {
  const d = DOCK[kind], size = SIZE[kind];
  const fly = part(t, 0, 0.6, out), pull = part(t, 0.7, 1.25), carry = part(t, 1.25, 2.0), drop = part(t, 1.95, 2.4), away = part(t, 2.45, 3.0);
  const hold = { x: mix(112, 226, pull), y: mix(112, 128, pull) };
  const over = { x: d.x, y: d.y - 96 };
  const x = mix(mix(hold.x, over.x, carry), d.x, drop), y = mix(mix(hold.y, over.y, carry) - Math.sin(carry * Math.PI) * 26, d.y, drop);
  const lay = part(t, 1.7, 2.3), w = mix(size, d.w, lay);
  const come = part(t, 0.15, 0.75, out);
  return {
    shade: Math.min(part(t, 0, 0.35, (p) => p), 1 - part(t, LONG - 0.45, LONG, (p) => p)),
    fly, box: { gone: part(t, 1.35, 1.9), nudge: Math.sin(pull * Math.PI) * -7 },
    disc: { x, y, w, flat: mix(1, d.flat, lay), turn: mix(0, kind === 'usb' ? 180 : 0, carry), shown: t > 0.62 && drop < 1 },
    // Лапы держат носитель снизу, поэтому дьяволёнок летит чуть выше него. Потом нажимает на «пуск» и отлетает.
    ghost: { x: mix(mix(430, x + 6, come), 254, away), y: mix(mix(20, y - 78, come), 168, away), turn: mix(-10, 0, come) + Math.sin(t * 5) * 2.5 + pull * (1 - carry) * 9 },
    device: { rise: 1 - part(t, 0.1, 0.8, out), landed: drop >= 1, tray: kind === 'cd' ? (t < 2.4 ? part(t, 0.9, 1.5) : 1 - part(t, 2.42, 2.85)) : 0, arm: part(t, 2.4, 2.9), door: kind === 'cassette' ? 1 - part(t, 0.9, 1.4) + part(t, 2.35, 2.6) : 0, on: part(t, START, START + 0.25) },
  };
}
