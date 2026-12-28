// Этот модуль запускается в изолированном контексте вкладки по нажатию
// пользователя. Данные не покидают вкладку, пока не открыт popup.
function captureVisible(read,collect) {
  const domains={
    spotify:/^open\.spotify\.com$/,soundcloud:/^(?:(?:m|www)\.)?soundcloud\.com$/,
    vk:/^(?:(?:m|www)\.)?vk\.(?:com|ru)$/,apple:/^(?:music|geo\.music|itunes)\.apple\.com$/,
    youtube:/^(?:(?:music|m|www)\.)?youtube\.com$/,yandex:/^music\.yandex\.(?:ru|by|kz|uz|com|com\.tr)$/,
  };
  const page=location.href;
  const platform=Object.keys(domains).find(k=>domains[k].test(location.hostname));
  if (!platform || location.protocol!=='https:' || location.port) return null;
  const prior=globalThis.__hollowScan;
  let snapshot=prior?.page===page ? prior.snapshot : null;
  prior?.stop();
  let timer=0, stopTimer=0;
  function stop(){
    document.removeEventListener('scroll',scroll,true);
    removeEventListener('pagehide',stop);
    clearTimeout(timer);
    clearTimeout(stopTimer);
    delete globalThis.__hollowScan;
  }
  function scan(){
    timer=0;
    if (location.href!==page) {stop();return;}
    const fragment=read(document,platform,location.origin);
    snapshot=collect(snapshot,fragment,platform);
    globalThis.__hollowScan={page,snapshot,stop};
  }
  function scroll(){
    if (!timer) timer=setTimeout(scan,240);
  }
  scan();
  document.addEventListener('scroll',scroll,true);
  addEventListener('pagehide',stop);
  stopTimer=setTimeout(stop,5*60*1000);
  return snapshot;
}
