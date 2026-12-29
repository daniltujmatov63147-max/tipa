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
def make_fixture(seconds=40):
    buf=BytesIO()
    with wave.open(buf,'wb') as sound:
        sound.setnchannels(1)
        sound.setsampwidth(1)
        sound.setframerate(8000)
        sound.writeframes(b'\x80'*(8000*seconds))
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
    expect(page.locator('.file-catalogs li')).to_have_count(15)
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
    expect(status).to_contain_text('Пропущено · 1')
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
    print('OK · metadata only, 15 sources, manual retry, skip, stop, failed preview, failed write, new preview, saved once, offline playback')
    context.close()

def run_genre(browser):
    # Полный путь от карточки жанра до локальной копии. Внешняя сеть отключена.
    context=browser.new_context(viewport={'width':390,'height':844},locale='ru-RU')
    requests=[]
    def intercept(route):
        req=route.request
        u=urlparse(req.url)
        if u.hostname=='archive.org' and u.path.startswith('/download/nine_inch_nails_the_slip/'):
            requests.append((req.resource_type,monotonic()))
            return route.fulfill(content_type='audio/wav',body=silence,headers=cors)
        handle(route)
    context.route('**/*',intercept)
    context.route_web_socket('**/*',lambda ws:ws.close())
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(5500)
    page.add_init_script('delete Navigator.prototype.serviceWorker;')
    page.add_init_script("""if(window===top && !sessionStorage.genre){
      history.replaceState({route:{tab:'listen',page:{type:'search'}}},''); sessionStorage.genre='yes';}""")
    page.goto(base)
    page.get_by_label('Поиск музыки').fill('рок')
    card=page.locator('.genre-card:visible').first
    card.get_by_text('Сохранить',exact=True).click()
    expect(card).to_contain_text('В медиатеке')
    expect(card.locator('.genre-tabs')).to_have_count(0)
    rows=card.locator('.catalog-row')
    item=rows.filter(has=page.get_by_text('Discipline',exact=True))
    def expand():
        expect(rows.first).to_be_visible()
        more=card.locator('.genre-more[aria-expanded=false]')
        if more.count():
            more.click()
        expect(item).to_have_count(1)
        expect(card.locator('iframe,.file-lookup')).to_have_count(0)
    expand()
    for row in rows.all():
        expect(row.locator('.result-save:not(.file-lookup)')).to_be_visible()
        expect(row).to_contain_text('Можно скачать')
    assert not requests
    item.locator('.result-save').click()
    player=page.locator('.web-now:visible').first
    button=player.get_by_role('button',name='Скачать',exact=True)
    expect(button).to_be_disabled()
    expect(button).to_be_enabled()
    assert requests and all(kind=='media' for kind,ts in requests) and not stored(page)
    button.click()
    expect(player).to_contain_text('Скачано')
    tracks=stored(page)
    assert len(tracks)==1 and tracks[0]['onlineId'].startswith('openalbums:'),tracks
    assert tracks[0]['genre']=='Рок' and tracks[0]['sourceArtist']=='Nine Inch Nails'
    assert requests[-1][0]=='fetch' and requests[-1][1]-requests[0][1]>.95
    page.goto(base)
    page.locator('nav [data-tab=library]').click()
    page.locator('.scroll[data-on]').get_by_text('Онлайн',exact=True).click()
    card.locator('.genre-title').click()
    expect(card.locator('.genre-tabs')).to_have_count(0)
    expand()
    expect(item).to_contain_text('На устройстве')
    expect(item.locator('.catalog-play')).to_be_visible()
    n=len(requests)
    context.set_offline(True)
    page.wait_for_function('!navigator.onLine')
    card.locator('.genre-play').click()
    expect(player.locator('.now-title h2')).to_have_text('Discipline')
    expect(player.locator('.now-cover:not(.paused)')).to_be_visible()
    expect(player.get_by_label('Следующий')).to_be_disabled()
    assert len(requests)==n and not errors,(requests,errors)
    print('OK · rock, licensed file, preview required, import, saved playlist, local offline playback')
    context.close()

