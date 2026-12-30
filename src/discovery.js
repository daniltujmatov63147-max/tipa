import { notePlayed } from './journal.js';
import { S, emit, toast, saveKv, changed, forgetHere } from './store.js';
import * as db from './db.js';
import { addFiles } from './actions.js';
import * as player from './player.js';
import { stopPreview } from './preview.js';
import { createSearch, available, heardSeconds, SOURCES, FILES, givesFiles, pasted, interleave, validTrack, downloadable, fingerprint, listened, fetchRecording } from './search-core.js';

import { otherQueries, matchQuality, sameRecording, wantedFromQuery } from './catalog-tools.js';
import { fromFileName } from './text.js';
import { appleReady } from './apple-player.js';
import { localYouTube } from './youtube-library.js';
import { describeYouTube } from './search-youtube.js';
import { lookupApple } from './search-catalog.js';
import { deezer } from './news.js';
import { attachMotion } from './online-motion.js';

let generation = 0, request;
async function describe(t,signal) {
  if (t.source==='youtube') return describeYouTube(t,signal);
  if (t.source==='apple') return lookupApple(t,signal);
  if (t.source!=='deezer') return null;
  const id=t.id.slice(7);
  const x=await deezer('track/'+id);
  if (String(x?.id)!==id || typeof x.title!=='string' || typeof x.artist?.name!=='string') return null;
  return {...t,title:x.title.trim().slice(0,300),artist:x.artist.name.trim().slice(0,300),
    duration:Number.isFinite(x.duration)?x.duration:0};
}
const emptySearch = () => ({
  text:'', query:'', filter:'all', shorter:'', wanted:null, tried:[], direct:false,
  sources:[], groups:{}, localVideos:[], pending:[], problem:'',
});
export const view = { ...emptySearch(), recent: [], writing: false };
export const hasSearch = () => !!(view.query || view.text.trim() || view.problem || view.filter!=='all');

export function resetSearch() {
  // Поздние ответы не должны возвращать результаты поверх списка жанров.
  ++generation;
  request?.abort();
  request=null;
  Object.assign(view,emptySearch());
  emit();
}

const lookup = createSearch();
// Для поиска по названию Apple Music участвует только после входа с подпиской.
// Явную ссылку и уже сохранённые записи по-прежнему можно открыть.
const choose = filter => (filter === 'files' ? FILES.filter(givesFiles) : filter === 'all' ? SOURCES : [filter])
  .filter(key=>available(key) && (key!=='apple' || appleReady()));
export const nameFor = t => [t.artist, t.title].filter(Boolean).join(' ').slice(0, 160);
export const savedOnline = () => S.onlineTracks.filter(validTrack);
export const savedHere = t => [...S.tracks.values()].find(x => x.onlineId === t.id || (x.onlineFile && x.onlineFile === t.stream));

export function videos() {
  const show=view.direct || ['all','youtube'].includes(view.filter);
  const remote=show ? view.groups.youtube?.tracks || [] : [];
  const ids=new Set(remote.map(t=>t.id));
  const local=show && !view.direct ? view.localVideos.filter(t=>!ids.has(t.id)) : [];
  return {remote,local};
}

export function results() {
  const keys=view.sources.filter(k=>k!=='youtube' && (view.direct || choose(view.filter).includes(k)));
  const list=interleave(keys.map(k=>view.groups[k]?.tracks || []));
  if (view.wanted) {
    const score=t=>matchQuality(t,view.wanted)+(sameRecording(t,view.wanted)?10:0);
    list.sort((a,b)=>score(b)-score(a));
  }
  const {remote,local}=videos();
  return [...remote,...local,...list];
}

