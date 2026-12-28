"""Мобильные проверки вкладки переноса на сборке docs с локальными данными."""
from pathlib import Path
from shutil import which
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
import json, os, sys, re, traceback
DOCS=Path(__file__).resolve().parents[1]/'docs'
BASE='https://hollow.example/tipa/'
WIDTH=int(os.environ.get('WIDTH',390))
HEIGHT=int(os.environ.get('HEIGHT',844))
PLAYLIST='https://vk.com/music/playlist/300_42'
PRIVATE='NotRealAccessKey'
TEXT='3:07\nРека\nГости\n4:11\nВечер\nВосток\n2:21\nВетер\nГости'
HTML='''<div><h1>Песни у моря</h1>
<img src="https://blocked.invalid/test.jpg" onerror="window.pasteScript=true">
<script>window.pasteScript=true;</script>
<div class="audio_row"><span class="audio_row__performer">Север</span><a class="audio_row__title_inner" href="https://vk.com/audio-202_143_key?test=1">Остров</a><span>3:37</span></div>
<div class="audio_row"><span class="audio_row__performer">Волна</span><a class="audio_row__title_inner" href="https://vk.com/audio-202_144">Мост</a><span>2:13</span></div>
<div class="audio_row" hidden><span class="audio_row__performer">Лишний артист</span><span class="audio_row__title_inner">Скрыто</span></div>
</div>'''
if os.getenv('VISIBLE'):
    HTML='\n'.join(s for s in HTML.splitlines() if 'class="audio_row" hidden' not in s)
network=[]
def handle(route):
    req=route.request
    url=req.url
    if url.startswith(BASE) and req.method=='GET' and req.resource_type!='media':
        name=urlparse(url).path[len('/tipa/'):] or 'index.html'
        path=(DOCS/name).resolve()
        if path.parent==DOCS and path.is_file():
            route.fulfill(path=path,headers={'Cache-Control':'no-store'})
            return
    network.append((url,req.method,req.resource_type,req.post_data or ''))
    route.abort()

def button(name):
    return app.get_by_role('button',name=name,exact=True)

def paste(el, text, html=''):
    # Actual browser clipboard; no injected paste handler or application internals.
    el.tap()
    el.evaluate('el=>el.select()')
    page.evaluate("""async ([text,html])=>{
      const blob=(data,type)=>new Blob([data],{type});
      const data={'text/plain':blob(text,'text/plain')};
      if(html) data['text/html']=blob(html,'text/html');
      await navigator.clipboard.write([new ClipboardItem(data)]);
    }""",[text,html])
    page.keyboard.press('Control+v')

def check_width(name):
    app.wait_for()
    page.wait_for_timeout(700)
    result=app.evaluate("""root=>{
      const viewport=document.documentElement.clientWidth;
      const s=root.closest('.scroll');
      const nodes=Array.from(root.querySelectorAll('button, a, textarea, select, input:not([type=file])'));
      return {viewport,w:s.clientWidth,scroll:s.scrollWidth,off:nodes.filter(n=>{
        const r=n.getBoundingClientRect();
        return r.width>0 && (r.left < -2 || r.right > viewport+2)
      }).map(n=>n.getAttribute('aria-label')||n.innerText||n.placeholder)};
    }""")
    print('Layout',name,result)
    if result['scroll']>result['w']+2 or result['off']: glitches.append((name,result))

def start():
    page.goto(BASE,wait_until='load')
    page.locator('nav [data-tab=transfer]').tap()
    expect(address).to_be_visible()

def stored():
    return page.evaluate("""async () => {
      const read=req=>new Promise((resolve,reject)=>{
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
      });
      const db=await read(indexedDB.open('tipa'));
      const out=await read(db.transaction('kv').objectStore('kv').get('playlists'));db.close();
      return out;
    }""")

def expect_rows(titles):
    rows=app.locator('.pl-song .row-text b')
    expect(rows).to_have_text(titles)
    print('Rows:',app.locator('.pl-song .row-text').all_inner_texts())