def run_personal(browser):
    context=browser.new_context(viewport={'width':360,'height':800},locale='ru-RU',service_workers='block')
    requests=[]
    def metadata(route):
        req=route.request
        u=urlparse(req.url)
        if req.url.startswith(base):return handle(route)
        if u.hostname=='www.youtube.com' and u.path=='/oembed':
            requests.append('oembed')
            return route.fulfill(json={'type':'video','title':'Илюша - В компы дорога (Официальная премьера трека)',
                                        'author_name':'Тестовый канал'},headers=cors)
        if u.hostname=='api.audius.co':
            requests.append(parse_qs(u.query)['query'][0])
            return route.fulfill(json={'data':[]},headers=cors)
        if u.hostname=='archive.org':
            assert not u.path.startswith('/download/')
            return route.fulfill(json={'response':{'docs':[]}},headers=cors)
        route.abort()
    context.route('**/*',metadata)
    context.route_web_socket('**/*',lambda ws:ws.close())
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(6000)
    page.goto(base)
    page.locator('.scroll[data-on]').get_by_text('Перенести плейлист').first.click()
    page.get_by_text('Вставить список песен',exact=True).click()
    page.get_by_label('Список песен',exact=True).fill('https://music.youtube.com/watch?v=exampleId00\nСевер — Маяк')
    page.get_by_text('Разобрать список',exact=True).click()
    expect(page.locator('.pl-song')).to_have_count(2)
    page.locator('.pl-download').first.click()
    status=page.locator('.pl-progress')
    expect(status).to_contain_text('Нет файла, который разрешено скачать · 1',timeout=20000)
    assert 'oembed' in requests and 'Илюша В компы дорога' in requests and 'ilyusha v kompy doroga' in requests,requests
    assert all('exampleId00' not in term and 'youtube' not in term for term in requests)
    expect(page.locator('.pl-song').first).to_contain_text('В компы дорога')
    expect(page.locator('.pl-song').first).to_contain_text('Илюша')
    assert not stored(page) and not errors,(requests,errors)
    if os.getenv('SHOTS'):page.screenshot(path=str(Path(os.getenv('SHOTS'))/'result.png'))
    # Папка целиком, привязка без интернета. Остальные файлы не импортируются.
    context.set_offline(True)
    page.wait_for_function('!navigator.onLine')
    import tempfile
    count=len(requests)
    with tempfile.TemporaryDirectory() as folder:
        for name in ['Илюша-В компы дорога.wav','Север — Маяк.wav','Другой — Маяк.wav','Север — Маяк (Remix).wav']:
            (Path(folder)/name).write_bytes(make_fixture(2))
        expect(page.get_by_label('Выбрать папку',exact=True)).to_have_count(1)
        page.get_by_label('Выбрать аудиофайлы',exact=True).set_input_files([str(p) for p in Path(folder).iterdir()])
        expect(page.locator('.pl-files')).to_contain_text('Совпадений · 2 из 2')
        expect(page.locator('.pl-song small')).to_have_text(['Есть в моих файлах']*2)
        assert not stored(page)
        page.locator('.pl-download').first.click()
        expect(status).to_contain_text('Скачано · 1')
        # Одной кнопкой добавляются все совпавшие, без прослушивания.
        page.get_by_text('Добавить в медиатеку',exact=True).click()
        expect(status).to_contain_text('Проверил 2 трека')
        expect(status).to_contain_text('Уже было на устройстве · 1')
        entries=stored(page)
        assert sorted((e['artist'],e['title']) for e in entries)==[('Илюша','В компы дорога'),('Север','Маяк')],entries
        assert all('onlineId' not in e for e in entries) and len(requests)==count and not errors,(requests,errors)
        if os.getenv('SHOTS'):page.screenshot(path=str(Path(os.getenv('SHOTS'))/'personal.png'))
        page.get_by_text('Отключить',exact=True).first.click()
        expect(page.locator('.pl-files')).not_to_contain_text('Совпадений')
    print('OK · bare YouTube link, alternative spellings, empty response, retry, personal files, offline save, no duplicates')
    context.close()