export async function search(input, filter = 'all', shorter = '', wanted = null) {
  if (!input.trim()) return resetSearch();
  const turn = ++generation;
  request?.abort();
  request=new AbortController();
  const { signal }=request;
  if (!available(filter)) filter = 'all';
  const q = input.trim().replace(/\s+/g, ' ');
  const link = pasted(q);
  if (!link && !wanted && filter === 'files' && view.query === q) {
    wanted = wantedFromQuery(results(),q);
    if (wanted) shorter = wanted.title;
  }
  const keys = link ? link.map(t => t.source) : choose(filter);
  const problem = link && !link.length ? 'Вставь ссылку на трек YouTube Music, YouTube, Apple Music или Deezer. Для других площадок введи название песни.' :
    !link && q.length > 160 ? 'Сократи запрос до 160 символов.' :
    !link && !navigator.onLine ? 'Нет сети. Скачанные треки доступны в медиатеке.' : '';
  const localVideos=!link && !problem && ['all','youtube'].includes(filter) ? localYouTube(q,S.playlists,S.onlineTracks) : [];
  Object.assign(view, { query: q, direct:!!link, localVideos, text: q, shorter, wanted, tried: [], problem, filter: link ? 'all' : filter, sources: problem ? [] : keys, groups: {}, pending: [] });
  if (link?.length) view.groups[link[0].source] = { tracks: link };
  if (!problem && !link) {
    view.pending = [...keys];
    view.recent = [q, ...view.recent.filter(x => x !== q)].slice(0, 5);
  }
  emit();
  if (link?.length && navigator.onLine) {
    try {
      const song=await describe(link[0],signal);
      if (turn===generation && validTrack(song)) {
        view.groups[song.source]={tracks:[song]};
        emit();
      }
    } catch { /* Сама ссылка работает и без данных о записи. */ }
    if (turn!==generation) return;
  }
  const alternate = !problem && !link && filter === 'files' ? otherQueries(q, shorter) : [];
  let active = [...view.pending];
  for (const term of [q, ...alternate]) {
    if (turn !== generation) return;
    if (term !== q) {
      // Не тратим лимит неработающих площадок. Сохраняем удачные результаты.
      active = active.filter(key => !view.groups[key]?.error);
      if (!active.length) return;
      view.tried.push(term);
      view.pending = [...active];
      emit();
    }
    await lookup(term, active, (key, result) => {
      if (turn!==generation) return;
      const first = view.groups[key]?.tracks || [];
      if (wanted?.exclude) result.tracks=result.tracks.filter(t=>t.stream!==wanted.exclude);
      view.groups[key] = { tracks: interleave([[...first, ...result.tracks]]), error: result.error, reason:result.reason };
      view.pending = view.pending.filter(k => k !== key);
      emit();
    },signal,wanted && {artist:wanted.artist, title:wanted.title, duration:wanted.duration});
    if (turn !== generation || view.filter !== filter || !alternate.length) return;
    if (results().some(t => !wanted || sameRecording(t,wanted))) return;
  }
}

export function filterBy(filter) {
  if (view.problem || !view.query || pasted(view.query) || view.query !== view.text.trim()) {
    if (view.text.trim() && view.text.trim() !== view.query) return search(view.text, filter);
    view.filter = filter;
    emit();
    return;
  }
  if (filter === 'files' || view.wanted || choose(filter).some(key => !view.sources.includes(key))) return search(view.query, filter);
  view.filter = filter;
  emit();
}

export async function toggleSave(t) {
  if (view.writing || !validTrack(t)) return;
  const list = savedOnline(), had = list.some(x => x.id === t.id);
  const next = had ? list.filter(x => x.id !== t.id) : [{...t, added:Date.now()}, ...list];
  view.writing = true;
  emit();
  try {
    await db.put('kv', 'onlineTracks', next);
    S.onlineTracks = next;
    if (had) forgetHere(t.id);
    else if (S.gone.includes(t.id)) { S.gone = S.gone.filter(k => k !== t.id); saveKv('gone'); }
    changed();
    toast(had ? 'Ссылка удалена из медиатеки' : 'Сохранено в «Медиатека → Онлайн»');
  } catch { toast('Не удалось обновить медиатеку. Проверь свободное место.'); }
  finally { view.writing = false; emit(); }
}

function closePlayer() {
  const p = S.onlinePlayer;
  if (!p) return;
  if (p.native) return p.close();
  S.onlinePlayer = null;
  p.motion?.stop();
  if (p.file) URL.revokeObjectURL(p.track.stream);
  if (p.audio) {
    p.audio.pause();
    p.audio.removeAttribute('src');
    p.audio.load();
    p.audio.remove();
  }
  emit();
}

function playError(p) {
  if (S.onlinePlayer !== p) return;
  p.motion?.stop();
  p.playing = false;
  p.heard = '';
  p.problem = 'Запись не открылась. Попробуй другую версию или открой сайт источника.';
  emit();
}

