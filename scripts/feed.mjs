/*
 * Собирает музыкальные новости из открытых RSS в один файл feed.json. Запускается на GitHub по расписанию,
 * потому что сами сайты не разрешают браузеру читать свои ленты. Личных данных здесь нет: приложение
 * скачивает общий файл и уже на телефоне выбирает новости о своих исполнителях.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const OUT = process.argv[2] || 'feed.json';
const KEEP_DAYS = 30, MAX_ITEMS = 1000, MAX_PAGES = 80, MAX_NAMES = 500;
// music: лента целиком о музыке, остальные проходят через фильтр по словам.
const FEEDS = [
  { name: 'InterMedia', url: 'https://www.intermedia.ru/rss/all' },
  { name: 'Lenta.ru', url: 'https://lenta.ru/rss/news/culture' },
  { name: 'HipHop4Real', url: 'https://www.hiphop4real.com/feed/', music: true },
  { name: 'Газета.ru', url: 'https://www.gazeta.ru/export/rss/culture.xml' },
  { name: 'Газета.ru', url: 'https://www.gazeta.ru/export/rss/culture_more.xml' },
  { name: 'Российская газета', url: 'https://rg.ru/xml/index.xml' },
  { name: 'МК', url: 'https://www.mk.ru/rss/culture/index.xml' },
  { name: 'StarHit', url: 'https://www.starhit.ru/rss/' },
  { name: '7Дней', url: 'https://7days.ru/rss/' },
];
const google = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=ru&gl=RU&ceid=RU:ru`;
for (const q of ['рэпер', 'певица', 'певец', 'новый альбом', 'новый трек', 'новый клип', 'рок-группа', 'хип-хоп', 'концертный тур', 'музыкальный чарт']) {
  FEEDS.push({ name: 'Google', url: google(`${q} when:4d`), google: true });
}

// Новости об известных исполнителях. Список общий, по чартам и похожим артистам, а не из чьей-то медиатеки.
const deezer = async (path) => (await (await fetch(`https://api.deezer.com/${path}`, { signal: AbortSignal.timeout(15000) })).json()).data || [];
const names = new Map(); // имя -> id
for (const path of ['chart/0/artists?limit=30', 'chart/116/artists?limit=30', 'chart/132/artists?limit=20', 'chart/152/artists?limit=20']) {
  try { (await deezer(path)).forEach((a) => names.set(a.name, a.id)); } catch { /* без этого чарта */ }
}
for (const q of ['Баста', 'Morgenshtern', 'Скриптонит', 'Макс Корж', 'Zivert', 'Сплин', 'Клава Кока', 'Земфира', 'Big Baby Tape', 'Три дня дождя', 'Drake', 'Eminem', 'Billie Eilish', 'Linkin Park']) {
  try {
    const [a] = await deezer(`search/artist?limit=1&q=${encodeURIComponent(q)}`);
    names.set(a.name, a.id);
    (await deezer(`artist/${a.id}/related?limit=20`)).forEach((x) => names.set(x.name, x.id));
  } catch { /* без этих исполнителей */ }
}
// Похожие на похожих: так в список попадают и менее громкие имена.
for (const id of names.values()) { // Map обходится вместе с добавленным по ходу
  if (names.size >= MAX_NAMES) break;
  try { (await deezer(`artist/${id}/related?limit=12`)).forEach((x) => names.set(x.name, x.id)); } catch { /* дальше */ }
  await new Promise((r) => setTimeout(r, 120));
}
const pool = [...names.keys()].map((n) => n.replace(/"/g, '')).sort();
// За один запуск половина списка, за следующий другая: найденное хранится месяц.
const half = Math.floor(Date.now() / 72e5) % 2;
for (let i = half * 5; i < pool.length; i += 10) {
  FEEDS.push({ name: 'Google', url: google(`(${pool.slice(i, i + 5).map((n) => `"${n}"`).join(' OR ')}) (рэпер OR певец OR певица OR группа OR альбом OR трек OR клип) when:14d`), google: true });
}
console.log('Исполнителей в поиске:', pool.length);

const MUSIC = /рэп(ер|а|у|$|\s)|пев(ец|иц|ц[аоуы])|альбом|сингл|трек(?!ер|инг)|клип|концерт|музык|рок-|хип-хоп|песн|диджей|группа? «|солист|вокалист|битмейкер|грэмми|саундтрек|чарт|фит(а|ом)?\s/i;
const ALIEN = /вконтакте|vietnam|스타|youtube|^max$|дзен|ozon|livejournal|sortir|telegram|tiktok|rutube|pikabu/i; // не новости, а посты и автопереводы
const JUNK = /[іїєґў]|^[^а-яё]+$|\(видео\)|онлайн бесплатно|скачать|текст песни|аккорды|гороскоп|промокод|слушать онлайн|купить билет/i;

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
      title = title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title.replace(/ - [^-]+$/, '');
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
old.filter((i) => !JUNK.test(i.title) && !ALIEN.test(i.source)).forEach(add);
const work = async (f) => {
  try {
    const all = parse(await get(f.url), f);
    const good = all.filter((i) => i.title && i.url && i.at && i.at < now + 36e5 && (f.music || MUSIC.test(`${i.title} ${i.text}`)) && !JUNK.test(i.title) && !ALIEN.test(i.source));
    good.forEach(add);
    console.log('есть', f.name, f.url.slice(0, 60), `${good.length} из ${all.length}, с картинкой ${good.filter((i) => i.image).length}`);
  } catch (e) { console.log('нет ', f.name, f.url.slice(0, 60), e.message); }
};
for (let i = 0; i < FEEDS.length; i += 6) await Promise.all(FEEDS.slice(i, i + 6).map(work));

// Одну новость пересказывают десятки сайтов: оставляем вариант с картинкой или самый ранний.
const words = (t) => new Set(t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)?.map((w) => w.slice(0, 5)));
const same = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n / Math.min(a.size, b.size) >= 0.6 && n >= 3; };
const list = [];
for (const i of [...items.values()].filter((x) => now - x.at < KEEP_DAYS * 864e5).sort((a, b) => !!b.image - !!a.image || a.at - b.at)) {
  const w = words(i.title);
  if (!list.some((x) => Math.abs(x.i.at - i.at) < 4 * 864e5 && same(x.w, w))) list.push({ i, w });
}
list.splice(0, list.length, ...list.map((x) => x.i).sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS));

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
