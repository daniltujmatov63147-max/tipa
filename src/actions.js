import * as db from './db.js';
import { S, emit, toast, library, saveAlbum, saveKv, dropCover, updateTrack, changed, forgetHere } from './store.js';
import { importFiles } from './import.js';
import { refreshFeed } from './feed.js';
import * as player from './player.js';
import { keepSound } from './devices.js';
import { forgetLyrics } from './lyrics.js';
import { learnMoods } from './mood.js';
import { fileKey } from './sync.js';
import { plural } from './text.js';

export const tracksWord = (n) => plural(n, 'трек', 'трека', 'треков');

export async function addFiles(fileList, albumId, sourceTrack) {
  const files = [...fileList];
  if (!files.length) return { busy: true };
  if (S.importing) { toast('Подожди, ещё добавляются прошлые файлы'); return { busy: true }; }
  navigator.storage?.persist?.().catch(() => {});
  const ids = [];
  S.importing = { done: 0, total: files.length, name: '' };
  emit();
  try {
    const r = await importFiles(files, library(), {
      sourceTrack,
      onTrack: (t) => { ids.push(t.id); S.tracks = new Map([[t.id, t], ...S.tracks]); S.gone = S.gone.filter((k) => k !== fileKey(t)); changed(); emit(); },
      onProgress: (done, total, name) => { S.importing = { done, total, name }; emit(); },
    });
    if (albumId && ids.length) addToAlbum(albumId, ids, true);
    const parts = [];
    if (r.added) parts.push(`Добавлено: ${tracksWord(r.added)}`);
    if (r.duplicates) parts.push(`уже были: ${r.duplicates}`);
    if (r.failed.length) parts.push(r.failed.length === 1 ? `не подошёл «${r.failed[0]}»` : `не подошли: ${r.failed.length}`);
    if (r.full) parts.push('место кончилось');
    toast(parts.join(', ') || 'Ничего не добавлено');
    return { ...r, ids };
  } catch {
    toast('Не получилось добавить файлы. Попробуй ещё раз');
    return { failed: files.map((f) => f.name) };
  } finally {
    S.importing = null;
    saveKv('gone');
    learnMoods();
    emit();
  }
}

export function like(t) { updateTrack(t.id, { liked: !t.liked, at: Date.now() }); }

// Если приложение ошиблось, настроение можно поставить самому. Повторное нажатие возвращает его выбор.
export function setFeel(t, feel) { updateTrack(t.id, { feel: t.feel === feel ? '' : feel, at: Date.now() }); }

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
  for (const a of S.albums) if (a.ids.includes(t.id)) saveAlbum({ ...a, ids: a.ids.filter((x) => x !== t.id) }, true);
  forgetHere(fileKey(t));
  emit();
  await db.removeTrack(t.id);
  for (const k of ['wave', 'bars']) db.del('kv', `${k}:${t.id}`).catch(() => {});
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

export function setTabs(tabs) {
  S.tabs = tabs;
  saveKv('tabs');
  emit();
}

export function setSide(part) {
  S.side = { ...S.side, ...part };
  saveKv('side');
  emit();
}

export function setLook(look) {
  S.look = look;
  saveKv('look');
  emit();
}

export function setRoom(room) {
  S.room = room;
  saveKv('room');
  emit();
}

export function setStill(still) {
  S.still = still;
  saveKv('still');
  emit();
}

let volumeTimer;
export function setVolume(volume, done) {
  S.volume = Math.max(0, Math.min(1, volume));
  S.onlinePlayer?.volume?.();
  if (player.LIVE_VOLUME) player.applyVolume();
  clearTimeout(volumeTimer);
  volumeTimer = setTimeout(() => { saveKv('volume'); keepSound(); if (!player.LIVE_VOLUME) player.applyVolume(); }, done ? 0 : 250);
  emit();
}

let eqTimer;
export function setEq(patch) {
  S.eq = { ...S.eq, ...patch };
  emit();
  clearTimeout(eqTimer);
  eqTimer = setTimeout(() => { saveKv('eq'); keepSound(); player.eqChanged(); }, 350);
}
// Звучание одной песни. null возвращает общее.
export function setTrackEq(t, gains) {
  updateTrack(t.id, { eq: gains, at: Date.now() });
  clearTimeout(eqTimer);
  eqTimer = setTimeout(player.eqChanged, 350);
}
let fadeTimer;
export function setFade(sec) {
  S.fade = Math.max(0, Math.min(12, Math.round(sec)));
  emit();
  clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => { saveKv('fade'); keepSound(); player.soundChanged(); }, 400);
}
export function setLevel(on) {
  S.level = on;
  saveKv('level');
  keepSound();
  player.soundChanged();
  emit();
}

export function follow(name) {
  name = name.trim();
  if (!name) return;
  const same = (x) => x.toLowerCase() !== name.toLowerCase();
  S.news = { ...S.news, at: Date.now(), follow: [...S.news.follow.filter(same), name], muted: S.news.muted.filter(same) };
  saveKv('news');
  changed();
  emit();
  refreshFeed();
}
export function unfollow(name) {
  const same = (x) => x.toLowerCase() !== name.toLowerCase();
  S.news = {
    ...S.news,
    follow: S.news.follow.filter(same),
    muted: [...S.news.muted.filter(same), name],
    at: Date.now(),
  };
  changed();
  saveKv('news');
  emit();
}
