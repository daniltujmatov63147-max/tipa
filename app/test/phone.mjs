// Проверка приложения на виртуальном телефоне: node phone.mjs папка-с-музыкой папка-для-снимков
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const [music, out] = process.argv.slice(2), APP = 'app.hollow.music';
const adb = (...a) => execFileSync('adb', a, { maxBuffer: 1 << 28 });
const sh = (c) => adb('shell', c).toString();
const shot = (n) => writeFileSync(`${out}/${n}.png`, adb('exec-out', 'screencap', '-p'));
let bad = 0;
const check = (name, ok, more = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${more}`); if (!ok) bad++; };
async function until(f, ms = 20000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(400)) { const v = await f(); if (v) return v; } return false; }

async function open() {
  sh(`am start -W -n ${APP}/.MainActivity`);
  const pid = await until(() => { try { return sh(`pidof ${APP}`).trim(); } catch { return ''; } });
  adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`);
  const page = await until(async () => { try { return (await (await fetch('http://127.0.0.1:9333/json')).json()).find((p) => p.type === 'page' && p.url.startsWith('https://localhost')); } catch { return null; } }, 60000);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0; const wait = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR', JSON.stringify(m.params.exceptionDetails).slice(0, 600));
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) console.log('PAGE', m.params.type, JSON.stringify(m.params.args.map((a) => a.value ?? a.description)).slice(0, 400));
  };
  const send = (method, params = {}) => new Promise((ok) => { wait.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Runtime.enable');
  const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.result?.exceptionDetails) throw Error(expression.slice(0, 80) + ' → ' + JSON.stringify(r.result.exceptionDetails).slice(0, 500));
    return r.result?.result?.value;
  };
  await until(() => js(`!!document.querySelector('nav')`));
  return { js, close: () => ws.close() };
}
const click = (p, text, sel = 'button') => p.js(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>(x.textContent+' '+(x.ariaLabel||'')).includes(${JSON.stringify(text)}) && x.getClientRects().length && !x.closest('[inert]'));b?.click();return !!b})()`);
// Что телефон знает о плеере: состояние, место, название.
function session() {
  const s = sh('dumpsys media_session'), i = s.indexOf(`package=${APP}`), b = s.slice(i, i + 2500);
  return i < 0 ? {} : { playing: /state=(PLAYING\(3\)|3,)/.test(b), position: +b.match(/position=(\d+)/)?.[1], title: b.match(/description=([^,\n]*)/)?.[1] };
}

let p = await open();
console.log(await p.js(`navigator.userAgent+' | rtc '+!!window.RTCPeerConnection+' | subtle '+!!crypto.subtle+' | locks '+!!navigator.locks+' | safe '+getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top')`));
await sleep(2500);
shot('1-empty');
check('приложение открылось пустым', (await p.js('document.body.innerText')).includes('Загрузи свою музыку'));
check('нет экрана «Установи»', !(await p.js(`!!document.querySelector('.install')`)));

const files = readdirSync(music).filter((f) => /\.(mp3|m4a|flac)$/.test(f)).map((f) => [f, readFileSync(`${music}/${f}`).toString('base64')]);
await p.js(`(()=>{const d=new DataTransfer();for(const [n,b] of ${JSON.stringify(files)}){d.items.add(new File([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],n,{type:n.endsWith('.mp3')?'audio/mpeg':n.endsWith('.flac')?'audio/flac':'audio/mp4'}))}
const i=document.querySelector('.scroll[data-on] input[type=file][multiple]');i.files=d.files;i.dispatchEvent(new Event('change',{bubbles:true}))})()`);
check('файлы добавились', await until(() => p.js(`document.body.innerText.includes('${files.length} трек')`), 60000));
await sleep(3000);
shot('2-home');

