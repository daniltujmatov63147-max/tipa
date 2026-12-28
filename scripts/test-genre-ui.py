"""Проверка собранного сайта в Chromium. Каталог и воспроизведение заменены локальными фикстурами."""
import os
from shutil import which
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright,expect
docs=Path(__file__).resolve().parents[1]/'docs'
base='https://hollow.example/tipa/'
calls=[]
def handle(route):
    url=route.request.url
    u=urlparse(url)
    if url.startswith(base):
        file=(docs/(u.path[len('/tipa/'):] or 'index.html')).resolve()
        if file.parent==docs and file.is_file():
            return route.fulfill(path=file)
    if u.hostname=='api.audius.co' and u.path=='/v1/tracks/trending':
        genre=parse_qs(u.query)['genre'][0]
        calls.append(genre)
        tracks=[{'id':'test'+str(i),'title':title,'user':{'name':'Исполнитель '+str(i)},'genre':genre if i!=3 else 'Rock',
            'is_streamable':i!=4,'duration':185+i,'permalink':'/test/music'+str(i),'play_count':1000*i}
            for i,title in enumerate(['Пустой зал','Переулок','Ночной поезд','Другая запись','Фрагмент'])]
        return route.fulfill(json={'data':tracks},headers={'Access-Control-Allow-Origin':'*'})
    route.abort()

def test(browser,width):
    c=browser.new_context(viewport={'width':width,'height':844}, locale='ru-RU')
    c.route('**/*',handle)
    c.route_web_socket('**/*',lambda ws:ws.close())
    page=c.new_page()
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.set_default_timeout(3900)
    expect.set_options(timeout=3900)
    page.add_init_script("""if(window===top){
        delete Navigator.prototype.serviceWorker;
        if(!sessionStorage.started){
        history.replaceState({route:{tab:'listen',page:{type:'search'}}},''); sessionStorage.started='yes';}
        const media=HTMLMediaElement.prototype;
        Object.defineProperty(media,'src',{get(){return this.dataset.mock||''},set(v){this.dataset.mock=v}});
        media.play=async function(){this.dispatchEvent(new Event('playing'))};}""")
    page.goto(base)
    def screenshot(name):
        if os.getenv('SHOTS'):
            page.screenshot(path=os.path.join(os.environ['SHOTS'],str(width)+name+'.png'))
    def check():
        assert page.locator('.genre-choices:visible,.genre-card:visible').first.evaluate('el=>el.scrollWidth <= el.clientWidth+1')
    box=page.get_by_label('Поиск музыки')
    expect(box).to_be_visible()
    page.wait_for_timeout(270)
    screenshot('home')
    check()
    page.locator('.genre-choices .link').click()
    expect(page.locator('.genre-grid button')).to_have_count(16)
    box.fill('реп')
    card=page.locator('.genre-card:visible').first
    expect(card).to_contain_text('3 трека')
    assert calls[-1]=='Hip-Hop/Rap'
    card.locator('.genre-title').click()
    expect(card.locator('.result-name')).to_have_text(['Пустой зал','Переулок','Ночной поезд'])
    check()
    screenshot('genre')
    card.get_by_text('Сохранить',exact=True).click()
    expect(card).to_contain_text('В медиатеке')
    card.locator('.genre-play').click()
    player=page.locator('.web-now:visible').first
    expect(player).to_contain_text('Пустой зал')
    player.get_by_label('Следующий').click()
    expect(player).to_contain_text('Переулок')
    player.get_by_label('Остановить и закрыть плеер').click()
    box.fill('плейлист с репом')
    box.press('Enter')
    expect(card).to_contain_text('3 трека')
    box.fill('Рок острова')
    expect(card).not_to_be_visible()
    page.goto(base)
    page.locator('nav [data-tab=library]').click()
    page.locator('.scroll[data-on]').get_by_text('Онлайн',exact=True).click()
    expect(card).to_contain_text('3 трека')
    card.locator('.genre-title').click()
    expect(card.locator('.result-name')).to_have_count(3)
    card.locator('.genre-play').click()
    expect(player).to_contain_text('Пустой зал')
    player.get_by_label('Остановить и закрыть плеер').click()
    page.once('dialog',lambda dialog:dialog.accept())
    card.get_by_text('Убрать',exact=True).click()
    expect(card).not_to_be_visible()
    assert not errors,errors
    c.close()
    print('OK',width,'search, filter, save, player queue, restore, remove')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or which('chromium'),args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
    for size in (390,320,1120): test(browser,size)
    browser.close()
