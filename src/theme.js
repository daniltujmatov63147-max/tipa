import { S, current, subscribe } from './store.js';
import { matchStatusBar } from './statusbar.js';
import { roomNow } from './room-list.js';

/* Всё приложение красится одним тоном: --h (оттенок) и --k (насыщенность). Остальные цвета из них считает CSS. */
const OWN = { dark: 302, light: 340 }; // фиолетовый и розовый
const MOON = { h: 268, k: 0.42 }; // лунная тема, награда: src/award-rules.js
const root = document.documentElement;
const systemDark = matchMedia('(prefers-color-scheme: dark)');
// index.html уже поставил тон прошлого запуска, чтобы приложение не открывалось фиолетовым.
let now = { h: parseFloat(root.style.getPropertyValue('--h')) || OWN.dark, k: parseFloat(root.style.getPropertyValue('--k')) || 1, dark: root.dataset.theme === 'dark' };
export const tone = () => now;

const linear = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
export function toneOf(color) {
  const m = color?.match(/\d+/g);
  if (!m) return null;
  const [r, g, b] = m.map((x) => linear(x / 255));
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0815 * b), n = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  const x = 1.978 * l - 2.4286 * n + 0.4506 * s, y = 0.0259 * l + 0.7828 * n - 0.8087 * s;
  const c = Math.hypot(x, y);
  // Серая обложка своего оттенка не имеет.
  return c < 0.025 ? null : { h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, k: Math.min(1, 0.65 + c * 3) };
}

export function applyTheme() {
  if (!S.ready) return;
  root.toggleAttribute('data-still', S.still);
  const moon = S.tint === 'moon';
  root.toggleAttribute('data-moon', moon);
  try { if (moon) localStorage.setItem('moon', '1'); else localStorage.removeItem('moon'); } catch { /* приватное окно */ }
  const dark = moon || S.theme === 'dark' || (S.theme === 'system' && systemDark.matches);
  const t = current();
  // В комнате приложение берёт её цвет, чтобы кнопки и сцена были одного тона.
  const [rh, rk] = roomNow()?.tone || [];
  const { h, k } = (rk && { h: rh, k: rk }) || (moon && MOON) || (S.tint === 'cover' && t?.cover && toneOf(t.color)) || { h: OWN[dark ? 'dark' : 'light'], k: 1 };
  // Поворачиваем по короткой дуге, чтобы при смене трека не мелькала вся радуга.
  const from = now.h, turn = ((((h - from) % 360) + 540) % 360) - 180;
  if (Math.abs(turn) > 0.01 || k !== now.k || dark !== now.dark || !root.style.getPropertyValue('--h')) {
    now = { h: from + turn, k, dark };
    root.dataset.theme = dark ? 'dark' : 'light';
    root.style.setProperty('--h', now.h.toFixed(1));
    root.style.setProperty('--k', k.toFixed(2));
    try { localStorage.setItem('tone', `${h.toFixed(1)} ${k.toFixed(2)}`); } catch { /* приватное окно */ }
    matchStatusBar();
  }
}
systemDark.addEventListener('change', applyTheme);
subscribe(applyTheme);
