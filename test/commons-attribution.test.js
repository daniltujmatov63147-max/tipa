import test from 'node:test';
import assert from 'node:assert/strict';
import { searchCommons, validCommonsCC } from '../src/search-commons.js';

const root = 'https://upload.wikimedia.org/wikipedia/commons/';
const name = 'Лето_-_Море_(live).ogg';
const mediaName = encodeURIComponent(name).replace('(', '%28').replace(')', '%29');
const original = root + '4/4e/' + mediaName;
const tagged = original + '?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=original';
const mp3 = root + 'transcoded/4/4e/' + mediaName + '/' + mediaName + '.mp3';
const page = 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(name);

function result(fields = {}, overrides = {}) {
  const values = {
    Artist: '<a href="/wiki/User:Лето">Лето</a>',
    License: 'cc-by-sa-4.0', LicenseShortName: 'CC BY-SA 4.0',
    LicenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    Copyrighted: 'True', AttributionRequired: 'true', Restrictions: '', ...fields,
  };
  return {
    pageid: 55, title: 'File:' + name.replace(/_/g, ' '),
    videoinfo: [{
      mediatype: 'AUDIO', mime: 'application/ogg', url: tagged, descriptionurl: page, duration: 135,
      extmetadata: Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }])),
      ...overrides,
    }],
  };
}

function answer(t, pages) {
  return t.mock.method(globalThis, 'fetch', async () => Response.json({ query: { pages } }));
}

test('Commons проверяет лицензию и подпись автора, не запрашивая звук', async (t) => {
  const fetch = answer(t, [result(), result({
    License: 'cc-by-3.0', LicenseShortName: 'CC BY 3.0', LicenseUrl: 'http://creativecommons.org/licenses/by/3.0/',
    Attribution: '<span>Лето &amp; Осень</span>',
  })]);
  const [a, b] = await searchCommons('Лето');
  assert.equal(fetch.mock.callCount(), 1);
  const fields = new URL(fetch.mock.calls[0].arguments[0]).searchParams.get('viextmetadatafilter').split('|');
  for (const key of ['LicenseUrl', 'Artist', 'Attribution', 'Restrictions', 'NonFree', 'DeletionReason']) assert.ok(fields.includes(key));
  assert.ok(validCommonsCC(a));
  assert.equal(a.artist, 'Лето');
  assert.equal(a.title, 'Море (live)');
  assert.equal(a.page, page);
  assert.equal(a.stream, tagged);
  assert.equal(a.license, 'CC BY-SA 4.0');
  assert.equal(a.licenseUrl, 'https://creativecommons.org/licenses/by-sa/4.0/');
  assert.ok(validCommonsCC(b));
  assert.equal(b.license, 'CC BY 3.0');
  assert.equal(b.licenseUrl, 'https://creativecommons.org/licenses/by/3.0/');
  assert.equal(b.artist, 'Лето & Осень');
});

test('Commons пропускает неполные и противоречивые метаданные, ограничения и превью', async (t) => {
  answer(t, [
    ...[
      { License: '' }, { LicenseShortName: 'CC BY 3.0' }, { LicenseUrl: '' },
      { LicenseUrl: 'https://creativecommons.org.evil.test/licenses/by-sa/4.0/' },
      { LicenseUrl: 'https://creativecommons.org/licenses/by/4.0/' },
      { License: 'cc-by-nc-4.0', LicenseShortName: 'CC BY-NC 4.0', LicenseUrl: 'https://creativecommons.org/licenses/by-nc/4.0/' },
      { Artist: '' }, { Artist: '<i>Unknown author</i>' }, { AttributionRequired: false }, { Copyrighted: 'False' },
      { NonFree: 'True' }, { Restrictions: ['trademark'] }, { DeletionReason: 'Copyright violation' },
      { UsageTerms: 'All rights reserved' }, { Categories: 'Music samples' }, { ObjectName: 'Preview' },
      { ImageDescription: 'Фрагмент песни' },
    ].map(fields => result(fields)),
    result({}, { duration: 29 }), result({}, { duration: undefined }),
    result({}, { descriptionurl: page + '.mp3' }), result({}, { url: original + '.wav' }),
    result({}, { preview: true }), result({}, { restricted: true }),
  ]);
  assert.deepEqual(await searchCommons('Лето'), []);
});

test('Commons принимает только перекодировку того же файла и повторно проверяет сохранённые данные', async (t) => {
  const saved = globalThis.Audio;
  globalThis.Audio = class { canPlayType(type) { return type === 'audio/mpeg' ? 'probably' : ''; } };
  t.after(() => { if (!saved) delete globalThis.Audio; else globalThis.Audio = saved; });
  answer(t, [mp3, mp3.replace(mediaName, 'Other.ogg'), mp3.replace(mediaName + '.mp3', 'Other.ogg.mp3')]
    .map(src => result({}, { derivatives: [{ src, type: 'audio/mpeg' }] })));
  const tracks = await searchCommons('Лето');
  assert.equal(tracks.length, 1);
  const [track] = tracks;
  assert.equal(track.stream, mp3);
  assert.equal(track.filename, 'Лето - Море (live).mp3');
  assert.ok(validCommonsCC(track));
  for (const changed of [
    { source: 'archive' }, { kind: 'preview' }, { download: false }, { id: 'commons:x' },
    { license: 'CC BY 3.0' }, { licenseUrl: '' }, { artist: ' ' }, { title: 'Море (отрывок)' },
    { page: page + '.mp3' }, { stream: original }, { stream: mp3 + '?preview=1' },
    { stream: mp3.replace('upload.', 'wrong.') }, { filename: 'Other.mp3' }, { mime: 'audio/ogg' },
    { preview: true }, { restricted: true }, { duration: 0 },
  ]) assert.equal(validCommonsCC({ ...track, ...changed }), false, JSON.stringify(changed));
});

test('Commons повторяет перегруженный запрос только один раз с меньшим лимитом', async (t) => {
  const busy = () => Response.json({ error: { code: 'cirrussearch-too-busy-error' } });
  const fetch = answer(t, [result()]);
  fetch.mock.mockImplementationOnce(async () => busy());
  assert.equal((await searchCommons('Лето')).length, 1);
  assert.deepEqual(fetch.mock.calls.map(c => new URL(c.arguments[0]).searchParams.get('gsrlimit')), ['16', '4']);
  fetch.mock.mockImplementation(async () => busy());
  await assert.rejects(searchCommons('Лето'), /cirrussearch-too-busy-error/);
  assert.equal(fetch.mock.callCount(), 4);
});
