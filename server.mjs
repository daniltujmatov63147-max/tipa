// Локальный запуск без установки пакетов: node server.mjs
import { createServer } from 'node:http';
import { readFile, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import worker from './worker/index.mjs';
import { ccMixterQueryURL, ccMixterURL } from './src/search-ccmixter.js';
import { youtubeArtwork, youtubeFailure, youtubeSearchURL } from './src/search-youtube.js';

const HOST='127.0.0.1';
const MAX_BODY=8192;
const types=new Map([
  ['hollow-import.zip','application/zip'],
  ['index.html','text/html; charset=utf-8'],
  ['app.css','text/css; charset=utf-8'],
  ['manifest.webmanifest','application/manifest+json'],
  ...['app.js','sw.js','mood-worker.js'].map(name=>[name,'text/javascript; charset=utf-8']),
  ...['ghost.webp','ghost-cover.webp','ghost-glow.webp','imp-glow.webp'].map(name=>[name,'image/webp']),
  ...['hollow-180.png','hollow-192.png','hollow-512.png'].map(name=>[name,'image/png']),
  ...['unbounded-cyrillic.woff2','unbounded-latin.woff2'].map(name=>[name,'font/woff2']),
]);

// Страница и поиск работают на одном локальном адресе. У GET браузер
// может не послать Origin, поэтому проверяем и контекст самого запроса.
async function youtubeSearch(req,res,base,key,send) {
  const reply=(status,data)=>send(status,JSON.stringify(data),{'Cross-Origin-Resource-Policy':'same-origin'});
  const fail=(status,code='unavailable')=>reply(status,{error:{code}});
  const {host,origin,'sec-fetch-site':site}=req.headers;
  if (host!==base.host || (origin!==undefined && origin!==base.origin) ||
      (site!==undefined && site!=='same-origin') ||
      (!origin && !site && req.headers['x-hollow-search']!=='1')) return fail(403);
  if (req.method!=='GET') return fail(405);
  if (!key) return fail(503,'key');
  const params=new URL(req.url,base).searchParams;
  const query=params.get('q')?.trim();
  if (params.size!==1 || !query || query.length>160 || /[\u0000-\u001f\u007f]/.test(query)) return fail(400);

  const ac=new AbortController();
  const close=()=>ac.abort();
  const timer=setTimeout(()=>ac.abort(),10_000);
  res.once('close',close);
  try {
    const response=await fetch(youtubeSearchURL(query),{
      headers:{Accept:'application/json','X-Goog-Api-Key':key},
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:ac.signal,
    });
    const body=await response.json().catch(()=>null);
    ac.signal.throwIfAborted();
    if (!response.ok || body?.error) {
      const {code}=youtubeFailure(response.status,body);
      return fail(code==='quota'?429:code==='key'?403:503,code);
    }
    if (!Array.isArray(body?.items)) return fail(503);
    // Возвращаем только поля музыкальных карточек, без произвольных ссылок,
    // служебных полей, исходных сообщений об ошибках и адресов воспроизведения.
    const items=[];
    for (const row of body.items.slice(0,12)) {
      const videoId=row?.id?.videoId;
      if (typeof videoId!=='string' || !/^[\w-]{11}$/.test(videoId) || !row.snippet) continue;
      const snippet={thumbnails:{}};
      for (const field of ['title','channelId','channelTitle','publishedAt','liveBroadcastContent']) {
        if (typeof row.snippet[field]==='string') snippet[field]=row.snippet[field];
      }
      for (const size of ['default','medium','high']) {
        const url=youtubeArtwork(row.snippet.thumbnails?.[size]?.url,videoId);
        if (url) snippet.thumbnails[size]={url};
      }
      items.push({id:{kind:'youtube#video',videoId},snippet});
    }
    if (JSON.stringify(items).includes(key)) return fail(503);
    return reply(200,{items});
  } catch { return fail(ac.signal.aborted?504:503); }
  finally {clearTimeout(timer);res.off('close',close);}
}

// Обращаемся только к JSON-каталогу ccMixter. Путь и параметры запроса
// строятся адаптером. Не переходим ни по одной ссылке из полученных данных.
async function ccMixterSearch(req,res,base,send) {
  const reply=(status,data)=>send(status,JSON.stringify(data),{'Cross-Origin-Resource-Policy':'same-origin'});
  const fail=status=>reply(status,{error:'ccMixter'});
  const {host,origin,'sec-fetch-site':site}=req.headers;
  if (host!==base.host || (origin!==undefined && origin!==base.origin) ||
      (site!==undefined && site!=='same-origin') || req.headers['x-hollow-search']!=='1') return fail(403);
  if (req.method!=='GET') return fail(405);
  const params=new URL(req.url,base).searchParams;
  const query=params.get('q');
  if (params.size!==1 || !query?.trim() || query.length>160 || /[\u0000-\u001f\u007f-\u009f]/.test(query)) return fail(400);

  const ac=new AbortController();
  const close=()=>ac.abort();
  const timer=setTimeout(close,9000);
  res.once('close',close);
  try {
    const upstream=await fetch(ccMixterQueryURL(query.trim()),{
      headers:{Accept:'application/json, text/plain'},credentials:'omit',
      redirect:'error',referrerPolicy:'no-referrer',signal:ac.signal,
    });
    const limit=2*1024*1024;
    const type=(upstream.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
    if (upstream.status!==200 || !upstream.body || !['application/json','text/plain'].includes(type) ||
        Number(upstream.headers.get('content-length'))>limit) {
      await upstream.body?.cancel();
      return fail(upstream.status===429 ? 429 : 502);
    }
    const chunks=[];
    let size=0;
    for await (const chunk of upstream.body) {
      ac.signal.throwIfAborted();
      size+=chunk.byteLength;
      if (size>limit) return fail(502);
      chunks.push(chunk);
    }
    ac.signal.throwIfAborted();
    // В описаниях старых публикаций ccMixter попадаются символы из других
    // кодировок. Описание отбрасываем, остальные поля проверяем отдельно.
    const rows=JSON.parse(Buffer.concat(chunks,size).toString('utf8'));
    if (!Array.isArray(rows)) return fail(502);

    // Убираем описания, HTML и служебные поля. Проверка лицензии, исполнителя
    // и связи файла с публикацией остаётся общей с клиентом в ccMixterRows.
    const fields=(row,keys)=>Object.fromEntries(keys.filter(k=>['string','number','boolean'].includes(typeof row?.[k]))
      .map(k=>[k,row[k]]));
    const items=[];
    for (const row of rows.slice(0,36)) {
      if (!row || row.is_private || row.is_preview || row.download_allowed===false || !Array.isArray(row.files)) continue;
      const item=fields(row,['upload_id','upload_name','user_name','user_real_name','file_page_url','license_url','upload_tags']);
      item.files=[];
      for (const file of row.files) {
        if (!ccMixterURL(file?.download_url) || file.is_preview || file.download_allowed===false ||
            !(String(file.file_order)==='0' || (String(file.file_order)==='1' && /\.flac$/i.test(file.download_url)))) continue;
        const data=fields(file,['file_name','file_upload','file_nicname','file_order','file_is_remote','file_rawsize','download_url']);
        data.file_format_info=fields(file.file_format_info,['media-type','mime_type','ps']);
        item.files.push(data);
      }
      if (item.files.length) items.push(item);
    }
    return reply(200,items);
  } catch {return fail(ac.signal.aborted?504:502);}
  finally {clearTimeout(timer);res.off('close',close);}
}

export function createLocalServer(settings={}) {
  const port=Number(settings.PORT || 8787);
  if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('PORT должен быть целым числом от 1 до 65535.');
  const base=new URL('http://'+HOST+':'+port+'/');
  const env={
    ALLOWED_ORIGIN:base.origin,
    APPLE_MUSIC_TOKEN:settings.APPLE_MUSIC_TOKEN,
    YOUTUBE_API_KEY:settings.YOUTUBE_API_KEY?.trim(),
    SOUNDCLOUD_ACCESS_TOKEN:settings.SOUNDCLOUD_ACCESS_TOKEN,
    VK_PUBLIC_METADATA:settings.VK_PUBLIC_METADATA,
  };
  const server=createServer({requestTimeout:20_000,headersTimeout:10_000},async (req,res)=>{
    const send=(status,body,headers={})=>{
      if (res.destroyed || res.writableEnded) return;
      res.writeHead(status,{
        'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(body),
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers,
      });
      res.end(req.method==='HEAD'?undefined:body);
    };
    const error=(status,message)=>send(status,JSON.stringify({error:message}));
    try {
      const {host,origin}=req.headers;
      const path=(req.url || '').split('?',1)[0];
      if (path==='/api/ccmixter') return await ccMixterSearch(req,res,base,send);
      if (path==='/api/youtube') return await youtubeSearch(req,res,base,env.YOUTUBE_API_KEY,send);
      if (host!==base.host || (origin!==undefined && origin!==base.origin)) return error(403,'Недопустимый адрес сайта.');
      if (path==='/api/playlists') {
        if (req.method!=='POST') return error(405,'Используй POST.');
        if (origin!==base.origin) return error(403,'Запрос должен исходить из локального плеера.');
        if (Number(req.headers['content-length'])>MAX_BODY) return error(413,'Запрос слишком длинный.');
        const chunks=[];
        let size=0;
        for await (const chunk of req.iterator({destroyOnReturn:false})) {
          size+=chunk.length;
          if (size>MAX_BODY) { req.resume(); return error(413,'Запрос слишком длинный.'); }
          chunks.push(chunk);
        }
        const ac=new AbortController();
        const abort=()=>ac.abort();
        res.once('close',abort);
        try {
          const request=new Request(new URL(path,base),{
            method:'POST',headers:{Origin:origin,'Content-Type':req.headers['content-type'] || ''},
            body:Buffer.concat(chunks),signal:ac.signal,
          });
          const response=await worker.fetch(request,env);
          return send(response.status,Buffer.from(await response.arrayBuffer()));
        } finally { res.off('close',abort); }
      }
      if (!['GET','HEAD'].includes(req.method)) return error(405,'Метод не поддерживается.');
      const name=path==='/' ? 'index.html' : path.slice(1);
      const type=types.get(name);
      if (!path.startsWith('/') || !type) return error(404,'Файл не найден.');
      const file=new URL('./docs/'+name,import.meta.url);
      if (!(await lstat(file)).isFile()) return error(404,'Файл не найден.');
      let data=await readFile(file);
      if (name==='index.html') {
        const youtube=env.YOUTUBE_API_KEY ? '<meta name="hollow-youtube-api" content="1">\n' : '';
        data=Buffer.from(data.toString('utf8').replace('</head>','<meta name="hollow-local-api" content="1">\n'+youtube+'</head>'));
      }
      return send(200,data,{'Content-Type':type,'Cache-Control':'no-cache','Cross-Origin-Resource-Policy':'same-origin'});
    } catch (e) {
      if (e?.code==='ENOENT') return error(404,'Файл не найден.');
      return error(500,'Не удалось обработать запрос.');
    }
  });
  return {server,port,origin:base.origin};
}

if (process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) {
  const {server,port,origin}=createLocalServer(process.env);
  server.on('error',e=>{
    console.error(e.code==='EADDRINUSE' ? 'Порт занят. Задай другой PORT и запусти сервер снова.' : 'Локальный сервер недоступен.');
    process.exitCode=1;
  });
  server.listen(port,HOST,()=>console.log('Открой '+origin+'/ в браузере. Для остановки нажми Ctrl+C.'));
}
