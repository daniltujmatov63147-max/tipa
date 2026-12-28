import { useEffect, useRef } from 'preact/hooks';
import { S } from './store.js';
import { lookOf } from './years.js';
import { Ghost, Wave } from './ui.jsx';

// Дуга у самой записи показывает позицию в аудио. Внешний виджет закрыт для
// измерений, поэтому у него только декоративная орбита без показаний прогресса.
export function OnlineVisual({ p, compact = false, idle = false }) {
  const ring = useRef(), look = lookOf(p?.track), embed = p?.track?.kind === 'embed' && !p.native;
  const orbit = !S.still && (look === 'wave' || (look === 'pixels' && compact));
  useEffect(() => {
    if (!orbit || idle || !p?.audio || embed || !ring.current) return;
    const audio = p.audio;
    const update = () => {
      const progress = audio.duration > 0 ? Math.min(1, audio.currentTime / audio.duration) : 0;
      ring.current?.setAttribute('stroke-dashoffset', String(100 - progress * 100));
    };
    const events = ['durationchange', 'timeupdate', 'seeked', 'ended'];
    events.forEach(e => audio.addEventListener(e, update));
    update();
    return () => events.forEach(e => audio.removeEventListener(e, update));
  }, [p, orbit, embed, idle]);
  if (!p?.track || (compact && S.still)) return null;
  const active = !S.still && !idle && !p.problem && (embed || p.playing || p.state === 'on');
  return <div class={'stage online-visual' + (compact ? ' online-compact' : '') + (active ? embed ? ' breathe drift' : ' breathe' : '')} aria-hidden="true">
    <Wave key={p.track.id} idle={idle} online={p} ghost={!compact} />
    {orbit && <svg class="orbit" viewBox="0 0 100 100">
      <circle cx="50" cy="50" r="48" />
      <circle ref={ring} cx="50" cy="50" r="48" pathLength="100" stroke-dasharray={embed ? '14 30 3 53' : '100'}
        stroke-dashoffset={embed ? '0' : '100'} />
    </svg>}
    {(S.still || orbit) && <Ghost online={p} />}
  </div>;
}
