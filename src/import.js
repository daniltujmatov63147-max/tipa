import { parseBlob } from 'music-metadata';
import * as db from './db.js';
import { fileTarget } from './catalog-tools.js';
import { fixCyrillic, fromFileName, norm } from './text.js';

const AUDIO = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|aiff?|alac|caf|mp4)$/i;

export const isAudioFile = file => AUDIO.test(file.name) || file.type.startsWith('audio/');
const tag = s => typeof s === 'string' ? fixCyrillic(s).replace(/\0/g, '').trim() : '';

// Используем одинаковые поля при предварительном поиске в папке и при
// сохранении. Заполненный тег имеет приоритет над догадкой по имени файла.
export function fileCredits(name, common, sourceTrack) {
  const title=tag(common.title), artist=tag(common.artist) || tag(common.albumartist);
  if (title && artist) return {title,artist};
  const guess=fromFileName(name);
  if (sourceTrack && sourceTrack.source!=='local') return {
    title:title || sourceTrack.title || guess.title,
    artist:artist || sourceTrack.artist || (title ? '' : guess.artist),
  };
  const fallback=fileTarget(guess);
  const fields=fileTarget({
    title:title || sourceTrack?.title || fallback.title,
    artist:artist || sourceTrack?.artist || fallback.artist,
  });
  return {artist:fields.artist,title:fields.title};
}

export async function squareImage(blob, size = 600) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = Math.min(size, Math.max(img.naturalWidth, img.naturalHeight));
    const g = c.getContext('2d');
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, c.width, c.height);
    const out = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
    const s = document.createElement('canvas');
    s.width = s.height = 12;
    const sg = s.getContext('2d');
    sg.drawImage(c, 0, 0, 12, 12);
    return { blob: out, color: dominant(sg.getImageData(0, 0, 12, 12).data) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Средний цвет, в котором насыщенные пиксели весят больше серых.
function dominant(d) {
  let r = 0, g = 0, b = 0, sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const w = 8 + Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; sum += w;
  }
  return `rgb(${[r, g, b].map((x) => Math.round(x / sum)).join(' ')})`;
}

const probeDuration = (file) => new Promise((resolve) => {
  const a = new Audio(), url = URL.createObjectURL(file);
  const done = (v) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(v); };
  const timer = setTimeout(() => done(0), 5000);
  a.preload = 'metadata';
  a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0);
  a.onerror = () => done(0);
  a.src = url;
});

export async function importFiles(files, existing, { onTrack, onProgress, sourceTrack }) {
  const result = { added: 0, duplicates: 0, failed: [] };
  const online = sourceTrack && sourceTrack.source !== 'local';
  const seen = new Set(existing.map((t) => `${t.size}|${norm(t.fileName)}`));
  let done = 0;
  for (const file of files) {
    onProgress(done++, files.length, file.name);
    if (!isAudioFile(file)) { result.failed.push(file.name); continue; }
    const key = `${file.size}|${norm(file.name)}`;
    if (seen.has(key) || (online && existing.some((t) => t.onlineId === sourceTrack.id || (t.onlineFile && t.onlineFile === sourceTrack.stream)))) { result.duplicates++; continue; }
    try {
      let common = {}, duration = 0;
      try {
        const m = await parseBlob(file, { duration: false });
        common = m.common; duration = m.format.duration || 0;
      } catch { /* теги не читаются: берём название из имени файла */ }
      duration ||= await probeDuration(file);
      if (!duration) { result.failed.push(file.name); continue; }
      const pic = common.picture?.[0];
      let cover = null;
      if (pic) cover = await squareImage(new Blob([pic.data], { type: pic.format })).catch(() => null);
      const track = {
        id: crypto.randomUUID(),
        ...fileCredits(file.name, common, sourceTrack),
        ...(online && { onlineId: sourceTrack.id, sourcePage: sourceTrack.page,
          onlineFile: ['openverse','commons'].includes(sourceTrack.source) ? sourceTrack.stream : '',
          license: sourceTrack.license, licenseUrl: sourceTrack.licenseUrl, sourceArtist: sourceTrack.artist, sourceTitle: sourceTrack.title }),
        album: tag(common.album) || sourceTrack?.album || '',
        genre: tag(common.genre?.[0]) || sourceTrack?.genre || '',
        no: common.track?.no || 0,
        disc: common.disk?.no || 0,
        year: common.originalyear || common.year || sourceTrack?.year || 0,
        duration, size: file.size, fileName: file.name,
        cover: !!cover, color: cover?.color || '',
        added: Date.now(), plays: 0, skips: 0, lastPlayed: 0, liked: false,
      };
      // Копируем байты сразу: ссылка на файл из «Файлов» живёт только до закрытия приложения.
      const copy = new Blob([await file.arrayBuffer()], { type: file.type || 'audio/mpeg' });
      await db.addTrack(track, copy, cover?.blob);
      seen.add(key);
      onTrack(track);
      result.added++;
    } catch (e) {
      if (e?.name === 'QuotaExceededError') { result.full = true; break; }
      result.failed.push(file.name);
    }
  }
  onProgress(files.length, files.length, '');
  return result;
}
