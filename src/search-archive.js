import { artwork, yearNumber } from './catalog-tools.js';

// В выдаче Internet Archive одна запись может быть целым альбомом. Подбираем
// конкретные файлы по второй, более подробной карточке и сверяем её лицензию.
const ROOT = 'https://archive.org';
const LICENSES = new Map();
for (const scheme of ['http', 'https']) {
  const base = scheme + '://creativecommons.org/publicdomain/';
  LICENSES.set(base + 'zero/1.0/', 'CC0');
  LICENSES.set(base + 'mark/1.0/', 'Public domain');
}
const FILTER = [...LICENSES.keys()].map((s) => '"' + s + '"').join(' OR ');
const FORMATS = ['mp3', 'm4a', 'flac', 'wav'];
const MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', flac: 'audio/flac', wav: 'audio/wav' };
const MAX_BYTES = 100 * 1024 * 1024;
const MAX_ITEMS = 8;
const MAX_TRACKS = 16;
const text = (value) => (Array.isArray(value) ? value.join(', ') : String(value ?? '')).replace(/\s+/g, ' ').trim();
const fold = (s) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/\p{M}/gu, '');
const licenseOf = (s) => LICENSES.get(text(s).toLowerCase().replace(/\/?$/, '/'));
const fragment = /(?:^|[^\p{L}])(?:previews?|samples?|excerpts?|snippet|trailer|teaser|отрывок|фрагмент|превью)(?:$|[^\p{L}])/iu;
const restricted = (o) => ['private', 'is_dark', 'access-restricted-item', 'no_download', 'nodownload']
  .some((key) => /^(true|yes|1)$/i.test(text(o?.[key]))) || /all rights reserved|все права защищены/i.test(text(o?.rights));

function seconds(length) {
  const raw = text(length);
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(raw)) return 0;
  const n = raw.split(':').reduce((total, val) => total * 60 + Number(val), 0);
  return Number.isFinite(n) ? n : 0;
}

function tracksFrom(item, id, terms) {
  const meta = item?.metadata;
  const license = licenseOf(meta?.licenseurl);
  if (!license || meta.mediatype !== 'audio' || (meta.identifier && meta.identifier !== id)
      || restricted(item) || restricted(meta) || !Array.isArray(item.files)) return [];
  const album = text(meta.title), albumSearch = fold(album);
  if (fragment.test(album) || /\b(?:audiobooks?|podcasts?|librivoxaudio)\b|аудиокниг|подкаст/i.test([album, meta.collection].join(' '))) return [];

  const originals = new Map(item.files.filter(f => f?.name).map(f => [f.name, f]));
  const hasImage = item.files.some(f => typeof f?.name === 'string' && /\.(?:jpe?g|png)$/i.test(f.name) && !restricted(f));
  const art = hasImage ? artwork(ROOT + '/services/img/' + id) : '';
  const albumYear = yearNumber(meta.year) || yearNumber(meta.date);
  const tracks = new Map();
  for (const f of originals.values()) {
    const name = f.name;
    if (typeof name !== 'string' || /[\\\0-\x1f]/.test(name) || name.length > 1024) continue;
    const parts = name.split('/');
    if (parts.some(p => !p || p === '.' || p === '..')) continue;
    const filename = parts[parts.length - 1];
    const ext = filename.split('.').pop().toLowerCase();
    if (!FORMATS.includes(ext) || !filename.includes('.') || Number(f.size) > MAX_BYTES || String(f.size) === '0') continue;
    const original = originals.get(f.original) || f;
    if ([f, original].some(x => restricted(x) || (x.licenseurl && licenseOf(x.licenseurl) !== license))) continue;
    const stem = filename.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const artist = text(f.artist) || text(original.artist) || text(meta.creator) || text(meta.artist);
    const title = text(f.title) || text(original.title) || (/^(?:track\s*)?\d+$/i.test(stem) && album) || stem;
    if (!title || fragment.test([name, f.format, title, f.original, original.title].join(' '))) continue;
    const info = fold([title, artist, stem].join(' '));
    const context = info + ' ' + albumSearch;
    if (!terms.every(t => context.includes(t))) continue;
    const rank = terms.filter(t => info.includes(t)).length;
    const duration = seconds(f.length) || seconds(original.length);
    const year = yearNumber(f.year) || yearNumber(f.date) || yearNumber(original.year) || yearNumber(original.date) || albumYear;
    // У одного оригинала часто несколько производных кодировок. На iPhone
    // предпочитаем MP3. Идентификатор всё равно указывает на выбранный файл.
    const key = (text(f.original) || name).replace(/\.[^.]+$/, '').toLowerCase();
    const prior = tracks.get(key);
    if (prior && prior.preference <= FORMATS.indexOf(ext)) continue;
    const path = parts.map(encodeURIComponent).join('/');
    tracks.set(key, { rank, preference: FORMATS.indexOf(ext), track: {
      id: 'archive:' + id + ':' + path, source: 'archive', title, artist, art, ...(year && { year }),
      page: ROOT + '/details/' + id, stream: ROOT + '/download/' + id + '/' + path,
      duration, license, download: true, kind: 'full', filename, mime: MIME[ext],
    } });
  }
  const matches = [...tracks.values()];
  // Если заглавная песня совпадает с запросом, не выдаём все остальные
  // композиции только из-за совпадения с названием альбома.
  const direct = matches.filter(hit => hit.rank === terms.length);
  return direct.length ? direct : matches;
}

async function json(path, signal) {
  const response = await fetch(ROOT + path, { signal, mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw Object.assign(new Error('Internet Archive ' + response.status), { status: response.status });
  return response.json();
}

export async function searchArchive(query, signal) {
  if (signal?.aborted) throw signal.reason;
  const words = text(query).slice(0, 160).match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0, 12);
  if (!words?.length) return [];
  // Кавычки и операторы Lucene в названии не должны менять условия поиска.
  const terms = words.map(fold);
  const q = 'mediatype:audio AND licenseurl:(' + FILTER + ') AND NOT collection:(librivoxaudio OR podcasts) AND '
    + words.map(w => '"' + w + '"').join(' AND ');
  const params = new URLSearchParams({ q, 'fl[]': 'identifier', rows: MAX_ITEMS, output: 'json' });
  const result = await json('/advancedsearch.php?' + params, signal);
  const docs = result?.response?.docs;
  if (!Array.isArray(docs)) throw new Error('Internet Archive не вернул список записей');
  const ids = [...new Set(docs.map(d => d?.identifier)
    .filter(id => typeof id === 'string' && /^[a-z0-9][a-z0-9._-]{0,99}$/i.test(id)))].slice(0, MAX_ITEMS);
  const groups = [];
  let next = 0, error, limited = false;
  async function worker() {
    while (next < ids.length && !limited) {
      if (signal?.aborted) throw signal.reason;
      const i = next++, id = ids[i];
      try {
        const item = await json('/metadata/' + id, signal);
        groups[i] = tracksFrom(item, id, terms);
      } catch (e) {
        if (signal?.aborted) throw signal.reason;
        if (e?.status === 429) limited = true;
        error = e;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));
  if (signal?.aborted) throw signal.reason;
  const hits = groups.flat();
  if (!hits.length && error) throw error;
  return hits.sort((a, b) => b.rank - a.rank).slice(0, MAX_TRACKS).map(hit => hit.track);
}
