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
  if (!license) return;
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
  const artist = plain(meta.Artist?.value).slice(0, 160) || fromName || 'Wikimedia Commons';
  const title = fromName && artist.toLowerCase() === fromName.toLowerCase() ? parts.join(' — ') : base;
  const year = yearNumber(plain(meta.DateTimeOriginal?.value));
  // Запасная пиктограмма проигрывателя Commons не является обложкой.
  const thumb = artwork(info.thumburl);
  const art = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?.+\.(?:png|webp|jpe?g)$/i.test(thumb) ? thumb : '';
  return {
    id: 'commons:' + page.pageid, source: 'commons', title, artist, art, ...(year && { year }),
    page: COMMONS + '/wiki/File:' + encodeURIComponent(page.title.slice(5).replace(/ /g, '_')),
    stream: media.stream, duration, license, download: true, kind: 'full',
    filename: base + '.' + media.ext, mime: media.mime,
  };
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
    viextmetadatafilter: 'Artist|Categories|DateTimeOriginal|License|LicenseShortName|Copyrighted|AttributionRequired|Restrictions',
  });
  const response = await fetch(COMMONS + '/w/api.php?' + params, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error('Wikimedia Commons: ' + response.status);
  const data = await response.json();
  if (data.error) throw new Error('Wikimedia Commons: ' + data.error.code);
  const audio = typeof Audio === 'function' ? new Audio() : null;
  return (data.query?.pages || []).sort((a, b) => a.index - b.index)
    .map((page) => commonsTrack(page, audio)).filter(Boolean).slice(0, 16);
}
