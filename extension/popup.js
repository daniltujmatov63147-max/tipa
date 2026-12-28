const get=id=>document.getElementById(id);
let tabId,list;
const note=text=>{get('note').textContent=text;};
const message=async(id,payload)=>{
  try {return await chrome.tabs.sendMessage(id,payload);} catch {return null;}
};
async function read(){
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  if (!tab?.id || !tab.url?.startsWith('https://')) return;
  const u=new URL(tab.url);
  if (u.port || !/^(?:open\.spotify\.com|(?:(?:m|www)\.)?(?:soundcloud\.com|vk\.(?:ru|com))|(?:(?:music|m|www)\.)?youtube\.com|(?:music|geo\.music|itunes)\.apple\.com|music\.yandex\.(?:ru|by|kz|uz|com|com\.tr))$/.test(u.hostname)) return;
  tabId=tab.id;
  const [frame]=await chrome.scripting.executeScript({target:{tabId},files:['capture.js']});
  return frame?.result;
}
async function stop(){
  try {
    await chrome.scripting.executeScript({target:{tabId},func:()=>{globalThis.__hollowScan?.stop();}});
  } catch {}
}
async function start(){
  try {list=await read();} catch {}
  if (!list) {
    get('status').textContent='Открой плейлист в Spotify, VK Музыке, SoundCloud, Apple Music, YouTube Music или Яндекс Музыке. Затем снова нажми значок.';
    return;
  }
  const count=list.tracks.length;
  get('name').textContent=list.title || 'Мой плейлист';
  get('controls').hidden=false;
  get('send').disabled=get('save').disabled=!count;
  get('status').textContent=count ? 'Собрано треков · '+count+(list.total?' из '+list.total:'') :
    'Строк пока не видно. Дождись загрузки плейлиста. Если список пуст, скопируй песни и вставь во вкладку «Перенос».';
  if (list.partial) note('Для длинного плейлиста медленно прокрути список и снова нажми значок. Сбор идёт 5 минут. Сверь число песен.');
  for (const t of list.tracks.slice(0,4)) {
    const row=document.createElement('li');
    row.textContent=[t.artist,t.title].filter(Boolean).join(' — ');
    get('rows').append(row);
  }
}
get('save').onclick=()=>{
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([JSON.stringify(list)],{type:'application/json'}));
  link.download='hollow-playlist.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  note('В Hollow открой «Перенос → Из файла» и выбери hollow-playlist.json.');
};
get('clear').onclick=async()=>{
  await stop();
  list=null;
  get('rows').replaceChildren();
  get('name').textContent='Сбор остановлен';
  get('status').textContent='Для нового списка открой расширение ещё раз.';
  get('controls').hidden=true;
  note('');
};
get('send').onclick=async()=>{
  get('send').disabled=true;
  try {
    const tabs=await chrome.tabs.query({currentWindow:true});
    const targets=(await Promise.all(tabs.filter(t=>t.id && t.id!==tabId).map(async t=>
      (await message(t.id,{type:'hollow:ready'}))?.ready ? t.id : null))).filter(Boolean);
    if (!targets.length) return note('Открой обновлённый Hollow в соседней вкладке. Если сайт уже открыт, обнови его после установки расширения. Можно передать список через JSON.');
    if (targets.length>1) return note('Оставь одну вкладку Hollow в этом окне, чтобы выбрать получателя.');
    const result=await message(targets[0],{type:'hollow:import',list});
    if (!result?.received) return note('Заверши текущий перенос в Hollow или сохрани список в JSON.');
    await stop();
    await chrome.tabs.update(targets[0],{active:true});
  } catch {note('Передача не удалась. Сохрани список в JSON и открой его в Hollow.');}
  finally {get('send').disabled=false;}
};
start();
