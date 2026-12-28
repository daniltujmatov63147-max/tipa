// Вся музыка одним списком: файлы с устройства и песни из перенесённых плейлистов и «Онлайн», которых файлом нет.
import { S, library, onChange } from './store.js';
import { collect, embedFromLink } from './playlist-model.js';
import { playlistEntry } from './online-plan.js';
import { savedOnline, savedHere } from './discovery.js';
import { playOnline } from './web-player.js';
import * as player from './player.js';

let turn = 0, memo = {};
onChange(() => { turn++; });

export function onlineSongs() {
  const key = [turn, S.tracks, S.playlists, S.onlineTracks];
  if (!memo.key || key.some((x, i) => x !== memo.key[i])) {
    memo = { key, list: collect(library(), S.playlists, savedOnline().filter((t) => !savedHere(t))) };
  }
  return memo.list;
}

const entryOf = (t) => (t.online ? { ...(t.entry || playlistEntry(t, embedFromLink(t))), key: t.id } : playlistEntry({ key: t.id }, null, t));

// Онлайн-песня играет в плеере Hollow, рядом стоящие файлы идут в той же очереди.
export function playSong(t, rows, title) {
  if (!t.online) return player.play(rows.filter((x) => !x.online).map((x) => x.id), { startId: t.id, title });
  const list = rows.map(entryOf);
  playOnline(list[rows.indexOf(t)], list, title, true);
}
