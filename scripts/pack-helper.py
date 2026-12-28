"""Синхронизация чтения страницы с приложением и ZIP для кнопки на сайте."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root = Path(__file__).resolve().parents[1]
folder = root / 'extension'
modules = ['src/visible-playlist.js', 'src/collect-playlist.js', 'scripts/helper-session.js']
source = '\n'.join((root / p).read_text(encoding='utf-8').replace('export function ', 'function ') for p in modules)
bundle = '// Собрано scripts/pack-helper.py\n(()=>{\n' + source + '\nreturn captureVisible(readVisiblePlaylist,collectRows);\n})();\n'
(folder / 'capture.js').write_text(bundle, encoding='utf-8')
with ZipFile(root / 'public/hollow-import.zip','w',compression=ZIP_DEFLATED) as z:
    for file in ['manifest.json','bridge.js','capture.js','popup.html','popup.js']:
        z.write(folder / file, file)
