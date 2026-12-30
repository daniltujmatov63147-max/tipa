// Теги файла. Названия полей в music-metadata знает только этот файл.
import { parseBlob } from 'music-metadata';
import * as db from './db.js';
import { S, updateTrack } from './store.js';
import { fixCyrillic } from './text.js';

export const V = 1;
export const tag = (s) => (typeof s === 'string' ? fixCyrillic(s).replace(/\0/g, '').trim() : '');

export const fieldsOf = (c) => ({
  title: tag(c.title), artist: tag(c.artist) || tag(c.albumArtist), album: tag(c.album),
  genre: (c.genres || []).map(tag).find(Boolean) || '',
  no: c.trackNumber || 0, disc: c.discNumber || 0, year: c.originalYear || c.year || 0, picture: c.picture?.[0],
});
export async function readTags(blob, options = {}) {
  const m = await parseBlob(blob, { duration: false, ...options });
  return { ...fieldsOf(m.common), duration: m.format.duration || 0 };
}

// Что добавить уже загруженной песне. Правки человека и заполненные поля не трогаем.
export function fill(t, f) {
  const patch = { tags: V };
  for (const k of ['genre', 'no', 'disc']) if (!t[k] && f[k]) patch[k] = f[k];
  if (!t.at && !t.artist && f.artist) patch.artist = f.artist;
  if (f.year && (!t.year || f.year < t.year)) patch.year = f.year; // у переизданий важен год самой песни
  return patch;
}
// До 30.12.2026 жанр и номера песен из тегов не сохранялись. Перечитываем файлы один раз, по одному.
let running = false;
export async function rereadTags() {
  if (running) return;
  running = true;
  for (const { id } of [...S.tracks.values()].filter((t) => t.tags !== V)) {
    while (S.importing || S.loading) await new Promise((r) => setTimeout(r, 1500));
    const blob = await db.get('files', id).catch(() => null);
    if (!blob) continue;
    const f = await readTags(blob).catch(() => ({})), t = S.tracks.get(id);
    if (t) updateTrack(id, fill(t, f));
    await new Promise((r) => setTimeout(r, 40));
  }
  running = false;
}