export function previewOwn(file, metadata) {
  if (!file) return;
  if (!(file instanceof File) || !file.size || !(/^audio\//i.test(file.type) || /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|aiff?|alac|caf|mp4)$/i.test(file.name)))
    return toast('Выбери аудиофайл.');
  const track = { ...fromFileName(file.name), ...(metadata && {title:metadata.title,artist:metadata.artist}), source:'local', id:'local:' + crypto.randomUUID(),
    kind:'full', stream:URL.createObjectURL(file), filename:file.name, license:'' };
  startListening(track, file);
  return track;
}

export function listen(t) {
  if (validTrack(t) && t.kind!=='stream') startListening(t);
}

function startListening(t, file) {
  const prev = S.onlinePlayer;
  if (!prev?.native && prev?.track.id === t.id && prev.track.stream === t.stream && !prev.problem) {
    if (!prev.audio) return;
    if (prev.audio.paused) prev.audio.play().catch(() => playError(prev));
    else prev.audio.pause();
    return;
  }
  closePlayer();
  stopPreview();
  player.pauseForOnline();
  const p = S.onlinePlayer = { track: t, file, close: closePlayer, heard: '', problem: '', playing: false };
  emit();
  if (t.kind === 'embed') return;
  const audio = p.audio = new Audio();
  attachMotion(p);
  audio.controls = true;
  audio.setAttribute('playsinline', '');
  audio.setAttribute('controlslist', 'nodownload');
  audio.setAttribute('aria-label', t.title);
  audio.preload = 'none';
  const update = () => {
    if (S.onlinePlayer !== p) return;
    const playing = !audio.paused && !audio.ended;
    const secs = heardSeconds(audio,t);
    const ready = !p.heard && !p.problem && (file ? secs >= 1 || (audio.ended && secs > 0) : listened(audio,t));
    // TimeRanges содержит и предыдущие повторы той же записи. После конца
    // измеряем новое воспроизведение отдельно, исключая перемотки и паузы.
    if (p.replay) {
      const elapsed = audio.currentTime - p.at;
      if (p.playing && elapsed > 0 && elapsed < 1.5 && !audio.seeking && !audio.muted && audio.volume > 0) p.replaySeconds += elapsed;
      p.at = audio.currentTime;
    }
    const played = p.replay ? p.replaySeconds : secs;
    if (!file && !p.counted && audio.duration > 0 && played >= Math.min(240, audio.duration / 2)) {
      p.counted = true;
      S.onlineStats[t.id] = {plays:(S.onlineStats[t.id]?.plays || 0) + 1, lastPlayed:Date.now()};
      saveKv('onlineStats');
      notePlayed(t);
      emit();
    }
    if (ready || p.playing !== playing) {
      p.playing = playing;
      if (ready) p.heard = fingerprint(t);
      emit();
    }
  };
  for (const e of ['playing', 'pause', 'timeupdate', 'ended']) audio.addEventListener(e, update);
  audio.addEventListener('ended', () => {
    Object.assign(p,{counted:false, replay:true, at:0, replaySeconds:0});
  });
  audio.addEventListener('seeked', () => { p.at = audio.currentTime; });
  let attempt = 0;
  const start = () => {
    const n = ++attempt;
    audio.src = t.stream;
    audio.play().catch(e => {
      if (attempt === n && !['NotAllowedError','AbortError','NotSupportedError'].includes(e.name)) playError(p);
    });
  };
  audio.addEventListener('error', () => {
    if (S.onlinePlayer !== p) return;
    if (!p.file && attempt === 1 && audio.crossOrigin === 'anonymous') {
      p.motion?.stop();
      audio.removeAttribute('crossorigin');
      start();
    } else playError(p);
  });
  start();
}

const issue = {
  size: 'Файл больше 100 МБ. Выбери другую запись.',
  incomplete: 'Файл получен не целиком. Попробуй ещё раз.',
  invalid: 'Источник не вернул аудиофайл.',
  preview: 'Сначала послушай эту запись.',
  unavailable: 'Источник не дал доступ к этому файлу.',
  full: 'Не хватает места для сохранения.',
  busy: 'Дождись завершения импорта.',
  timeout: 'Источник не ответил вовремя. Повтори загрузку.',
};

export async function download(p) {
  if (S.transfer || !p || p !== S.onlinePlayer || p.saved || (!p.file && !downloadable(p.track)) || p.heard !== fingerprint(p.track) || savedHere(p.track)) return;
  if (S.importing) return toast(issue.busy);
  const ac = new AbortController();
  const job = S.transfer = { track: p.track, size: 0, total: 0, cancel: () => ac.abort() };
  p.saveError = '';
  p.saveCancelled = false;
  p.saveFailure = '';
  emit();
  let timer;
  const reset = () => { clearTimeout(timer); timer = setTimeout(() => ac.abort('timeout'), 45000); };
  reset();
  navigator.storage?.persist?.().catch(() => {});
  try {
    const file = p.file || await fetchRecording(p.track, p.heard, ac.signal, (size, total) => {
      reset();
      Object.assign(job, { size, total });
      emit();
    });
    if (ac.signal.aborted) throw new Error('cancel');
    clearTimeout(timer);
    job.cancel = null;
    emit();
    const result = await addFiles([file], null, p.track);
    if (result.busy) throw new Error('busy');
    if (result.full) throw new Error('full');
    if (p.file && (result.added || result.duplicates)) p.saved = true;
    if (result.added) {
      toast('Скачано в «Медиатека → Треки»');
    } else if (!result.duplicates) throw new Error('invalid');
    return result;
  } catch (e) {
    if (ac.signal.aborted && ac.signal.reason !== 'timeout') {
      p.saveCancelled = true;
      toast('Загрузка отменена');
    }
    else {
      p.saveFailure = ac.signal.aborted ? 'timeout' : e.message;
      p.saveError = issue[p.saveFailure] || 'Скачать не удалось. Проверь сеть или выбери другой источник.';
      if (S.onlinePlayer !== p) toast(p.saveError);
    }
  } finally { clearTimeout(timer); S.transfer = null; emit(); }
}

player.audio.addEventListener('playing', () => {
  if (player.audio.src.startsWith('blob:')) closePlayer();
});
