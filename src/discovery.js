import { S, emit, toast } from './store.js';
import * as db from './db.js';
import { addFiles } from './actions.js';
import * as player from './player.js';
import { stopPreview } from './preview.js';
import { createSearch, SOURCES, FILES, pasted, interleave, validTrack, downloadable, fingerprint, listened, fetchRecording } from './search-core.js';

export const view = { text: '', query: '', filter: 'all', sources: [], groups: {}, pending: [], problem: '', recent: [], writing: false };
const lookup = createSearch();
const choose = (filter) => filter === 'files' ? FILES : filter === 'all' ? SOURCES : [filter];
export const nameFor = t => [t.artist, t.title].filter(Boolean).join(' ').slice(0, 160);
export const savedOnline = () => S.onlineTracks.filter(validTrack);
export const savedHere = t => [...S.tracks.values()].find(x => x.onlineId === t.id);

export function results() {
  const keys = view.sources.filter(k => choose(view.filter).includes(k) || k === 'deezer');
  return interleave(keys.map(k => view.groups[k]?.tracks || []));
}

export function search(input, filter = 'all', shorter = '') {
  const q = input.trim().replace(/\s+/g, ' ');
  const link = pasted(q);
  const keys = link ? link.map(t => t.source) : choose(filter);
  const problem = !q ? 'Введи название песни или исполнителя.' :
    link && !link.length ? 'Здесь можно вставить ссылку на трек из Apple Music или Deezer. Для других площадок введи название песни.' :
    !link && q.length > 160 ? 'Сократи запрос до 160 символов.' :
    !link && !navigator.onLine ? 'Нет сети. Скачанные треки доступны в медиатеке.' : '';
  Object.assign(view, { query: q, text: q, shorter, problem, filter: link ? 'all' : filter, sources: problem ? [] : keys, groups: {}, pending: [] });
  if (link?.length) view.groups[link[0].source] = { tracks: link };
  if (!problem && !link) {
    view.pending = [...keys];
    view.recent = [q, ...view.recent.filter(x => x !== q)].slice(0, 5);
  }
  emit();
  return lookup(q, [...view.pending], (key, result) => {
    view.groups[key] = result;
    view.pending = view.pending.filter(k => k !== key);
    emit();
  });
}

export function filterBy(filter) {
  if (view.problem || !view.query || pasted(view.query) || view.query !== view.text.trim()) {
    if (view.text.trim() && view.text.trim() !== view.query) return search(view.text, filter);
    view.filter = filter;
    emit();
    return;
  }
  if (choose(filter).some(key => !view.sources.includes(key))) return search(view.query, filter);
  view.filter = filter;
  emit();
}

export async function toggleSave(t) {
  if (view.writing || !validTrack(t)) return;
  const list = savedOnline(), had = list.some(x => x.id === t.id);
  const next = had ? list.filter(x => x.id !== t.id) : [t, ...list];
  view.writing = true;
  emit();
  try {
    await db.put('kv', 'onlineTracks', next);
    S.onlineTracks = next;
    toast(had ? 'Ссылка удалена из медиатеки' : 'Сохранено в «Медиатека → Онлайн»');
  } catch { toast('Не удалось обновить медиатеку. Проверь свободное место.'); }
  finally { view.writing = false; emit(); }
}

function closePlayer() {
  const p = S.onlinePlayer;
  if (!p) return;
  S.onlinePlayer = null;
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
  p.heard = '';
  p.problem = 'Запись не открылась. Попробуй другую версию или открой сайт источника.';
  emit();
}

export function listen(t) {
  if (!validTrack(t)) return;
  const prev = S.onlinePlayer;
  if (prev?.track.id === t.id && prev.track.stream === t.stream && !prev.problem) {
    if (!prev.audio) return;
    if (prev.audio.paused) prev.audio.play().catch(() => playError(prev));
    else prev.audio.pause();
    return;
  }
  closePlayer();
  stopPreview();
  player.pauseForOnline();
  const p = S.onlinePlayer = { track: t, close: closePlayer, heard: '', problem: '', playing: false };
  emit();
  if (t.kind === 'embed') return;
  const audio = p.audio = new Audio();
  audio.controls = true;
  audio.setAttribute('playsinline', '');
  audio.setAttribute('controlslist', 'nodownload');
  audio.setAttribute('aria-label', t.title);
  audio.preload = 'none';
  const update = () => {
    if (S.onlinePlayer !== p) return;
    const playing = !audio.paused && !audio.ended;
    const ready = !p.heard && listened(audio, t);
    if (ready || p.playing !== playing) {
      p.playing = playing;
      if (ready) p.heard = fingerprint(t);
      emit();
    }
  };
  for (const e of ['playing', 'pause', 'timeupdate', 'ended']) audio.addEventListener(e, update);
  audio.addEventListener('error', () => playError(p));
  audio.src = t.stream;
  audio.play().catch(e => {
    if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') playError(p);
  });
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
  if (S.transfer || !p || p !== S.onlinePlayer || !downloadable(p.track) || p.heard !== fingerprint(p.track) || savedHere(p.track)) return;
  if (S.importing) return toast(issue.busy);
  const ac = new AbortController();
  const job = S.transfer = { track: p.track, size: 0, total: 0, cancel: () => ac.abort() };
  p.saveError = '';
  emit();
  let timer;
  const reset = () => { clearTimeout(timer); timer = setTimeout(() => ac.abort('timeout'), 45000); };
  reset();
  navigator.storage?.persist?.().catch(() => {});
  try {
    const file = await fetchRecording(p.track, p.heard, ac.signal, (size, total) => {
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
    if (result.added) {
      toast('Скачано в «Медиатека → Треки»');
    } else if (!result.duplicates) throw new Error('invalid');
  } catch (e) {
    if (ac.signal.aborted && ac.signal.reason !== 'timeout') toast('Загрузка отменена');
    else {
      p.saveError = issue[ac.signal.aborted ? 'timeout' : e.message] || 'Скачать не удалось. Проверь сеть или выбери другой источник.';
      if (S.onlinePlayer !== p) toast(p.saveError);
    }
  } finally { clearTimeout(timer); S.transfer = null; emit(); }
}

player.audio.addEventListener('playing', () => {
  if (player.audio.src.startsWith('blob:')) closePlayer();
});
