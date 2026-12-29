// Собирает тот же плеер, что и на сайте, внутрь приложения: app/www.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
execFileSync(process.execPath, ['build.mjs'], { cwd: root, env: { ...process.env, OUT: 'app/www' }, stdio: 'inherit' });
for (const f of ['sw.js', 'manifest.webmanifest', 'hollow-import.zip', '.nojekyll']) rmSync(`${root}app/www/${f}`, { force: true });
await build({ entryPoints: [`${root}app/src/native.js`], bundle: true, minify: true, format: 'esm', target: 'safari16.4', outfile: `${root}app/www/native.js`, logLevel: 'warning' });
const page = `${root}app/www/index.html`, html = readFileSync(page, 'utf8');
const out = html.replace('<link rel="manifest" href="manifest.webmanifest">\n', '').replace('<script type="module" src="app.js">', '<script type="module" src="native.js"></script><script type="module" src="app.js">');
if (!out.includes('native.js')) throw Error('В index.html не нашлось место для native.js');
writeFileSync(page, out);
