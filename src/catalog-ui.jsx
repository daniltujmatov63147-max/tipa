import { useState } from 'preact/hooks';
import { S, emit, toast, saveKv } from './store.js';
import { Lazy, TrackCover } from './ui.jsx';
import { tracksWord } from './actions.js';
import { artistGroups, artwork, sortLabels, sortTracks } from './catalog-tools.js';
import { jamendoId } from './search-jamendo.js';
import { view, filterBy } from './discovery.js';
import * as I from './icons.jsx';

const local = ['added','plays','recent','liked','title','artist','duration','long','year'];
const online = ['popular','plays','recent','title','artist','duration','long','year'];
const menus = {
  library:local, artist:local, genre:['rank', ...online], search:['rank', ...online], saved:['added', ...online], profile:['rank', ...online],
};
export const orderFor = scope => menus[scope].includes(S.sortOrders[scope]) ? S.sortOrders[scope] : menus[scope][0];
export const ordered = (items, scope) => sortTracks(items,orderFor(scope),S.onlineStats);

export function SortMenu({ scope }) {
  const key = orderFor(scope);
  const title=k=>k==='rank' && scope==='genre' ? 'Порядок подборки' : sortLabels[k];
  const change = e => {
    S.sortOrders[scope] = e.currentTarget.value;
    saveKv('sortOrders');
    emit();
  };
  return <label class="catalog-sort">
    <span>{title(key)}</span><I.Down size={15}/>
    <select aria-label="Сортировка треков" value={key} onChange={change}>
      {menus[scope].map(k => <option key={k} value={k}>{title(k)}</option>)}
    </select>
  </label>;
}

export function Artwork({ value }) {
  const url = artwork(value);
  return url ? <img key={url} alt="" draggable={false} src={url} referrerpolicy="no-referrer"
    loading="lazy" decoding="async" onError={e => { e.currentTarget.hidden = true; }} /> : null;
}

export const hueFor = key => Array.from(key).reduce((a,c) => (a * 31 + c.codePointAt(0)) % 360, 0);
export function ArtistFace({ group: g }) {
  const photo = artwork(g.portrait) || artwork(S.feed.artists[g.id]?.photo);
  const initials = g.name.split(/\s+/).slice(0,2).map(w => [...w][0]).join('').toUpperCase();
  return <span class="artist-face" aria-hidden="true" style={{'--art-hue':hueFor(g.id)}}>
    {initials}
    {g.cover ? <TrackCover t={g.cover} class="round"/> : !photo && <Artwork value={g.art} />}
    {photo && <Artwork value={photo} />}
  </span>;
}

export function ArtistCards({ items, query = '', grid = false, onArtist }) {
  const groups = artistGroups(items, query);
  if (!groups.length) return grid ? <p class="none">Здесь появятся артисты из твоей медиатеки.</p> : null;
  if (grid) groups.sort((a,b) => a.name.localeCompare(b.name, 'ru'));
  const render = g => <li key={g.id}><button class="artist-card" onClick={() => onArtist(g.name)}>
    <ArtistFace group={g} />
    <b class="cut">{g.name}</b>
    <small>{tracksWord(g.tracks.length)}</small>
  </button></li>;
  return <section class={grid ? 'artist-grid' : 'artist-rail'} aria-label="Артисты">
    {!grid && <h2>Артисты</h2>}
    <ul>{grid ? <Lazy items={groups} render={render}/> : groups.slice(0,12).map(render)}</ul>
  </section>;
}

export function JamendoAccess() {
  const [id, setId] = useState(jamendoId());
  const write = value => {
    if (value && !/^[a-zA-Z0-9_-]{4,64}$/.test(value)) return toast('Проверь формат Client ID');
    try {
      if (value) localStorage.setItem('hollow.jamendo.id', value);
      else localStorage.removeItem('hollow.jamendo.id');
      if (!value && view.filter === 'jamendo') filterBy('all');
      setId(value);
      toast(value ? 'Jamendo подключён для следующего поиска' : 'Jamendo отключён');
    } catch { toast('Браузер не разрешил сохранить настройки'); }
  };
  return <>
    <h2>Музыка с Jamendo</h2>
    <p class="plain dim">Для поиска треков с разрешением на скачивание введи публичный Client ID из <a class="link" href="https://devportal.jamendo.com/" target="_blank" rel="noopener noreferrer">кабинета Jamendo</a>. Он останется в этом браузере. Секретный ключ не нужен.</p>
    <form class="catalog-search jamendo" onSubmit={e=>{ e.preventDefault(); write(id.trim()); }}>
      <label class="search"><input aria-label="Публичный Client ID Jamendo" value={id} placeholder="Client ID" onInput={e=>setId(e.currentTarget.value)} autoComplete="off" maxLength={64}/></label>
      <button class="btn" disabled={!id.trim()} type="submit">Сохранить</button>
    </form>
    {jamendoId() && <button class="link" onClick={()=>write('')}>Отключить Jamendo</button>}
  </>;
}
