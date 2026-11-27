import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';

const assets = Object.fromEntries([
  ['/', 'index.html', 'text/html; charset=utf-8'],
  ['/welcome', 'welcome.html', 'text/html; charset=utf-8'],
  ['/app.js', 'app.js', 'text/javascript; charset=utf-8'],
  ['/style.css', 'style.css', 'text/css; charset=utf-8'],
  ['/logo.jpg', 'logo.jpg', 'image/jpeg'],
].map(([path, file, type]) => [
  path,
  {type, body: readFileSync(new URL('../public/' + file, import.meta.url)).toString('base64')},
]));

const output = new URL('../dist/server/', import.meta.url);
mkdirSync(output, {recursive: true});
const source = readFileSync(new URL('../worker/index.mjs', import.meta.url), 'utf8');
writeFileSync(new URL('index.js', output), 'const assets = ' + JSON.stringify(assets) + ';\n' + source);
