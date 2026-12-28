// Локальный запуск без установки пакетов: node server.mjs
import { createServer } from 'node:http';
import { readFile, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import worker from './worker/index.mjs';

const HOST='127.0.0.1';
const MAX_BODY=8192;
const types=new Map([
  ['hollow-import.zip','application/zip'],
  ['index.html','text/html; charset=utf-8'],
  ['app.css','text/css; charset=utf-8'],
  ['manifest.webmanifest','application/manifest+json'],
  ...['app.js','sw.js','mood-worker.js'].map(name=>[name,'text/javascript; charset=utf-8']),
  ...['ghost.webp','ghost-cover.webp','ghost-glow.webp'].map(name=>[name,'image/webp']),
  ...['hollow-180.png','hollow-192.png','hollow-512.png'].map(name=>[name,'image/png']),
  ...['unbounded-cyrillic.woff2','unbounded-latin.woff2'].map(name=>[name,'font/woff2']),
]);

export function createLocalServer(settings={}) {
  const port=Number(settings.PORT || 8787);
  if (!Number.isInteger(port) || port<1 || port>65535) throw new Error('PORT должен быть целым числом от 1 до 65535.');
  const base=new URL('http://'+HOST+':'+port+'/');
  const env={
    ALLOWED_ORIGIN:base.origin,
    APPLE_MUSIC_TOKEN:settings.APPLE_MUSIC_TOKEN,
    YOUTUBE_API_KEY:settings.YOUTUBE_API_KEY,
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
      if (host!==base.host || (origin!==undefined && origin!==base.origin)) return error(403,'Недопустимый адрес сайта.');
      const path=(req.url || '').split('?',1)[0];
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
        data=Buffer.from(data.toString('utf8').replace('</head>','<meta name="hollow-local-api" content="1">\n</head>'));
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
