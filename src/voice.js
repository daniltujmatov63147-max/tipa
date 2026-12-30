// Голосовое. Телефоны и компьютеры записывают звук в разных форматах и чужой открывают не всегда,
// поэтому храним его в простейшем виде (IMA ADPCM, 16 кГц, моно), а для прослушивания собираем обычный WAV.
export const RATE = 16000, MAX_SECONDS = 30;

const STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
const MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];
const coder = () => {
  let value = 0, index = 0;
  const step = (code) => {
    const s = STEP[index];
    let d = s >> 3;
    if (code & 4) d += s;
    if (code & 2) d += s >> 1;
    if (code & 1) d += s >> 2;
    value = Math.max(-32768, Math.min(32767, value + (code & 8 ? -d : d)));
    index = Math.max(0, Math.min(88, index + MOVE[code & 7]));
    return value;
  };
  return { step, put: (x) => { const d = x - value, code = Math.min(7, Math.floor((Math.abs(d) * 4) / STEP[index])) | (d < 0 ? 8 : 0); step(code); return code; } };
};
export function encodeVoice(samples) {
  let peak = 0.05;
  for (const x of samples) peak = Math.max(peak, Math.abs(x));
  const gain = (0.9 / peak) * 32767, c = coder(), out = new Uint8Array(4 + Math.ceil(samples.length / 2));
  new DataView(out.buffer).setUint32(0, samples.length);
  samples.forEach((x, i) => { out[4 + (i >> 1)] |= c.put(Math.round(x * gain)) << (i & 1 ? 4 : 0); });
  return out;
}
export function decodeVoice(bytes) {
  const n = Math.min(new DataView(bytes.buffer, bytes.byteOffset).getUint32(0), (bytes.length - 4) * 2, RATE * 60), c = coder(), out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = c.step((bytes[4 + (i >> 1)] >> (i & 1 ? 4 : 0)) & 15);
  return out;
}
export function wavOf(bytes) {
  const pcm = decodeVoice(bytes), h = new DataView(new ArrayBuffer(44)), word = (at, s) => [...s].forEach((ch, i) => h.setUint8(at + i, ch.charCodeAt(0)));
  word(0, 'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); word(8, 'WAVEfmt '); h.setUint32(16, 16, true);
  h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, RATE, true); h.setUint32(28, RATE * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  word(36, 'data'); h.setUint32(40, pcm.byteLength, true);
  return new Blob([h, pcm], { type: 'audio/wav' });
}
export const secondsOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) / RATE;

const session = (type) => { try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* старый iOS */ } };

// Начинает запись. onLevel: громкость от 0 до 1, чтобы призрак слушал. stop() отдаёт готовые байты.
export async function record(onLevel, onEnd) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') throw new Error('Этот браузер не умеет записывать звук.');
  session('play-and-record'); // иначе iPhone не даёт микрофон плееру
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) {
    session('playback');
    throw new Error(e?.name === 'NotAllowedError' ? 'Нет доступа к микрофону. Разреши его в настройках и нажми ещё раз.' : 'Микрофон не нашёлся.');
  }
  const rec = new MediaRecorder(stream), chunks = [], began = Date.now();
  let ctx, raf = 0, result;
  try {
    ctx = new AudioContext();
    const node = ctx.createAnalyser(), data = new Uint8Array(node.fftSize = 512);
    ctx.createMediaStreamSource(stream).connect(node);
    const look = () => { node.getByteTimeDomainData(data); onLevel(Math.min(1, data.reduce((m, x) => Math.max(m, Math.abs(x - 128)), 0) / 60), (Date.now() - began) / 1000); raf = requestAnimationFrame(look); };
    look();
  } catch { /* запись важнее индикатора */ }
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const finished = new Promise((r) => { rec.onstop = r; });
  const limit = setTimeout(() => onEnd(), MAX_SECONDS * 1000);
  rec.start();
  return () => (result ??= (async () => {
    clearTimeout(limit); cancelAnimationFrame(raf);
    if (rec.state !== 'inactive') rec.stop();
    await finished;
    stream.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
    session('playback');
    const raw = await new Blob(chunks, { type: rec.mimeType }).arrayBuffer();
    const sound = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(raw);
    const n = Math.min(Math.ceil(sound.duration * RATE), RATE * MAX_SECONDS);
    if (n < RATE / 2) throw new Error('Слишком коротко. Подержи запись подольше.');
    const off = new OfflineAudioContext(1, n, RATE), src = off.createBufferSource();
    src.buffer = sound; src.connect(off.destination); src.start();
    return encodeVoice((await off.startRendering()).getChannelData(0));
  })());
}
