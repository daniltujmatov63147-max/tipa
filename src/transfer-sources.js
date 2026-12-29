import { indexedCollections, TRANSFER_FILES, createTransferSearch, available, validTrack, downloadable } from './search-core.js';
import { localCatalog } from './catalog-json.js';
import { candidatesFor, transferQueries } from './playlist-model.js';
import { artistFile } from './release-pages.js';
import { fileTarget } from './catalog-tools.js';
import { youtubeLink, describeYouTube } from './search-youtube.js';

// Строка экспорта иногда состоит из одной ссылки. Уточняем карточку
// только у YouTube и не рассылаем идентификатор ролика другим площадкам.
export async function resolveTransferSong(song,signal) {
  const video=youtubeLink(song.url);
  if (!video || (song.title!==video.title && fileTarget(song).artist)) return song;
  const meta=await describeYouTube(video,signal);
  if (!meta) return song;
  const {artist,title}=fileTarget(meta);
  return artist && title ? {...song,title,artist} : song;
}

export function transferSources() {
  const builtIn = new Set([...Object.keys(indexedCollections),'incompetech']);
  if (!localCatalog()) builtIn.add('ccmixter');
  const keys = TRANSFER_FILES.filter(available);
  return {indexed:keys.filter(k=>builtIn.has(k)),remote:keys.filter(k=>!builtIn.has(k))};
}

function pause(signal) {
  return new Promise(resolve=>{
    const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
    const timer=setTimeout(finish,350);
    signal.addEventListener('abort',finish,{once:true});
  });
}

// Быстрые каталоги могут проверять следующее написание, пока медленные
// отвечают на первое. Во время прослушивания не начинаем новых запросов.
async function* matches(keys,remote,terms,target,{signal,health,report,online,makeSearch,now}) {
  const controller=new AbortController(), buffer=[];
  const stop=controller.signal;
  let wake, resume, done=false;
  const cancel=()=>{controller.abort();wake?.();resume?.();};
  signal.addEventListener('abort',cancel,{once:true});

  // В одной группе не более одного запроса на источник одновременно.
  // Очередной вариант ждёт, пока предыдущие совпадения будут разобраны.
  let ready;
  async function check(key) {
    if (remote && health.get(key)?.until > now()) return report(key,true);
    const search=makeSearch();
    for (const term of terms) {
      if (stop.aborted || !online()) return;
      if (remote && term!==terms[0]) await pause(stop);
      while (ready && !stop.aborted) await ready;
      if (stop.aborted || !online()) return;
      let failed=false;
      await search(term,[key],(_,result)=>{
        if (stop.aborted) return;
        failed=result.error;
        report(key,failed);
        if (failed) return;
        const hits=candidatesFor(result.tracks,target);
        if (hits.length) {
          buffer.push(...hits);
          ready ||= new Promise(r=>{ resume=r; });
          wake?.();
        }
      },stop,target);
      if (stop.aborted) return;
      if (failed) {
        const failures=(health.get(key)?.failures||0)+1;
        health.set(key,{failures,until:failures>=3 ? now()+15000 : 0});
        return;
      }
      health.delete(key);
    }
  }

  try {
    const pending=Promise.all(keys.map(check)).finally(()=>{ done=true; wake?.(); });
    while (!stop.aborted && (!done || buffer.length)) {
      if (!buffer.length) await new Promise(resolve=>{wake=resolve;});
      if (stop.aborted) return;
      for (const hit of candidatesFor(buffer.splice(0),target)) {
        if (stop.aborted) return;
        yield hit;
      }
      if (!buffer.length) { ready=null; resume?.(); resume=null; }
    }
    if (!stop.aborted) await pending;
  } finally {
    signal.removeEventListener('abort',cancel);
    cancel();
  }
}

export async function* findRecordings(song, {
  signal, health=new Map(), personal, saved=[], report=()=>{}, online=()=>navigator.onLine,
  sources=transferSources(), makeSearch=()=>createTransferSearch(6500), now=Date.now,
}) {
  const target=fileTarget(song), terms=transferQueries(target), seen=new Set();
  if (signal.aborted || !terms.length) return;
  if (personal?.file && candidatesFor([personal],target).length) yield personal;
  if (signal.aborted || !online()) return;
  function unique(hit) {
    // Для официальных оригиналов адрес может меняться при каждом запросе.
    const key=hit.source==='audiusfiles' ? hit.id : hit.stream;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  }
  for (const hit of candidatesFor(saved.filter(t=>validTrack(t) && downloadable(t)),target)) {
    if (signal.aborted) return;
    if (unique(hit)) yield hit;
  }
  // Даже при нескольких сотнях одноимённых результатов запись из индекса
  // не пропадёт из-за лимита длины обычной поисковой выдачи.
  const direct=artistFile(song);
  if (direct && sources.indexed.includes(direct.source) && unique(direct)) {
    if (signal.aborted || !online()) return;
    report(direct.source,false);
    yield direct;
  }
  for (const keys of [sources.indexed,sources.remote]) {
    if (signal.aborted || !online()) return;
    if (!keys.length) continue;
    const options={signal,health,report,online,makeSearch,now};
    for await (const hit of matches(keys,keys===sources.remote,terms,target,options)) {
      if (unique(hit)) yield hit;
    }
  }
}
