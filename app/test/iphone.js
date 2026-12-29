// Самопроверка в симуляторе iPhone. Попадает только в проверочную сборку: пишет, что видит страница, в Documents/log.txt.
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';

const log = (s) => Filesystem.appendFile({ path: 'log.txt', directory: Directory.Documents, encoding: Encoding.UTF8, data: `${s}\n` });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 20000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) { const v = await f(); if (v) return v; } return false; }
const check = (name, ok, more = '') => log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${more}`);
const click = (text) => { const b = [...document.querySelectorAll('button')].find((x) => `${x.textContent} ${x.ariaLabel || ''}`.includes(text) && x.getClientRects().length && !x.closest('[inert]')); b?.click(); return !!b; };
addEventListener('error', (e) => log(`PAGE ${e.message}`));
addEventListener('unhandledrejection', (e) => log(`PAGE ${e.reason?.message || e.reason}`));

function tone(hz, sec) {
  const rate = 22050, n = rate * sec, v = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((i * hz * 6.283) / rate) * 8000, true);
  return new File([v.buffer], `Hollow - Проба ${hz}.wav`, { type: 'audio/wav' });
}

(async () => {
  await until(() => document.querySelector('nav'));
  await sleep(1500);
  await log(`${navigator.userAgent} | secure ${isSecureContext} | subtle ${!!crypto.subtle} | rtc ${!!window.RTCPeerConnection} | locks ${!!navigator.locks} | wake ${!!navigator.wakeLock} | media ${!!navigator.mediaSession} | ${location.origin}`);
  const quota = await navigator.storage?.estimate?.();
  await log(`место ${Math.round((quota?.quota || 0) / 1e9)} ГБ`);
  if (document.body.innerText.includes('8 трек')) { await check('после перезапуска музыка на месте', true); return; }
  await check('приложение открылось пустым, без «Установи»', document.body.innerText.includes('Загрузи свою музыку') && !document.querySelector('.install'));
  await log('SHOT 1-empty'); await sleep(4000);
  const input = document.querySelector('.scroll[data-on] input[type=file][multiple]'), d = new DataTransfer();
  for (const hz of [220, 260, 300, 340, 380, 420, 460, 500]) d.items.add(tone(hz, 25));
  input.files = d.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await check('файлы добавились', await until(() => document.body.innerText.includes('8 трек'), 40000));
  await check('кнопка «По порядку»', click('По порядку'));
  const audio = await until(() => [...document.querySelectorAll('audio')].find((a) => !a.paused && a.currentTime > 0.5));
  await check('музыка играет', !!audio);
  await log('SHOT 2-home'); await sleep(4000);
  click('Открыть плеер');
  await sleep(1500);
  await log('SHOT 3-player'); await sleep(4000);
  // Дальше приложение свернут снаружи, а мы каждую секунду отмечаем, что играет.
  await log('HIDE');
  const title = () => navigator.mediaSession.metadata?.title, plays = () => [...document.querySelectorAll('audio')].some((a) => !a.paused && a.currentTime > 1);
  // В фоне мост к файлам может спать, хотя страница играет. Поэтому запоминаем у себя, а пишем, когда приложение снова откроют.
  await until(() => document.hidden, 120000);
  const from = Date.now(), first = title(), seen = [];
  while (document.hidden) {
    const a = [...document.querySelectorAll('audio')].find((x) => x.src.startsWith('blob:'));
    seen.push([Math.round((Date.now() - from) / 1000), title(), a?.paused ? 'пауза' : 'играет', Math.round(a?.currentTime)]);
    await sleep(1000);
  }
  const away = Math.round((Date.now() - from) / 1000), next = seen.find((x) => x[1] !== first && x[2] === 'играет');
  await log(`в фоне ${away} с, отметок ${seen.length}: ${JSON.stringify(seen.filter((_, i) => i % 4 === 0))}`);
  // Таймеры в фоне WebKit замедляет, это нормально. Важно, чтобы не было долгих провалов и музыка шла без остановки.
  const gap = Math.max(...seen.map((x, i) => (seen[i + 1]?.[0] ?? away) - x[0]));
  await check('страница в фоне не засыпала', gap <= 10, `самый долгий провал ${gap} с`);
  await check('музыка в фоне не останавливалась', seen.every((x) => x[2] === 'играет'), `треков ${new Set(seen.map((x) => x[1])).size}`);
  await check('в фоне включился следующий трек', !!next, `${first} → ${title()}`);
  await log('BACK');
})();
