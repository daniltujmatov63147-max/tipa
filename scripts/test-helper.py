"""Интеграция помощника с собранным сайтом. Страницы и Chrome API подменяются локальными фикстурами."""
from os import environ
from shutil import which
from pathlib import Path
import json
from zipfile import ZipFile
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parents[1]
folder=root/'extension'
base='https://daniltujmatov63147-max.github.io/tipa/'
url='https://open.spotify.com/playlist/abcdefghijklmnopqrstuv'
popup='https://extension.invalid/'
def html(first,last):
    return '<h1>Проверка</h1><div data-testid="playlist-tracklist" aria-rowcount="6">'+''.join(
        f'<div role="row" aria-rowindex="{i}"><div data-testid="tracklist-row"><a href="/track/{i:022}?si=secret">Песня {i}</a><a href="/artist/a">Группа</a></div></div>' for i in range(first,last+1))+'</div>'

def handle(route):
    req=route.request.url
    if req==url: return route.fulfill(content_type='text/html;charset=utf-8',body=html(1,3))
    for origin,path in [(base,root/'docs'),(popup,folder)]:
        if req.startswith(origin):
            name=req[len(origin):] or 'index.html'
            if (path/name).is_file() and (path/name).resolve().parent==path:
                return route.fulfill(path=path/name)
    route.abort()

with ZipFile(root/'docs/hollow-import.zip') as z:
    for name in ['manifest.json','bridge.js','capture.js','popup.html','popup.js']:
        assert z.read(name)==(folder/name).read_bytes()
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=environ.get('CHROMIUM') or which('chromium'),args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
    context=browser.new_context(service_workers='block',viewport={'width':390,'height':844})
    context.route('**/*',handle)
    context.route_web_socket('**/*',lambda ws:ws.close())
    errors=[]
    app,source,window=[context.new_page() for i in range(3)]
    for page in [app,source,window]:
        page.on('pageerror',lambda e: errors.append(str(e)))
        page.set_default_timeout(3700)
    app.goto(base)
    app.wait_for_selector('html[data-hollow-import="1"]')
    app.evaluate("window.chrome ||= {};chrome.runtime={id:'test',onMessage:{addListener:fn=>{window.receive=fn;}}}")
    app.add_script_tag(path=folder/'bridge.js')
    source.goto(url)
    capture=(folder/'capture.js').read_text(encoding='utf-8')
    data=source.evaluate(capture)
    assert len(data['tracks'])==3 and data['partial']
    assert 'secret' not in json.dumps(data)
    for first in [3,4]:
        source.evaluate("""html=>{document.body.innerHTML=html; document.dispatchEvent(new Event('scroll'));}""",html(first,first+2))
        source.wait_for_timeout(360)
    data=source.evaluate(capture)
    assert [t['position'] for t in data['tracks']]==list(range(1,7)) and not data['partial'],data
    window.add_init_script("""window.sent=[];window.chrome ||= {};chrome.tabs={query:async()=>[{id:1,url:'https://open.spotify.com/playlist/abcdefghijklmnopqrstuv'},{id:2}],
        update:async()=>{},sendMessage:async (id,msg)=>{window.sent.push(msg); return {ready:true, received:true}}};
        chrome.scripting={executeScript:async opts=>[{result:opts.files?await window.snapshot():null}]};""")
    window.expose_function('snapshot',lambda:data)
    def deliver(msg):
        return app.evaluate("""msg=>{let reply;window.receive(msg,{id:'test'},r=>reply=r);return reply}""",msg)
    window.goto(popup+'popup.html')
    expect(window.locator('#status')).to_contain_text('6 из 6')
    with window.expect_download() as download:
        window.locator('#save').click()
    assert json.loads(download.value.path().read_text(encoding='utf-8'))==data
    window.locator('#send').click()
    sent=window.evaluate('window.sent')
    assert deliver(sent[0])['ready'] and deliver(sent[1])['received']
    expect(app.locator('.pl-song')).to_have_count(6)
    expect(app.locator('.pl-summary')).to_contain_text('Spotify')
    expect(app.locator('.pl-summary input')).to_have_value('Проверка')
    assert all([len(sent)==2, sent[-1]['list']==data, not app.locator('.pl-open').count()])
    assert not deliver(sent[-1])['received']
    app.get_by_text('Перенести всё',exact=True).click()
    expect(app.locator('.pl-message')).to_contain_text('Добавлено')
    assert not errors,errors
    print('OK · capture, scroll, sanitized metadata, ZIP, JSON, popup, import, duplicate guard, save')
    browser.close()
