import { S, subscribe } from './store.js';
import { inTurn } from './eq.js';
import { BARS, BAR_FPS } from './spectrum.js';
import { KICK, BASS, MID, HIGH, FPS, measure, measureBars } from './pulse.js';

const clamp = x => Math.max(0, Math.min(1, x));

// История нужна волне для движения от центра к краям. Перемотка обрывает след.
export function liveLevels(analyser, rate) {
  const bins = new Uint8Array(analyser.frequencyBinCount), bands = new Float32Array(BARS);
  const edge = i => Math.max(1, Math.round(45 * (7200 / 45) ** (i / BARS) * analyser.fftSize / rate));
  const ranges = Array.from(bands, (_, i) => [edge(i), Math.min(bins.length, Math.max(edge(i) + 1, edge(i + 1)))]);
  const ring = new Float32Array(FPS * 4);
  let at = -1, floor = 0, tail = 0;
  const levels = {
    level: (ch, ago = 0) => {
      const step = Math.max(0, ago * FPS), i = Math.floor(step);
      if (i >= FPS - 1) return 0;
      const a = ring[((at - i + FPS) % FPS) * 4 + ch], b = ring[((at - i - 1 + FPS) % FPS) * 4 + ch];
      return a + (b - a) * (step - i);
    },
    band: i => bands[i] || 0,
  };
  return time => {
    const now = Math.floor(time * FPS);
    if (now === at) return levels;
    if (at < 0 || now < at || now - at > FPS / 4) {
      ring.fill(0); floor = tail = 0; at = now - 1;
    }
    analyser.getByteFrequencyData(bins);
    let bass = 0, mid = 0, high = 0;
    for (let i = 0; i < BARS; i++) {
      const [from, to] = ranges[i];
      let peak = 0;
      for (let k = from; k < to; k++) peak = Math.max(peak, bins[k]);
      const v = bands[i] = clamp((peak - 42) / (200 - i * 2));
      if (i < 5) bass = Math.max(bass, v);
      else if (i < 15) mid = Math.max(mid, v);
      else high = Math.max(high, v);
    }
    for (; at < now; at++) {
      const offset = ((at + 1) % FPS) * 4;
      tail = Math.max(clamp((bass - floor) * 2.4), tail * 0.86);
      floor += (bass - floor) * 0.14;
      ring[offset + KICK] = tail;
      ring[offset + BASS] = bass;
      ring[offset + MID] = mid;
      ring[offset + HIGH] = high;
    }
    return levels;
  };
}

// Слушаем только копию потока. Сам <audio> всегда играет напрямую, в том числе при блокировке телефона.
function tap(audio) {
  const capture = audio.captureStream || audio.mozCaptureStream;
  if (!capture || !globalThis.AudioContext || S.still) return null;
  let ctx, copy, source, analyser, read, closed = false;
  const stop = () => {
    if (closed) return;
    closed = true;
    audio.removeEventListener('playing', start);
    audio.removeEventListener('pause', pause);
    copy?.removeEventListener('addtrack', connect);
    source?.disconnect();
    copy?.getTracks().forEach(track => track.stop());
    ctx?.close().catch(() => {});
    read = null;
  };
  const connect = () => {
    if (closed || source || !copy.getAudioTracks().length) return;
    try {
      source = ctx.createMediaStreamSource(copy);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.35;
      analyser.minDecibels = -85;
      analyser.maxDecibels = -15;
      source.connect(analyser);
      read = liveLevels(analyser, ctx.sampleRate);
    } catch { stop(); }
  };
  const start = () => {
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(stop);
      if (copy) return;
      copy = capture.call(audio);
      copy.addEventListener('addtrack', connect);
      connect();
    } catch { stop(); }
  };
  const pause = () => { if (ctx.state === 'running') ctx.suspend().catch(() => {}); };
  try {
    ctx = new AudioContext();
    audio.crossOrigin = 'anonymous';
    audio.addEventListener('playing', start);
    audio.addEventListener('pause', pause);
  } catch { stop(); return null; }
  return { stop, sample: time => ctx.state === 'running' && read ? read(time) : null };
}

// Когда файл уже у нас (в том числе на iOS), используем те же замеры, что у обычных треков.
// Повторного запроса в сеть и записи в базу до подтверждения загрузки нет.
export function attachMotion(p) {
  const { audio, track } = p;
  if (!audio || track?.kind === 'embed') return;
  p.motion?.stop();
  const live = !p.file && track?.kind === 'full' && track.download ? tap(audio) : null;
  let env, bars, pos = 0, started = false, startedBars = false, stopped = false;
  const unsub = subscribe(() => { if (S.still) live?.stop(); });
  const fromFile = {
    level: (ch, ago = 0) => {
      const x = (pos - ago) * FPS, i = Math.floor(x);
      if (i < 0 || !env) return 0;
      const a = env[i * 4 + ch] || 0, b = env[(i + 1) * 4 + ch] || 0;
      return (a + (b - a) * (x - i)) / 255;
    },
    band: i => (bars?.[Math.floor(pos * BAR_FPS) * BARS + i] || 0) / 255,
  };
  p.motion = {
    frame(needBars) {
      if (stopped || S.still || audio.paused || audio.ended || audio.seeking || audio.readyState < 2 || p.problem) return null;
      const sample = live?.sample(audio.currentTime);
      if (sample) return sample;
      if (!p.file || !(audio.duration > 0 && audio.duration <= 1200)) return null;
      if (!started) {
        started = true;
        inTurn(() => !stopped && measure(p.file)).then(v => { if (!stopped) env = v; }).catch(() => {});
      }
      if (needBars && !startedBars) {
        startedBars = true;
        inTurn(() => !stopped && measureBars(p.file)).then(v => { if (!stopped) bars = v; }).catch(() => {});
      }
      pos = audio.currentTime + 0.045;
      return env || bars ? fromFile : null;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      unsub();
      live?.stop();
      env = bars = null;
    },
  };
  return p.motion;
}
