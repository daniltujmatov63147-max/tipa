/*
 * Собирает музыкальные новости из открытых RSS в один файл feed.json. Запускается на GitHub по расписанию,
 * потому что сами сайты не разрешают браузеру читать свои ленты. Личных данных здесь нет: приложение
 * скачивает общий файл и уже на телефоне выбирает новости о своих исполнителях.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = process.argv[2] || 'feed.json';
const KEEP_DAYS = 30, MAX_ITEMS = 700, MAX_PAGES = 80;
// music: лента целиком о музыке, остальные проходят через фильтр по словам.
const FEEDS = [
  { name: 'InterMedia', url: 'https://www.intermedia.ru/rss' },
  { name: 'InterMedia', url: 'https://www.intermedia.ru/rss/all' },
  { name: 'Lenta.ru', url: 'https://lenta.ru/rss/news/culture' },
  { name: 'The Flow', url: 'https://the-flow.ru/rss', music: true },
  { name: 'The Flow', url: 'https://the-flow.ru/feed', music: true },
  { name: 'Rap.ru', url: 'https://www.rap.ru/rss', music: true },
  { name: 'Studio 21', url: 'https://studio21.ru/feed/', music: true },
  { name: 'HipHop4Real', url: 'https://www.hiphop4real.com/feed/', music: true },
  { name: 'Союз', url: 'https://www.soyuz.ru/rss', music: true },
  { name: 'Союз', url: 'https://www.soyuz.ru/rss/news.xml', music: true },
  { name: 'Mixmag', url: 'https://mixmag.io/rss', music: true },
  { name: 'Муз-ТВ', url: 'https://muz-tv.ru/rss/', music: true },
  { name: 'Звуки', url: 'https://www.zvuki.ru/rss/', music: true },
  { name: 'Афиша Daily', url: 'https://daily.afisha.ru/rss/' },
  { name: 'ТАСС', url: 'https://tass.ru/rss/v2.xml' },
  { name: 'РИА Новости', url: 'https://ria.ru/export/rss2/culture/index.xml' },
  { name: 'РИА Новости', url: 'https://ria.ru/export/rss2/archive/index.xml' },
  { name: 'Газета.ru', url: 'https://www.gazeta.ru/export/rss/culture.xml' },
  { name: 'Газета.ru', url: 'https://www.gazeta.ru/export/rss/culture_more.xml' },
  { name: 'РБК Life', url: 'https://rssexport.rbc.ru/rbcnews/news/30/full.rss' },
  { name: 'Российская газета', url: 'https://rg.ru/xml/index.xml' },
  { name: 'МК', url: 'https://www.mk.ru/rss/culture/index.xml' },
  { name: 'КП', url: 'https://www.kp.ru/rss/allsections.xml' },
  { name: 'Super', url: 'https://super.ru/rss' },
  { name: 'StarHit', url: 'https://www.starhit.ru/rss/' },
  { name: '7Дней', url: 'https://7days.ru/rss/' },
  { name: 'Канобу', url: 'https://kanobu.ru/rss/all.xml' },
  { name: 'DTF', url: 'https://dtf.ru/rss/all' },
  { name: 'Собака.ru', url: 'https://www.sobaka.ru/rss' },
  { name: 'Eurovision', url: 'https://esckaz.com/rss.xml', music: true },
];
const google = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=ru&gl=RU&ceid=RU:ru`;
for (const q of ['рэпер', 'певица', 'певец', 'новый альбом', 'новый трек', 'новый клип', 'рок-группа', 'хип-хоп', 'концертный тур', 'музыкальный чарт']) {
  FEEDS.push({ name: 'Google', url: google(`${q} when:4d`), google: true });
}

const MUSIC = /рэп(ер|а|у|$|\s)|пев(ец|иц|ц[аоуы])|альбом|сингл|трек(?!ер|инг)|клип|концерт|музык|рок-|хип-хоп|песн|диджей|группа? «|солист|вокалист|битмейкер|грэмми|саундтрек|чарт|фит(а|ом)?\s/i;
const JUNK = /скачать|текст песни|аккорды|гороскоп|промокод|слушать онлайн|купить билет/i;

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', mdash: '—', ndash: '–', hellip: '…' };
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&(#x?[\da-f]+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : entities[e] ?? m));
const plain = (s) => decode(decode(s)).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (x, n) => x.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i'))?.[1] || '';
const short = (s, n = 260) => (s.length <= n ? s : `${s.slice(0, s.lastIndexOf(' ', n) || n)}…`);
const web = (u) => { try { const x = new URL(decode(u).trim()); return /^https?:$/.test(x.protocol) ? x.href.replace(/^http:/, 'https:') : ''; } catch { return ''; } };

async function get(url, ms = 20000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'Mozilla/5.0 (compatible; music-feed/1.0)', accept: '*/*' } });
  if (!r.ok) throw new Error(r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const charset = (r.headers.get('content-type')?.match(/charset=([\w-]+)/i) || buf.subarray(0, 300).toString('latin1').match(/encoding=["']([\w-]+)/i) || [])[1] || 'utf-8';
  return new TextDecoder(charset).decode(buf);
}

function parse(xml, feed) {
  return [...xml.matchAll(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi)].map(([x]) => {
    let title = plain(tag(x, 'title')), source = feed.name;
    const raw = tag(x, 'description') || tag(x, 'summary') || tag(x, 'content:encoded');
    let text = plain(raw);
    if (feed.google) {
      source = plain(tag(x, 'source')) || title.split(' - ').at(-1);
      title = title.replace(/ - [^-]+$/, '');
      text = '';
    }
    if (text.startsWith(title)) text = text.slice(title.length).trim();
    const pics = [...x.matchAll(/<(?:enclosure|media:content|media:thumbnail)[^>]+url=["']([^"']+)["'][^>]*>/gi)].filter(([t]) => !/type=["'](?:video|audio)/i.test(t));
    const image = web(pics[0]?.[1] || decode(raw).match(/<img[^>]+src=["']([^"']+)/i)?.[1] || '');
    const date = new Date(plain(tag(x, 'pubDate') || tag(x, 'published') || tag(x, 'updated') || tag(x, 'dc:date')));
    return { title, text: short(text), source, url: web(tag(x, 'link') || x.match(/<link[^>]+href=["']([^"']+)/i)?.[1] || ''), image, at: +date || 0 };
  });
}

let old = [];
try { old = JSON.parse(readFileSync(OUT, 'utf8')).items; } catch { /* первый запуск */ }
const now = Date.now(), items = new Map();
const key = (i) => i.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 70);
const add = (i) => {
  const k = key(i), had = items.get(k);
  if (!had || (!had.image && i.image) || (!had.text && i.text)) items.set(k, { ...had, ...i, at: had?.at || i.at, image: i.image || had?.image || '', text: i.text || had?.text || '' });
};
old.forEach(add);
await Promise.all(FEEDS.map(async (f) => {
  try {
    const all = parse(await get(f.url), f);
    const good = all.filter((i) => i.title && i.url && i.at && i.at < now + 36e5 && (f.music || MUSIC.test(`${i.title} ${i.text}`)) && !JUNK.test(i.title));
    good.forEach(add);
    console.log('есть', f.name, f.url.slice(0, 60), `${good.length} из ${all.length}, с картинкой ${good.filter((i) => i.image).length}`);
  } catch (e) { console.log('нет ', f.name, f.url.slice(0, 60), e.message); }
}));
const list = [...items.values()].filter((i) => now - i.at < KEEP_DAYS * 864e5).sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS);

// У новостей без картинки или описания берём те, что сайт сам отдаёт для превью ссылок.
const bare = list.filter((i) => !i.seen && (!i.image || !i.text) && !i.url.includes('news.google.')).slice(0, MAX_PAGES);
for (let n = 0; n < bare.length; n += 8) {
  await Promise.all(bare.slice(n, n + 8).map(async (i) => {
    i.seen = 1;
    try {
      const html = await get(i.url, 10000);
      const meta = (p) => { const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*>`, 'i'))?.[0]; return m ? decode(m.match(/content="([^"]*)"|content='([^']*)'/i)?.slice(1).find(Boolean) || '') : ''; };
      i.image ||= web(meta('og:image'));
      i.text ||= short(plain(meta('og:description') || meta('description')));
    } catch { /* останется без картинки */ }
  }));
}
if (list.length < 10) { console.error('Слишком мало новостей, файл не трогаю'); process.exit(1); }
writeFileSync(OUT, JSON.stringify({ at: now, items: list }));
console.log(`Всего ${list.length}, с картинкой ${list.filter((i) => i.image).length}`);
