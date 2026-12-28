"""Проверка чтения открытой страницы и фрагмента буфера без сетевых обращений.
Запуск из проекта с установленными Playwright и Chromium — python scripts/test-visible.py.
"""
from os import environ
from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright

source = (Path(__file__).resolve().parents[1] / "src/visible-playlist.js").read_text(encoding="utf-8")
script = source.replace("export function readVisiblePlaylist", "function readVisiblePlaylist")
examples = [
    ("spotify", """
        <h1>Список</h1>
        <div data-testid="playlist-tracklist" aria-rowcount="4">
          <div role="row" aria-rowindex="1"><div role="columnheader">Track</div></div>
          <div role="row" aria-rowindex="3"><div data-testid="tracklist-row">
           <div role="gridcell" aria-colindex="1"></div>
           <div role="gridcell" aria-colindex="2">
            <a href="/track/1234567890123456789012?si=secret"><div>Первая</div></a>
            <a href="/artist/a">Группа</a>, <a href="/artist/b">Артист</a>
           </div>
           <a href="/album/r">Альбом</a><div>3:01</div></div>
          </div>
        </div>
        <div data-testid="tracklist-row"><a href="/track/1234567890123456789012">Рекомендации</a></div>""",
        {"title":"Первая","artist":"Группа, Артист","url":"https://open.spotify.com/track/1234567890123456789012","duration":181,"position":2}, 3),
    ("youtube", """
        <h1>Список</h1>
        <ytmusic-playlist-shelf-renderer>
          <ytmusic-responsive-list-item-renderer>
           <yt-formatted-string class="index-column">1</yt-formatted-string>
           <div class="title-column"><yt-formatted-string class="title">
            <a href="watch?v=abcdefghi12&amp;list=private">Вторая</a>
           </yt-formatted-string></div>
           <div class="secondary-flex-columns"><yt-formatted-string class="flex-column">
            <a href="channel/UC123">Группа - Topic</a></yt-formatted-string>
            <yt-formatted-string class="flex-column"><a href="browse/ANOTHER">Релиз</a></yt-formatted-string>
           </div>
           <yt-formatted-string class="fixed-column">4:10</yt-formatted-string>
          </ytmusic-responsive-list-item-renderer>
        </ytmusic-playlist-shelf-renderer>""",
        {"title":"Вторая","artist":"Группа","url":"https://music.youtube.com/watch?v=abcdefghi12","duration":250,"position":1}, None),
    ("apple", """
        <h1>Список</h1><div class="songs-list">
          <div class="songs-list-row" aria-posinset="2" aria-setsize="7">
            <div class="songs-list-row__song-name"><a href="/us/album/album/123?i=456&amp;x=private">Свет</a></div>
            <div class="songs-list-row__by-line"><a href="/us/artist/a/1">Артист</a></div>
            <div class="songs-list-row__length">3:23</div>
          </div>
        </div>""",
        {"title":"Свет","artist":"Артист","url":"https://music.apple.com/us/song/456","duration":203,"position":2}, 7),
    ("soundcloud", """
        <h1>Список</h1>
        <ol class="trackList"><li class="trackList__item"><div class="trackItem">
          <div class="trackItem__number">12.</div>
          <a class="trackItem__username" href="/artist">Певец</a><span>—</span>
          <a class="trackItem__trackTitle" href="/artist/song?access_token=secret">Дорога</a>
        </div></li></ol>""",
        {"title":"Дорога","artist":"Певец","url":"https://soundcloud.com/artist/song","position":12}, None),
    ("yandex", """
        <h1>Список</h1><div class="PlaylistPage_info__AA">1 трек</div>
        <div class="PlaylistTrack_root__AB"><div class="HorizontalCardContainer_root__39">
          <a class="Meta_title__yy" href="/album/404/track/123?utm=abc">Утро</a>
          <a class="Meta_artist__a" href="/artist/4">Рассвет</a>
          <span class="Track_duration__4">1:02:50</span>
        </div></div>""",
        {"title":"Утро","artist":"Рассвет","url":"https://music.yandex.ru/album/404/track/123","duration":3770}, 1),
    ("vk", """
        <h1>Список</h1><div class="audio_pl_snippet__stats">21 песня</div>
        <div class="audio_row" data-audio="secret">
         <div class="audio_row__performers"><a href="/id123">Автор</a></div>
         <span class="audio_row__title"><a class="audio_row__title_inner" href="/audio-9_32_secret?access_key=hidden">Весна</a></span>
         <span class="audio_row__duration">2:34</span>
        </div>""",
        {"title":"Весна","artist":"Автор","url":"https://vk.com/audio-9_32","duration":154}, 21),
]

