import * as db from './db.js';
import { S, emit, toast, library, saveAlbum, saveKv, dropCover, updateTrack } from './store.js';
import { importFiles } from './import.js';
import { fetchNews, followed } from './news.js';
import * as player from './player.js';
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
  db.del('kv', `bass:${t.id}`).catch(() => {});
  dropCover(t.id);
  toast(`«${t.title}» удалён`);
}

export function setTheme(theme) {
  S.theme = theme;
  applyTheme();
  saveKv('theme');
  emit();
}

const systemDark = matchMedia('(prefers-color-scheme: dark)');
export function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'system' && systemDark.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#34105a' : '#f2ecfb';
  try { localStorage.setItem('theme', S.theme); } catch { /* приватный режим */ }
}
systemDark.addEventListener('change', applyTheme);

let eqTimer;
export function setEq(patch) {
  S.eq = { ...S.eq, ...patch };
  emit();
  clearTimeout(eqTimer);
  eqTimer = setTimeout(() => { saveKv('eq'); player.eqChanged(); }, 350);
}

export async function refreshNews(force) {
  if (S.newsBusy || !S.ready) return;
  const artists = followed(library(), S.news.follow, S.news.muted);
  if (!artists.length) { S.news = { ...S.news, items: [] }; emit(); return; }
  if (!force && Date.now() - S.news.at < 12 * 3600e3) return;
  S.newsBusy = { done: 0, total: artists.length };
  S.newsError = false;
  emit();
  try {
    const items = await fetchNews(artists, (done, total) => { S.newsBusy = { done, total }; emit(); });
    const known = new Set(S.news.items.map((i) => i.id));
    // Старые релизы только что добавленного исполнителя новыми не считаем.
    const before = new Set(S.news.checked || []);
    const unseen = new Set(S.news.unseen || []);
    for (const i of items) if (!known.has(i.id) && before.has(i.artist.toLowerCase())) unseen.add(i.id);
    S.news = { ...S.news, items, at: Date.now(), checked: artists.map((a) => a.name.toLowerCase()), unseen: [...unseen].filter((id) => items.some((i) => i.id === id)) };
    saveKv('news');
  } catch {
    S.newsError = true;
  }
  S.newsBusy = null;
  emit();
}

export function follow(name) {
  name = name.trim();
  if (!name) return;
  const same = (x) => x.toLowerCase() !== name.toLowerCase();
  S.news = { ...S.news, follow: [...S.news.follow.filter(same), name], muted: S.news.muted.filter(same) };
  saveKv('news');
  refreshNews(true);
}
export function unfollow(name) {
  const same = (x) => x.toLowerCase() !== name.toLowerCase();
  S.news = {
    ...S.news,
    follow: S.news.follow.filter(same),
    muted: [...S.news.muted.filter(same), name],
    items: S.news.items.filter((i) => same(i.artist)),
  };
  saveKv('news');
  emit();
}