def run_audius(browser):
    context=browser.new_context(viewport={'width':320,'height':750},locale='ru-RU',service_workers='block')
    requests=[]
    cid='b'*62
    url='https://creatornode.audius.co/tracks/cidstream/'+cid+'?signature=temporary-fixture'
    def offline_api(route):
        req=route.request
        u=urlparse(req.url)
        if req.url.startswith(base):return handle(route)
        if u.hostname=='api.audius.co':
            assert u.path=='/v1/tracks/search'
            row={'id':'akq44','permalink':'/sample/track','title':'Маяк','user':{'name':'Север'},'duration':2,
                'is_available':True,'is_streamable':True,'is_downloadable':True,'is_download_gated':False,
                'access':{'download':True,'stream':True},'download_conditions':None,'is_original_available':True,
                'orig_filename':'Demo.wav','orig_file_cid':cid,'download':{'url':url},'stream':{'url':'https://example.invalid/stream'}}
            return route.fulfill(json={'data':[row]},headers=cors)
        if req.url==url:
            requests.append(req.resource_type)
            return route.fulfill(content_type='audio/wav',body=make_fixture(2),headers=cors)
        assert req.resource_type!='media' and u.hostname!='creatornode.audius.co',req.url
        route.abort()
    context.route('**/*',offline_api)
    context.route_web_socket('**/*',lambda ws:ws.close())
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(8000)
    page.goto(base)
    page.locator('.scroll[data-on]').get_by_text('Перенести плейлист').first.click()
    page.get_by_text('Вставить список песен',exact=True).click()
    page.get_by_label('Список песен',exact=True).fill('Север — Маяк')
    page.get_by_text('Разобрать список',exact=True).click()
    page.get_by_text('Скачать разрешённые',exact=True).click()
    status=page.locator('.pl-progress')
    expect(status).to_contain_text('Audius · оригиналы')
    assert not stored(page)
    expect(status).to_contain_text('Скачано · 1')
    entries=stored(page)
    assert len(entries)==1 and entries[0]['onlineId']=='audiusfiles:akq44',entries
    assert 'temporary-fixture' not in str(entries) and 'cidstream' not in str(entries)
    assert requests[0]=='media' and requests.count('fetch')==1 and not errors,(requests,errors)
    print('OK · authorized Audius original, preview and save, no stream or temporary link in library')
    context.close()