with sync_playwright() as pw:
    binary = environ.get("CHROMIUM") or (None if Path(pw.chromium.executable_path).exists() else which("chromium"))
    browser = pw.chromium.launch(executable_path=binary,headless=True)
    page = browser.new_page()
    requested = []
    page.on("request", lambda r: requested.append(r.url))
    page.route("**/*", lambda route: route.abort())
    page.evaluate("()=>{\n" + script + "\nwindow.readVisiblePlaylist=readVisiblePlaylist;}")

    def read(html, platform="", base="", live=False):
        return page.evaluate("""({html,platform,base,live})=>{
            const target = live ? document.body : document.createElement('template');
            target.innerHTML=html;
            const root = live ? document : target.content;
            const saved=target.innerHTML;
            const result=readVisiblePlaylist(root,platform,base);
            if (saved!==target.innerHTML) throw Error('DOM changed');
            return result
        }""", dict(html=html, platform=platform, base=base, live=live))

    for name,html,track,total in examples:
        for live in (False,True):
            for platform in (name,""):
                result=read(html,platform,live=live)
                assert result["tracks"]==[track], (name,platform,live,result)
                assert result.get("total")==total and result["partial"]==(total!=1),result
                assert result["title"]=="Список",result
    print("Six providers × attached/detached × explicit/inferred passed")
    hidden="""
      <script>private script</script>
      <li style="display:none"><b class="title">Тайна</b><span class="artist">Автор</span></li>
      <li aria-hidden="true"><b class="title">Тайна</b><span class="artist">Автор</span></li>
      <li><span class="title">Песня <i hidden>secret</i><script>hidden</script></span>
          <a href="javascript:alert(1)" class="artist">Музыкант</a></li>
      <nav><li><b class="title">Тайна</b><span class="artist">Автор</span></li></nav>"""
    for live in (False,True):
        assert read(hidden,live=live)["tracks"]==[{"title":"Песня","artist":"Музыкант"}]
    table='<table><tr><th>Название</th><th>Артист</th></tr>'+2*'<tr><td>№1</td><td>Песня</td><td>Автор</td><td>2:20</td></tr>'+'</table>'
    assert read(table)["tracks"]==2*[{"position":1,"title":"Песня","artist":"Автор","duration":140}]
    reverse='<table><tr><th>Artist</th><th>Track Name</th></tr><tr><td>Автор</td><td><a href="/track/123">Лист</a></td></tr></table>'
    assert read(reverse)["tracks"]==[{"title":"Лист","artist":"Автор","url":"https://music.yandex.ru/track/123"}]
    assert read('<style>.track-row{display:none}</style><div class="track-row"><i class="artist">Автор</i><b class="title">Тайна</b></div>',live=True)["tracks"]==[]
    plain='<div><a href="/track/123">Лист</a><span><a href="/artist/4">Дни</a></span></div>'
    assert read(plain,base='https://music.yandex.kz/playlists/abc')["tracks"]==[{"title":"Лист","artist":"Дни","url":"https://music.yandex.ru/track/123"}]
    assert read(plain)==read(plain,base='https://music.yandex.kz/playlists/abc')
    aria="""
      <li><div role="listitem" aria-setsize="2" aria-posinset="1">
        <div class="track-row"><button aria-label="Воспроизвести «Поле» исполнителя Трава"></button></div>
      </div>
      <div role="listitem" aria-setsize="2" aria-posinset="2">
        <div class="track-row"><span class="track-title" aria-label="Звёзды"></span><span class="artist" aria-label="Небо"></span></div>
      </div></li>"""
    for live in (False,True):
        assert read(aria,live=live)=={"title":"","total":2,"partial":False,"tracks":[
            {"title":"Поле","artist":"Трава","position":1},{"title":"Звёзды","artist":"Небо","position":2}]}
    old_yandex="""
        <h1>Плейлист</h1><div class="playlist-meta">1 002 трека</div>
        <div class="d-track"><span class="d-track__id">3</span>
          <a class="d-track__title" href="/track/12">Сон</a><div class="d-track__artists">Облака</div>
          <div class="d-track__duration">2:02</div></div>"""
    assert read(old_yandex)=={"title":"Плейлист","total":1002,"partial":True,"tracks":[
        {"title":"Сон","artist":"Облака","position":3,"duration":122,"url":"https://music.yandex.ru/track/12"}]}
    print("ARIA, nested rows, localized counts and relative links passed")
    for wrong in ['https://vk.com.evil.example/audio1_2','https://user@vk.com/audio1_2','data:text/plain,foo','/audio1_2/playlist','http://vk.com/audio1_2','/other/../audio1_2']:
        wrong_html = examples[-1][1].replace('/audio-9_32_secret?access_key=hidden',wrong)
        assert not read(wrong_html,'vk')['tracks'][0].get('url')
    assert not requested,requested
    print("Sanitization, safe URLs, partial DOM, table, ordering passed")
    browser.close()
