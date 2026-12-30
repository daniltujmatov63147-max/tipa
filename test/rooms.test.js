import test from 'node:test';
import assert from 'node:assert/strict';
import { ART } from '../src/room-art.js';
import { ROOMS, isOpen, roomNow } from '../src/room-list.js';
import { advance, fit, flowOf, quiet, W, H } from '../src/room-kit.js';
import { DOCK, LONG, START, pose } from '../src/shelf-motion.js';
import { S } from '../src/store.js';
import { albums, kindFor, onShelf } from '../src/shelf.js';

test('у каждой комнаты есть рисунок и места для друзей', () => {
  for (const r of ROOMS) { assert.ok(ART[r.id]?.seat, r.id); assert.equal(ART[r.id].guests.length, 4); assert.equal(r.tone.length, 2); }
});
test('редкая комната открывается только наградой', () => {
  const hall = ROOMS.find((r) => r.id === 'hall');
  S.awards = {}; S.room = 'hall';
  assert.equal(isOpen(hall), false); assert.equal(roomNow(), null);
  S.awards = { artists: 1 };
  assert.equal(roomNow(), hall);
  S.room = 'нет такой'; assert.equal(roomNow(), null); S.room = '';
});
test('сцена закрывает место целиком, а дьяволёнок виден весь', () => {
  for (const [w, h] of [[393, 340], [393, 484], [1016, 460], [375, 330], [640, 420], [320, 300]]) {
    const p = fit(w, h);
    assert.ok(p.x <= 0.01 && p.x + W * p.s >= w - 0.01, `${w}×${h} вбок`);
    assert.ok(p.y - 20 * p.s <= 0.01 && p.y + (H + 20) * p.s >= h - 0.01, `${w}×${h} вверх`);
    for (const [id, { seat }] of Object.entries(ART)) assert.ok(p.x + (seat.x + seat.size * 0.38) * p.s <= w + 8, `${id} ${w}×${h}`);
  }
});
test('линия по полосам звука идёт без скачков', () => {
  const flow = flowOf((i) => i * 10);
  assert.equal(flow(2.5), 25); assert.equal(flow(19), 190);
});
test('носитель вылетает из коробки и ложится ровно в проигрыватель до начала музыки', () => {
  for (const kind of Object.keys(DOCK)) {
    const end = pose(START, kind);
    assert.equal(end.disc.shown, false); assert.equal(end.device.landed, true);
    assert.ok(Math.abs(end.disc.x - DOCK[kind].x) < 0.01 && Math.abs(end.disc.y - DOCK[kind].y) < 0.01);
    assert.equal(pose(0.3, kind).disc.shown, false); assert.equal(pose(1.4, kind).disc.shown, true); assert.ok(pose(LONG, kind).shade < 0.01);
  }
});
test('на полке стоят только альбомы, в которых есть треки', () => {
  const t = (id, album, year, no) => [id, { id, title: id, artist: 'А', album, year, no, disc: 1 }];
  S.tracks = new Map([t('b', 'Лето', 1988, 2), t('a', 'Лето', 1988, 1), t('c', 'Зима', 2020, 1)]);
  S.albums = [{ id: 'm', name: 'Мой', ids: ['c', 'нет'] }, { id: 'e', name: 'Пустой', ids: [] }];
  S.shelf = [{ id: 'album:лето', kind: 'vinyl' }, { id: 'mine:e', kind: 'cd' }, { id: 'album:удалён', kind: 'cd' }];
  assert.deepEqual(albums().map((x) => x.id), ['mine:m', 'album:лето', 'album:зима']);
  assert.deepEqual(onShelf().map((x) => [x.id, x.kind, x.tracks.map((q) => q.id)]), [['album:лето', 'vinyl', ['a', 'b']]]);
  assert.deepEqual([1965, 1988, 2004, 2020, Infinity].map(kindFor), ['vinyl', 'cassette', 'cd', 'usb', 'cd']);
});

test('снег падает только вниз, как бы ни прыгала громкость', () => {
  globalThis.Path2D ||= class { rect() {} };
  const s = quiet({ clock: 500, fall: 500 });
  const flakes = () => { const out = []; ART.home.behind({ clip: (_, f) => f(), stamp() {}, dot: (x, y) => out.push(y) }, s); return out; };
  let was = flakes();
  assert.ok(was.length > 50);
  for (let i = 0; i < 240; i++) {
    s.bass = i % 12 < 6 ? 1 : 0;
    advance(s, 1 / 60);
    const now = flakes();
    // Большой скачок вверх это снежинка, которая упала и появилась сверху снова.
    now.forEach((y, k) => assert.ok(y > was[k] || was[k] - y > 150, `снежинка ${k}: ${was[k]} → ${y}`));
    was = now;
  }
});
