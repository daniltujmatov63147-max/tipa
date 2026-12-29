import { parseBlob } from 'music-metadata';
import { fileCredits } from './import.js';
import { looksAudio } from './audio-file.js';
import { indexLocal, localCopy } from './playlist-model.js';

// До подтверждения импорта храним только ссылки на выбранные файлы.
// Ни путь к папке, ни имя файла не попадают в сетевые запросы.
async function describe(file) {
  if (!(file instanceof File) || !file.size || !looksAudio(file)) return null;
  let common={}, duration=0;
  try {
    const m=await parseBlob(file,{skipCovers:true,duration:false});
    common=m.common;
    if (Number.isFinite(m.format.duration) && m.format.duration>0) duration=m.format.duration;
  } catch { /* браузер может проиграть файл даже без распознанных тегов */ }
  const {artist,title}=fileCredits(file.name,common);
  if (!artist || !title) return null;
  return {file,artist,title,duration,source:'local',id:'local:'+crypto.randomUUID(),kind:'full',download:true};
}

export async function matchPersonal(files,tracks,signal,progress,onIndex) {
  const check=()=>{
    if (signal?.aborted) throw signal.reason || new DOMException('Поиск отменён','AbortError');
  };
  check();
  const rows=[];
  let done=0;
  for (const file of files) {
    check();
    const item=await describe(file);
    check();
    if (item) rows.push(item);
    done++;
    if (done%20===0 || done===files.length) {
      progress?.(done,files.length);
      if (done<files.length) await new Promise(resolve=>setTimeout(resolve,0));
    }
  }
  check();
  const index=indexLocal(rows), matches=new Map();
  for (const track of tracks) {
    const item=localCopy(index,track);
    if (item) matches.set(track.key,item);
  }
  onIndex?.(index);
  return matches;
}
