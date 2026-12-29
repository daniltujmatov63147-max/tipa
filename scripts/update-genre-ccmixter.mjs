// Обновляет только индекс карточек, аудио не запрашивается.
// node scripts/update-genre-ccmixter.mjs [каталог с сохранёнными JSON]
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {ccMixterRows} from '../src/search-ccmixter.js';
const tags={"rap":["hip_hop","rap"],"rock":["rock"],"pop":["pop"],"electronic":["electronic"],"jazz":["jazz"],"lofi":["lofi","lo_fi"],"rnb":["rnb","r_b","rhythm_and_blues"],"house":["house"],"techno":["techno"],"classical":["classical"],"ambient":["ambient"],"metal":["metal","heavy_metal"],"trap":["trap"],"dnb":["drum_and_bass","dnb","drum_n_bass"],"funk":["funk"],"alternative":["alternative"]};
const genres={}, songs=new Map();
for (const [id,words] of Object.entries(tags)) {
  const hits=[];
  for (const word of words) {
    const url='https://ccmixter.org/api/query?f=json&tags='+word+',remix&sort=rank&limit=36';
    const list=process.argv[2] ? JSON.parse(await readFile(join(process.argv[2],word+'.json'),'utf8')) :
      await (await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)})).json();
    if (!Array.isArray(list)) throw Error('Неверные метаданные '+word);
    for (const item of list) {
      const [track]=ccMixterRows([item]);
      if (!track || !item.upload_tags.split(',').includes(word) || track.duration<60 || track.duration>900 ||
          !Number.isSafeInteger(item.upload_num_scores) || item.upload_num_scores<1) continue;
      const owner=item.user_name;
      hits.push({track,owner,score:item.upload_num_scores});
    }
  }
  const picked=[], artists=new Map();
  for (const {track:t,owner,score} of hits.sort((a,b)=>b.score-a.score)) {
    const key=t.id.slice('ccmixter:'.length);
    if (picked.includes(key) || (artists.get(owner)||0)>=2) continue;
    if (!songs.has(key)) songs.set(key,[key,owner,t.artist,t.title,t.stream.split('/').pop(),t.duration,
        t.licenseUrl.split('/licenses/')[1],score]);
    artists.set(owner,(artists.get(owner)||0)+1);
    picked.push(key);
    if (picked.length>=18) break;
  }
  if (picked.length<4) throw Error('Недостаточно проверенных карточек '+id);
  genres[id]=picked;
}
const json=JSON.stringify;
const code=[
  '// ccMixter / ArtisTech Media, https://ccmixter.org/about · CC BY-NC 4.0 (метаданные).',
  '// Выборка из запросов sort=rank по тегам. У каждого трека своя лицензия. Последнее поле — upload_num_scores.',
  'export const genreMixes=[',
  ...[...songs.values()].map(s=>'  '+json(s)+','),'];',
  'export const mixIDs='+json(genres)+';',''
].join('\n');
console.log(songs.size,Object.entries(genres).map(([k,v])=>k+'='+v.length).join(', '));
await writeFile(new URL('../src/ccmixter-genres.js',import.meta.url),code);

