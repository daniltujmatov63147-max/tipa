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
// В архиве несколько отдельных коллекций. Поисковый результат — только
// подсказка. Членство, источник и лицензию подтверждаем на странице альбома.
const collections = {
  netlabels: { name: 'netlabels', label: 'Netlabels · Internet Archive' },
  fma: { name: 'freemusicarchive', label: 'Free Music Archive · Internet Archive' },
  jamendoarchive: { name: 'jamendo-albums', label: 'Jamendo Albums · Internet Archive' },
  communityaudio: { name: 'opensource_audio', label: 'Community Audio · Internet Archive' },
};
const excludedCollections = ['netlabels', 'freemusicarchive', 'jamendo-albums', 'podcasts', 'librivoxaudio'];
const otherRecording = /(?:^|[^\p{L}])(?:podcasts?|audiobooks?|interviews?|covers?|karaoke|remix(?:es)?|bootlegs?|mixtapes?|radio show|dj mix|кавер|ремикс|минусовка|караоке|подкаст|интервью|аудиокнига)(?:$|[^\p{L}])/iu;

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
  || ['downloadable','download_allowed','allow_downloads'].some(key=>/^(false|no|0)$/i.test(text(o?.[key])))
  || /all rights reserved|все права защищены/i.test(text(o?.rights));

// Старые записи используют http. В карточке всегда показываем ссылку HTTPS.
function ccLicense(value) {
  const found = typeof value === 'string' && /^https?:\/\/creativecommons\.org\/licenses\/(by(?:-nc)?(?:-sa|-nd)?)\/(1\.0|2\.0|2\.5|3\.0|4\.0)(?:\/(us|de))?\/?$/.exec(value);
  if (!found || (found[1] === 'by-nc-nd' && found[2] === '1.0')) return null;
  const region = found[3];
  if (region && !['2.0','3.0'].includes(found[2])) return null;
  return {
    license: 'CC ' + found[1].toUpperCase() + ' ' + found[2] + (region ? ' ' + region.toUpperCase() : ''),
    licenseUrl: 'https://creativecommons.org/licenses/' + found[1] + '/' + found[2] + '/' + (region ? region+'/' : ''),
  };
}

function archiveFile(value, redirect) {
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
  return !!archiveFile(value, redirect);
}

