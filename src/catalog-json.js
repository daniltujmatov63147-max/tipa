// На GitHub Pages можно обращаться только к каталогам с поддержкой CORS.
// Встроенный HTTP-сервер умеет запрашивать метаданные ccMixter без ключей.
export function localCatalog() {
  const page=globalThis.location;
  return !!(page?.protocol==='http:' && ['localhost','127.0.0.1'].includes(page.hostname) &&
    globalThis.document?.querySelector?.('meta[name="hollow-local-api"]'));
}

export async function catalogJSON(name,query,official,signal) {
  signal?.throwIfAborted();
  const local=name==='ccmixter' && localCatalog();
  const url=local ? new URL('/api/ccmixter?'+new URLSearchParams({q:query}),location.origin) : official;
  const r=await fetch(url,{signal,credentials:'omit',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',
    ...(local && {headers:{'X-Hollow-Search':'1'}})});
  if (!r.ok) throw Error(name+' · '+r.status);
  const data=await r.json();
  signal?.throwIfAborted();
  return data;
}
