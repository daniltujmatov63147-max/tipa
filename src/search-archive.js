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
const identifier = /^[a-z0-9][a-z0-9._-]{0,99}$/i;
const text = (value) => (Array.isArray(value) ? value.join(', ') : String(value ?? '')).replace(/\s+/g, ' ').trim();
const fold = (s) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/\p{M}/gu, '');
const licenseOf = (s) => LICENSES.get(text(s).toLowerCase().replace(/\/?$/, '/'));
const fragment = /(?:^|[^\p{L}])(?:previews?|samples?|excerpts?|snippet|trailer|teaser|отрывок|фрагмент|превью)(?:$|[^\p{L}])/iu;
const restricted = (o) => ['private', 'is_private', 'is_dark', 'access-restricted-item', 'restricted',
  'access_restricted', 'no_download', 'nodownload', 'requires_login', 'withdrawn', 'is_preview', 'preview']
  .some(key => [o?.[key]].flat().some(flag => /^(true|yes|1)$/i.test(text(flag))))
  || /^(false|no|0)$/i.test(text(o?.downloadable)) || /all rights reserved|все права защищены/i.test(text(o?.rights));

// Старые записи используют http. В карточке всегда показываем ссылку HTTPS.
function ccLicense(value) {
  const found = typeof value === 'string' && /^https?:\/\/creativecommons\.org\/licenses\/(by(?:-nc)?(?:-sa|-nd)?)\/(1\.0|2\.0|2\.5|3\.0|4\.0)\/?$/.exec(value);
  if (!found || (found[1] === 'by-nc-nd' && found[2] === '1.0')) return null;
  return {
    license: 'CC ' + found[1].toUpperCase() + ' ' + found[2],
    licenseUrl: 'https://creativecommons.org/licenses/' + found[1] + '/' + found[2] + '/',
  };
}

function netlabelFile(value, redirect) {
  if (typeof value !== 'string' || value.length > 9600) return null;
  const found = /^https:\/\/archive\.org\/download\/([^/]+)\/(.+)$/.exec(value)
    || (redirect && /^https:\/\/(?:ia|dn)\d+(?:\.[a-z]{2})?\.archive\.org\/(?:\d{1,3}\/items|download)\/([^/]+)\/(.+)$/.exec(value));
  if (!found || !identifier.test(found[1])) return null;
  try {
    const parts = found[2].split('/').map(decodeURIComponent);
    // Сервер хранения может дополнительно кодировать скобки и апостроф.
    const raw = redirect ? found[2].replace(/%(?:21|27|28|29|2a)/gi, code => decodeURIComponent(code)) : found[2];
    if (parts.some(p => !p.trim() || p === '.' || p === '..' || /[\/\\\x00-\x1f\x7f]|%[0-9a-f]{2}/i.test(p))
        || fragment.test(parts.join('/')) || parts.map(encodeURIComponent).join('/') !== raw) return null;
    const filename = parts[parts.length - 1];
    const ext = /^.+\.(mp3|m4a|flac|wav)$/i.exec(filename)?.[1].toLowerCase();
    return ext ? { id: found[1], path: found[2], filename, mime: MIME[ext] } : null;
  } catch { return null; }
}

export function netlabelURL(value, redirect = false) {
  return !!netlabelFile(value, redirect);
}

export function validNetlabel(t) {
  const file = netlabelFile(t?.stream, false);
  const cc = ccLicense(t?.licenseUrl);
  return !!file && !!cc && t.source === 'netlabels' && t.kind === 'full' && t.download === true
    && t.license === cc.license && t.licenseUrl === cc.licenseUrl && !restricted(t)
    && t.id === 'netlabels:' + file.id + ':' + file.path && t.page === ROOT + '/details/' + file.id
    && t.filename === file.filename && t.mime === file.mime && Number.isFinite(t.duration) && t.duration > 30
    && typeof t.artist === 'string' && !!t.artist.trim() && typeof t.title === 'string' && !!t.title.trim()
    && !fragment.test(t.title);
}

