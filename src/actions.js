import * as db from './db.js';
import { S, emit, toast, library, saveAlbum, saveKv, dropCover, updateTrack } from './store.js';
import { importFiles } from './import.js';
import { refreshFeed } from './feed.js';
import * as player from './player.js';
import { forgetLyrics } from './lyrics.js';
import { plural } from './text.js';

export const tracksWord = (n) => plural(n, 'трек', 'трека', 'треков');

export async function addFiles(fileList, albumId) {
  const files = [...fileList];
  if (!files.length || S.importing) return;
  navigator.storage?.persist?.().catch(() => {});
  const ids = [];
  S.importing = { done: 0, total: files.length, name: '' };
  emit();
  try {
    const r = await importFiles(files, library(), {
      onTrack: (t) => { ids.push(t.id); S.tracks = new Map([[t.id, t], ...S.tracks]); emit(); },
      onProgress: (done, total, name) => { S.importing = { done, total, name }; emit(); },
    });
    if (albumId && ids.length) addToAlbum(albumId, ids, true);
    const parts = [];
    if (r.added) parts.push(`Добавлено: ${tracksWord(r.added)}`);
    if (r.duplicates) parts.push(`уже были: ${r.duplicates}`);
    if (r.failed.length) parts.push(`не подошли: ${r.failed.length}`);
    if (r.full) parts.push('на телефоне кончилось место');
    toast(parts.join(', ') || 'Ничего не добавлено');
  } catch {
    toast('Не получилось добавить файлы. Попробуй ещё раз');
  } finally {
    S.importing = null;
    emit();
  }
}

export function like(t) { updateTrack(t.id, { liked: !t.liked }); }

export function newAlbum(name, ids = []) {
  const album = { id: crypto.randomUUID(), name: name.trim() || 'Новый альбом', ids, cover: 0, created: Date.now() };
  saveAlbum(album);
  return album;
}

export function addToAlbum(albumId, ids, quiet) {
  const a = S.albums.find((x) => x.id === albumId);
  if (!a) return;
  const fresh = ids.filter((id) => !a.ids.includes(id));
  if (fresh.length) saveAlbum({ ...a, ids: [...a.ids, ...fresh] });
  if (!quiet) toast(fresh.length ? `Добавлено в «${a.name}»` : `Уже есть в «${a.name}»`);
}

export async function deleteTrack(t) {
  player.forget(t.id);
  S.tracks.delete(t.id);
  S.tracks = new Map(S.tracks);
  for (const a of S.albums) if (a.ids.includes(t.id)) saveAlbum({ ...a, ids: a.ids.filter((x) => x !== t.id) });
  emit();
  await db.removeTrack(t.id);
  db.del('kv', `wave:${t.id}`).catch(() => {});
  forgetLyrics(t.id);
  dropCover(t.id);
  toast(`«${t.title}» удалён`);
}

export function setTheme(theme) {
  S.theme = theme;
  try { localStorage.setItem('theme', theme); } catch { /* приватный режим */ }
  saveKv('theme');
  emit();
}
export function setTint(tint) {
  S.tint = tint;
  saveKv('tint');
  emit();
}

export function setStill(still) {
  S.still = still;
  saveKv('still');
  emit();
}

let eqTimer;
export function setEq(patch) {
  S.eq = { ...S.eq, ...patch };
  emit();
  clearTimeout(eqTimer);
  eqTimer = setTimeout(() => { saveKv('eq'); player.eqChanged(); }, 350);
}

export function follow(name) {
  name = name.trim();
  if (!name) return;
  const same = (x) => x.toLowerCase() !== name.toLowerCase();
  S.news = { ...S.news, follow: [...S.news.follow.filter(same), name], muted: S.news.muted.filter(same) };
  saveKv('news');
  emit();
  refreshFeed();
}
export function unfollow(name) {
  const same = (x) => x.toLowerCase() !== name.toLowerCase();
  S.news = {
    ...S.news,
    follow: S.news.follow.filter(same),
    muted: [...S.news.muted.filter(same), name],
  };
  saveKv('news');
  emit();
}
