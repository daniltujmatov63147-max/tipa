"""Проверка поиска и экрана YouTube без подключения к площадке. API и виджет имитируются."""
from pathlib import Path
import os
from shutil import which
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright,expect

docs=Path(__file__).resolve().parents[1]/'docs'
base='https://hollow.example/tipa/'
token='testOnlyBrowserKey0000000000'
sdk="""window.YT={Player:class {
  constructor(node,{events}) {
    this.events=events;
    this.el=node;
    window.widget=this;
    setTimeout(()=>events.onReady({target:this}),10);
  }
  playVideo(){this.events.onStateChange({data:1});}
  pauseVideo(){this.events.onStateChange({data:2});}
  getCurrentTime(){return 15;}
  destroy(){this.el.remove();}
}};
window.onYouTubeIframeAPIReady();"""

def test(browser,width):
    errors=[]
    queries=[]
    requests=[]
    def route(r):
        req=r.request
        u=urlparse(req.url)
        requests.append(req.url)
        if req.url.startswith(base):
            file=(docs/(u.path[len('/tipa/'):] or 'index.html')).resolve()
            if file.parent==docs and file.is_file(): return r.fulfill(path=file)
        cors={'access-control-allow-origin':'*','access-control-allow-headers':'X-Goog-Api-Key'}
        if u.hostname=='youtube.googleapis.com':
            if req.method=='OPTIONS': return r.fulfill(status=204,headers=cors)
            query=parse_qs(u.query)
            queries.append(query)
            assert req.headers.get('x-goog-api-key')==token
            if query['q']==['лимит']:
                return r.fulfill(status=403,json={'error':{'errors':[{'reason':'quotaExceeded'}]}},headers=cors)
            items=[{'id':{'videoId':'exampleId0'+str(i)},'snippet':{'title':s,'channelTitle':'Вокзал - Topic'}} for i,s in enumerate(['Белый город','Второй пример'])]
            return r.fulfill(json={'items':items},headers=cors)
        if u.hostname=='www.youtube.com':
            if u.path=='/oembed':
                return r.fulfill(json={'title':'Прямая ссылка','author_name':'Вокзал','type':'video'},headers=cors)
            if u.path=='/iframe_api':
                return r.fulfill(body=sdk,content_type='text/javascript')
        if u.hostname=='www.youtube-nocookie.com':
            return r.fulfill(body='<body style="color:white;font-family:system-ui;background:#28282a">YouTube test frame</body>',content_type='text/html')
        if u.hostname=='api.audius.co':
            return r.fulfill(json={'data':[{'id':'other','permalink':'/artist/test','duration':145,'user':{'name':'Тест'},'title':'Вторая площадка','is_streamable':True}]},headers=cors)
        r.abort()

    ctx=browser.new_context(viewport={'width':width,'height':844},locale='ru-RU',service_workers='block',permissions=['clipboard-read','clipboard-write'])
    ctx.route('**/*',route)
    ctx.route_web_socket('**/*',lambda ws:ws.close())
    page=ctx.new_page()
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(4400)
    page.add_init_script("""if(window===top)history.replaceState({route:{tab:'listen',page:{type:'search'}}},'');""")
    page.goto(base)
    def shot(name):
        if os.getenv('SHOTS'):
            page.screenshot(path=Path(os.environ['SHOTS'])/('yt-'+str(width)+name+'.png'))
    box=page.get_by_label('Поиск музыки')
    def find(name):
        box.fill(name)
        box.press('Enter')
    def layout():
        assert page.locator('.scroll[data-on]').evaluate('s=>s.scrollWidth<=s.clientWidth+1')
    expect(box).to_be_visible()
    layout()
    shot('home')
    find('вокзал')
    expect(page.get_by_text('Искать в YouTube Music')).to_be_visible()
    assert not queries
    shot('no-key')
    page.get_by_text('Подключить поиск YouTube',exact=True).click()
    key=page.get_by_label('Ключ поиска YouTube')
    key.fill('bad')
    page.locator('.yt-setup form button[type=submit]').click()
    expect(page.locator('.yt-setup [role=alert]')).to_be_visible()
    key.fill(token)
    page.locator('.yt-setup form button[type=submit]').click()
    videos=page.locator('.yt-row')
    expect(videos).to_have_count(2)
    assert len(queries)==1 and queries[0]['videoCategoryId']==['10']
    expect(page.locator('.catalog-row').first).to_contain_text('Вторая площадка')
    assert page.locator('.yt-results').first.bounding_box()['y'] < page.locator('.catalog-row').first.bounding_box()['y']
    layout()
    shot('results')
    videos.first.locator('.pin-track').click()
    expect(videos.first.locator('.pin-track')).to_have_attribute('aria-pressed','true')
    videos.first.locator('.yt-open').click()
    stage=page.locator('.yt-now .yt-stage iframe')
    expect(stage).to_be_visible()
    page.wait_for_function('window.widget && !document.querySelector(".yt-now").closest("[data-morph]")')
    expect(page.locator('.yt-now .why')).to_contain_text('сворачивании')
    assert stage.bounding_box()['height']>=200 and stage.bounding_box()['width']>=200
    assert stage.get_attribute('src').startswith('https://www.youtube-nocookie.com/embed/exampleId00?')
    assert page.locator('audio[src*="youtube"]').count()==0
    shot('player')
    page.evaluate('window.widget.events.onStateChange({data:0})')
    expect(page.locator('.yt-now h2')).to_have_text('Второй пример')
    page.wait_for_function('window.widget.el.src.includes("exampleId01")')
    page.evaluate('window.widget.events.onError({data:101})')
    expect(page.locator('.yt-now .why')).to_contain_text('Автор запретил')
    page.locator('.yt-now [aria-label=Предыдущий]').click()
    expect(page.locator('.yt-now h2')).to_have_text('Белый город')
    page.locator('.yt-now [aria-label=Свернуть]').click()
    expect(stage).to_have_count(0)
    page.locator('.mini-main').click()
    expect(stage).to_be_visible()
    page.locator('.yt-now [aria-label="Остановить и закрыть плеер"]').click()
    expect(stage).to_have_count(0)
    find('лимит')
    expect(page.locator('.yt-info-box')).to_contain_text('Лимит поиска YouTube')
    assert len(queries)==2
    page.evaluate('localStorage.removeItem("hollow.transfer.settings.v1")')
    page.reload()
    find('белый')
    expect(videos).to_have_count(1)
    expect(videos.first).to_contain_text('Белый город')
    page.evaluate("navigator.clipboard.writeText('https://music.youtube.com/watch?v=exampleId06&list=PLExample1234&si=private')")
    page.get_by_text('Вставить ссылку',exact=True).click()
    expect(videos.first).to_contain_text('Прямая ссылка')
    assert len(queries)==2
    videos.first.locator('.yt-open').click()
    expect(stage).to_be_visible()
    assert 'exampleId06' in stage.get_attribute('src') and 'private' not in stage.get_attribute('src')
    assert all(not any(s in url for s in ['itunes.apple.com',token,'PLExample1234','si=private']) for url in requests)
    assert not errors,errors
    ctx.close()
    print('OK',width,'settings, search priority, queue, blocked, close, quota, saved, direct')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or which('chromium'),args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
    for size in (390,320,1120): test(browser,size)
    browser.close()
