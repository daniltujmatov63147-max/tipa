"""Индекс из сохранённых JSON Internet Archive. Запуск python3 scripts/update-openalbums.py ./metadata

В каталоге metadata нужны файлы <id>.json с https://archive.org/metadata/<id>
для всех RELEASES и downloads*.json с https://archive.org/advancedsearch.php
(поля identifier, downloads, ответ JSON для тех же идентификаторов).
"""
import argparse
import json
from pathlib import Path
import re
import unicodedata

DEST = Path(__file__).resolve().parents[1] / 'src/openalbums-index.js'
RELEASES = {
    # Идентификатор / жанры / профиль правообладателя и лицензии
    'nine_inch_nails_the_slip': ('rock alternative', 'nin'),
    'nineinchnails_ghosts_I_IV': ('ambient electronic', 'nin'),
    'OpenGoldbergVariations': ('classical', 'goldberg'),
    'bach-well-tempered-clavier-book-1': ('classical', 'clavier'),
    'JocoLooksBack': ('pop rock', 'joco'),
    'ThingAWeekThree': ('pop alternative', 'joco'),
    'ThingAWeekTwo': ('pop alternative', 'joco'),
    'ThingAWeekOne': ('pop alternative', 'joco'),
    'SmokingMonkey': ('rock alternative', 'joco'),
    'BrokeForFreeLayers': ('lofi electronic', 'bff'),
    'bs-i-dont-know-what-im-doing-remastered': ('rock alternative', 'brad'),
    'bs-out-of-it-remastered': ('rock alternative', 'brad'),
    'bs-guess-whos-a-mess-remastered': ('rock alternative', 'brad'),
}
CREDITS = {
    'nin': ('Nine Inch Nails', 'CC BY-NC-SA 3.0 US', 'licenses/by-nc-sa/3.0/us/'),
    'goldberg': ('Kimiko Ishizaka', 'CC0', 'publicdomain/zero/1.0/'),
    'clavier': ('Kimiko Ishizaka', 'Public domain', 'publicdomain/mark/1.0/'),
    'joco': ('Jonathan Coulton', 'CC BY-NC 3.0 US', 'licenses/by-nc/3.0/us/'),
    'bff': ('Broke For Free', 'CC BY 3.0', 'licenses/by/3.0/'),
    'brad': ('Brad Sucks', 'CC BY-NC 4.0', 'licenses/by-nc/4.0/'),
}
FRAGMENT = re.compile(r'(?<![a-z])(?:demo|sample|preview|snippet|excerpt|teaser|trailer)(?![a-z])', re.I)
# Дополнительное демо и укороченный бонусный микс обозначены лишь в описании релизов.
SKIP = {'I Need to Love Myself More and You Less', 'Dirtbag (Arpless Mix)'}


def allowed(record, credit):
    deny = ('private', 'is_private', 'restricted', 'is_dark', 'access-restricted-item',
            'no_download', 'nodownload', 'withdrawn', 'requires_login', 'preview', 'is_preview')
    if any(str(record.get(key)).lower() in {'true', '1', 'yes'} for key in deny):
        return False
    if any(str(record.get(key)).lower() in {'false', '0', 'no'}
           for key in ('downloadable', 'download_allowed', 'allow_downloads')):
        return False
    for key in ('licenseurl', 'license'):
        if key in record and record[key] not in {credit, credit.replace('https:', 'http:')}:
            return False
    return 'all rights reserved' not in str(record.get('rights', '')).lower()


def tracks(files, artist, credit):
    originals = {f['name']: f for f in files if f.get('source') == 'original' and not f.get('original')}
    songs = {}
    for file in files:
        name = file['name']
        if not re.fullmatch(r"[a-zA-Z0-9 !_'.,()-]+\.mp3", name) or file.get('format') not in ('VBR MP3', '320Kbps MP3'):
            continue
        if file.get('source') not in ('original', 'derivative') or not 0 < int(file['size']) <= 100 * 1024**2:
            continue
        parent = originals.get(name if file['source'] == 'original' else file.get('original'))
        if not parent or not allowed(file, credit) or not allowed(parent, credit):
            continue
        if (file.get('artist') or file.get('creator')) != artist or not file.get('title'):
            continue
        title = parent.get('title') or file['title']
        title = re.sub(r'^Kimiko Ishizaka - .*? - \d\d ', '', title)
        title = unicodedata.normalize('NFC', title).strip()
        if title == 'Descipline' and name.startswith('04_discipline'):
            title = 'Discipline'
        if not title or title in SKIP or FRAGMENT.search(' '.join([name, file['title'], title, parent['name']])):
            continue
        duration = 0
        for part in file['length'].split(':'):
            duration = duration * 60 + float(part)
        if not 30 < duration < 1800:
            continue
        # Один файл на композицию, оригинал 320 кбит/с предпочтительнее VBR.
        score = 320 if file['format'] == '320Kbps MP3' else int(file.get('bitrate', '0'))
        if title not in songs or score > songs[title][0]:
            songs[title] = (score, [title, duration, name])
    return [song for _, song in songs.values()]


def read_release(folder, identifier, downloads):
    genres, profile = RELEASES[identifier]
    artist, license_name, suffix = CREDITS[profile]
    credit = 'https://creativecommons.org/' + suffix
    data = json.loads((folder / (identifier + '.json')).read_text(encoding='utf-8'))
    meta = data['metadata']
    if (meta['identifier'] != identifier or meta['mediatype'] != 'audio' or meta['creator'] != artist
            or not meta.get('licenseurl') or not allowed(meta, credit) or not allowed(data, credit)
            or not isinstance(downloads, int) or downloads < 1):
        raise ValueError(f'Проверьте лицензию и метаданные {identifier}')
    rows = tracks(data['files'], artist, credit)
    if not rows:
        raise ValueError(f'Нет разрешённых песен {identifier}')
    year = int((meta.get('year') or meta.get('date') or '0')[:4])
    return dict(id=identifier, artist=artist, album=meta['title'].replace('\u200b', ''), genres=genres.split(),
                year=year, license=license_name, licenseUrl=credit, collectionDownloads=downloads), rows


def pack(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    folder = parser.parse_args().folder
    # Файлы advancedsearch.php содержат identifier и downloads на уровне всего релиза.
    stats = {r['identifier']: r['downloads'] for path in sorted(folder.glob('downloads*.json'))
             for r in json.loads(path.read_text(encoding='utf-8'))['response']['docs']}
    if missing := RELEASES.keys() - stats.keys():
        parser.error('Нет статистики для релизов ' + ', '.join(sorted(missing)))
    output = ['// Метаданные https://archive.org/metadata/<id> · scripts/update-openalbums.py',
              '// Строки композиций: название, секунды, имя файла. В приложении нет аудио.',
              'export const albums = [']
    for identifier in RELEASES:
        info, rows = read_release(folder, identifier, stats[identifier])
        output.append(pack(info)[:-1] + ',"songs":[')
        output.extend('  ' + pack(row) + ',' for row in rows)
        output.append(']},')
        print(identifier, len(rows))
    DEST.write_text('\n'.join(output) + '\n];\n', encoding='utf-8')


if __name__ == '__main__':
    main()
