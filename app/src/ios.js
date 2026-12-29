/* На iPhone экран блокировки и музыку в фоне даёт сам WebKit, нужен только режим «audio» в Info.plist и AppDelegate. */
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { base64, quiet, PART } from './file.js';

export function setup() {
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: true }); // без подсказки «Поставь на экран „Домой“»

  window.hollowApp = {
    saved: '',
    // iPhone сам спросит, куда положить копию.
    async save(blob, name) {
      const file = { path: name, directory: Directory.Cache };
      await Filesystem.writeFile({ ...file, data: '' });
      for (let i = 0; i < blob.size; i += PART) await Filesystem.appendFile({ ...file, data: await base64(blob.slice(i, i + PART)) });
      const { uri } = await Filesystem.getUri(file);
      await Share.share({ files: [uri] }).catch(quiet); // закрыл окно, не выбрав
      await Filesystem.deleteFile(file).catch(quiet);
    },
  };
}
