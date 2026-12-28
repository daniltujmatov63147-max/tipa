import test from 'node:test';
import assert from 'node:assert/strict';
import { bars, BARS, BAR_FPS } from '../src/spectrum.js';

const tone = (f, s = 4, rate = 16000) => Float32Array.from({ length: s * rate }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / rate));
const top = (b) => { const k = Math.floor(b.length / BARS / 2) * BARS, r = [...b.slice(k, k + BARS)]; return r.indexOf(Math.max(...r)); };
test('столбики: бас слева, тарелки справа, тишина пустая', async () => {
  const low = await bars(tone(60), 16000), mid = await bars(tone(800), 16000), high = await bars(tone(6000), 16000);
  assert.equal(low.length, 4 * BAR_FPS * BARS);
  assert.ok(top(low) <= 2 && top(mid) > 8 && top(mid) < 14 && top(high) >= 18, [top(low), top(mid), top(high)].join());
  assert.ok((await bars(new Float32Array(32000), 16000)).every((v) => v === 0));
});
test('год песни берётся самый ранний у того же исполнителя', async () => {
  const { firstYear } = await import('../src/years.js');
  const r = (title, name, date, aliases = []) => ({ title, 'first-release-date': date, 'artist-credit': [{ name, artist: { name, aliases: aliases.map((n) => ({ name: n })) } }] });
  const list = [r('Teardrop', 'Massive Attack', '2006-03-27'), r('Teardrop', 'Massive Attack', '1998-04-20'), r('Teardrop', 'Другой', '1971'), r('Teardrop (live)', 'Massive Attack', '1990'), r('Teardrop', 'Massive Attack', '')];
  assert.equal(firstYear(list, { title: 'Teardrop - Remastered 2019', artist: 'Massive Attack' }), 1998);
  assert.equal(firstYear([r('Группа крови', 'Kino', '1988', ['Кино'])], { title: 'Группа крови', artist: 'Кино' }), 1988);
  assert.equal(firstYear([], { title: 'x', artist: 'y' }), 0);
});
