import { useEffect, useRef } from 'preact/hooks';
import { S } from './store.js';
import { peekProgress } from './peek.js';
import { Cover, TrackCover } from './ui.jsx';

// Карточка сверху, пока держат палец на песне.
export function PeekCard() {
  const p = S.peek, line = useRef();
  useEffect(() => {
    if (!p) return;
    let raf = 0;
    const draw = () => { if (line.current) line.current.style.transform = `scaleX(${peekProgress()})`; raf = requestAnimationFrame(draw); };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [!!p]);
  if (!p) return null;
  const t = S.tracks.get(p.id);
  return (
    <div class="peek glass" role="status">{t ? <TrackCover t={t} /> : <Cover />}
      <span class="row-text"><b>{p.title}</b><small>{p.state === 'none' ? 'Эту песню заранее не послушать' : p.state === 'busy' ? 'Открываю…' : p.back ? 'Отпусти, и прошлая песня продолжится' : 'Отпусти, чтобы остановить'}</small></span>
      <i ref={line} /></div>
  );
}
