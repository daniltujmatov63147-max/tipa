import { norm } from './text.js';
import { missingReleases, missingFiles } from './archive-missing.js';
import { blocSonic, enoughRecords } from './composers-index.js';

// Точное соответствие тегам лейблов. Например, трип-хоп не попадает в хип-хоп.
const tags={
  'hip-hop':'rap', hiphop:'rap', rock:'rock', 'indie-rock':'rock', 'surf-rock':'rock',
  'alternative-rock':'alternative', pop:'pop', 'indie-pop':'pop', electropop:'pop',
  electronic:'electronic', electronica:'electronic', electro:'electronic',
  jazz:'jazz', house:'house', techno:'techno', ambient:'ambient', metal:'metal',
  classical:'classical', 'drum-n-bass':'dnb', soul:'rnb', indie:'alternative',
};
const aliases={
  rap:'рэп реп хип хоп хипхоп hip hop hiphop', rock:'рок', alternative:'альтернатива',
  pop:'поп', electronic:'электронная электроника электро', jazz:'джаз', house:'хаус',
  techno:'техно', ambient:'эмбиент', metal:'метал металл', classical:'классика классическая',
  dnb:'драм н бейс днб drum and bass',
};

function blocTrack(row) {
  const [id,title,slug,filename,duration]=row;
  return {id,title,filename,duration,page:'https://blocsonic.com/releases/track/'+slug+'/'};
}

function enoughTrack(filename,cat) {
  // У лейбла в списке треков только имена MP3. Автор проверен при построении индекса.
  const [,number,name]=filename.match(/^(\d+)_[\w.-]+?_-_([\w.-]+)\.mp3$/);
  const title=name.replaceAll('_',' ').replace(/\s+/g,' ').trim().replace(/^./,s=>s.toUpperCase());
  return {id:cat+'-'+number,title,filename,duration:0,page:'https://enoughrecords.scene.org/release/'+cat};
}

// Сайты лейблов не отдают файлы другим страницам, поэтому берём их же релизы
// из Internet Archive: имена папок и файлов там те же.
const media='https://archive.org/download/';
const folderOf=folder=>folder.replace(/^archive\/download\//,'');

function source(id,label,origin,albums,decode) {
  let index;
  function catalog() {
    if (index) return index;
    const tracks=new Map(), urls=new Set();
    for (const [artist,album,year,styles,cc,folder,cover,release,files] of albums) {
      const genres=[...new Set(styles.map(tag=>tags[tag]).filter(Boolean))];
      const genre=styles.join(', ');
      const art=cover ? origin+cover : '';
      const license='CC '+cc.toUpperCase()+' 4.0';
      const licenseUrl='https://creativecommons.org/licenses/'+cc+'/4.0/';
      const terms=norm([artist,album,label,genre,...genres,...genres.map(g=>aliases[g])].join(' '));
      for (const file of files) {
        const part=decode(file,release);
        if (missingFiles.has(part.filename)) continue;
        const stream=media+folderOf(folder)+part.filename;
        const track={...part,id:id+':'+part.id,source:id,artist,album,year,genre,art,
          kind:'full',download:true,stream,mime:'audio/mpeg',license,licenseUrl};
        const title=norm(track.title);
        tracks.set(track.id,{track,genres,title,artistName:norm(artist),words:' '+title+' '+terms+' '});
        urls.add(stream);
      }
    }
    index={tracks,urls};
    return index;
  }

  return {
    label,
    valid(t) {
      if (t?.source!==id || typeof t.id!=='string') return false;
      const known=catalog().tracks.get(t.id)?.track;
      return !!known && ['title','artist','album','duration','art','year','page','kind','download','stream','filename','mime','license','licenseUrl']
        .every(field=>known[field]===t[field]);
    },
    url(value,redirect=false) {
      if (typeof value!=='string') return false;
      if (!redirect) return catalog().urls.has(value);
      // Archive отправляет на сервер хранения: /N/items/<релиз>/<файл>.
      let u;
      try { u=new URL(value); } catch { return false; }
      if (u.protocol!=='https:' || u.port || u.username || u.password || u.search || u.hash || !/^(?:[a-z0-9-]+\.)*archive\.org$/.test(u.hostname)) return false;
      return catalog().urls.has(media+u.pathname.replace(/^\/(?:\d+\/items|download)\//,''));
    },
    async search(query,signal) {
      signal?.throwIfAborted();
      if (typeof query!=='string' || query.length>160) return [];
      const input=norm(query);
      if (!input) return [];
      const tokens=input.split(' ').map(w=>' '+w+(w.length<3?' ':''));
      const hits=[];
      for (const {track,title,artistName,words} of catalog().tracks.values()) {
        if (!tokens.every(token=>words.includes(token))) continue;
        const exact=title===input || artistName+' '+title===input || title+' '+artistName===input;
        const score=exact ? 3 : title.startsWith(input) ? 2 : title.includes(input) ? 1 : 0;
        hits.push({track,score});
      }
      return hits.sort((a,b)=>b.score-a.score).slice(0,20).map(({track})=>({...track}));
    },
    genre(genreId,signal) {
      signal?.throwIfAborted();
      const seen=new Set(), first=[], rest=[];
      for (const {track,genres} of catalog().tracks.values()) {
        if (!genres.includes(genreId)) continue;
        const artist=norm(track.artist);
        (seen.has(artist) ? rest : first).push(track);
        seen.add(artist);
        if (first.length===20) break;
      }
      return first.concat(rest).slice(0,20).map(track=>({...track}));
    },
  };
}

export const composerSources={
  blocsonic:source('blocsonic','blocSonic','https://blocsonic.com',
    blocSonic.filter(row=>row[5].startsWith('archive/download/')),blocTrack),
  enough:source('enough','Enough Records','https://enoughrecords.scene.org',
    enoughRecords.filter(row=>!missingReleases.has(row[7])),enoughTrack),
};
