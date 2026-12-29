"""Build the featured index from saved HTML pages. No network or audio access.

python3 scripts/update-featured.py ./metadata
  zenNNN.html  https://www.zenapolae.com/zenNNN
  zenstats.html  https://www.zenapolae.com/statistics.php
  soundhelix.html  https://www.soundhelix.com/audio-examples
"""
import argparse
import html
import json
from pathlib import Path
import re

DEST = Path(__file__).resolve().parents[1] / 'src/featured-catalog.js'
LICENSES = {
    'Creative Commons Attribution-ShareAlike 3.0 Unported License': 'by-sa/3.0',
    'Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License': 'by-nc-sa/4.0',
}


def clean(value):
    return ' '.join(html.unescape(value).split())


def top_tracks(folder):
    stats = (folder / 'zenstats.html').read_text(encoding='utf-8')
    table = stats.split('<h3>All-Time Track Top 10</h3>', 1)[1].split('</table>', 1)[0]
    rows = re.findall(r'<b>(zen\d{3}/[^<]+?\.mp3)\s*</b>.*?(\d+)</td></tr>', table, re.S)
    if len(rows) != 10:
        raise ValueError('Не найдена таблица загрузок Zenapolæ')
    return {name: int(count) for name, count in rows}


def zenapolae(folder):
    stats = top_tracks(folder)
    for path in sorted(folder.glob('zen[0-9][0-9][0-9].html')):
        code = path.stem
        page = path.read_text(encoding='utf-8')
        start = page.index(f'releases/{code}/{code}.jpg"')
        block = page[start:].split('div_ReleaseDate', 1)[0]
        licenses = [value for text, value in LICENSES.items() if text in block]
        if len(licenses) != 1:
            continue
        header = re.search('>' + code + r'(?: <span [^>]+>\[EP\]</span>)?</div><div>([^<]+?): <span [^>]+>([^<]+)</span>', page)
        artist, album = map(clean, header.groups())
        # Require explicit genre wording in the release description, not its artist biography.
        description = block.split('<a href=', 1)[0].split('<table>', 1)[0]
        ambient = bool(re.search(r'\bambi(?:ent|ence)\b', description, re.I))
        songs = []
        for link in re.finditer(r'<a href="releases/' + code + r'/([\w .()\-]+\.mp3)">([^<]+)</a>', block, re.ASCII):
            filename, title = link.groups()
            if '..' in filename:
                raise ValueError(filename)
            owner, record = artist, album
            if title == 'Download file (Save as)':
                row = block[block.rindex('<tr>', 0, link.start()):link.start()]
                title = re.search(r'class="tl_title">([^<]+)</td>', row)[1]
                owner = clean(re.search(r'class="tl_artist">([^<]+)</td>', row)[1])
            elif code == 'zen091':  # Split release with separate track lists and artists.
                owner, record = map(clean, re.findall(r'<b>([^<]+?): ([^<]+)</b>', block[:link.start()])[-1])
            timing = re.match(r'</td>\s*<td class="td_TrackTime">(\d+):(\d+)</td>', block[link.end():])
            duration = int(timing[1]) * 60 + int(timing[2]) if timing else 0
            track = [filename, clean(title), owner, record, duration]
            downloads = stats.get(code + '/' + filename)
            if downloads:
                track.append(downloads)
            songs.append(track)
        if not songs or len(songs) != len(re.findall(r'<a href="releases/' + code + r'/[^"]+\.mp3">', block)):
            raise ValueError(f'Проверьте разметку {code}')
        yield [code, licenses[0], ambient, songs]


def soundhelix(folder):
    page = (folder / 'soundhelix.html').read_text(encoding='utf-8')
    if 'You may use these audio examples in any way you like, but you must give credit to SoundHelix and the artist of the respective song.' not in page:
        raise ValueError('Проверьте условия SoundHelix')
    links = re.findall(r'<a href="/examples/mp3/SoundHelix-Song-(\d+)\.mp3">SoundHelix Song \1</a>.*?</td>\s*<td>T\. Schürger</td>', page)
    # Songs 8 and 17 use pre-existing melodies or patterns, per the author's note.
    return [int(n) for n in links if 1 <= int(n) <= 16 and n != '8']


def pack(row):
    return json.dumps(row, ensure_ascii=False, separators=(',', ':'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    folder = parser.parse_args().folder
    albums, numbers = list(zenapolae(folder)), soundhelix(folder)
    if not albums or len(set(numbers)) != 15:
        raise ValueError('Неполный каталог')
    out = ['// scripts/update-featured.py · Только метаданные страниц релизов и статистики лейбла.',
           '// https://www.soundhelix.com/audio-examples · T. Schürger · SoundHelix',
           'export const soundHelixSongs=' + pack(numbers) + ';',
           '// https://www.zenapolae.com/ · код релиза, лицензия, эмбиент, список треков',
           '// Имя файла, название, артист, альбом, длительность в секундах, загрузки (если известны)',
           'export const zenReleases=[']
    for code, license_id, ambient, songs in albums:
        out.append(pack([code, license_id, ambient])[:-1] + ',[')
        out.extend('  ' + pack(song) + ',' for song in songs)
        out.append(']],')
    DEST.write_text('\n'.join(out) + '\n];\n', encoding='utf-8')
    print(f'Zenapolæ {sum(len(a[3]) for a in albums)}, SoundHelix {len(numbers)}')


if __name__ == '__main__':
    main()
