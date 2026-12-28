// Обмен сообщениями доступен только для этого расширения на странице Hollow.
if (location.origin==='https://daniltujmatov63147-max.github.io' && (location.pathname==='/tipa/' || location.pathname==='/tipa/index.html') ||
    location.origin==='http://127.0.0.1:8787' && ['/', '/index.html'].includes(location.pathname)) {
  chrome.runtime.onMessage.addListener((message,sender,answer)=>{
    if (sender.id!==chrome.runtime.id || document.documentElement.dataset.hollowImport!=='1') return;
    if (message?.type==='hollow:ready') answer({ready:true});
    else if (message?.type==='hollow:import' && message.list?.format==='hollow-playlist-v1') {
      const evt=new CustomEvent('hollow:playlist',{cancelable:true,detail:JSON.stringify(message.list)});
      answer({received:!document.dispatchEvent(evt)});
    }
  });
}