function seconds(length) {
  const raw = text(length);
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(raw)) return 0;
  const n = raw.split(':').reduce((total, val) => total * 60 + Number(val), 0);
  return Number.isFinite(n) ? n : 0;
}

function tracksFrom(item, id, terms, netlabels) {
  const meta = item?.metadata;
  const cc = netlabels && ccLicense(meta?.licenseurl);
  const license = netlabels ? cc?.license : licenseOf(meta?.licenseurl);
  if (!license || meta.mediatype !== 'audio' || (meta.identifier && meta.identifier !== id)
      || restricted(item) || restricted(meta) || !Array.isArray(item.files)) return [];
  if (netlabels && (meta.identifier !== id || ![meta.collection].flat().includes('netlabels'))) return [];
  const source = netlabels ? 'netlabels' : 'archive';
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
    if (netlabels && ((f.original && !originals.has(f.original)) || (f.source === 'derivative' && !f.original))) continue;
    const original = originals.get(f.original) || f;
    if (netlabels && original.original) continue;
    if ([f, original].some(x => restricted(x) || (netlabels
      ? (Object.hasOwn(x, 'licenseurl') && ccLicense(x.licenseurl)?.license !== license)
        || (Object.hasOwn(x, 'license') && x.license !== license && ccLicense(x.license)?.license !== license)
      : x.licenseurl && licenseOf(x.licenseurl) !== license))) continue;
    const stem = filename.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const artist = text(f.artist) || text(original.artist) || text(f.creator) || text(original.creator) || text(meta.creator) || text(meta.artist);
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
    let path;
    try { path = parts.map(encodeURIComponent).join('/'); } catch { continue; }
    const track = {
      id: source + ':' + id + ':' + path, source, title, artist, art, ...(year && { year }),
      page: ROOT + '/details/' + id, stream: ROOT + '/download/' + id + '/' + path,
      duration, license, ...(netlabels && { licenseUrl: cc.licenseUrl }), download: true, kind: 'full', filename, mime: MIME[ext],
    };
    if (netlabels && !validNetlabel(track)) continue;
    tracks.set(key, { rank, preference: FORMATS.indexOf(ext), track });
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

export const searchArchive = (query, signal) => searchItems(query, signal);
export const searchNetlabels = (query, signal) => searchItems(query, signal, true);

async function searchItems(query, signal, netlabels = false) {
  if (signal?.aborted) throw signal.reason;
  const words = text(query).slice(0, 160).match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0, 12);
  if (!words?.length) return [];
  // Кавычки и операторы Lucene в названии не должны менять условия поиска.
  const terms = words.map(fold);
  const scope = netlabels ? 'collection:netlabels AND licenseurl:*' : 'licenseurl:(' + FILTER + ')';
  const q = 'mediatype:audio AND ' + scope + ' AND NOT collection:(librivoxaudio OR podcasts) AND '
    + words.map(w => '"' + w + '"').join(' AND ');
  const params = new URLSearchParams({ q, 'fl[]': 'identifier', rows: MAX_ITEMS, output: 'json' });
  const result = await json('/advancedsearch.php?' + params, signal);
  const docs = result?.response?.docs;
  if (!Array.isArray(docs)) throw new Error('Internet Archive не вернул список записей');
  const ids = [...new Set(docs.map(d => d?.identifier)
    .filter(id => typeof id === 'string' && identifier.test(id)))].slice(0, MAX_ITEMS);
  const groups = [];
  let next = 0, error, limited = false;
  async function worker() {
    while (next < ids.length && !limited) {
      if (signal?.aborted) throw signal.reason;
      const i = next++, id = ids[i];
      try {
        const item = await json('/metadata/' + id, signal);
        groups[i] = tracksFrom(item, id, terms, netlabels);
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