def linkwork():
    start()
    check_width('start')
    paste(address,'Плейлист — «'+PLAYLIST+'?from=share».')
    expect(app.locator('.pl-recognized')).to_contain_text('VK Музыка')
    button('Открыть').tap()
    expect(manual).to_be_visible()
    expect(message).to_contain_text('Подключения')
    expect(app.locator('.pl-paste a')).to_have_attribute('href',PLAYLIST)
    check_width('fallback no keys')
    paste(address,'https://vk.com/music?z=audio_playlist300_42%2F'+PRIVATE)
    button('Открыть').tap()
    expect(message).to_contain_text('ключ доступа')
    expect(manual).to_be_visible()
    paste(manual,TEXT)
    expect(manual).to_have_value(TEXT)
    button('Разобрать список').tap()
    expect_rows(['Река','Вечер','Ветер'])
    expect(app.locator('.pl-song .row-text > span')).to_have_text(['Гости · 3:07','Восток · 4:11','Гости · 2:21'])
    expect(app.locator('.pl-summary')).to_contain_text('VK Музыка')
    check_width('selection')
    button('К тексту').tap()
    expect(manual).to_have_value(TEXT)
    button('Разобрать список').tap()
    expect_rows(['Река','Вечер','Ветер'])
    button('Снять все').tap()
    expect(button('Перенести · 0')).to_be_disabled()
    button('Выбрать все').tap()
    app.locator('.pl-song input').nth(1).tap()
    expect(app.locator('.pl-select span')).to_have_text('Выбрано 2 из 3')
    title.fill('Проверка телефона')
    button('Перенести · 2').tap()
    expect(message).to_contain_text('Добавлено')
    button('Перенести · 2').tap()
    expect(message).to_contain_text('Повторов нет')
    lists=stored()
    assert len(lists)==1 and lists[0]['title']=='Проверка телефона' and [r['title'] for r in lists[0]['tracks']]==['Река','Ветер'],lists
    assert PRIVATE not in json.dumps(lists)
    assert not any(PRIVATE in str(r) or 'vk.com' in str(r) for r in network),network
    button('В медиатеку').tap()
    expect(page.locator('.scroll[data-on] .pl-open')).to_contain_text('Проверка телефона')
    page.reload(wait_until='load')
    page.locator('nav [data-tab=library]').tap()
    page.locator('.scroll[data-on]').get_by_text('Онлайн',exact=True).tap()
    saved=page.locator('.scroll[data-on] .pl-open')
    expect(saved).to_contain_text('Проверка телефона')
    saved.tap()
    expect_rows(['Река','Ветер'])
    expect(app.locator('.pl-summary h1')).to_have_text('Проверка телефона')
    check_width('after reload')
    button('Перенос').tap()
    expect(address).to_have_value('')
    print('PASS: VK, no server, key stays local, selection, deduplication, persistence')

def multiline():
    start()
    paste(address,'Плейлист\n'+PLAYLIST+'?from=share')
    expect(address).to_have_value(PLAYLIST)
    paste(address,PLAYLIST+'\nПервый — Дождь\nВторой — Море')
    expect_rows(['Дождь','Море'])
    expect(app.locator('.pl-summary')).to_contain_text('VK Музыка')

def plain():
    start()
    paste(address,'Гости — Река 3:07\nВосток — Вечер 4:11')
    expect_rows(['Река','Вечер'])
    expect(app.locator('.pl-song .row-text > span')).to_have_text(['Гости · 3:07','Восток · 4:11'])
    button('К тексту').tap()
    expect(manual).to_contain_text('')
    app.locator('select').select_option('title-artist')
    button('Разобрать список').tap()
    expect_rows(['Гости','Восток'])
    print('PASS: text instead of URL, layout switch')

def rich():
    start()
    paste(address,'Выделенная строка\nЕщё одна строка',HTML)
    expect_rows(['Остров','Мост'])
    expect(title).to_have_value('Песни у моря')
    expect(app.locator('.pl-song a')).to_have_count(2)
    expect(app.locator('.pl-song a').first).to_have_attribute('href','https://vk.com/audio-202_143')
    assert not page.evaluate('Boolean(window.pasteScript)')
    assert not any('blocked.invalid' in str(r) for r in network),network
    check_width('rich clipboard')
    print('PASS: HTML clipboard, source links, hidden rows, no loaded external resources')

def html_manual():
    start()
    button('Вставить список песен').tap()
    paste(manual,'Выделенная строка\nЕщё одна строка',HTML)
    button('Разобрать список').tap()
    expect_rows(['Остров','Мост'])
    print('PASS: HTML in textarea')

