"""Индекс двух лейблов из локальных копий открытых метаданных. Без запросов аудио.

Параметры (по порядку):
  1. Папка с HTML релизов https://blocsonic.com/releases/<artist>/<release>/
  2. Текст https://enoughrecords.scene.org/build/build.js (не исполняется)
  3. Список каталогов https://archive.scene.org/pub/music/groups/enough_records/
Каждая строка индекса хранит исполнителя, альбом, год, теги, лицензию, каталог
файлов, ссылку на обложку и треки. Ссылки на релизы сохраняются в самом индексе.
"""
import html
import json
from pathlib import Path
import re
import sys
import unicodedata

DEST = Path(__file__).resolve().parents[1] / 'src/composers-index.js'
LICENSE = re.compile(r'https?://creativecommons\.org/licenses/(by(?:-nc)?(?:-sa|-nd)?)/4\.0/')
SKIP = re.compile(r'\b(?:preview|excerpt|teaser|trailer|snippet|sample pack|stems|intro|outro)\b', re.I)


def unblock(data):
    """Снять типы сериализованных значений Astro без загрузки страницы в браузере."""
    if isinstance(data, list):
        if len(data) < 2:
            return None
        if data[0] == 1:
            return [unblock(v) for v in data[1]]
        return unblock(data[1])
    if isinstance(data, dict):
        return {k: unblock(v) for k, v in data.items()}
    return data


def blocsonic(folder):
    albums = {}
    seen = set()
    for path in sorted(folder.iterdir()):
        if not path.is_file():
            continue
        page = path.read_text(encoding='utf-8')
        anchors = set(re.findall(r'<a href="([^"]+\.mp3)" aria-label="Download [^>]+ download="', page))
        props = re.findall(r'<astro-island [^>]*?props="([^"]*)"', page)
        for prop in props:
            if 'tracks' not in prop[:50] or '.mp3' not in prop:
                continue
            for t in unblock(json.loads(html.unescape(prop))['tracks']):
                license = t.get('license') or {}
                cc = LICENSE.fullmatch(license.get('url') or '')
                if not cc or license.get('permission_required') != 0:
                    continue
                link = t['file_url']
                file = re.fullmatch(r'https://assets\.blocsonic\.com/((?:[\w-]+/)+)([\w.-]+\.mp3)', link, re.ASCII)
                slug = re.fullmatch(r'/releases/track/([a-z0-9-]+)/', t['href'])
                if not slug or not file or link not in anchors or link in seen:
                    continue
                if not 45 <= t['seconds'] < 1800 or SKIP.search(t['title']):
                    continue
                album = t['release']
                art = album['images'][0]['imported']['src']
                if not re.fullmatch(r'/_astro/[\w.-]+\.jpe?g', art):
                    art = ''
                tags = tuple(g['slug'] for g in t['genres'])
                key = (t['artist']['name'], album['title'], int(t['year']), tags, cc[1], file[1], art, album['href'])
                albums.setdefault(key, []).append([t['id'], t['title'], slug[1], file[2], t['seconds']])
                seen.add(link)
    return [[*key, tracks] for key, tracks in albums.items()]


def key(name):
    return re.sub('[^a-z0-9]', '', unicodedata.normalize('NFKD', name.lower()))


def enough(script, listing):
    # В данных лейбла указаны теги альбомов. Исключим сборники и треки с другим исполнителем.
    folders = set(re.findall(r'href="(enrmp[\w.-]+/)"', listing.read_text(encoding='utf-8')))
    data = script.read_text(encoding='utf-8').split('}]},{}],2:[', 1)[0]
    albums = []
    for row in data.split('{cat:"enrmp')[1:]:
        info = re.match(r'(\d+)",artist:"([^"\\]+)",album:"([^"\\]+)",release_date:"(\d{4})-', row)
        license = re.search(r',cc:"([^"]+)"', row)
        tags = re.search(r',tags:(\[[^\]]+\])', row)
        tracks = re.search(r',tracks:(\[[^\]]+\])', row)
        if not all((info, license, tags, tracks)):
            continue
        cc = LICENSE.fullmatch(license[1])
        if not cc:
            continue
        code, artist, album, year = info.groups()
        cat = 'enrmp' + code
        try:
            files, genres = json.loads(tracks[1]), json.loads(tags[1])
        except json.JSONDecodeError:
            continue
        tags = [g for g in genres if not g.startswith('.')]
        art = '/covers/' + cat + '.jpg'
        if 'cover:"https://enoughrecords.scene.org' + art + '"' not in row:
            art = ''
        selected = {}
        folder = None
        for url in files:
            audio = re.fullmatch(r'https?://archive\.scene\.org/pub/music/groups/enough_records/'
                                 r'(enrmp[\w.-]+/)(\d+)_([\w.-]+?)_-_([\w.-]+)\.mp3', url, re.ASCII)
            if not audio or audio[1] not in folders or not audio[1].startswith(cat + '_'):
                continue
            if (folder and audio[1] != folder) or not key(artist) or key(artist) != key(audio[3]):
                continue
            title = audio[4].replace('_', ' ')
            if not key(title) or SKIP.search(title):
                continue
            folder = audio[1]
            selected[audio[2]] = url.rsplit('/', 1)[1]
        if selected:
            albums.append([artist, album, int(year), tags, cc[1], folder, art, cat, list(selected.values())])
    return albums


def render(name, albums):
    lines = [json.dumps(a, ensure_ascii=False, separators=(',', ':')) for a in albums]
    return 'export const ' + name + '=[\n' + ',\n'.join(lines) + '\n];\n'


if __name__ == '__main__':
    bloc, script, listing = map(Path, sys.argv[1:])
    a, b = blocsonic(bloc), enough(script, listing)
    if len(a) < 30 or len(b) < 300:
        raise ValueError('Изменились формат или лицензии. Старый индекс оставлен без изменений.')
    header = ('// Метаданные blocSonic https://blocsonic.com/releases/ и Enough Records https://enoughrecords.scene.org/\n'
              '// Лицензия на каждом релизе или треке. https://creativecommons.org/licenses/ · 4.0\n'
              '// Сокращено scripts/update-composers.py. Названия Enough Records извлекаются из имён файлов.\n')
    DEST.write_text(header + render('blocSonic', a) + render('enoughRecords', b), encoding='utf-8')
    for name, albums in [('blocSonic', a), ('Enough Records', b)]:
        print(name, len({r[0] for r in albums}), 'artists,', sum(len(r[-1]) for r in albums), 'tracks')
