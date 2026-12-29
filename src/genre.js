import { searchAudiusGenre } from './search-audius.js';
import { jamendoId, searchJamendoGenre, validJamendo } from './search-jamendo.js';

// Жанр для каталога и варианты написания для русскоязычного поиска.
// В сеть отправляем только значения из этого списка.
const catalog = [
  ['rap', 'Рэп', 'Hip-Hop/Rap', 'hiphop', 'рэп реп рэпа репа рэпом репом рэпе репе хипхоп хипхопа хипхопом хипхопе хипхопрэп'],
  ['rock', 'Рок', 'Rock', 'rock', 'рока роком роке hardrock alternativerock индирок indierock рокнролл rocknroll'],
  ['pop', 'Поп', 'Pop', 'pop', 'попса попсы попмузыка попмузыкой попсой'],
  ['electronic', 'Электроника', 'Electronic', 'electronic', 'электро электронная электроники электроникой edm electronica'],
  ['jazz', 'Джаз', 'Jazz', 'jazz', 'джаза джазом джазе джазовая'],
  ['lofi', 'Lo-Fi', 'Lo-Fi', 'lofi', 'лофи лоуфай лофай лоуфи lofibeats'],
  ['rnb', 'R&B', 'R&B/Soul', 'rnb', 'рнб ритмендблюз rhythmblues rnbsoul'],
  ['house', 'Хаус', 'House', 'house', 'хауса хаусом хаусе'],
  ['techno', 'Техно', 'Techno', 'techno', 'техномузыка'],
  ['classical', 'Классика', 'Classical', 'classical', 'классической классическая классики классикой classic'],
  ['ambient', 'Эмбиент', 'Ambient', 'ambient', 'эмбиента эмбиентом амбиент эмбиэнт'],
  ['metal', 'Метал', 'Metal', 'metal', 'металл металла металом металлом метала heavymetal хэвиметал'],
  ['trap', 'Трэп', 'Trap', 'trap', 'треп трэпом трепом трэпа трепа'],
  ['dnb', 'Драм-н-бейс', 'Drum & Bass', 'drumandbass', 'драмэндбейс драмэнбейс драмнбэйс драмэнбэйс днб drumandbass drumnbass'],
  ['funk', 'Фанк', 'Funk', 'funk', 'фанка фанком'],
  ['alternative', 'Альтернатива', 'Alternative', 'alternative', 'альтернативная альтернативы альтернативой'],
];

export const genres = catalog.map(([id, label, audius, tag], i) => ({ id, label, audius, tag, turn: (i * 5 % 7 - 3) * 11 }));

const normalize = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();
const aliases = new Map();
for (const [i, genre] of genres.entries()) {
  const { id, label, audius, tag } = genre;
  for (const word of [id, label, audius, tag, ...catalog[i][4].split(' ')])
    aliases.set(normalize(word).replaceAll(' ', ''), genre);
}

// Убираем лишь служебные слова. «Плейлист с репом» — жанр,
// а «Pop Smoke» и «Рок острова» остаются обычными поисковыми запросами.
const ignore = new Set(('найди собери сделай создай покажи включи хочу мне послушать слушать ' +
  'жанр жанра жанре стиле стиль плейлист плейлисты подборка подборку с со в из по ' +
  'музыка музыку музыки музыкой песни песен песня трек треки треков хиты топ лучшие лучшая ' +
  'русский русского русским зарубежный зарубежного зарубежным ' +
  'genre music playlist songs tracks hits best top').split(' '));

export function genreFor(query) {
  if (typeof query !== 'string' || !query || query.length > 240) return null;
  const normalized = normalize(query);
  return aliases.get(normalized.replaceAll(' ', '')) ||
    aliases.get(normalized.split(' ').filter(word => !ignore.has(word)).join('')) || null;
}

// Учитываем только прослушивания конкретной полной записи. Потоки без
// разрешённой загрузки остаются в обычном поиске.
export const popularJamendo = t=>t?.source==='jamendo' && validJamendo(t) && Number.isFinite(t.duration) &&
  t.duration>0 && Number.isSafeInteger(t.platformPlays) && t.platformPlays>=100000;
export async function loadGenre(genre, signal) {
  signal?.throwIfAborted();
  const g=genres.find(item=>item.id===(genre?.id || genre)) || genreFor(genre);
  if (!g || !jamendoId()) return [];
  const rows=await searchJamendoGenre(g.tag,signal);
  signal?.throwIfAborted();
  return rows.filter(popularJamendo)
    .sort((a,b)=>b.platformPlays-a.platformPlays)
    .map(t=>({...t,genre:g.label}));
}

// То, что сейчас слушают в этом жанре на Audius. Файла для скачивания тут обычно нет, песни играют онлайн.
export async function trendGenre(genre, signal) {
  signal?.throwIfAborted();
  const g=genres.find(item=>item.id===(genre?.id || genre));
  if (!g) return [];
  const rows=await searchAudiusGenre(g.audius,signal);
  signal?.throwIfAborted();
  return rows.map(t=>({...t,genre:g.label}));
}
