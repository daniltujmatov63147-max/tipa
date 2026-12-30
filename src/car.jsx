/* Режим автомобиля: одна обложка, три огромные кнопки и жесты. Экран не гаснет. */
import { useEffect, useRef } from 'preact/hooks';
import { S, current } from './store.js';
import * as player from './player.js';
import * as A from './actions.js';
import { web, canNext } from './web-player.js';
import { toggleSave } from './discovery.js';
import { validTrack } from './search-core.js';
import { Cover, Ghost, TrackCover } from './ui.jsx';
import { WebCover } from './web-ui.jsx';
import { Backdrop } from './backdrop.jsx';
import { useGestures, heartAt } from './gestures.js';
import { choosePlace } from './devices.js';
import * as I from './icons.jsx';

function useAwake() {
  useEffect(() => {
    let lock = null, off = false;
    const take = async () => { try { if (!document.hidden && !off) { lock = await navigator.wakeLock?.request('screen'); if (off) lock?.release(); } } catch { /* экран погаснет сам */ } };
    take();
    document.addEventListener('visibilitychange', take);
    return () => { off = true; document.removeEventListener('visibilitychange', take); lock?.release().catch(() => {}); };
  }, []);
}

export function Car({ onClose }) {
  const p = web(), t = p ? p.track : current(), was = useRef(S.sound.now), box = useRef();
  useAwake();
  useEffect(() => { choosePlace('car'); return () => { if (S.sound.now === 'car') choosePlace(was.current); }; }, []);
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    addEventListener('keydown', key, true);
    box.current?.focus({ preventScroll: true });
    return () => removeEventListener('keydown', key, true);
  }, []);
  const playing = p ? p.playing : S.playing, liked = p ? S.onlineTracks.some((x) => x.id === t?.id) : t?.liked;
  const next = () => (p ? p.next() : player.next()), prev = () => (p ? p.prev(true) : player.prev(true)), toggle = () => (p ? p.toggle() : player.toggle());
  const like = () => { if (!t) return; if (!p) A.like(t); else if (validTrack(t)) toggleSave(t); };
  const { root, badge } = useGestures({
    next, prev, tap: toggle, tapAll: true, up() {}, canNext: () => (p ? canNext(p) : player.hasNext()), canPrev: () => true,
    like: (x, y) => { heartAt(x, y, !liked); like(); },
    seekBy: (s) => (p ? p.seek((p.audio?.currentTime || 0) + s) : player.seek(S.position + s)),
  }, '.car-pic > .cover');
  const set = (el) => { root.current = el; box.current = el; };
  return (
    <section class="car" role="dialog" aria-modal="true" aria-label="Режим автомобиля" tabIndex={-1} ref={set}>
      <Backdrop class="whole" online={p?.track} />
      <div class="car-top"><button class="car-x" onClick={onClose}><I.Close size={30} />Выйти</button>
        <button class={`car-x ${liked ? 'lit' : ''}`} aria-pressed={!!liked} aria-label="Нравится" onClick={like}>{liked ? <I.HeartOn size={40} /> : <I.Heart size={40} />}</button></div>
      <div class="car-pic">{!t ? <Cover class="big" /> : p ? <WebCover t={t} big p={p} /> : t.cover ? <TrackCover t={t} class="big" /> : <span class="cover big"><Ghost /></span>}</div>
      <div class="car-text"><b>{t?.title || 'Ничего не играет'}</b><span>{t?.artist || ''}</span></div>
      <div class="car-keys">
        <button aria-label="Предыдущий" onClick={prev}><I.Prev size={64} /></button>
        <button class="car-play" aria-label={playing ? 'Пауза' : 'Играть'} onClick={toggle}>{playing ? <I.Pause size={84} /> : <I.Play size={84} />}</button>
        <button aria-label="Следующий" onClick={next}><I.Next size={64} /></button>
      </div>
      <span class="seek-badge" ref={badge} aria-hidden="true" />
    </section>
  );
}
