// Собрано scripts/pack-helper.py
(()=>{
// Функция также поставляется в расширении. Читаем только подписи, индексы
// и ссылки в строках открытого списка. Никаких запросов к сервисам.
function readVisiblePlaylist(root, platform = '', base = '') {
  const result = {title:'', tracks:[], partial:true};
  if (!root?.querySelectorAll) return result;
  const origins = {
    spotify:'open.spotify.com', youtube:'music.youtube.com', soundcloud:'soundcloud.com',
    apple:'music.apple.com', yandex:'music.yandex.ru', vk:'vk.com',
  };
  const hostOf = host => {
    if (host==='open.spotify.com') return 'spotify';
    if (/^(?:(?:www|music|m)\.)?youtube\.com$/.test(host) || host==='youtu.be') return 'youtube';
    if (/^(?:m\.|www\.)?soundcloud\.com$/.test(host)) return 'soundcloud';
    if (/^(?:(?:geo\.|embed\.)?music|itunes)\.apple\.com$/.test(host)) return 'apple';
    if (/^music\.yandex\.(?:ru|by|kz|uz|com|com\.tr)$/.test(host)) return 'yandex';
    if (/^(?:m\.|www\.)?vk\.(?:com|ru)$/.test(host)) return 'vk';
    return '';
  };
  try { platform ||= hostOf(new URL(base).hostname); } catch {}
  if (!Object.hasOwn(origins,platform)) platform='';
  const ignored = 'script,style,template,noscript,svg,iframe,input,textarea,select,[hidden],[inert],[aria-hidden=true],nav,aside,footer,[role=navigation],[role=menu],ytmusic-player-bar,ytmusic-player-queue,[data-testid=now-playing-bar],[data-testid=recommendations]';
  const skip = new WeakMap();
  function invisible(el) {
    if (skip.has(el)) return skip.get(el);
    const view=el.isConnected && el.ownerDocument?.defaultView;
    const style=view ? view.getComputedStyle(el) : el.style;
    const hide=el.matches(ignored) || style?.display==='none' || style?.visibility==='hidden' ||
      style?.visibility==='collapse' || style?.opacity==='0' || style?.contentVisibility==='hidden';
    skip.set(el,hide);
    return hide;
  }
  function visible(el) {
    for (let p=el;p;p=p.parentElement) {
      if (invisible(p)) return false;
    }
    return true;
  }
  const clean = s => (s || '').replace(/[\s\u0000-\u001f]+/g,' ').trim().slice(0,320);
  const number = value => /^\d{1,7}$/.test(value) ? Number(value) : 0;
  const cache=new WeakMap();
  function text(el) {
    if (!el || !visible(el)) return '';
    if (cache.has(el)) return cache.get(el);
    const walker=el.ownerDocument.createTreeWalker(el,5,{acceptNode(n){
      return n.nodeType===3 ? 1 : invisible(n) ? 2 : 3;
    }});
    let value='', node;
    while (value.length<640 && (node=walker.nextNode())) value+=node.nodeValue.slice(0,640)+' ';
    value=clean(value);
    cache.set(el,value);
    return value;
  }
  const first=(el,s)=>Array.from(el.querySelectorAll(s)).find(n=>text(n));
  const read=(el,s)=>text(first(el,s));
  const label=el=>clean(el?.getAttribute('aria-label') || el?.getAttribute('title'));
  const labelled=(el,s)=>Array.from(el.querySelectorAll(s)).find(n=>visible(n) && label(n));
  const positionOf=v=>number((v || '').match(/^[#№]?\s*(\d{1,6})[.)]?$/)?.[1]);
  const durationOf=v=>/^\d{1,3}(?::[0-5]\d){1,2}$/.test(v) ? v.split(':').reduce((n,t)=>n*60+Number(t),0) : 0;
  function canonical(anchor, service) {
    const href=anchor?.getAttribute('href');
    if (!href || href.length>2048 || /[\s\\\u0000-\u001f\u007f]/.test(href) ||
      /%(?:2f|5c|25|00)|\/(?:\.|%2e){1,2}(?:\/|$)|%(?![0-9a-f]{2})/i.test(href.split(/[?#]/,1)[0])) return '';
    if (!service) {
      if (/^(?:\.?\/)?watch\?/.test(href)) service='youtube';
      else if (/^\/(?:intl-[a-z-]+\/)?track\/[a-zA-Z0-9]{22}(?:[/?#]|$)/.test(href)) service='spotify';
      else if (/^\/(?:album\/\d+\/)?track\/\d{1,16}(?:[/?#]|$)/.test(href)) service='yandex';
      else if (/^\/audio-?\d+_/.test(href)) service='vk';
      else if (/^\/[a-z]{2}\/(?:album|song)\//.test(href)) service='apple';
    }
    let u;
    try { u=new URL(href,service ? 'https://'+origins[service]+'/' : undefined); } catch { return ''; }
    const kind=hostOf(u.hostname);
    if (!kind || service && service!==kind || u.protocol!=='https:' || u.port || u.username || u.password) return '';
    const path=u.pathname.replace(/\/$/,'');
    if (kind==='spotify') {
      const match=path.match(/^\/(?:intl-[a-z-]+\/)?track\/([a-zA-Z0-9]{22})$/);
      if (match) return 'https://open.spotify.com/track/'+match[1];
    } else if (kind==='youtube') {
      const id=u.hostname==='youtu.be' ? path.slice(1) : path==='/watch' && u.searchParams.get('v');
      if (id && /^[\w-]{11}$/.test(id)) return 'https://music.youtube.com/watch?v='+id;
    } else if (kind==='apple') {
      const match=path.match(/^\/([a-z]{2})\/(song|album)\/(?:[^/]+\/)?([1-9]\d{0,14})$/);
      if (match) {
        const id=match[2]==='song' ? match[3] : u.searchParams.get('i');
        if (/^[1-9]\d{0,14}$/.test(id)) return 'https://music.apple.com/'+match[1]+'/song/'+id;
      }
    } else if (kind==='vk') {
      const match=path.match(/^\/audio(-?[1-9]\d{0,14}_\d{1,15})(?:_[\w-]+)?$/);
      if (match) return 'https://vk.com/audio'+match[1];
    } else if (kind==='yandex' && /^\/(?:album\/\d{1,16}\/)?track\/\d{1,16}$/.test(path)) {
      return 'https://music.yandex.ru'+path;
    } else if (kind==='soundcloud' && /^\/[\w-]{1,100}\/[\w-]{1,255}$/.test(path) &&
        !/^\/(?:you|discover|stream|search|settings|charts|stations|upload|connect|oauth2|terms-of-use)\//.test(path) &&
        !/\/(?:sets|likes|tracks|popular-tracks|reposts|followers|following)$/.test(path)) {
      return 'https://soundcloud.com'+path;
    }
    return '';
  }
  const types = {
    spotify:'[data-testid="tracklist-row"]',
    youtube:'ytmusic-responsive-list-item-renderer,ytd-playlist-video-renderer,ytmusic-playlist-panel-video-renderer',
    apple:'.songs-list-row,.song-list-row,[data-testid="track-lockup"],[data-testid="track-row"]',
    soundcloud:'.trackItem,.trackList__item,.compactTrackList__item,.soundList__item',
    yandex:'.d-track,[class*="Track_root__"],[class*="TrackCard_root__"],[class*="HorizontalCardContainer_root__"]',
    vk:'.audio_row,.audio_item,.audio_item_row,.AudioRow,.AudioCell,[class*="AudioRow__root"]',
  };
  const musicRows=Object.values(types).join(',')+',.track-row,.song-row,[itemtype$="MusicRecording"]';
  const rowSelector=musicRows+',tr,[role="row"],[role="listitem"],li';
  const titleSelector='.audio_row__title_inner,.audio_item__title,.ai_title,.AudioRow__title,.AudioCell__title,.d-track__title,[class*="Meta_title__"],[class*="Meta_albumTitle__"],[class*="Track_title__"],[class*="Track_trackTitle__"],.trackItem__trackTitle,.soundTitle__title,.songs-list-row__song-name,.song-name,[data-testid="track-lockup__title"],[data-testid="track-title"],[data-testid="internal-track-link"],.title-column .title,#video-title,.track-title,.song-title';
  const artistSelector='.audio_row__performers,.audio_row__performer,.audio_item__artist,.ai_artist,.AudioRow__artist,.AudioCell__artist,.d-track__artists,.d-track__artist,[class*="Meta_artist"],[class*="Track_artist"],.trackItem__username,.soundTitle__username,.songs-list-row__by-line,.songs-list-row__artist-name,.song-artist,[data-testid="track-lockup__subtitle"],[data-testid="track-artist"],.secondary-flex-columns .flex-column,.flex-column:not(.title),ytd-channel-name,#byline,.artist,.artists,.track-artist,[itemprop=byArtist]';
  const artistLinks='a[href*="/artist/"],a[href^="channel/"],a[href*="/channel/"],a[href^="/@"],a[href*="browse/UC"]';
  const anchorSelector='a[href*="/track/"],a[href*="/song/"],a[href*="watch?"],a[href*="youtu.be/"],a[href*="/audio"],a[href*="/album/"][href*="i="]';
  const indexSelector='.audio_row__position,.d-track__id,.trackItem__number,.songs-list-row__song-index,.song-number,[data-testid="track-number"],.index-column,#index,.track-number,[aria-colindex="1"]';
  const header='[data-testid="entityTitle"] h1,.audio_pl_snippet__title,.audio_pl__title,.page-playlist__title,[class*="PlaylistPage_title__"],.soundTitle__title span,ytmusic-responsive-header-renderer .title,ytmusic-detail-header-renderer .title';
  const area=first(root,'[data-testid="playlist-tracklist"],ytmusic-playlist-shelf-renderer,ytd-playlist-video-list-renderer,.songs-list,.trackList,.page-playlist__tracks,.audio_pl_edit_box,.audio_pl__list') || root;
  result.title=read(root,'h1') || read(root,header);
  let total=0, truncated=false;
  const stats=root.querySelectorAll('[data-testid="track-count"],.songs-list__footer,.audio_pl_snippet__stats,.playlistInfo__tracksCount,ytmusic-responsive-header-renderer .subtitle,.playlist-meta,[class*="PlaylistPage_info__"]');
  for (const n of stats) {
    const m=text(n).match(/(\d{1,7}(?:[., ]\d{3})?)\s*(?:трек|пес(?:ня|ни|ен)|композиц|tracks?\b|songs?\b)/i);
    if (m) { total=number(m[1].replace(/\D/g,''));break; }
  }
  const rows=new Set();
  const candidates=area.querySelectorAll(rowSelector);
  if (area.matches?.(rowSelector) && (area.matches(musicRows) || !area.querySelector(musicRows))) rows.add(area);
  for (const row of candidates) {
    if (rows.size>=10000) { truncated=true; break; }
    if (!visible(row) || row.querySelector('[role=columnheader],th') || row.closest('thead')) continue;
    if (!row.matches(musicRows) && row.querySelector(musicRows)) continue;
    let parent=row.parentElement;
    while (parent && !rows.has(parent) && parent!==area) parent=parent.parentElement;
    if (!rows.has(parent)) rows.add(row);
  }
  // При копировании части таблицы браузер может убрать оболочки строк.
  if (!rows.size) {
    for (const link of area.querySelectorAll(titleSelector+','+anchorSelector)) {
      if (rows.size>=5000) { truncated=true; break; }
      if (!text(link)) continue;
      let node=link.parentElement;
      for(let depth=0;node && depth<6;node=node.parentElement,depth++) {
        if (node.querySelector(artistSelector+','+artistLinks)) {
          if (node.querySelectorAll(anchorSelector).length<=1) rows.add(node);
          break;
        }
        if (node===area) break;
      }
    }
  }
  const headerCounts=new WeakMap(), columns=new WeakMap();
  function tableFields(row,cells) {
    const table=row.closest('table,[role=grid],[role=table]');
    if (!table || !cells.length) return {};
    if (!columns.has(table)) {
      const headers=Array.from(table.querySelectorAll('th,[role=columnheader]')).filter(visible).map(text);
      columns.set(table,{
        title:headers.findIndex(h=>/^(?:название|трек|песня|композиция|title|song|track(?: name)?)$/i.test(h)),
        artist:headers.findIndex(h=>/^(?:артист|исполнитель|группа|artist(?: name)?s?)$/i.test(h)),
      });
    }
    const index=columns.get(table);
    // В некоторых таблицах с порядковым номером заголовок «#» опущен.
    const offset=positionOf(text(cells[0])) && Math.min(index.title,index.artist)===0 ? 1 : 0;
    return {title:index.title>=0 ? text(cells[index.title+offset]) : '',
      artist:index.artist>=0 ? text(cells[index.artist+offset]) : ''};
  }
  for (const row of rows) {
    if (result.tracks.length>=5000) { truncated=true;break; }
    if (!visible(row)) continue;
    const service=platform || Object.keys(types).find(k=>row.matches(types[k]) || row.querySelector(types[k])) || '';
    const links=Array.from(row.querySelectorAll('a[href]')).filter(visible);
    const link=links.find(n=>text(n) && canonical(n,service)) || links.find(n=>canonical(n,service));
    const cells=Array.from(row.querySelectorAll('td,[role=gridcell],[role=cell]')).filter(visible);
    const genericTitle='.audio_row__title,.title,[itemprop=name]';
    const titleNode=first(row,titleSelector) || (text(link) && link) || first(row,genericTitle) ||
      labelled(row,titleSelector+','+genericTitle) || link;
    let title=text(titleNode) || label(titleNode);
    const names=service==='soundcloud'||service==='vk' ? [] :
      Array.from(row.querySelectorAll(artistLinks)).filter(n=>n!==link).map(text).filter(Boolean);
    let artist=[...new Set(names)].join(', ') || read(row,artistSelector) || label(labelled(row,artistSelector));
    if (!title || !artist) {
      const description=label(row)||label(labelled(row,'button[aria-label],[role="button"][aria-label]'));
      const parts=description.match(/^(?:play|pause|воспроизвести|слушать|пауза)\s+[«"]?(.+?)[»"]?\s+(?:by|исполнител[ья]|от)\s+(.+)$/i);
      if (parts) {title ||= parts[1];artist ||= parts[2];}
    }
    if ((!title || !artist) && cells.length>=2) {
      const fields=tableFields(row,cells);
      title ||= fields.title;
      artist ||= fields.artist;
    }
    if (!title && cells.length>=2) {
      const values=cells.map(text).filter(Boolean);
      const offset=positionOf(values[0]) ? 1 : 0;
      title=values[offset];
      if (!artist && values[offset+1] && !durationOf(values[offset+1])) artist=values[offset+1];
    }
    if (service==='youtube') artist=artist.replace(/\s+-\s+Topic$/i,'');
    const time=read(row,'time,.audio_row__duration,.d-track__duration,[class*="Track_duration__"],.songs-list-row__length,.song-duration,.duration,.fixed-column,#text.ytd-thumbnail-overlay-time-status,[data-testid="track-duration"]');
    let duration=durationOf(time);
    if (!duration) {
      const times=text(row).match(/(?:^|\s)(\d{1,3}(?::[0-5]\d){1,2})(?=\s|$)/g);
      if (times) duration=durationOf(times.at(-1).trim());
    }
    let position=positionOf(read(row,indexSelector)) || number(row.closest('[aria-posinset]')?.getAttribute('aria-posinset'));
    if (!position && cells.length) position=positionOf(text(cells[0]));
    const indexed=row.closest('[aria-rowindex]') || row.querySelector('[aria-rowindex]');
    const grid=row.closest('[aria-rowcount]');
    if (grid) {
      if (!headerCounts.has(grid)) headerCounts.set(grid,grid.querySelector('[role=columnheader],thead')?1:0);
      const offset=headerCounts.get(grid);
      total ||= Math.max(0,number(grid.getAttribute('aria-rowcount'))-offset);
      if (!position && indexed) position=number(indexed.getAttribute('aria-rowindex'))-offset;
    }
    if (!position && indexed) position=number(indexed.getAttribute('aria-rowindex'));
    total ||= number(row.closest('[aria-setsize]')?.getAttribute('aria-setsize'));
    const url=canonical(link,service);
    title=clean(title);artist=clean(artist);
    if (/^(?:https?:|javascript:|data:|blob:)/i.test(title) || /^(?:https?:|javascript:|data:|blob:)/i.test(artist)) continue;
    if (!title || !(artist || url || duration) || /^(?:название|title|song|трек)$/i.test(title) && /^(?:артист|исполнитель|artist)$/i.test(artist)) continue;
    result.tracks.push({title,artist,...(url && {url}),...(duration>0 && duration<86400 && {duration}),...(position>0 && {position})});
  }
  if (total) result.total=total;
  result.partial=truncated || !total || total!==result.tracks.length || result.tracks.some((t,i)=>t.position && t.position!==i+1);
  return result;
}

// Несколько перекрывающихся фрагментов списка с виртуальной прокруткой.
// Позиция важнее названия, у двух разных строк может быть одинаковая запись.
function collectRows(previous, page, platform) {
  const max=5000, snapshot=page.tracks.slice(0,max);
  const old=previous?.tracks || [];
  const numbered=snapshot.every(x=>x.position>0) && old.every(x=>x.position>0);
  const title=page.title || previous?.title || '';
  const total=page.total || previous?.total || 0;
  let tracks, ambiguous=!!previous?.ambiguous;
  const key=t=>t.url || JSON.stringify([t.title,t.artist,t.duration||0]);
  if (numbered) {
    const byPosition=new Map(old.map(t=>[t.position,t]));
    for (const t of snapshot) {
      const was=byPosition.get(t.position);
      if (was && key(was)!==key(t)) ambiguous=true;
      byPosition.set(t.position,t);
    }
    tracks=[...byPosition.values()].sort((a,b)=>a.position-b.position);
  } else {
    tracks=old.slice();
    const counts=new Map();
    const serial=t=>{
      const id=key(t), count=(counts.get(id)||0)+1;
      counts.set(id,count);
      return JSON.stringify([id,count]);
    };
    const seen=new Set(tracks.map(serial));
    counts.clear();
    for (const row of snapshot) if (!seen.has(serial(row))) tracks.push(row);
    if (old.length && tracks.length>Math.max(old.length,snapshot.length)) ambiguous=true;
  }
  if (tracks.length>max || page.tracks.length>max) ambiguous=true;
  tracks=tracks.slice(0,max);
  const partial=ambiguous || !total || total!==tracks.length || numbered && tracks.some((t,i)=>t.position!==i+1);
  return {format:'hollow-playlist-v1',platform,title,tracks,partial,total,ambiguous};
}

// Этот модуль запускается в изолированном контексте вкладки по нажатию
// пользователя. Данные не покидают вкладку, пока не открыт popup.
function captureVisible(read,collect) {
  const domains={
    spotify:/^open\.spotify\.com$/,soundcloud:/^(?:(?:m|www)\.)?soundcloud\.com$/,
    vk:/^(?:(?:m|www)\.)?vk\.(?:com|ru)$/,apple:/^(?:music|geo\.music|itunes)\.apple\.com$/,
    youtube:/^(?:(?:music|m|www)\.)?youtube\.com$/,yandex:/^music\.yandex\.(?:ru|by|kz|uz|com|com\.tr)$/,
  };
  const page=location.href;
  const platform=Object.keys(domains).find(k=>domains[k].test(location.hostname));
  if (!platform || location.protocol!=='https:' || location.port) return null;
  const prior=globalThis.__hollowScan;
  let snapshot=prior?.page===page ? prior.snapshot : null;
  prior?.stop();
  let timer=0, stopTimer=0;
  function stop(){
    document.removeEventListener('scroll',scroll,true);
    removeEventListener('pagehide',stop);
    clearTimeout(timer);
    clearTimeout(stopTimer);
    delete globalThis.__hollowScan;
  }
  function scan(){
    timer=0;
    if (location.href!==page) {stop();return;}
    const fragment=read(document,platform,location.origin);
    snapshot=collect(snapshot,fragment,platform);
    globalThis.__hollowScan={page,snapshot,stop};
  }
  function scroll(){
    if (!timer) timer=setTimeout(scan,240);
  }
  scan();
  document.addEventListener('scroll',scroll,true);
  addEventListener('pagehide',stop);
  stopTimer=setTimeout(stop,5*60*1000);
  return snapshot;
}

return captureVisible(readVisiblePlaylist,collectRows);
})();