// Для архива Jamendo ведущие нули бывают только в идентификаторе IA.
function inCollection(source, id) {
  if (source === 'fma') return /^[a-z0-9][a-z0-9._-]*-[1-9]\d{0,8}$/i.test(id) && !/^jamendo-/i.test(id);
  if (source === 'jamendoarchive') return /^jamendo-0*[1-9]\d{0,8}$/.test(id);
  return source === 'netlabels' || source === 'communityaudio';
}
function catalogPage(source, id, value) {
  if (!inCollection(source, id) || typeof value !== 'string') return '';
  if (source === 'fma') {
    const m = /^https?:\/\/(?:www\.)?freemusicarchive\.org\/music\/([^/?#\\\s]+)\/([^/?#\\\s]+)\/?$/.exec(value);
    if (!m || m.slice(1).some(part => /^\.{1,2}$|%(?:2f|5c|2e|25|00)/i.test(part))) return '';
    return 'https://freemusicarchive.org/music/'+m[1]+'/'+m[2]+'/';
  }
  const m = /^https?:\/\/(?:www\.)?jamendo\.com\/(?:[a-z]{2}\/)?album\/(\d{1,10})\/?$/.exec(value);
  return m && Number(m[1])===Number(id.slice(8)) ? 'https://www.jamendo.com/album/'+Number(m[1]) : '';
}
const jamendoTrack = filename => /^\d{1,4}-([1-9]\d{0,9})-.+\.mp3$/i.exec(filename)?.[1];
function allowedFile(source, file) {
  if (!file || !inCollection(source, file.id)) return false;
  if (source === 'netlabels') return true;
  if (file.mime !== 'audio/mpeg' || file.path.includes('/')) return false;
  if (source === 'communityaudio') return !otherRecording.test(file.filename);
  return source === 'fma' || !!jamendoTrack(file.filename);
}
function validCollectionTrack(source, t) {
  const file = archiveFile(t?.stream, false);
  const cc = ccLicense(t?.licenseUrl);
  return allowedFile(source, file) && !!cc && t.source === source && t.kind === 'full' && t.download === true
    && (source === 'netlabels' || (source === 'communityaudio'
      ? t.authorCredit === t.artist && !otherRecording.test(t.title) && t.duration <= 1200
      : !!t.catalogPage && catalogPage(source,file.id,t.catalogPage) === t.catalogPage))
    && (source !== 'jamendoarchive' || t.jamendoId === jamendoTrack(file.filename))
    && t.license === cc.license && t.licenseUrl === cc.licenseUrl && !restricted(t)
    && t.id === source + ':' + file.id + ':' + file.path && t.page === ROOT + '/details/' + file.id
    && t.filename === file.filename && t.mime === file.mime && Number.isFinite(t.duration) && t.duration > 30
    && typeof t.artist === 'string' && !!t.artist.trim() && typeof t.title === 'string' && !!t.title.trim()
    && !fragment.test(t.title);
}

export const validNetlabel = t => validCollectionTrack('netlabels', t);

function seconds(length) {
  const raw = text(length);
  if (!/^(?:\d+:){0,2}\d+(?:\.\d+)?$/.test(raw)) return 0;
  const n = raw.split(':').reduce((total, val) => total * 60 + Number(val), 0);
  return Number.isFinite(n) ? n : 0;
}

// В Netlabels и Jamendo альбомы размечены по subject. В FMA сведения
// о стиле обычно есть только в жанровом теге каждого отдельного файла.
const genreTerms = {
  rap: ['hip hop','hip-hop','hiphop','rap','рэп','instrumental hip-hop'],
  rock: ['rock','indie rock','hard rock','punk rock','alternative rock','рок'],
  pop: ['pop','indie pop','synthpop','electropop','поп'],
  electronic: ['electronic','electronica','electro','edm','electronic music','электроника'],
  jazz: ['jazz','free jazz','nu jazz','smooth jazz','джаз'],
  lofi: ['lo-fi','lofi','lo fi','lofi hip hop','lo-fi hip-hop','лоуфай'],
  rnb: ['r&b','rnb','rhythm and blues','r and b','soul','neo soul'],
  house: ['house','deep house','tech house','progressive house','хаус'],
  techno: ['techno','minimal techno','dub techno','detroit techno','техно'],
  classical: ['classical','classical music','baroque','orchestral','neoclassical','классика'],
  ambient: ['ambient','dark ambient','ambient electronic','эмбиент'],
  metal: ['metal','heavy metal','black metal','death metal','progressive metal','метал'],
  trap: ['trap','trap music','трэп'],
  dnb: ['drum and bass','drum & bass','drum n bass','drumandbass','dnb','jungle'],
  funk: ['funk','funky','jazz funk','фанк'],
  alternative: ['alternative','alternative rock','indie rock','alternative pop','альтернатива'],
};
const genreKey = s => fold(s).replace(/[^\p{L}\p{N}]+/gu,'');
// В Community Audio возможны перезаливы. Одной отметки CC на альбоме мало.
// Сопоставляем имя автора с загрузчиком или проверяем указание авторской
// библиотеки в самом файле. Адрес загрузчика в результат не включаем.
function communityOriginal(meta, file, license) {
  const author = genreKey(text(meta.creator));
  if (author.length < 4 || ['unknown','unknownartist','various','variousartists','anonymous'].includes(author)
      || genreKey(text(file.artist || file.creator)) !== author
      || (file.creator && genreKey(text(file.creator)) !== author)
      || otherRecording.test([file.genre, file.album, file.title].join(' '))) return false;
  const [user, domain = ''] = text(meta.uploader).split('@');
  const site = /^([a-z0-9-]+)\.[a-z]{2,}$/i.exec(domain)?.[1];
  if (author === genreKey(user) || (site && author === genreKey(site))) return true;
  return author === 'scottbuckley' && license === 'CC BY 4.0'
    && /^(?:https?:\/\/)?(?:www\.)?scottbuckley\.com\.au\/library\/?$/i.test(text(file.album));
}
const aliases = Object.fromEntries(Object.entries(genreTerms).map(([id,tags])=>[id,new Set(tags.map(genreKey))]));
function genreMatches(id, declared, subjects) {
  const tags = value => text(value).split(/[;|,\/]/).map(genreKey).filter(Boolean);
  const file = tags(declared).filter(tag=>!['unknown','other','music'].includes(tag));
  const album = tags(subjects);
  if (file.length) return file.some(tag=>aliases[id].has(tag));
  const styles = Object.values(aliases).filter(set=>album.some(tag=>set.has(tag)));
  return styles.length <= 2 && styles.includes(aliases[id]);
}

function tracksFrom(item, id, terms, source, downloadCount, genre) {
  const licensed = source !== 'archive';
  const imported = source === 'jamendoarchive' || source === 'fma';
  const community = source === 'communityaudio';
  const meta = item?.metadata;
  const cc = licensed && ccLicense(meta?.licenseurl);
  const license = licensed ? cc?.license : licenseOf(meta?.licenseurl);
  if (!license || meta.mediatype !== 'audio' || (meta.identifier && meta.identifier !== id)
      || restricted(item) || restricted(meta) || !Array.isArray(item.files)) return [];
  if (licensed && (meta.identifier !== id || ![meta.collection].flat().includes(collections[source].name))) return [];
  if (licensed && [meta, item].some(row =>
      (Object.hasOwn(row,'licenseurl') && ccLicense(row.licenseurl)?.license !== license) ||
      (Object.hasOwn(row,'license') && row.license !== license && ccLicense(row.license)?.license !== license))) return [];
  const origin = imported && catalogPage(source, id, meta.source);
  if (imported && (!origin || !text(meta.creator))) return [];
  const ranked = Number.isSafeInteger(downloadCount) && downloadCount > 0;
  if (genre && !ranked) return [];
  const album = text(meta.title), albumSearch = fold(album);
  if (fragment.test(album) || /\b(?:audiobooks?|podcasts?|librivoxaudio)\b|аудиокниг|подкаст/i.test([album, meta.collection].join(' '))) return [];
  if (community && ([meta.collection].flat().some(c => excludedCollections.includes(c))
      || otherRecording.test([album, meta.subject].join(' '))
      || /rutracker|youtube\.com|youtu\.be|piratebay|all rights reserved|все права защищены/i.test([meta.description, meta.source].join(' ')))) return [];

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
    if ((imported || community) && (f.source !== 'original' || f.original || ext !== 'mp3' ||
        typeof f.title !== 'string' || !f.title.trim() || !text(f.artist || f.creator) ||
        !Number.isSafeInteger(Number(f.size)) || Number(f.size) <= 0 ||
        !/^(?:VBR |\d+K(?:bps)? )?MP3$/i.test(f.format))) continue;
    if (community && !communityOriginal(meta, f, license)) continue;
    if (licensed && ((f.original && !originals.has(f.original)) || (f.source === 'derivative' && !f.original))) continue;
    const original = originals.get(f.original) || f;
    if (licensed && original.original) continue;
    if ([f, original].some(x => restricted(x) || (licensed
      ? (Object.hasOwn(x, 'licenseurl') && ccLicense(x.licenseurl)?.license !== license)
        || (Object.hasOwn(x, 'license') && x.license !== license && ccLicense(x.license)?.license !== license)
      : x.licenseurl && licenseOf(x.licenseurl) !== license))) continue;
    const stem = filename.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    const artist = text(f.artist) || text(original.artist) || text(f.creator) || text(original.creator) || text(meta.creator) || text(meta.artist);
    const title = text(f.title) || text(original.title) || (/^(?:track\s*)?\d+$/i.test(stem) && album) || stem;
    if (!title || fragment.test([name, f.format, title, f.original, original.title].join(' '))) continue;
    if (genre && (!genreMatches(genre,f.genre || original.genre,meta.subject) ||
        /^(?:Various(?: Artists)?|Unknown(?: Artist)?|VA|Неизвестный исполнитель)$/i.test(artist))) continue;
    const info = fold([title, artist, stem].join(' '));
    const context = info + ' ' + albumSearch;
    if (!terms.every(t => context.includes(t))) continue;
    const rank = terms.filter(t => info.includes(t)).length;
    const duration = seconds(f.length) || seconds(original.length);
    if (genre && (duration > 900 || !text(f.title || original.title))) continue;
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
      duration, license, ...(licensed && { licenseUrl: cc.licenseUrl }), download: true, kind: 'full', filename, mime: MIME[ext],
      ...(ranked && licensed && { collectionDownloads: downloadCount }),
      ...(origin && { catalogPage: origin }),
      ...(community && { authorCredit: artist }),
      ...(source === 'jamendoarchive' && { jamendoId: jamendoTrack(filename) }),
    };
    if (licensed && !validCollectionTrack(source, track)) continue;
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

export const searchArchive = (query, signal, target) => searchItems(query, signal, 'archive', undefined, target);
export const searchNetlabels = (query, signal, target) => searchItems(query, signal, 'netlabels', undefined, target);

export const archiveCollections = Object.fromEntries(Object.entries(collections).map(([source, config])=>[source,{
  label: config.label,
  search: (query,signal,target)=>searchItems(query,signal,source,undefined,target),
  valid: t=>validCollectionTrack(source,t),
  url: (value,redirect=false)=>allowedFile(source,archiveFile(value,redirect)),
  genre: (id,signal)=>searchItems('',signal,source,id || '-'),
}]));

async function searchItems(query, signal, source, genre, target) {
  signal?.throwIfAborted();
  if (genre && !Object.hasOwn(genreTerms,genre)) return [];
  const words = text(query).slice(0, 160).match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0, 12) || [];
  if (!genre && !words.length) return [];
  // Кавычки и операторы Lucene в названии не должны менять условия поиска.
  const terms = words.map(fold);
  const scope = source === 'archive' ? 'licenseurl:(' + FILTER + ')' : 'collection:'+collections[source].name+' AND licenseurl:*';
  let suffix = genre ? (source === 'fma' ? '(' : 'subject:(') + genreTerms[genre].map(s=>'"'+s+'"').join(' OR ')+')'
    : words.map(w => '"' + w + '"').join(' AND ');
  // Поиск IA индексирует альбом целиком. Названия отдельных песен часто
  // видны только в /metadata. Там по-прежнему проверяем все слова запроса.
  const artist = text(target?.artist).slice(0, 100).match(/[\p{L}\p{N}\p{M}]+/gu) || [];
  const withArtist = !genre && target?.title && artist.length && artist.every(w => terms.includes(fold(w)));
  if (withArtist) {
    suffix = '((' + suffix + ') OR creator:"' + artist.join(' ') + '")';
  }
  const exclude = source === 'communityaudio' ? excludedCollections.join(' OR ') : 'librivoxaudio OR podcasts';
  const q = 'mediatype:audio AND ' + scope + ' AND NOT collection:(' + exclude + ') AND '+suffix;
  // У коллекций разный масштаб. Общая сортировка IA для рок-альбомов
  // вытесняла все результаты Jamendo уже из первых 30 строк.
  const extra = source === 'fma' || source === 'jamendoarchive' || source === 'communityaudio';
  const limit = genre ? 3 : extra ? 4 : MAX_ITEMS;
  const params = new URLSearchParams({ q, 'fl[]': 'identifier', rows: withArtist ? 30 : limit, output: 'json' });
  if (withArtist) params.append('fl[]','title');
  if (source !== 'archive') params.append('fl[]','downloads');
  if (genre) params.append('sort[]','downloads desc');
  const result = await json('/advancedsearch.php?' + params, signal);
  signal?.throwIfAborted();
  const docs = result?.response?.docs;
  if (!Array.isArray(docs)) throw new Error('Internet Archive не вернул список записей');
  if (withArtist) {
    // У одноимённого с песней релиза приоритет над остальной дискографией.
    // Число запросов за подробными карточками остаётся прежним.
    const song = genreKey(text(target.title));
    const priority = doc => Number(genreKey(text(doc?.title)).includes(song));
    docs.sort((a,b) => priority(b) - priority(a) || (b?.downloads || 0) - (a?.downloads || 0));
  }
  const records = new Map();
  for (const doc of docs) {
    const id = doc?.identifier;
    if (typeof id !== 'string' || !identifier.test(id) || (extra && !inCollection(source,id)) || records.has(id)) continue;
    const downloads = Number.isSafeInteger(doc.downloads) && doc.downloads > 0 ? doc.downloads : 0;
    if (!genre || downloads) records.set(id,downloads);
  }
  const ids = [...records.keys()];
  if (genre) ids.sort((a,b)=>records.get(b)-records.get(a));
  ids.length = Math.min(ids.length,limit);
  const groups = [];
  let next = 0, error, limited = false;
  async function worker() {
    while (next < ids.length && !limited) {
      signal?.throwIfAborted();
      const i = next++, id = ids[i];
      try {
        const item = await json('/metadata/' + id, signal);
        signal?.throwIfAborted();
        groups[i] = tracksFrom(item, id, terms, source, records.get(id), genre);
      } catch (e) {
        if (signal?.aborted) throw signal.reason;
        if (e?.status === 429) limited = true;
        error = e;
      }
    }
  }
  const workers = genre ? 1 : extra ? (withArtist ? 2 : 1) : 3;
  await Promise.all(Array.from({ length: Math.min(workers, ids.length) }, worker));
  signal?.throwIfAborted();
  const hits = groups.flat();
  if (!hits.length && error) throw error;
  if (!genre) return hits.sort((a, b) => b.rank - a.rank).slice(0, MAX_TRACKS).map(hit => hit.track);

  // Счётчик относится ко всему выпуску, а не к прослушиваниям отдельной
  // песни. Чередуем альбомы, оставляем максимум две песни каждого артиста.
  const out=[], used=new Set(), artists=new Map();
  const rows=groups.filter(Boolean);
  for (let i=0; i<Math.max(0,...rows.map(group=>group.length)); i++) {
    for (const group of rows) {
      const t=group[i]?.track;
      if (!t) continue;
      const artist=fold(t.artist), key=artist+'\n'+fold(t.title);
      if (used.has(key) || artists.get(artist)>=2) continue;
      used.add(key);
      artists.set(artist,(artists.get(artist)||0)+1);
      out.push(t);
      if (out.length===MAX_TRACKS) return out;
    }
  }
  return out;
}
