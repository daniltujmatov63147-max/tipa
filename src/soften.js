/* Размытие считаем сами и один раз на обложку: filter и backdrop-filter пересчитывались бы под волной в каждом кадре. */

// Три прохода средним по соседям неотличимы на глаз от гауссова размытия. Край продолжаем крайней точкой.
export function soften(data, w, h, r = 2) {
  let from = data, to = new Uint8ClampedArray(data.length);
  const pass = (count, length, step, jump) => {
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) {
      const at = (j) => from[i * jump + Math.max(0, Math.min(length - 1, j)) * step + c];
      let sum = 0;
      for (let j = -r; j <= r; j++) sum += at(j);
      for (let j = 0; j < length; j++) {
        to[i * jump + j * step + c] = sum / (2 * r + 1);
        sum += at(j + r + 1) - at(j - r);
      }
    }
    [from, to] = [to, from];
  };
  for (let n = 0; n < 3; n++) { pass(h, w, 4, w * 4); pass(w, h, w * 4, 4); }
  for (let i = 3; i < data.length; i += 4) from[i] = 255;
  return from;
}

// Средняя яркость от 0 до 1: белую обложку затемняем сильнее, а тёмную почти не трогаем.
export function brightness(data) {
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  return sum / (data.length / 4) / 255;
}
export const veil = (light, goal = 0.24) => Math.max(0.34, Math.min(0.72, 1 - goal / Math.max(light, 0.01)));
