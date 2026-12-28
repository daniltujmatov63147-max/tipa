import test from 'node:test';
import assert from 'node:assert/strict';
import { configureApple, authorizeApple, disconnectApple, appleReady, createAppleAudio } from '../src/apple-player.js';

const song={source:'apple',id:'apple:123',page:'https://music.apple.com/ru/album/song/456?i=123',duration:180};
const token='fake.test.token';
async function fake(t, script=false) {
  const calls=[];
  const m=Object.assign(new EventTarget(),{
    isAuthorized:false,isPlaying:false,currentPlaybackTime:0,currentPlaybackDuration:180,volume:0.6,
    authorize(){this.isAuthorized=true;calls.push('authorize');},
    unauthorize(){this.isAuthorized=false;calls.push('logout');},
    setQueue({song}){calls.push('set '+song);return {items:[{id:song}]};},
    play(){calls.push('play');this.state(2);},
    pause(){calls.push('pause');this.state(5);},
    seekToTime(v){calls.push('seek '+v);this.currentPlaybackTime=v;},
    state(state){this.isPlaying=state===2;this.dispatchEvent(Object.assign(new Event('playbackStateDidChange'),{state}));}
  });
  const api={PlaybackStates:{playing:2,paused:5,ended:6,completed:10},
    configure:async({developerToken})=>{assert.equal(developerToken,token);return m;}};
  if (script) {
    globalThis.document=Object.assign(new EventTarget(),{
      createElement:name=>{assert.equal(name,'script');return {};},
      head:{append(node){
        assert.equal(node.src,'https://js-cdn.music.apple.com/musickit/v3/musickit.js');
        globalThis.MusicKit=api;
        document.dispatchEvent(new Event('musickitloaded'));
      }},
    });
  } else globalThis.MusicKit=api;
  t.after(async()=>{await disconnectApple();delete globalThis.MusicKit;delete globalThis.document;});
  assert.equal(await configureApple(token),false);
  assert.throws(()=>createAppleAudio(song),/подпиской/);
  const connect=authorizeApple();
  assert.deepEqual(calls,['authorize']);
  await connect;
  assert.equal(appleReady(),true);
  return {calls,m};
}

test('MusicKit загружается только с сайта Apple при настройке и требует авторизации',async t=>{
  await assert.rejects(configureApple('bad'),/токен/);
  const {calls}=await fake(t,true);
  assert.throws(()=>createAppleAudio({...song,id:'apple:321'}),/ссылку/);
  assert.throws(()=>createAppleAudio({...song,id:'https://example.com/song'}),/ссылку/);
  const a=createAppleAudio({...song,id:null});
  await a.play();
  assert.equal(a.currentSrc,'');
  assert.equal(a.played.length,0);
  assert.ok(calls.includes('set 123'));
  await disconnectApple();
  assert.equal(appleReady(),false);
  assert.equal(calls.at(-1),'logout');
  await assert.rejects(a.play(),{name:'AbortError'});
});

test('MusicKit отражает время, громкость, паузу, перемотку и однократное окончание',async t=>{
  const {m,calls}=await fake(t);
  const a=createAppleAudio(song), events=[];
  for(const name of ['playing','pause','timeupdate','durationchange','ended','error']) a.addEventListener(name,()=>events.push(name));
  await a.play();
  assert.equal(a.paused,false);
  assert.equal(a.readyState,4);
  m.currentPlaybackTime=12;
  m.currentPlaybackDuration=185;
  m.dispatchEvent(new Event('playbackTimeDidChange'));
  assert.equal(a.currentTime,12);
  assert.equal(a.duration,185);
  assert.equal(a.volume,0.6);
  a.volume=0.8;
  assert.equal(m.volume,0.8);
  const seek=new Promise(resolve=>a.addEventListener('seeked',resolve,{once:true}));
  a.currentTime=16;
  await seek;
  assert.equal(m.currentPlaybackTime,16);
  a.pause();
  assert.equal(a.paused,true);
  await a.play();
  assert.equal(calls.filter(s=>s==='set 123').length,1);
  m.state(6);
  m.state(10);
  assert.equal(a.ended,true);
  assert.equal(a.currentTime,185);
  assert.equal(events.filter(x=>x==='ended').length,1);
  assert.equal(events.filter(x=>x==='playing').length,2);
  assert.ok(events.includes('durationchange') && events.includes('timeupdate') && !events.includes('error'));
  a.removeAttribute('src');a.load();a.remove();
  const before=events.length;
  m.state(2);
  assert.equal(events.length,before);
});

test('Превью, потеря подписки и пустой ответ Apple не подменяют полную песню',async t=>{
  const {m,calls}=await fake(t);
  m.currentPlaybackDuration=30;
  const a=createAppleAudio(song);
  let failed=0;
  a.addEventListener('error',()=>failed++);
  await assert.rejects(a.play(),/Полная запись/);
  assert.equal(failed,1);
  m.currentPlaybackDuration=180;
  m.setQueue=()=>({items:[]});
  await assert.rejects(createAppleAudio(song).play(),/Полная запись/);
  m.hasMusicSubscription=false;
  assert.equal(appleReady(),false);
  assert.ok(!calls.includes('play'));
});

test('Поздний ответ MusicKit не должен включать уже заменённую песню',async t=>{
  const {m,calls}=await fake(t);
  let unlock;
  const delay=new Promise(resolve=>{unlock=resolve;});
  m.setQueue=async({song})=>{calls.push('set '+song);if(song==='123') await delay;};
  const old=createAppleAudio(song).play();
  await Promise.resolve();
  const next=createAppleAudio({id:'apple:234'}).play();
  unlock();
  await Promise.all([old,next]);
  assert.deepEqual(calls,['authorize','set 123','set 234','play']);
});
