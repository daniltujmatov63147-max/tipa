import { parsePlaylistHtml } from './playlist-html.js';
import { readVisiblePlaylist } from './visible-playlist.js';
import { parsePastedList } from './playlist-paste.js';
import { LIST_TEXT_LIMIT, PLAYLIST_LIMIT } from './playlist-input.js';
import { services, makeList, listId, serviceName } from './playlist-model.js';

export const HTML_LIMIT=8*1024*1024;
const limit=()=>{throw Error('Список слишком большой. Раздели его на части.');};
const isPlatform=p=>typeof p==='string' && Object.hasOwn(services,p);

function readHTML(html, info) {
  if (html.length>HTML_LIMIT || new TextEncoder().encode(html).length>HTML_LIMIT) limit();
  // Содержимое template остаётся в отдельном неактивном документе.
  // В страницу ничего не вставляется, внешние ресурсы не загружаются.
  const box=document.createElement('template');
  box.innerHTML=html;
  const rows=readVisiblePlaylist(box.content,info?.platform,info?.url);
  if (rows.tracks.length) return rows;
  for (const hidden of box.content.querySelectorAll('[hidden],[inert],[aria-hidden="true"]')) hidden.remove();
  const old=parsePlaylistHtml(box.innerHTML,info?.platform);
  old.title ||= rows.title;
  return old;
}

export async function readList({file,text='',html='',layout='auto',info}) {
  let markup=/\.html?$/i.test(file?.name||'');
  if (file) {
    if (file.size>(markup ? HTML_LIMIT : LIST_TEXT_LIMIT)) limit();
    const buf=await file.arrayBuffer(), head=new Uint8Array(buf,0,Math.min(2,buf.byteLength));
    const enc=head[0]===255 && head[1]===254 ? 'utf-16le' : head[0]===254 && head[1]===255 ? 'utf-16be' : 'utf-8';
    try { text=new TextDecoder(enc,{fatal:true}).decode(buf); }
    catch { text=new TextDecoder('windows-1251').decode(buf); }
    html='';
    layout='auto';
  }
  markup ||= /^\s*<(?:!doctype|html|head|body|div|table|ol|ul|section|script|ytmusic-|ytd-)\b/i.test(text);
  let raw, platform=info?.platform || 'file';
  if (markup) raw=readHTML(text,info);
  else {
    if (text.length>LIST_TEXT_LIMIT || new TextEncoder().encode(text).length>LIST_TEXT_LIMIT) limit();
    if (/^\s*\{/.test(text)) {
      let obj;
      try { obj=JSON.parse(text); } catch {}
      if (obj?.format==='hollow-playlist-v1' && isPlatform(obj.platform) && Array.isArray(obj.tracks)) {
        raw=obj;
        platform=obj.platform;
        if (info?.platform!==platform) info=null;
      }
    }
    if (!raw && html && html.length<=HTML_LIMIT && layout==='auto' && !/^\s*[\[{]/.test(text)) {
      try { raw=readHTML(html,info); } catch {}
    }
    if (!raw?.tracks?.length) raw=parsePastedList(text,info?.platform || '',layout);
  }
  if (raw?.tracks?.length>PLAYLIST_LIMIT) limit();
  const fallback=file?.name?.replace(/\.[^.]+$/,'') || (info ? serviceName(platform) : 'Мой плейлист');
  const list=makeList(raw,platform,'',fallback);
  list.id=await listId(info,list);
  return list;
}
