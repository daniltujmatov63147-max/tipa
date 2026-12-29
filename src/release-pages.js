import { artistSources, givesFiles } from './search-core.js';
import { artistDownloads } from './artist-downloads.js';
import { indexLocal, localCopy } from './playlist-model.js';
import { fileTarget, spellings, translit } from './catalog-tools.js';
import { norm, mainArtist } from './text.js';

// Ссылки на папки не являются аудиофайлами. Берём страницы исключительно
// из списка артиста, никогда из URL или текста импортированного плейлиста.
const promo=artistSources.promodj.entries().map(({artist,title,page,source})=>({artist,title,album:'',page,source}));
const releases=[...artistDownloads,...promo].filter(row=>
  /^https:\/\/(?:promodj\.com\/dj(?:groove|smash)\/tracks\/\d+\/\w+|kasta\.world\/release\/novinki\/|www\.9rayon\.ru\/tvorchestvo\/audio\/[a-z0-9.-]+)$/.test(row.page)
);
const index=indexLocal(releases);
export function releaseFor(song) {
  if (!song?.title) return null;
  const target=fileTarget(song);
  if (!target.artist) return null;
  const page=localCopy(index,target);
  if (page) return page;
  // Файл лежит на сайте, который не отдаёт его странице: ведём к кнопке автора.
  const file=artistFile(song);
  return file && !givesFiles(file.source) ? file : null;
}

const names=new Map();
function register(key,record) {
  if (!key) return;
  if (!names.has(key)) names.set(key,new Map());
  names.get(key).set(record.page,record);
}
for (const record of releases) {
  const artist=mainArtist(record.artist), title=norm(record.title);
  for (const name of spellings(artist,true)) {
    register(name,record);
    for (const part of [title,translit(title),norm(record.album),translit(record.album)].filter(Boolean)) {
      register(name+' '+part,record);
      register(part+' '+name,record);
    }
  }
  register(norm(record.artist+' '+record.title),record);
  register(norm(record.album),record);
}

// В обычном поиске показываем один переход на релиз, даже если подошли
// все его песни. По короткому названию без артиста ссылку не предлагаем.
export function searchReleases(query,wanted) {
  if (wanted) {
    const exact=releaseFor(wanted);
    return exact ? [exact] : [];
  }
  const q=norm(query).replace(/(?:девятый|9 й) район/gu,'9 район');
  if (!q) return [];
  const matches=names.get(q) || names.get(translit(q));
  if (!matches) return [];
  return [...matches.values()];
}

// В карточке и в очереди используются одни и те же правила сопоставления.
// Индекс содержит только проверенные ссылки на отдельные полные записи.
let direct;
export function artistFile(song) {
  if (!fileTarget(song).artist) return null;
  direct ||= indexLocal(Object.values(artistSources).flatMap(source=>source.entries().filter(source.valid)));
  const row=localCopy(direct,song);
  return row && {...row};
}
