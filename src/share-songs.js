// Песня для друга: только название, исполнитель, длина и открытая ссылка. Сам файл никуда не уходит.
import { cleanTrack } from './playlist-model.js';

export function songOf(t) {
  if (!t) return null;
  return cleanTrack({ title: t.title, artist: t.artist, duration: Math.round(t.duration || 0), url: t.url || t.entry?.page || (t.source ? t.page : '') || '' });
}
