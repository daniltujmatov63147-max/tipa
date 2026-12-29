import { artwork, yearNumber } from './catalog-tools.js';

// Один запрос к Commons за описаниями и доступными форматами. Звук загружает только плеер.
const COMMONS = 'https://commons.wikimedia.org';
const FORMATS = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  flac: 'audio/flac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
};

// extmetadata содержит HTML. Никаких вставок разметки или загрузки внешних картинок.
function plain(value) {
  if (typeof value !== 'string') return '';
  return value.slice(0, 4096).replace(/<[^>]*>/g, ' ')
    .replace(/&(?:amp|nbsp|quot|apos|#39);/g, (e) => ({
      '&amp;': '&', '&nbsp;': ' ', '&quot;': '"', '&apos;': "'", '&#39;': "'",
    })[e]).replace(/\s+/g, ' ').trim();
}

function commonsLicense(meta) {
  const field = (k) => plain(String(meta[k]?.value ?? '')).toLowerCase();
  if (field('Copyrighted') === 'true' || field('AttributionRequired') === 'true' || field('Restrictions')) return '';
  const labels = [field('License'), field('LicenseShortName')].filter(Boolean);
  if (!labels.length || !labels.every((s) => /^(pd|public domain|cc-zero|cc0(?: 1\.0)?)$/.test(s))) return '';
  return labels.some((s) => s.startsWith('cc')) ? 'CC0' : 'Public domain';
}

const fragment = /(?:^|[^\p{L}])(?:previews?|samples?|excerpts?|snippets?|trailers?|teasers?|отрывок|фрагмент|превью)(?:$|[^\p{L}])/iu;
const pageURL = name => COMMONS + '/wiki/File:' + encodeURIComponent(name.replace(/ /g, '_'));

function ccLicense(value) {
  const m = typeof value === 'string' && value.match(/^https?:\/\/creativecommons\.org\/licenses\/(by(?:-sa)?)\/(1\.0|2\.0|2\.5|3\.0|4\.0)\/?$/);
  if (m) return {
    license: 'CC ' + m[1].toUpperCase() + ' ' + m[2],
    licenseUrl: 'https://creativecommons.org/licenses/' + m[1] + '/' + m[2] + '/',
  };
}

function author(value) {
  return typeof value === 'string' && value.length <= 512 && /[\p{L}\p{N}]/u.test(value) &&
    !/^(?:unknown(?: author)?|anonymous|n\/a|неизвест(?:ен|ный автор)|wikimedia commons)$/i.test(value);
}

// CommonsMetadata указывает Attribution вместо Artist для особой подписи автора.
// License — предположение API, поэтому требуем согласия с названием и URL.
function ccCredits(meta) {
  const field = key => String(meta[key]?.value ?? '').trim();
  const cc = ccLicense(field('LicenseUrl'));
  if (!cc || field('LicenseShortName').toUpperCase() !== cc.license ||
      field('License').toLowerCase() !== cc.license.toLowerCase().replace(/ /g, '-') ||
      !/^true$/i.test(field('Copyrighted')) || !/^true$/i.test(field('AttributionRequired')) ||
      !/^(?:false|0)?$/i.test(field('NonFree')) || field('Restrictions') || field('DeletionReason') ||
      /all rights reserved|noncommercial|no derivatives|все права защищены/i.test(field('UsageTerms')) ||
      ['Categories', 'ObjectName', 'ImageDescription'].some(key => fragment.test(plain(field(key))))) return;
  const artist = plain(meta.Artist?.value);
  const credit = plain(meta.Attribution?.value) || artist;
  if (author(artist) && author(credit)) return { ...cc, artist: credit };
}

