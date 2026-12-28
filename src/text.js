// Старые MP3 часто хранят русские теги в windows-1251, а читаются они как latin1: «Êèíî» вместо «Кино».
export function fixCyrillic(s) {
  if (!s) return s;
  const chars = [...s];
  if (chars.some((c) => c.codePointAt(0) > 255)) return s;
  const letters = chars.filter((c) => /\p{L}/u.test(c) || c.charCodeAt(0) >= 128);
  const high = chars.filter((c) => c.charCodeAt(0) >= 0xc0).length;
  // Одиночные буквы с диакритикой (Beyoncé, Mötley Crüe) не трогаем.
  if (!high || high / letters.length < 0.6) return s;
  return new TextDecoder('windows-1251').decode(Uint8Array.from(chars, (c) => c.charCodeAt(0)));
}

export function fromFileName(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\d{1,3}[.\s-]+(?=\S)/, '').trim();
  const m = base.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: '', title: base || name };
}

export const norm = (s) => (s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const mainArtist = (s) => {
  s = (s || '').trim();
  return s.split(/\s*;\s*|\s+\/\s+|,(?!\s*the\b)\s*|\s+\(?(?:feat|ft)\.?\s+/i)[0].trim() || s;
};

export function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
}

export const time = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
