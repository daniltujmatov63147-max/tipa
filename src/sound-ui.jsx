/* Всё про звучание: место, эквалайзер, переходы и громкость. Один и тот же экран в плеере и в настройках. */
import { useRef } from 'preact/hooks';
import { S, current } from './store.js';
import * as A from './actions.js';
import { BANDS, PRESETS, MAX_DB, MAX_SECONDS } from './eq.js';
import { FADE_MAX } from './sound.js';
import { Segments } from './liquid.jsx';
import { PLACES, askDevices, canAsk, choosePlace, sees } from './devices.js';
import { web } from './web-player.js';
import { plural } from './text.js';

const hz = (f) => (f >= 1000 ? `${String(f / 1000).replace('.', ',')}к` : f);

export function Sound() {
  const x = S.fade;
  return (
    <>
      <h3 class="sub">Где слушаешь</h3>
      <Segments label="Где слушаешь" value={S.sound.now || 'own'} options={PLACES} onChange={choosePlace} />
      <p class="plain dim under">Эквалайзер, громкость, переходы и выравнивание запоминаются для каждого места отдельно. {canAsk() ? (sees() ? 'Устройство определяется само.' : '') : /iPhone|iPad/.test(navigator.userAgent) && !window.hollowApp ? 'iPhone не говорит сайту, что подключено, поэтому место выбираешь ты.' : ''}</p>
      {canAsk() && !sees() && <button class="link" onClick={askDevices}>Определять устройство автоматически</button>}
      <h3 class="sub">Эквалайзер</h3>
      <Equalizer />
      <h3 class="sub">Плавный переход</h3>
      <div class="card fade-row"><label><span>{x ? `Песни перетекают за ${plural(x, 'секунду', 'секунды', 'секунд')}` : 'Выключен'}</span>
        <span class="scrub"><input type="range" min="0" max={FADE_MAX} step="1" value={x} aria-label="Плавный переход, секунд" style={{ '--p': `${(x / FADE_MAX) * 100}%` }}
          onInput={(e) => A.setFade(+e.currentTarget.value)} /></span></label></div>
      <h3 class="sub">Громкость песен</h3>
      <div class="card"><label class="switch-row"><span>Выравнивать громкость</span>
        <input type="checkbox" role="switch" checked={S.level} onChange={(e) => A.setLevel(e.currentTarget.checked)} aria-label="Выравнивать громкость" /></label></div>
      <p class="plain dim">Громкие песни становятся тише, чтобы после тихой не било по ушам. {web() ? 'Для онлайн-записей это и эквалайзер не действуют.' : ''}</p>
    </>
  );
}

export function Equalizer() {
  const t = web() ? null : current(), own = !!t?.eq, { on } = S.eq, gains = own ? t.eq : S.eq.gains;
  const preset = Object.entries(PRESETS).find(([, g]) => g.join() === gains.join())?.[0];
  const set = (g) => (own ? A.setTrackEq(t, g) : A.setEq({ on: true, gains: g }));
  return (
    <div class={`eq ${on || own ? '' : 'off'}`}>
      {t && <div class="eq-scope"><Segments label="Для чего эквалайзер" value={own ? 'one' : 'all'} options={[['all', 'Для всех песен'], ['one', 'Только для этой']]}
        onChange={(v) => { if ((v === 'one') !== own) A.setTrackEq(t, v === 'one' ? (on ? S.eq.gains : [0, 0, 0, 0, 0, 0, 0]) : null); }} /></div>}
      {own ? <p class="eq-own"><b>{t.title}</b>{S.eqBusy ? <i>применяю к треку</i> : <i>звучание запомнено</i>}</p>
        : <label class="switch-row"><span>{on ? 'Включён' : 'Выключен'}{S.eqBusy && <i>, применяю к треку</i>}</span>
          <input type="checkbox" role="switch" checked={on} onChange={(e) => A.setEq({ on: e.currentTarget.checked })} aria-label="Эквалайзер" /></label>}
      <div class="eq-bands">{BANDS.map((f, i) => <Band key={f} f={f} value={gains[i]} onChange={(v) => set(gains.with(i, v))} />)}</div>
      <div class="chips presets">{Object.keys(PRESETS).map((p) => (
        <button key={p} aria-pressed={(on || own) && p === preset} onClick={() => set(PRESETS[p])}>{p}</button>))}</div>
      {(on || own) && t?.duration > MAX_SECONDS && <p class="plain dim">Этот трек длиннее 15 минут, он играет без эквалайзера.</p>}
    </div>
  );
}

function Band({ f, value, onChange }) {
  const ref = useRef();
  const g = useRef(null);
  const set = (v) => { v = Math.max(-MAX_DB, Math.min(MAX_DB, Math.round(v))); if (Math.abs(v) < 1) v = 0; if (v !== value) onChange(v); };
  const key = (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); set(value + d); }
  };
  return (
    <div class="band" ref={ref} role="slider" tabIndex={0} aria-label={`${f} Гц`} aria-orientation="vertical"
      aria-valuemin={-MAX_DB} aria-valuemax={MAX_DB} aria-valuenow={value} aria-valuetext={`${value} дБ`} onKeyDown={key}
      onPointerDown={(e) => { ref.current.setPointerCapture(e.pointerId); g.current = { y: e.clientY, v: value }; }}
      onPointerMove={(e) => { if (g.current) set(g.current.v + ((g.current.y - e.clientY) / (ref.current.querySelector('.track').offsetHeight)) * 2 * MAX_DB); }}
      onPointerUp={() => { g.current = null; }} onPointerCancel={() => { g.current = null; }}>
      <span class="db">{value > 0 ? `+${value}` : value}</span>
      <span class="track"><i style={{ height: `${((value + MAX_DB) / (2 * MAX_DB)) * 84 + 16}%` }} /></span>
      <span>{hz(f)}</span>
    </div>
  );
}