check('кнопка «По порядку»', await click(p, 'По порядку'));
const first = await until(() => { const s = session(); return s.playing && s; });
check('музыка играет, телефон видит плеер', !!first, JSON.stringify(first));
console.log(sh('dumpsys audio').split('\n').filter((l) => /AudioFocus|focus.*hollow|hollow.*focus/i.test(l)).slice(-6).join('\n'));
await p.js(`window.backs=0;document.addEventListener('backbutton',()=>window.backs++);document.querySelector('.mini-main').click()`);
check('плеер открылся', await until(() => p.js(`!!document.querySelector('.sheet-wrap.shown')`)));
await sleep(2500);
shot('3-player');
sh('input keyevent 4');
check('«Назад» закрывает плеер', await until(() => p.js(`!document.querySelector('.sheet-wrap.shown')`)), 'нажатий: '+await p.js('window.backs'));
sh('cmd statusbar expand-notifications');
await sleep(2500);
shot('4-shade');
sh('cmd statusbar collapse');

const focus = () => sh('dumpsys window').match(/mCurrentFocus=.*/)?.[0] || '';
await until(() => focus().includes(APP));
await sleep(3000); // шторка ещё закрывается и может забрать нажатие себе
sh('input keyevent 4');
check('«Назад» сворачивает, музыка играет', await until(() => !focus().includes(APP)) && session().playing, focus() + ' нажатий: ' + await p.js('window.backs'));
sh('input keyevent 223');
const before = session();
const moved = await until(() => { const s = session(); return s.playing && s.title !== before.title && s; }, 60000);
check('экран погашен, следующий трек включился сам', !!moved, `${before.title} → ${moved?.title}`);
sh('cmd media_session dispatch pause');
check('пауза с экрана блокировки', await until(() => !session().playing));
sh('cmd media_session dispatch play');
check('пуск с экрана блокировки', await until(() => session().playing));
const t0 = session().title;
sh('cmd media_session dispatch next');
check('«Следующий» с экрана блокировки', await until(() => session().playing && session().title !== t0), `${t0} → ${session().title}`);
sh('input keyevent 224'); await sleep(1500); shot('5-lock');
sh('wm dismiss-keyguard'); await sleep(1000);
sh(`am start -W -n ${APP}/.MainActivity`); await sleep(1500);

await click(p, 'Медиатека'); await sleep(1500); shot('6-library');
check('меню трека', await click(p, 'Действия:')); await sleep(900); shot('7-menu');
check('«Сохранить копию»', await click(p, 'Сохранить копию')); await sleep(4000);
const saved = sh('ls -l /sdcard/Download');
check('копия в «Загрузках»', /\.(mp3|m4a|flac)/.test(saved), saved.trim().split('\n').at(-1));
await click(p, 'Настройки'); await sleep(1500); shot('8-settings');
check('нет кнопки «Обновить»', !(await p.js(`[...document.querySelectorAll('.version button')].length`)));
await click(p, 'Тёмная'); await sleep(1500); shot('9-dark');

// Ссылка другу и голос для кассеты
await p.js(`navigator.share({text:'Проба',url:'https://example.com/'})`);
check('«Поделиться» открывается', await until(() => /ChooserActivity|intentresolver/i.test(focus())), focus());
shot('11-share');
sh('input keyevent 4');
await until(() => focus().includes(APP)); await sleep(2000);
sh(`pm grant ${APP} android.permission.RECORD_AUDIO`);
const mic = await p.js(`navigator.mediaDevices.getUserMedia({audio:true}).then(async(s)=>{const r=new MediaRecorder(s),c=[];r.ondataavailable=(e)=>c.push(e.data);r.start();await new Promise((k)=>setTimeout(k,1500));await new Promise((k)=>{r.onstop=k;r.stop()});s.getTracks().forEach((t)=>t.stop());return 'записано '+new Blob(c).size},(e)=>e.name+': '+e.message)`);
check('микрофон пишет', /^записано [1-9]/.test(mic), mic);
check('раздел «С друзьями»', await p.js(`document.body.textContent.includes('Мне прислали ссылку')`));

p.close();
sh(`am force-stop ${APP}`);
p = await open();
check('после перезапуска музыка на месте', await until(() => p.js(`document.body.innerText.includes('${files.length} трек')`)));
await sleep(2000); shot('10-again');
const log = sh(`logcat -d -b crash`);
check('падений нет', !log.includes(APP), log.slice(0, 1500));
p.close();
console.log(bad ? `Не прошло: ${bad}` : 'Всё прошло');
process.exit(bad ? 1 : 0);
