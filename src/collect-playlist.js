// Несколько перекрывающихся фрагментов списка с виртуальной прокруткой.
// Позиция важнее названия, у двух разных строк может быть одинаковая запись.
export function collectRows(previous, page, platform) {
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
