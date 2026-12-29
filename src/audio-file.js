/* Какие файлы считаем музыкой. Системе верить нельзя: у M4A она пишет то audio/x-m4a, то video/mp4, то ничего. */
const EXT = /\.(mp3|m4a|m4b|aac|flac|wav|ogg|oga|opus|aiff?|alac|caf|mp4)$/i;
export const ACCEPT = 'audio/*,audio/mp4,audio/x-m4a,.mp3,.m4a,.m4b,.aac,.flac,.wav,.ogg,.oga,.opus,.aiff,.aif,.caf';
export const looksAudio = (f) => EXT.test(f.name) || f.type.startsWith('audio/');

// Тип по первым байтам: имя и подсказка системы бывают неверными, а Safari по неверному типу не играет.
export function audioType(b) {
  const at = (i, s) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (at(4, 'ftyp')) return 'audio/mp4';
  if (at(0, 'ID3')) return 'audio/mpeg';
  if (at(0, 'fLaC')) return 'audio/flac';
  if (at(0, 'OggS')) return 'audio/ogg';
  if (at(0, 'RIFF') && at(8, 'WAVE')) return 'audio/wav';
  if (at(0, 'FORM') && at(8, 'AIF')) return 'audio/aiff';
  if (at(0, 'caff')) return 'audio/x-caf';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'audio/webm';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  return '';
}
export const typeOf = async (f) => audioType(new Uint8Array(await f.slice(0, 16).arrayBuffer()));

// Из папки берём только музыку, обложки и прочее в ней пропускаем молча.
async function inside(entry) {
  if (entry.isFile) return new Promise((ok) => entry.file((f) => ok([f]), () => ok([])));
  const reader = entry.createReader(), out = [];
  for (;;) {
    const part = await new Promise((ok) => reader.readEntries(ok, () => ok([])));
    if (!part.length) return out;
    for (const e of part) out.push(...(await inside(e)).filter((f) => e.isDirectory || looksAudio(f)));
  }
}
export async function droppedFiles(data) {
  // Список надо забрать сразу: после первого ожидания браузер его очищает.
  const entries = [...data.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.()), plain = [...data.files];
  if (!entries.length || entries.some((e) => !e)) return plain;
  return (await Promise.all(entries.map(inside))).flat();
}
