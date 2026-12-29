"""Обновление локального указателя. Читаются только два ответа JSON от автора."""
import argparse
import json
from pathlib import Path
import re
from urllib.parse import quote
from urllib.request import build_opener, HTTPRedirectHandler, Request

BASE = 'https://incompetech.com/music/royalty-free/'
LICENSE = 'https://creativecommons.org/licenses/by/4.0/'
DEST = Path(__file__).resolve().parents[1] / 'src/incompetech-catalog.js'
LIMIT = 5 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def metadata(name, path):
    if path:
        return json.loads(path.read_text(encoding='utf-8'))
    request = Request(BASE + name + '.json', headers={'Accept': 'application/json'})
    with build_opener(NoRedirect).open(request, timeout=30) as reply:
        if reply.headers.get_content_type() != 'application/json':
            raise ValueError('Ожидался каталог JSON')
        data = reply.read(LIMIT + 1)
        if len(data) > LIMIT:
            raise ValueError('Некорректный размер каталога')
        return json.loads(data)


def collect(entries, genres):
    seen = set()
    for piece in entries:
        name, code, filename = (piece.get(k, '') for k in ('title', 'isrc', 'filename'))
        if not isinstance(name, str) or not name.strip() or len(name) > 250 or not name.isprintable():
            continue
        if not re.fullmatch(r'USUAN\d{7}', code, re.ASCII) or code in seen:
            continue
        if not re.fullmatch(r"(?:[\w .,'()-]|%27)+\.mp3", filename, re.ASCII) or '..' in filename:
            continue
        if piece.get('url') != BASE + 'mp3-royaltyfree/' + quote(filename, safe=''):
            continue
        credit = piece.get('credit', '')
        if piece.get('license') != LICENSE or not credit.startswith(f'"{name}" Kevin MacLeod (incompetech.com)\n'):
            continue
        if not re.fullmatch(r'\d{2}:[0-5]\d:[0-5]\d', piece.get('length', ''), re.ASCII):
            continue
        hours, minutes, seconds = map(int, piece['length'].split(':'))
        length = hours * 3600 + minutes * 60 + seconds
        genre = piece.get('genre')
        if not 0 < length < 86400 or genre not in genres:
            continue
        seen.add(code)
        # Пятое поле хранится только тогда, когда имя файла не совпадает с названием.
        yield [code, name, length, int(genre)] + ([filename] if filename != name + '.mp3' else [])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pieces', type=Path)
    parser.add_argument('--genre', type=Path)
    args = parser.parse_args()
    genres = {str(g['id']): g['genre'] for g in metadata('genre', args.genre)
              if isinstance(g['id'], int) and isinstance(g['genre'], str) and g['genre'].isprintable()}
    entries = metadata('pieces', args.pieces)
    rows = list(collect(entries, genres))
    if not rows or len(rows) < len(entries) * 0.9:
        raise ValueError('Формат или лицензия каталога изменились. Старый индекс оставлен без изменений.')
    def pack(value):
        return json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    header = ('// Kevin MacLeod (incompetech.com) · CC BY 4.0 · ' + LICENSE + '\n'
              '// Метаданные ' + BASE + 'pieces.json и genre.json. Сокращены scripts/update-incompetech.py.\n'
              '// ISRC, название, длительность в секундах, жанр, при необходимости имя файла.\n')
    body = header + 'export const genres=' + pack(genres) + ';\nexport const pieces=[\n'
    DEST.write_text(body + ''.join(pack(row) + ',\n' for row in rows) + '];\n', encoding='utf-8')
    print(f'Incompetech: {len(rows)} / {len(entries)}')


if __name__ == '__main__':
    main()
