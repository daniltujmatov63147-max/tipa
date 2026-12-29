import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';

const OUT = process.env.OUT || 'docs'; // приложение для телефона собирается в app/www
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);
cpSync('public', OUT, { recursive: true });
for (const s of ['cyrillic', 'latin']) {
  cpSync(`node_modules/@fontsource-variable/unbounded/files/unbounded-${s}-wght-normal.woff2`, `${OUT}/unbounded-${s}.woff2`);
}
await build({ entryPoints: ['src/app.jsx'], define: { BUILD: JSON.stringify(new Date().toISOString().slice(0, 16) + 'Z') }, bundle: true, minify: true, format: 'esm', target: 'safari16.4', jsx: 'automatic', jsxImportSource: 'preact', outfile: `${OUT}/app.js`, logLevel: 'warning' });
await build({ entryPoints: ['src/mood-worker.js'], bundle: true, minify: true, format: 'iife', target: 'safari16.4', outfile: `${OUT}/mood-worker.js`, logLevel: 'warning' });
await build({ entryPoints: ['src/style.css'], bundle: true, minify: true, target: 'safari16.4', external: ['*.woff2'], outfile: `${OUT}/app.css`, logLevel: 'warning' });
const files = readdirSync(OUT);
const version = createHash('sha256').update(files.map((f) => readFileSync(`${OUT}/${f}`, 'base64')).join()).update(readFileSync('src/sw.js')).digest('hex').slice(0, 10);
const list = ['./', ...files.filter((f) => f !== 'index.html')];
writeFileSync(`${OUT}/sw.js`, `const VERSION = ${JSON.stringify(version)}, FILES = ${JSON.stringify(list)};\n${readFileSync('src/sw.js', 'utf8')}`);
writeFileSync(`${OUT}/.nojekyll`, '');
console.log(`${OUT}/ готово, версия ${version}`);
