import { useEffect, useRef } from 'preact/hooks';
import { S, coverUrl, current } from './store.js';
import { artwork } from './catalog-tools.js';
import { brightness, soften, veil } from './soften.js';

const SIZE = 240, FADE = 700;
const ready = new Map(); // последние обложки: главная и плеер берут одну и ту же картинку

async function prepare(id, art) {
  const url = art || await coverUrl(id);
  if (!url) return null;
  const img = new Image();
  if (art) Object.assign(img, { crossOrigin: 'anonymous', referrerPolicy: 'no-referrer' }); // иначе холст не отдаст точки
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, SIZE, SIZE);
  const pic = g.getImageData(0, 0, SIZE, SIZE);
  pic.data.set(soften(pic.data, SIZE, SIZE));
  const light = brightness(pic.data);
  return { pic, light, dark: veil(light) };
}
function softCover(key, id, art) {
  if (!ready.has(key)) {
    ready.set(key, prepare(id, art).catch(() => null));
    if (ready.size > 4) ready.delete(ready.keys().next().value);
  }
  return ready.get(key);
}

/* Обложка трека за персонажем: размытая и затемнённая. Новая проявляется поверх прежней, без обложки фон растворяется. */
export function Backdrop({ class: cls = '', online }) {
  const box = useRef();
  const t = online || current(), art = online ? artwork(online.art) : '';
  const key = online ? art : t?.cover ? `${t.id}:${t.coverAt || 0}` : '';
  useEffect(() => {
    let live = true;
    const el = box.current;
    const leave = (old) => setTimeout(() => old.forEach((x) => x.remove()), S.still ? 0 : FADE);
    const change = (soft) => {
      if (!live) return;
      const old = [...el.children];
      if (!soft) { old.forEach((x) => { x.style.opacity = 0; }); leave(old); return; }
      const layer = document.createElement('div'), canvas = document.createElement('canvas');
      canvas.width = canvas.height = SIZE;
      canvas.getContext('2d').putImageData(soft.pic, 0, 0);
      layer.style.setProperty('--veil', soft.dark.toFixed(2));
      layer.style.setProperty('--light', soft.light.toFixed(2));
      layer.style.opacity = 0;
      layer.append(canvas);
      el.append(layer);
      layer.getBoundingClientRect(); // чтобы проявление началось с нуля
      layer.style.opacity = 1;
      leave(old);
    };
    if (key) softCover(key, t.id, art).then(change); else change(null);
    return () => { live = false; };
  }, [key]);
  return <div class={`backdrop ${cls}`} ref={box} aria-hidden="true" />;
}
