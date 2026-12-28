import { validTrack, downloadable } from './search-core.js';
import { matchQuality } from './catalog-tools.js';
import { fileKey } from './playlist-model.js';

// В очередь полного воспроизведения отрывки и внешние виджеты не добавляем.
export function fullTrack(t, apple = false) {
  return validTrack(t) && (downloadable(t) || t.kind==='stream' || (apple && t.source==='apple'));
}

export function sameRecording(a,b) {
  return !!a.artist && !!b.artist && matchQuality(a,b)>=9 &&
    (!a.duration || !b.duration || Math.abs(a.duration-b.duration)<=Math.max(4,b.duration*.03));
}

export function findRecording(list, wanted, apple = false) {
  if (!wanted.artist || !wanted.title) return null;
  let best=null, gap=Infinity;
  for (const t of list) {
    if (!fullTrack(t,apple) || !sameRecording(t,wanted)) continue;
    const d = t.duration && wanted.duration ? Math.abs(t.duration-wanted.duration) : Infinity;
    if (!best || d<gap) { best=t;gap=d; }
  }
  return best;
}

// Порядок задаётся индексами, поэтому два одинаковых трека из плейлиста
// занимают разные позиции. При перемешивании текущая песня не прерывается.
export function setOrder(session, shuffled, random = Math.random) {
  const pos=session.order[session.index];
  session.shuffle=shuffled;
  const order=session.list.map((_,i)=>i);
  if (shuffled) {
    order.splice(pos,1);
    for(let i=order.length-1;i>0;i--) {
      const j=Math.floor(random()*(i+1));
      [order[i],order[j]]=[order[j],order[i]];
    }
    order.unshift(pos);
  }
  session.order=order;
  session.index=order.indexOf(pos);
}

export function stepIndex(session,delta,ended=false) {
  const {order,index,repeat}=session;
  if (ended && repeat==='one') return index;
  const next=index+delta;
  if (next>=0 && next<order.length) return next;
  return repeat==='all' ? (next+order.length)%order.length : -1;
}

export function playlistEntry(track, original, copy) {
  if (copy) return {...copy,id:'device:'+copy.id,deviceId:copy.id,kind:'device',key:track.key,source:'local'};
  return original ? {...original,key:track.key} :
    {id:'lookup:'+fileKey(track),kind:'lookup',title:track.title,artist:track.artist,duration:track.duration||0,key:track.key};
}
