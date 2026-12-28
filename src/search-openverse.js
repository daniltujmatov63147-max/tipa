// Openverse индексирует ссылки. Здесь пригодны полные файлы Wikimedia.
// Превью Freesound и ссылки для стриминга Jamendo не являются файлами для импорта.
const OV_API = 'https://api.openverse.org/v1/audio/';
const OV_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const OV_MIME = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
};
const OV_CLIP = /(?:^|[^\p{L}])(?:previews?|excerpts?|samples?|snippets?|clips?|teasers?|trailer|loops?|фрагмент|превью|отрывок)(?:$|[^\p{L}])/iu;
const ovPage = id => 'https://openverse.org/audio/' + id + '/';
const ovText = s => typeof s === 'string' ? s.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/[_\s]+/g, ' ').trim().slice(0, 250) : '';

function ovFile(value) {
  if (typeof value !== 'string' || value.length > 2000 ||
      !value.startsWith('https://upload.wikimedia.org/wikipedia/commons/') ||
      /[?#\\\x00-\x1f]|%(?:2f|5c|25|00)|\/\.{1,2}\//i.test(value)) return;
  try {
    const url = new URL(value);
    const path = decodeURIComponent(url.pathname);
    const parts = path.match(/^\/wikipedia\/commons\/(transcoded\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)(?:\/([^/]+))?$/i);
    if (!parts || OV_CLIP.test(parts[2])) return;
    const [, transcode, original, copy] = parts;
    const originalExt = original.split('.').pop().toLowerCase();
    if (!original.includes('.') || !Object.hasOwn(OV_MIME, originalExt)) return;
    // У перекодированного файла должен совпасть полный путь исходной записи.
    if (transcode ? copy !== original + '.mp3' : copy !== undefined) return;
    const ext = transcode ? 'mp3' : originalExt;
    return { stream: url.href, original, ext, mime: OV_MIME[ext] };
  } catch { return; }
}

export const openverseURL = url => Boolean(ovFile(url));

export function validOpenverse(t) {
  if (t?.source !== 'openverse' || typeof t.id !== 'string' || !t.id.startsWith('openverse:')) return false;
  const id = t.id.slice(10), file = ovFile(t.stream);
  return OV_ID.test(id) && t.page === ovPage(id) && t.kind === 'full' && t.download === true &&
    (t.license === 'CC0' || t.license === 'Public domain') &&
    Boolean(file && t.mime === file.mime && typeof t.filename === 'string' && t.filename.endsWith('.' + file.ext)) &&
    (!t.art || t.art === OV_API + id + '/thumb/');
}

function ovMusic(row, title, duration) {
  if (row.category && row.category !== 'music') return false;
  const tags = Array.isArray(row.tags) ? row.tags.map(t => ovText(t?.name || t)).join(' ') : '';
  const text = title + ' ' + tags;
  if ((duration && duration < 30) || OV_CLIP.test(title) ||
      /\b(pronunciations?|lingua libre|spoken wikipedia|spoken articles?|audiobooks?|interviews?|speeches|podcasts?|sound effects?|field recording|sfx|foley|bird calls?)\b|произношени|аудиокниг|звуковой эффект/i.test(text)) return false;
  // В индексе у многих записей нет category. Смотрим на название и метки.
  return row.category === 'music' || Boolean(row.genres?.length) ||
    /\b(music\w*|songs?|dance|piano|guitar|violin|cello|orchestra\w*|choir|quartet|symphon\w*|aria|concerto|opera|bwv|op|sonat\w*|adagio|allegro|nocturne|waltz|march|jazz|blues|ragtime|rock|swing|folk|hymn|anthem|etude|prelude|polka|mazurka|rondo)\b|музык|песн|сонат|вальс|оркестр|концерт|симфони|фортепиано|джаз|скрипк|гитар/i.test(text);
}

function ovCandidate(row) {
  if (!row || typeof row.id !== 'string' || !OV_ID.test(row.id) || row.mature || row.watermarked ||
      row.removed_from_source || row.is_private || row.is_preview || row.downloadable === false) return;
  const cc0 = row.license === 'cc0';
  if (!cc0 && row.license !== 'pdm') return;
  if (row.license_url) {
    const label = String(row.license_url).match(/^https?:\/\/creativecommons\.org\/publicdomain\/(zero|mark)\/1\.0\/?$/i);
    if (!label || label[1].toLowerCase() !== (cc0 ? 'zero' : 'mark')) return;
  }
  const origin = ovFile(row.url);
  if (!origin) return;
  const title = ovText(row.title || origin.original).replace(/^File:\s*/i, '').replace(/\.(ogg|oga|opus|mp3|wav|flac|m4a|aac)$/i, '').trim();
  const duration = Number.isFinite(row.duration) && row.duration > 0 ? row.duration / 1000 : 0;
  if (!title || !ovMusic(row, title, duration)) return;
  const files = [row, ...(Array.isArray(row.alt_files) ? row.alt_files : [])]
    .filter(f => f && !f.is_preview && !(Number(f.filesize) > 100 * 1024 * 1024) && f.filesize !== 0)
    .map(f => ovFile(f.url)).filter(file => file?.original === origin.original);
  const id = row.id;
  return { origin, files, track: {
    id: 'openverse:' + id, source: 'openverse', title, artist: ovText(row.creator) || 'Wikimedia Commons',
    art: row.thumbnail ? OV_API + id + '/thumb/' : '', album: ovText(row.audio_set?.title),
    page: ovPage(id), duration, license: cc0 ? 'CC0' : 'Public domain', download: true, kind: 'full',
  } };
}

// Если Safari не понимает Ogg и в индексе нет MP3, запрашиваем форматы одной
// группой по точным именам. Не заменяем исполнение другой записью с тем же названием.
async function ovMP3(rows, signal) {
  const names = [...new Set(rows.map(r => 'File:' + r.origin.original))];
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, origin: '*', titles: names.join('|'),
    prop: 'videoinfo', viprop: 'url|mediatype|derivatives',
  });
  const response = await fetch('https://commons.wikimedia.org/w/api.php?' + params, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Wikimedia Commons: ' + response.status);
  const data = await response.json();
  for (const page of data.query?.pages || []) {
    const info = page?.videoinfo?.[0];
    if (info?.mediatype !== 'AUDIO' || !Array.isArray(info.derivatives)) continue;
    const name = ovFile(info.url)?.original;
    const mp3 = info.derivatives.map(d => ovFile(d?.src)).find(f => f && f.original === name && f.ext === 'mp3');
    if (mp3) for (const row of rows) if (row.origin.original === name) row.chosen = mp3;
  }
}

export async function searchOpenverse(query, signal) {
  const q = ovText(query).slice(0, 160);
  if (!q) return [];
  const params = new URLSearchParams({
    q, page_size: 20, license: 'cc0,pdm', excluded_source: 'jamendo,freesound', filter_dead: true,
  });
  const response = await fetch(OV_API + '?' + params, { signal, mode: 'cors', credentials: 'omit' });
  if (!response.ok) throw new Error('Openverse: ' + response.status);
  const data = await response.json();
  if (!Array.isArray(data?.results)) throw new Error('Openverse');
  const audio = typeof Audio === 'function' ? new Audio() : null;
  const rows = data.results.slice(0, 20).map(ovCandidate).filter(Boolean);
  for (const r of rows) r.chosen = r.files.find(f => !audio || audio.canPlayType(f.mime));
  const missing = rows.filter(r => !r.chosen && r.files.length && r.origin.mime === 'audio/ogg');
  if (missing.length && audio?.canPlayType('audio/mpeg')) {
    try { await ovMP3(missing, signal); }
    catch (error) { if (signal?.aborted || !rows.some(r => r.chosen)) throw error; }
  }
  const found = new Map(), streams = new Set();
  for (const { track, chosen } of rows) {
    if (!chosen || found.has(track.id) || streams.has(chosen.stream)) continue;
    const { ext, stream, mime } = chosen;
    found.set(track.id, { ...track, stream, mime, filename: 'openverse-' + track.id.slice(10) + '.' + ext });
    streams.add(stream);
    if (found.size === 16) break;
  }
  return [...found.values()];
}