def run_artists(browser):
    context=browser.new_context(viewport={'width':360,'height':800},locale='ru-RU',service_workers='block')
    media=[]
    def intercept(route):
        req=route.request
        u=urlparse(req.url)
        if req.url.startswith(base):return handle(route)
        if u.hostname in ('www.quoteunquoterecords.com','static.wixstatic.com','promodj.com') and u.path.endswith('.mp3'):
            media.append((u.hostname,req.resource_type))
            if u.hostname=='promodj.com':
                return route.fulfill(status=403,headers=cors)
            return route.fulfill(content_type='audio/wav',body=make_fixture(2),headers=cors)
        # Не выходить в сеть. Непроверенная ссылка не должна стать источником звука.
        assert req.resource_type!='media',req.url
        handle(route)
    context.route('**/*',intercept)
    context.route_web_socket('**/*',lambda ws:ws.close())
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(8500)
    page.add_init_script("""if(window===top && !sessionStorage.artists){
      history.replaceState({route:{tab:'listen',page:{type:'search'}}},'');sessionStorage.artists='yes';}""")
    page.goto(base)
    box=page.get_by_label('Поиск музыки')
    for q,title,note in [('Roar Christmas Kids','Christmas Kids','Целиком'),('TheFatRat Unity','Unity','Скачать бесплатно')]:
        box.fill(q)
        box.press('Enter')
        row=page.locator('.catalog-row').filter(has=page.get_by_text(title,exact=True))
        expect(row.first).to_contain_text(note)
        expect(row.first).to_be_in_viewport()
        if os.getenv('SHOTS') and title=='Unity':
            page.screenshot(path=str(Path(os.getenv('SHOTS'))/'search-artists.png'))
    box.fill('DJ Грув Счастье есть 2008')
    box.press('Enter')
    expect(page.locator('.artist-release')).to_have_attribute('href','https://promodj.com/djgroove/tracks/341057/DJ_Gruv_Schaste_Est_2008')
    box.fill('Каста — Созвон')
    box.press('Enter')
    expect(page.locator('.artist-release')).to_have_attribute('href','https://kasta.world/release/novinki/')
    assert not media and not stored(page)
    page.goto(base)
    page.locator('nav [data-tab=listen]').click()
    page.locator('.scroll[data-on]').get_by_text('Перенести плейлист').first.click()
    page.get_by_text('Вставить список песен',exact=True).click()
    page.get_by_label('Список песен',exact=True).fill('TheFatRat — Unity\nRoar — Christmas Kids\nDJ Грув — Счастье есть 2008\nКаста — Созвон\nКаста — Созвон (Remix)')
    page.get_by_text('Разобрать список',exact=True).click()
    rows=page.locator('.pl-song')
    expect(rows).to_have_count(5)
    expect(rows.nth(0)).to_contain_text('MP3 · TheFatRat')
    expect(rows.nth(1).locator('.pl-artist-link')).to_have_attribute('href','https://www.quoteunquoterecords.com/qur044.htm')
    expect(rows.nth(3).locator('.pl-artist-link')).to_have_attribute('href','https://kasta.world/release/novinki/')
    expect(rows.nth(4).locator('.pl-artist-link')).to_have_count(0)
    if os.getenv('SHOTS'):
        page.screenshot(path=str(Path(os.getenv('SHOTS'))/'transfer-before.png'))
    page.get_by_text('Скачать разрешённые',exact=True).click()
    status=page.locator('.pl-progress')
    expect(status).to_contain_text('Прослушиваю запись')
    assert not stored(page)
    expect(status).to_contain_text('Проверил 5 треков',timeout=30000)
    expect(status).to_contain_text('Скачано · 1')
    expect(status).to_contain_text('Скачать у исполнителя · 3')
    expect(rows.nth(2).locator('.pl-artist-link')).to_have_attribute('href','https://promodj.com/djgroove/tracks/341057/DJ_Gruv_Schaste_Est_2008')
    expect(rows.nth(4)).to_contain_text('Нет файла')
    entries=stored(page)
    assert {r['title'] for r in entries}=={'Unity'},entries
    assert all(r['sourcePage'].startswith(('https://www.thefatrat.com/release/','https://www.quoteunquoterecords.com/')) for r in entries)
    assert [k for k,kind in media if kind=='fetch']==['static.wixstatic.com'],media
    assert not errors,errors
    page.set_viewport_size({'width':320,'height':800})
    rows.last.scroll_into_view_if_needed()
    assert rows.evaluate_all('(rows)=>rows.every(row=>row.scrollWidth<=row.clientWidth+1)')
    if os.getenv('SHOTS'):
        page.screenshot(path=str(Path(os.getenv('SHOTS'))/'transfer-after.png'))
    print('OK · artist MP3s, preview, free releases, blocked source, no misleading success, wrong versions excluded')
    context.close()


with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or which('chromium'),
        args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--autoplay-policy=no-user-gesture-required'])
    run_artists(browser)
    run_audius(browser)
    run_personal(browser)
    run(browser)
    run_genre(browser)
    browser.close()
