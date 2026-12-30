import { useMemo, useState } from 'preact/hooks';
import { S, library, toast, emit } from './store.js';
import { onlineSongs } from './songs.js';
import { norm, plural } from './text.js';
import { readLink } from './letter.js';
import { Cover, TrackCover, Lazy } from './ui.jsx';
import * as I from './icons.jsx';

export const songsWord = (n) => plural(n, 'песня', 'песни', 'песен');

// Отдаёт ссылку: системное «Поделиться» на телефоне, на компьютере буфер обмена.
export async function copyLink(link) {
  try { await navigator.clipboard.writeText(link); toast('Ссылка скопирована'); return true; } catch { toast('Не получилось скопировать. Выдели ссылку и скопируй сам'); return false; }
}
export async function shareLink(link, text) {
  const phone = /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
  if (!phone || !navigator.share) return copyLink(link);
  try { await navigator.share({ text, url: link }); return true; } catch (e) { return e?.name === 'AbortError' ? false : copyLink(link); }
}

/* Выбор песен: вся музыка, поиск и готовые списки целиком. */
export function SongPicker({ title, picked, onPick, onMany, onDone, action = 'Готово' }) {
  const [q, setQ] = useState('');
  const all = useMemo(() => [...library(), ...onlineSongs()], [S.tracks, S.playlists, S.onlineTracks]);
  const nq = norm(q), list = nq ? all.filter((t) => norm(`${t.title} ${t.artist} ${t.album || ''}`).includes(nq)) : all;
  const sets = [
    ['Любимое', library().filter((t) => t.liked)],
    ...S.albums.map((a) => [a.name, a.ids.map((id) => S.tracks.get(id)).filter(Boolean)]),
    ...S.playlists.map((p) => [p.title, p.tracks]),
  ].filter(([, ts]) => ts.length);
  return (
    <>
      <div class="head"><h2>{title}</h2><button class="link" onClick={onDone}>{action}</button></div>
      <label class="search"><I.Search size={20} /><input type="search" placeholder="Песня или исполнитель" value={q} onInput={(e) => setQ(e.currentTarget.value)} /></label>
      {!nq && sets.length > 0 && <div class="sets" role="group" aria-label="Добавить список целиком">{sets.map(([name, ts], i) => <button key={i} onClick={() => onMany(ts, name)}><b>{name}</b><small>{songsWord(ts.length)}</small></button>)}</div>}
      {!all.length && <p class="none">Здесь пока нет музыки. Добавь файлы или перенеси плейлист, и песни появятся.</p>}
      {all.length > 0 && !list.length && <p class="none">Ничего не нашлось</p>}
      <ul class="rows"><Lazy key={nq} items={list} render={(t) => {
        const on = picked.has(t.id);
        return <li class="row" key={t.id}><button class="row-main" aria-pressed={on} onClick={() => onPick(t)}>{t.online ? <Cover /> : <TrackCover t={t} />}
          <span class="row-text"><b>{t.title}</b><span>{t.artist || 'Неизвестный исполнитель'}</span></span><span class={`tick ${on ? 'yes' : ''}`}>{on ? <I.Check size={18} /> : <I.Plus size={16} />}</span></button></li>;
      }} /></ul>
    </>
  );
}

/* Вход на главной: послать кассету, слушать вместе, открыть присланное. */
export function Friends({ onTape, onParty, onLink }) {
  const [paste, setPaste] = useState(false), [v, setV] = useState('');
  const open = (s) => { const l = readLink(s); if (l) { setPaste(false); setV(''); onLink(l); } else toast('Это не ссылка из Hollow Music'); };
  return (
    <section class="friends">
      <h2>С друзьями</h2>
      <div class="friend-cards">
        <button onClick={onTape}><I.Cassette size={30} /><b>Музыкальное послание</b><small>Кассета с твоими песнями, рисунком и голосом</small></button>
        <button onClick={onParty}><I.Listen size={30} /><b>Слушать вместе</b><small>{S.jam ? 'Комната открыта' : 'Одна музыка у всех одновременно'}</small></button>
      </div>
      {paste ? <form class="paste-in" onSubmit={(e) => { e.preventDefault(); open(v); }}>
        <input value={v} onInput={(e) => setV(e.currentTarget.value)} placeholder="Вставь ссылку от друга" aria-label="Ссылка от друга" autocomplete="off" />
        <button class="btn main">Открыть</button></form>
        : <button class="link" onClick={async () => { let s = ''; try { s = await navigator.clipboard.readText(); } catch { /* спросим вручную */ } if (readLink(s)) open(s); else setPaste(true); }}>Мне прислали ссылку</button>}
    </section>
  );
}