def file_import():
    start()
    app.locator('input[type=file]').set_input_files({'name':'test.html','mimeType':'text/html','buffer':HTML.encode()})
    expect_rows(['Остров','Мост'])
    print('PASS: saved HTML file')

def single():
    start()
    paste(address,'Гости — Река 3:07')
    if address.is_visible() and address.input_value(): button('Открыть').tap()
    expect_rows(['Река'])

def rich_only():
    start()
    paste(address,'',HTML)
    expect_rows(['Остров','Мост'])

def html_string():
    start()
    paste(address,''.join(HTML.splitlines()))
    if address.is_visible() and address.input_value(): button('Открыть').tap()
    expect_rows(['Остров','Мост'])

def providers():
    start()
    for name,url,word in [
        ('Spotify','https://open.spotify.com/playlist/0123456789abcdefghijAB','Spotify'),
        ('SoundCloud','https://on.soundcloud.com/EXAMPLE','короткую ссылку'),
        ('Apple Music','https://music.apple.com/ru/playlist/test/pl.u-abc','Подключения'),
        ('Яндекс Музыка','https://music.yandex.ru/playlists/lk.abc123','Подключения'),
        ('YouTube Music','https://music.youtube.com/browse/VLPLexample','Подключения'),
    ]:
        paste(address,'Плейлист — «'+url+'?si=demo».')
        expect(app.locator('.pl-recognized')).to_contain_text(name)
        button('Открыть').tap()
        expect(manual).to_be_visible()
        expect(message).to_contain_text(word)
        print('PASS: fallback',name)
    check_width('all fallback services')
    assert all(r[0].endswith('feed.json') for r in network),network

def server():
    start()
    button('Подключения').tap()
    server_url=BASE+'api/playlists'
    app.locator('input[type=url]').fill(server_url)
    button('Сохранить').tap()
    expect(message).to_contain_text('сохранены')
    paste(address,PLAYLIST+'?access_key='+PRIVATE)
    button('Открыть').tap()
    expect(message).to_contain_text('ключ доступа')
    assert not any(PRIVATE in str(r) or server_url in str(r) for r in network)
    paste(address,PLAYLIST+'?from=share')
    button('Открыть').tap()
    expect(app.locator('p[role=alert]')).to_be_visible()
    expect(manual).to_be_visible()
    calls=[r for r in network if server_url in str(r)]
    assert len(calls)==1 and calls[0][1]=='POST' and json.loads(calls[0][3])=={'url':PLAYLIST},calls
    paste(manual,TEXT)
    button('Разобрать список').tap()
    expect_rows(['Река','Вечер','Ветер'])
    print('PASS: configured server gets public URL only, network failure falls back to paste')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM') or which('chromium'), args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
    context=browser.new_context(viewport={'width':WIDTH,'height':HEIGHT},is_mobile=True,has_touch=True,device_scale_factor=2,
                              locale='ru-RU',service_workers='block',permissions=['clipboard-read','clipboard-write'])
    context.route('**/*',handle)
    context.route_web_socket('**/*',lambda ws:ws.close())
    page=context.new_page()
    page.set_default_timeout(3700)
    expect.set_options(timeout=3300)
    errors=[]
    glitches=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    app=page.locator('.scroll[data-on] .playlists')
    address=app.get_by_label('Ссылка на плейлист')
    manual=app.get_by_label('Список песен',exact=True)
    message=app.locator('.pl-message')
    title=app.get_by_label('Название плейлиста')
    fails=[]
    for test in (linkwork,multiline,plain,rich,html_manual,file_import,single,rich_only,html_string,providers,server):
        if len(sys.argv)>1 and test.__name__ not in sys.argv[1:]: continue
        try: test()
        except Exception as e:
            fails.append(test.__name__)
            print('FAIL',test.__name__,str(e)[:700],flush=True)
            print('DOM',page.locator('body').inner_text()[:750],flush=True)
            if os.environ.get('SHOTS'): page.screenshot(path=Path(os.environ['SHOTS'])/('transfer-'+str(WIDTH)+'-'+test.__name__+'.png'))
            traceback.print_exc(limit=2)
    print('Failures:',fails,'blocked:',[r[0][:80] for r in network][:5], 'JS errors:',errors,'layout:',glitches)
    context.close()
    browser.close()
    sys.exit(1 if fails or errors or glitches else 0)