// Как у оригинала, так и у перекодировок в пути указано исходное имя файла.
// Сверяем его с карточкой при поиске и повторно при открытии сохранённой записи.
function ccFile(stream) {
  if (typeof stream !== 'string' || stream.length > 4096) return;
  const m = stream.match(/^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(transcoded\/)?([a-f0-9])\/\2[a-f0-9]\/([^/?#]+)(?:\/([^/?#]+))?(?:\?utm_source=commons\.wikimedia\.org&utm_campaign=imageinfo&utm_content=original)?$/);
  if (!m || !!m[1] !== !!m[4]) return;
  try {
    const name = decodeURIComponent(m[3]);
    const file = m[4] ? decodeURIComponent(m[4]) : name;
    const ext = file.split('.').pop().toLowerCase();
    if (!Object.hasOwn(FORMATS, ext) || (m[4] && file !== name + '.' + ext) ||
        /[\/\\\x00-\x1f\x7f]|%[0-9a-f]{2}/i.test(name) || fragment.test(name)) return;
    const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
    if (base && name.includes('.')) return { page: pageURL(name), base, ext, original: !m[1] };
  } catch { return; }
}

export function validCommonsCC(t) {
  const media = ccFile(t?.stream), cc = ccLicense(t?.licenseUrl);
  return !!media && !!cc && t.source === 'commons' && t.kind === 'full' && t.download === true &&
    typeof t.id === 'string' && /^commons:[1-9]\d{0,14}$/.test(t.id) && t.page === media.page &&
    t.license === cc.license && t.licenseUrl === cc.licenseUrl && t.mime === FORMATS[media.ext] &&
    t.filename === media.base + '.' + media.ext && Number.isFinite(t.duration) && t.duration > 30 &&
    typeof t.title === 'string' && !!t.title.trim() && !fragment.test(t.title) && author(t.artist) &&
    !t.preview && !t.restricted;
}

// Для Ogg на старых iPhone выбираем MP3-версию самой площадки, если она есть.
// Одна ссылка и для прослушивания, и для сохранения. Адреса перекодировок не угадываем.
function commonsAudio(info, audio) {
  const sources = [{ src: info.url, type: info.mime }, ...(Array.isArray(info.derivatives) ? info.derivatives : [])];
  for (const s of sources) {
    if (typeof s?.src !== 'string' || typeof s.type !== 'string') continue;
    let url;
    try { url = new URL(s.src, COMMONS); } catch { continue; }
    if (url.origin !== 'https://upload.wikimedia.org' || url.username || url.password ||
        !url.pathname.startsWith('/wikipedia/commons/')) continue;
    const ext = url.pathname.match(/\.(\w+)$/)?.[1].toLowerCase();
    if (!Object.hasOwn(FORMATS, ext)) continue;
    if (s.src === info.url && Number(info.size) > 100 * 1024 * 1024) continue;
    const mime = FORMATS[ext];
    const type = s.type.split(';')[0].trim().toLowerCase().replace(/^application\/ogg$/, 'audio/ogg')
      .replace(/^audio\/mp3$/, 'audio/mpeg').replace(/^audio\/(?:x-)?wav(?:e)?$/, 'audio/wav').replace(/^audio\/x-flac$/, 'audio/flac');
    if (type !== mime || (audio && !audio.canPlayType(mime))) continue;
    return { stream: url.href, ext, mime };
  }
}

function commonsTrack(page, audio) {
  const info = page?.videoinfo?.[0];
  if (info?.mediatype !== 'AUDIO' || !Number.isSafeInteger(page.pageid) || page.pageid <= 0 ||
      typeof page.title !== 'string' || !page.title.startsWith('File:')) return;
  const meta = info.extmetadata || {};
  const license = commonsLicense(meta);
  const cc = !license && ccCredits(meta);
  if (!license && !cc) return;
  const pageLink = pageURL(page.title.slice(5));
  if (cc) {
    const original = ccFile(info.url);
    if (!original?.original || original.page !== pageLink || info.preview || info.restricted) return;
    try {
      if (info.descriptionurl && decodeURIComponent(info.descriptionurl) !== decodeURIComponent(pageLink)) return;
    } catch { return; }
  }
  const base = page.title.slice(5).replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const seconds = Number(info.duration);
  const duration = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const tags = base + ' ' + plain(meta.Categories?.value);
  if (!base || (duration && duration < 12) ||
      /\b(pronunciations?|lingua libre|spoken wikipedia|spoken articles?|audiobooks?|interviews?|speeches|podcasts?|sound effects?)\b|произношени|аудиокниг/i.test(tags)) return;
  const media = commonsAudio(info, audio);
  if (!media) return;
  const parts = base.split(/\s+[–—-]\s+/);
  const fromName = parts.length > 1 ? parts.shift() : '';
  const artist = cc?.artist || plain(meta.Artist?.value).slice(0, 160) || fromName || 'Wikimedia Commons';
  const title = fromName && artist.toLowerCase() === fromName.toLowerCase() ? parts.join(' — ') : base;
  const year = yearNumber(plain(meta.DateTimeOriginal?.value));
  // Запасная пиктограмма проигрывателя Commons не является обложкой.
  const thumb = artwork(info.thumburl);
  const art = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?.+\.(?:png|webp|jpe?g)$/i.test(thumb) ? thumb : '';
  const track = {
    id: 'commons:' + page.pageid, source: 'commons', title, artist, art, ...(year && { year }),
    page: pageLink, stream: media.stream, duration, license, ...cc, download: true, kind: 'full',
    filename: base + '.' + media.ext, mime: media.mime,
  };
  if (!cc || validCommonsCC(track)) return track;
}

export async function searchCommons(query, signal) {
  const terms = String(query || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().slice(0, 180);
  if (!terms) return [];
  const params = new URLSearchParams({
    action: 'query', format: 'json', formatversion: 2, origin: '*',
    generator: 'search', gsrnamespace: 6, gsrlimit: 16,
    gsrsearch: terms + ' filetype:audio filesize:>90',
    prop: 'videoinfo', viprop: 'url|mime|mediatype|size|derivatives|extmetadata', viurlwidth: 250,
    viextmetadatalanguage: 'en',
    viextmetadatafilter: 'Artist|Attribution|Categories|ObjectName|ImageDescription|DateTimeOriginal|License|LicenseShortName|LicenseUrl|UsageTerms|Copyrighted|AttributionRequired|Restrictions|NonFree|DeletionReason',
  });
  async function request() {
    const response = await fetch(COMMONS + '/w/api.php?' + params, { signal, credentials: 'omit' });
    if (!response.ok) throw new Error('Wikimedia Commons: ' + response.status);
    return response.json();
  }
  let data = await request();
  // При перегрузке CirrusSearch иногда доступна меньшая страница выдачи.
  if (data.error?.code === 'cirrussearch-too-busy-error' && !signal?.aborted) {
    params.set('gsrlimit', '4');
    data = await request();
  }
  if (data.error) throw new Error('Wikimedia Commons: ' + data.error.code);
  const audio = typeof Audio === 'function' ? new Audio() : null;
  return (data.query?.pages || []).sort((a, b) => a.index - b.index)
    .map((page) => commonsTrack(page, audio)).filter(Boolean).slice(0, 16);
}
