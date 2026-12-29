"""Проверка поиска файлов и резервного адреса без сети. Вместо записей — локальная тишина WAV."""
from io import BytesIO
from pathlib import Path
from shutil import which
from time import monotonic
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright,expect
import os, wave

docs=Path(__file__).resolve().parents[1]/'docs'
base='https://hollow.example/tipa/'
cors={'access-control-allow-origin':'*'}
calls=[]
def make_fixture():
    buf=BytesIO()
    with wave.open(buf,'wb') as sound:
        sound.setnchannels(1)
        sound.setsampwidth(1)
        sound.setframerate(8000)
        sound.writeframes(b'\x80'*(8000*40))
    return buf.getvalue()

silence=make_fixture()
def handle(route):
    req=route.request
    u=urlparse(req.url)
    def data(value):
        return route.fulfill(json=value,headers=cors)
    if req.url.startswith(base):
        file=(docs/(u.path[len('/tipa/'):] or 'index.html')).resolve()
        if file.parent==docs and file.is_file():
            return route.fulfill(path=file)
    if u.hostname=='www.youtube.com' and u.path=='/oembed':
        return data({'type':'video','title':'Север — Маяк (Official Music Video)','author_name':'Тестовый канал'})
    if u.hostname=='archive.org':
        if u.path=='/advancedsearch.php':
            query=parse_qs(u.query)['q'][0]
            assert 'exampleId00' not in query and 'youtube' not in query
            rows=[{'identifier':'fixtures'}] if 'collection:netlabels' in query else []
            return data({'response':{'docs':rows}})
        if u.path=='/metadata/fixtures':
            files=[dict(name=name+'.wav',artist='Север',title='Маяк',source='original',size=len(silence),length=40)
                for name in ['broken','denied','good']]
            return data({'metadata':{'mediatype':'audio','identifier':'fixtures','collection':['netlabels'],
                'licenseurl':'https://creativecommons.org/licenses/by/4.0/'},'files':files})
        if u.path.startswith('/download/fixtures/'):
            name=u.path.rsplit('/',1)[1]
            calls.append((name,req.resource_type,monotonic()))
            if name=='broken.wav' or name=='denied.wav' and req.resource_type=='fetch':
                return route.fulfill(status=403,headers=cors)
            return route.fulfill(content_type='audio/wav',body=silence,headers=cors)
    if u.hostname=='api.openverse.org': return data({'results':[]})
    if u.hostname=='commons.wikimedia.org': return data({'query':{'pages':[]}})
    if u.hostname=='amfas-tracks.allmyfas.workers.dev': return data({'tracks':[]})
    route.abort()

def stored(page):
    return page.evaluate("""async () => {
      const read=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)});
      const db=await read(indexedDB.open('tipa'));
      const out=await read(db.transaction('tracks').objectStore('tracks').getAll());
      db.close();return out;
    }""")

def run(browser):
    context=browser.new_context(viewport={'width':360,'height':800},locale='ru-RU',service_workers='block')
    context.route('**/*',handle)
    context.route_web_socket('**/*',lambda ws:ws.close())
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(5000)
    page.add_init_script("""if(window===top && !sessionStorage.tested)
      history.replaceState({route:{tab:'listen',page:{type:'search'}}},'');""")
    page.goto(base)
    box=page.get_by_label('Поиск музыки')
    box.fill('https://music.youtube.com/watch?v=exampleId00')
    box.press('Enter')
    page.locator('.yt-row .file-lookup').click()
    expect(box).to_have_value('Север Маяк')
    page.locator('.file-catalogs summary').click()
    expect(page.locator('.file-catalogs li')).to_have_count(9)
    expect(page.locator('.catalog-row')).to_have_count(3)
    expect(page.locator('.catalog-row').first).to_contain_text('Совпадение')
    assert not calls
    assert page.locator('.scroll[data-on]').evaluate('s=>s.scrollWidth<=s.clientWidth+1')
    if os.getenv('SHOTS'):
        page.screenshot(path=Path(os.environ['SHOTS'])/'catalogs.png')
    page.locator('.file-catalogs summary').click()
    page.locator('.catalog-row .result-save').first.click()
    page.get_by_text('Другие файлы',exact=True).click()
    expect(page.locator('.catalog-row')).to_have_count(2)
    assert all(kind=='media' for name,kind,ts in calls) and not stored(page)
    calls.clear()
    page.evaluate('sessionStorage.tested=1')
    page.goto(base)
    page.locator('nav [data-tab=listen]').click()
    page.locator('.scroll[data-on]').get_by_text('Перенести плейлист').first.click()
    page.get_by_text('Вставить список песен',exact=True).click()
    page.get_by_label('Список песен',exact=True).fill('Север — Маяк')
    page.get_by_text('Разобрать список',exact=True).click()
    save=page.get_by_text('Скачать разрешённые',exact=True)
    save.click()
    status=page.locator('.pl-progress')
    expect(status).to_contain_text('попытка 2')
    status.get_by_text('Пропустить',exact=True).click()
    expect(status).to_contain_text('Не проверено или с ошибкой · 1')
    assert all(name!='good.wav' and kind=='media' for name,kind,ts in calls) and not stored(page)
    calls.clear()
    save.click()
    expect(status).to_contain_text('попытка 2')
    status.get_by_text('Остановить',exact=True).click()
    expect(status).to_contain_text('Остановлено')
    assert all(name!='good.wav' and kind=='media' for name,kind,ts in calls) and not stored(page)
    calls.clear()
    save.click()
    expect(status).to_contain_text('попытка 3',timeout=12500)
    expect(status).to_contain_text('Скачано · 1',timeout=12500)
    entries=stored(page)
    assert len(entries)==1 and entries[0]['onlineId']=='netlabels:fixtures:good.wav',entries
    assert entries[0]['license']=='CC BY 4.0' and entries[0]['sourceArtist']=='Север'
    assert [name for name,kind,ts in calls if kind=='fetch']==['denied.wav','good.wav'],calls
    for name in ('denied.wav','good.wav'):
        preview=min(ts for n,kind,ts in calls if kind=='media' and n==name)
        saved=min(ts for n,kind,ts in calls if kind=='fetch' and n==name)
        assert saved-preview>=6.8,calls
    count=len(calls)
    save.click()
    expect(status).to_contain_text('Уже было на устройстве · 1')
    assert len(calls)==count and len(stored(page))==1 and not errors,(calls,errors)
    context.set_offline(True)
    info=page.evaluate("""async key=>{
      const read=r=>new Promise((yes,no)=>{r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error)});
      const db=await read(indexedDB.open('tipa'));
      const blob=await read(db.transaction('files').objectStore('files').get(key));
      db.close();
      const url=URL.createObjectURL(blob), audio=new Audio(url);
      await audio.play();
      const state=[audio.duration,!audio.paused];
      audio.pause(); URL.revokeObjectURL(url);
      return state;
    }""",entries[0]['id'])
    assert info==[40,True] and len(calls)==count and not errors,(info,calls,errors)
    print('OK · metadata only, 9 sources, manual retry, skip, stop, failed preview, failed write, new preview, saved once, offline playback')
    context.close()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or which('chromium'),
        args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--autoplay-policy=no-user-gesture-required'])
    run(browser)
    browser.close()
