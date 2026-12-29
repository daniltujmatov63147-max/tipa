"""Проверка возврата к жанрам с экрана результатов. Все запросы остаются внутри теста."""
import os
from pathlib import Path
from shutil import which
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

docs = Path(__file__).resolve().parents[1] / 'docs'
base = 'https://hollow.example/tipa/'
video = 'https://music.youtube.com/watch?v=exampleId00'

def handle(route):
    uri = route.request.url
    if uri.startswith(base):
        path = (docs / (urlparse(uri).path[len('/tipa/'):] or 'index.html')).resolve()
        if path.parent == docs and path.is_file():
            return route.fulfill(path=path)
    route.abort()

def test(browser, width):
    ctx = browser.new_context(viewport={'width': width, 'height': 820}, locale='ru-RU', service_workers='block')
    ctx.route('**/*', handle)
    ctx.route_web_socket('**/*', lambda ws: ws.close())
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(4300)
    page.add_init_script("""if (window===top) {
      history.replaceState({route:{tab:'listen',page:{type:'search'}}},'');
      window.pendingTest = [];
      window.fetch = async (input, options={}) => {
        const u=new URL(input,location.href);
        const meta=u.hostname==='www.youtube.com' && u.pathname==='/oembed';
        const out=meta ? {type:'video', title:'プレパレード', author_name:'Тест'} :
          u.hostname==='archive.org' ? {response:{docs:[]}} : {};
        if (window.holdTest && (meta || u.hostname==='archive.org')) {
          // Имитируем источник, который отправил ответ уже после отмены.
          await new Promise(done=>pendingTest.push({signal:options.signal,done}));
        }
        return Response.json(out);
      };
    }""")
    page.goto(base)
    box = page.get_by_label('Поиск музыки')
    home = page.get_by_role('button', name='К жанрам', exact=True)
    clear = page.get_by_role('button', name='Очистить поиск', exact=True)

    def find(term):
        box.fill(term)
        box.press('Enter')

    def check_home():
        expect(page.locator('.genre-choices')).to_be_visible()
        expect(page.locator('.genre-grid button')).to_have_count(6)
        expect(box).to_have_value('')
        expect(home).to_have_count(0)
        expect(clear).to_have_count(0)
        expect(page.locator('.catalog-count,.file-catalogs,.search-versions,.file-options,.yt-results,.catalog-fail,.genre-card')).to_have_count(0)
        assert page.locator('.scroll[data-on]').evaluate('s=>s.scrollWidth<=s.clientWidth+1 && s.scrollTop<=1')

    check_home()
    find(video)
    page.locator('.yt-row .pin-track').click()
    expect(page.locator('.saved-jump')).to_contain_text('Онлайн · 1')
    page.locator('.yt-row .file-lookup').click()
    expect(page.locator('.catalog-count')).to_contain_text('Нет совпадений')
    expect(page.locator('.search-versions')).to_contain_text('プレパレード')
    expect(home).to_be_visible()
    assert page.locator('.scroll[data-on]').evaluate('s=>s.scrollWidth<=s.clientWidth+1')
    if os.getenv('SHOTS'):
        page.screenshot(path=Path(os.environ['SHOTS']) / f'search-empty-{width}.png')
    box.fill('')
    check_home()
    expect(page.locator('.saved-jump')).to_contain_text('Онлайн · 1')
    recent = page.locator('.search-suggestions button').first
    expect(recent).to_contain_text('プレパレード')
    recent.click()
    home.click()
    check_home()
    page.locator('.genre-grid button').first.click()
    expect(page.locator('.genre-card')).to_be_visible()
    home.click()
    check_home()
    find('https://invalid.example/test')
    expect(page.locator('.notice')).to_be_visible()
    clear.click()
    check_home()
    find('Редкая запись')
    page.keyboard.press('Escape')
    check_home()
    find('Редкая запись')
    box.press('Control+a')
    box.press('Backspace')
    check_home()
    find('Редкая запись')
    page.locator('.scroll[data-on] .backbar button').first.click()
    check_home()
    page.evaluate('window.holdTest=true')
    for query in ('Долгий запрос', video):
        find(query)
        page.wait_for_function('pendingTest.length>0')
        home.click()
        check_home()
        assert page.evaluate('pendingTest.every(r=>r.signal?.aborted)')
        page.evaluate('pendingTest.splice(0).forEach(r=>r.done())')
        page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
        check_home()
    assert not errors, errors
    print('OK',width,'empty file search, saved + recent, genre, error, clear, Escape, Backspace, page back, stale replies')
    ctx.close()

if __name__ == '__main__':
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or which('chromium'),
            args=['--no-sandbox','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'])
        for width in (320,390,1120):
            test(browser,width)
        browser.close()
