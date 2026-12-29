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
        tracks=[{'id':'test'+str(i),'title':title,'user':{'name':'Исполнитель '+str(i)},'genre':genre if i!=3 else 'Другой',
            'is_streamable':i!=4,'duration':185+i,'permalink':'/test/music'+str(i),'play_count':1000*i}
            for i,title in enumerate(['Пустой зал','Переулок','Ночной поезд','Другая запись','Фрагмент'])]
        return route.fulfill(json={'data':tracks},headers={'Access-Control-Allow-Origin':'*'})
    if u.hostname in ('www.youtube-nocookie.com','www.youtube.com'):
        calls.append(url)
    route.abort()

def test(browser,width):
    calls.clear()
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
    rows=card.locator('.catalog-list').first.locator('.catalog-row')
    online=card.locator('.catalog-list').nth(1).locator('.result-name')
    live=['Пустой зал','Переулок','Ночной поезд']
    names=rows.locator('.result-name')
    def files_only():
        expect(rows.first).to_be_visible()
        expect(card.locator('.genre-tabs,[role=tab],iframe,.file-lookup')).to_have_count(0)
        expect(card.locator('.catalog-list')).to_have_count(2)
        expect(online).to_have_text(live)
        expect(page.locator('option[value=recommendationCount],option[value=platformDownloads],option[value=collectionDownloads]')).to_have_count(0)
        more=card.locator('.genre-more[aria-expanded=false]')
        if more.count():
            more.click()
        for row in rows.all():
            expect(row.locator('.result-save:not(.file-lookup)')).to_be_visible()
            expect(row).to_contain_text('Можно скачать')
        expect(card).not_to_contain_text('YouTube')
        check()
    expect(names.first).to_have_text('Spacewalkers')
    expect(names.nth(1)).to_be_visible()
    # Даём пройти отложенному запросу, если он ещё используется.
    page.wait_for_timeout(350)
    files_only()
    assert not calls,calls
    screenshot('genre')
    titles=names.all_text_contents()
    assert len(titles)>=2 and titles[0]!=titles[1]
    card.get_by_text('Сохранить',exact=True).click()
    expect(card).to_contain_text('В медиатеке')
    card.locator('.genre-play').click()
    player=page.locator('.web-now:visible').first
    now=player.locator('.now-title h2')
    expect(now).to_have_text(titles[0])
    expect(player.locator('.now-top')).to_have_text('Рэп')
    expect(player.locator('iframe')).to_have_count(0)
    player.get_by_label('Следующий').click()
    expect(now).to_have_text(titles[1])
    player.get_by_label('Предыдущий').click()
    expect(now).to_have_text(titles[0])
    expect(player.locator('.now-cover:not(.paused)')).to_be_visible()
    player.get_by_label('Остановить и закрыть плеер').click()
    assert not calls,calls
    box.fill('плейлист с репом')
    box.press('Enter')
    expect(names.first).to_have_text('Spacewalkers')
    box.fill('Рок острова')
    expect(card).not_to_be_visible()
    box.fill('рок')
    files_only()
    discipline=rows.filter(has=page.get_by_text('Discipline',exact=True))
    expect(discipline).to_have_count(1)
    expect(discipline.locator('.result-artist')).to_have_text('Nine Inch Nails')
    screenshot('rock')
    discipline.locator('.result-artist').click()
    expect(page.locator('.artist-profile:visible')).to_contain_text('Nine Inch Nails')
    expect(page.locator('.scroll[data-on] .result-name').filter(has_text='Discipline').first).to_be_visible()
    page.goto(base)
    page.locator('nav [data-tab=library]').click()
    page.locator('.scroll[data-on]').get_by_text('Онлайн',exact=True).click()
    card.locator('.genre-title').click()
    files_only()
    expect(names).to_have_text(titles)
    rows.first.locator('.catalog-play').click()
    expect(now).to_have_text(titles[0])
    player.get_by_label('Следующий').click()
    expect(now).to_have_text(titles[1])
    player.get_by_label('Остановить и закрыть плеер').click()
    page.once('dialog',lambda dialog:dialog.accept())
    card.get_by_text('Убрать',exact=True).click()
    expect(card).not_to_be_visible()
    assert not errors,errors
    c.close()
    print('OK',width,'genre, downloadable tracks first, online after, queue, artist, save, restore, remove')

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or which('chromium'),args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
    for size in (390,320,1120): test(browser,size)
    browser.close()
