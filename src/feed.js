import * as db from './db.js';
import { S, emit, library } from './store.js';
import { mainArtist, norm } from './text.js';
import { followed, lookUp, releasesOf, similar } from './news.js';

/*
 * Лента «Новинок». Сначала всё о своих исполнителях: новости, релизы, факты. Потом общие новости и те, кто может понравиться.
 * Общий файл новостей собирает scripts/feed.mjs, а кто именно нужен этому человеку, решается здесь, на телефоне.
 */
const STORIES = 'https://raw.githubusercontent.com/daniltujmatov63147-max/tipa/feed/feed.json';
const HOUR = 3600e3, DAY = 24 * HOUR;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const save = () => db.put('kv', 'feed', S.feed).catch(() => {});
const patch = (p) => { S.feed = { ...S.feed, ...p }; emit(); };
export const patchArtist = (name, p) => patch({ artists: { ...S.feed.artists, [norm(name)]: { name, ...S.feed.artists[norm(name)], ...p } } });

/* ---------- О ком новость ---------- */

const ABOUT_MUSIC = /рэп|хип-хоп|пев(ец|иц|ц)|групп|музык|исполнител|артист|альбом|сингл|трек|клип|песн|концерт|тур[а-я]?\s|хит|фит|солист|продюсер|релиз|чарт/i;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const EDGE = '[^\\p{L}\\p{N}]';

/** Узнаёт исполнителя в заголовке: «Макс Корж» и в «концерт Макса Коржа», а «Кино» только в разговоре о музыке. */
export function matcher(names) {
  const tests = names.filter(Boolean).map((name) => {
    const words = name.match(/[\p{L}\p{N}$!.'’-]+/gu) || [];
    // Фамилии склоняются, поэтому у русских слов окончание свободное.
    const forms = words.map((w) => (/^[а-яё]{4,}$/i.test(w) ? `${escape(w.replace(/[аеёийоуыэюяь]$/i, ''))}[а-яё]{0,3}` : escape(w)));
    if (!forms.length) return () => false;
    const one = words.length === 1;
    const re = new RegExp(`(?:^|${EDGE})${forms.join(`${EDGE}+`)}(?=$|${EDGE})`, one ? 'u' : 'iu');
    return (title, text) => re.test(title) && (!one || ABOUT_MUSIC.test(`${title} ${text}`));
  });
  return (s) => tests.some((t) => t(s.title, s.text || ''));
}

/* ---------- Сборка ---------- */

const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const tokens = (t) => new Set((t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).map((w) => w.slice(0, 5)));
const twins = (a, b) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n >= 3 && n / Math.min(a.size, b.size) >= 0.6; };

export function compose({ artists, stories, own = {}, cards, now = Date.now() }) {
  const mine = [], taken = new Set(), seen = [];
  const today = Math.floor(now / DAY);
  for (const { name } of artists) {
    const k = norm(name), c = cards[k] || {}, is = matcher([name, c.alias]);
    for (const s of [...(own[k] || []), ...stories]) {
      if (taken.has(s.url) || now - s.at > 45 * DAY || !is(s)) continue;
      taken.add(s.url);
      const w = tokens(s.title), twin = seen.find((x) => twins(x.w, w));
      if (twin) { if (!twin.item.image && s.image) Object.assign(twin.item, s); continue; }
      const item = { type: 'story', key: s.url, artist: name, photo: c.photo, ...s };
      seen.push({ w, item });
      mine.push(item);
    }
    for (const r of c.releases || []) mine.push({ type: 'release', key: r.id, photo: c.photo, ...r, at: Math.min(Date.parse(r.date) || 0, now + DAY) });
  }
  mine.sort((a, b) => b.at - a.at);
  // Чтобы один громкий исполнитель не занял весь верх, каждая следующая запись о нём опускается ниже.
  const count = new Map();
  for (const x of mine) { const c = count.get(x.artist) || 0; x.rank = x.at - c * 20 * HOUR; count.set(x.artist, c + 1); }
  mine.sort((a, b) => b.rank - a.rank);
  // Факты разбавляют новости: по одному на исполнителя, каждый день другой.
  const facts = artists.map(({ name }) => ({ name, c: cards[norm(name)] })).filter(({ c }) => c?.facts?.length)
    .map(({ name, c }) => ({ type: 'fact', key: `f${norm(name)}`, artist: name, photo: c.photo, text: c.facts[(today + hash(name)) % c.facts.length], url: c.wiki }))
    .sort((a, b) => hash(a.key + today) - hash(b.key + today));
  const feed = [];
  mine.forEach((x, i) => { feed.push(x); if (i % 3 === 2 && facts.length) feed.push(facts.shift()); });
  // Новость с картинкой и описанием интереснее голого заголовка.
  const rest = stories.filter((s) => !taken.has(s.url) && now - s.at < 14 * DAY)
    .map((s) => ({ type: 'story', key: s.url, ...s, rank: s.at + (s.image ? 10 * HOUR : 0) + (s.text ? 4 * HOUR : 0) })).sort((a, b) => b.rank - a.rank);
  return { mine: [...feed, ...facts], rest };
}

/* ---------- Источники ---------- */

const text = (x) => (typeof x === 'string' ? x : '');
const link = (u) => (/^https:\/\//.test(u) ? u : '');
const clean = (s) => ({ title: text(s.title), text: text(s.text), source: text(s.source), url: link(s.url), image: link(s.image), at: Number(s.at) || 0 });

async function loadStories(force) {
  if (!force && Date.now() - S.feed.storiesAt < HOUR / 2) return;
  const r = await fetch(STORIES, { cache: 'no-cache' });
  if (!r.ok) throw new Error('feed');
  patch({ stories: (await r.json()).items.map(clean).filter((s) => s.title && s.url), storiesAt: Date.now() });
}

const WIKI = 'https://ru.wikipedia.org/w/api.php?origin=*&format=json&formatversion=2&action=query&';
const MUSICIAN = /рэп|пев(ец|ица)|музык|групп|исполнител|диджей|дуэт|битмейкер|певч|автор песен/i;
const TELLING = /впервые|назван|псевдоним|родил|вырос|наград|преми|грэмми|рекорд|сам(ый|ая|ое|ым|ой)\s|основан|миллион|детств|школ|учил|в честь|дебют|первое место|возглавил|платинов|вдохнов|до того|раньше|отец|мать|работал/i;
const GRIM = /самоуб|изнасил|убий|убит|наркот|скончал|погиб|арест|тюрь|суд[аеу]?\s|уголовн/i;
// Вырванная из статьи фраза должна быть понятна сама: без «это», «альбом» неизвестно какой и прямой речи.
const TORN = /^(Это|Эт[аио][тй]?|Так|Также|Однако|При|Кроме|Помимо|Затем|Потом|После|Позже|Тогда|Там|Альбом|Песня|Трек|Клип|Сингл|Видео|Релиз|Пластинка|На |В (?:нём|ней|нем|него|альбом|этом|том)|По (?:его|её|словам)|Последн|Перв(?:ый|ая)|Втор|Трет)(?=[\s,а-яё]|$)|(?:^|[\s«(])(?:я|мы|мне|меня|мной|мой|моя|моё|мои|нас|нам|наш)(?=[\s,.!?»)]|$)|^[«"]/i;
export function factsFrom(extract) {
  const body = extract.split(/\n=+\s*(?:Дискография|Примечания|Ссылки|Литература|Награды и номинации|Фильмография|Видеография|Состав)/)[0];
  return body.split('\n').filter((l) => l && !l.startsWith('=')).flatMap((l) => l.replace(/\[\d+\]/g, '').split(/(?<=[а-яё»)]{2}[.!?])\s+(?=[А-ЯЁA-Z«])/))
    .map((s) => s.trim()).filter((s) => s.length > 55 && s.length < 260 && /[.!?]$/.test(s) && TELLING.test(s) && !GRIM.test(s) && !TORN.test(s) && (s.match(/«/g) || []).length === (s.match(/»/g) || []).length && !/\s(?:г|род|англ|им|ст|св|т)\.$/.test(s)).slice(0, 24);
}
async function loadFacts(name) {
  const q = async (params) => (await (await fetch(WIKI + new URLSearchParams(params))).json()).query?.pages || [];
  const found = await q({ generator: 'search', gsrlimit: 5, gsrsearch: `${name} музыкант OR рэпер OR певец OR певица OR группа`, prop: 'description|extracts', exintro: 1, explaintext: 1, exlimit: 5 });
  const page = found.sort((a, b) => a.index - b.index).find((p) => {
    const intro = (p.extract || '').slice(0, 400);
    return !/^(Дискография|Список)/.test(p.title) && MUSICIAN.test(`${p.description || ''} ${intro}`) && norm(`${p.title} ${intro}`).split(' ').join(' ').includes(norm(name));
  });
  if (!page) return { factsAt: Date.now(), facts: [] };
  const [full] = await q({ pageids: page.pageid, prop: 'extracts', explaintext: 1 });
  const bare = page.title.replace(/\s*\(.*\)$/, ''), [last, first] = bare.split(', ');
  return { factsAt: Date.now(), facts: factsFrom(full?.extract || ''), alias: first ? `${first} ${last}` : bare, wiki: `https://ru.wikipedia.org/?curid=${Number(page.pageid)}` };
}

// Личный поиск: редкие исполнители в общий файл не попадают. По четыре имени за раз и не спеша, у сервиса есть предел.
const SEARCH = 'https://api.rss2json.com/v1/api.json?rss_url=';
async function loadOwn(names) {
  const q = `(${names.map((n) => `"${n.replace(/"/g, '')}"`).join(' OR ')}) (рэпер OR певец OR певица OR группа OR альбом OR трек OR концерт) when:30d`;
  const r = await fetch(SEARCH + encodeURIComponent(`https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=ru&gl=RU&ceid=RU:ru`));
  if (!r.ok) throw new Error(`search ${r.status}`);
  const plain = document.createElement('textarea');
  return ((await r.json()).items || []).map((i) => {
    plain.innerHTML = text(i.title);
    const [, title, source] = plain.value.match(/^(.*) - ([^-]+)$/s) || [0, plain.value, 'Новости'];
    return clean({ title, source, url: i.link, at: Date.parse(`${text(i.pubDate).replace(' ', 'T')}Z`) });
  }).filter((s) => s.url && /[а-яё]/i.test(s.title) && !/вконтакте|youtube|^max$|дзен|tiktok/i.test(s.source));
}

/* ---------- Обновление ---------- */

let again = false;
export const mineNow = () => followed(library(), S.news.follow, S.news.muted);

export async function refreshFeed(force) {
  if (!S.ready) return;
  if (S.feedBusy) { again = true; return; }
  S.feedBusy = true;
  S.feedError = false;
  emit();
  let ok = 0;
  const card = (a) => S.feed.artists[norm(a.name)] || {};
  const old = (at, ms) => !at || Date.now() - at > ms;
  try { await loadStories(force); ok++; } catch { /* останутся прошлые новости */ }
  const artists = mineNow();
  let fails = 0;
  for (const a of artists) {
    const c = card(a);
    if (!force && !old(c.at, 12 * HOUR)) { ok++; continue; }
    try {
      const got = await lookUp(a.name);
      // Старые релизы только что добавленного исполнителя новыми не считаем.
      if (c.at) {
        const known = new Set(c.releases.map((r) => r.id)), fresh = got.releases.filter((r) => !known.has(r.id)).map((r) => r.id);
        if (fresh.length) S.news = { ...S.news, unseen: [...new Set([...(S.news.unseen || []), ...fresh])] };
      }
      patchArtist(a.name, { ...got, at: Date.now() });
      ok++; fails = 0;
    } catch { if (++fails > 2) break; }
    await wait(150);
  }
  for (const a of artists.slice(0, 40)) {
    if (!old(card(a).factsAt, 30 * DAY)) continue;
    try { patchArtist(a.name, await loadFacts(a.name)); } catch { break; }
    await wait(250);
  }
  save();
  db.put('kv', 'news', S.news).catch(() => {});
  S.feedError = !ok;
  S.feedBusy = false;
  emit();
  if (!S.feed.recs.length) await more().catch(() => {});
  const stale = artists.slice(0, 40).filter((a) => old(card(a).ownAt, 10 * HOUR));
  for (let i = 0; i < stale.length && !document.hidden; i += 4) {
    const four = stale.slice(i, i + 4);
    try {
      const found = await loadOwn(four.map((a) => a.name)), own = { ...S.feed.own };
      for (const a of four) { own[norm(a.name)] = found; patchArtist(a.name, { ownAt: Date.now() }); }
      patch({ own });
      save();
    } catch { break; }
    await wait(8000);
  }
  if (again) { again = false; refreshFeed(); }
}

/* ---------- Кто может понравиться ---------- */

let growing = false;
// Каждый вызов добавляет в ленту ещё несколько похожих исполнителей и их новинки. 0 значит, что похожие кончились.
export async function more() {
  if (growing) return null;
  growing = true;
  try {
    const have = new Set([...library().map((t) => norm(mainArtist(t.artist))), ...S.news.follow.map(norm), ...S.news.muted.map(norm), ...S.feed.recs.map((r) => norm(r.name))]);
    const from = [...mineNow().map((a) => S.feed.artists[norm(a.name)]).filter((c) => c?.id), ...S.feed.recs];
    if (!from.length || S.feedBusy) return null; // пока не от кого искать похожих
    const recs = [...S.feed.recs], asked = new Set(S.feed.asked);
    let added = 0;
    for (const a of from) {
      if (added >= 6) break;
      if (asked.has(a.id)) continue;
      asked.add(a.id);
      const near = (await similar(a.id)).filter((x) => x.photo && !have.has(norm(x.name))).slice(0, 3);
      for (const x of near) {
        have.add(norm(x.name));
        const [release] = (await releasesOf(x)).sort((p, q) => q.date.localeCompare(p.date));
        recs.push({ ...x, why: a.name, release: release || null });
        added++;
        await wait(100);
      }
    }
    patch({ recs: recs.slice(-300), asked: [...asked] });
    save();
    return added;
  } finally { growing = false; }
}
