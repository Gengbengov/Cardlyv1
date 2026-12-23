import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const dist = join(root, 'dist');
const textExtensions = new Set(['.html', '.css', '.js', '.mjs', '.json', '.txt', '.xml', '.svg', '.map']);
const forbiddenNames = /(?:^|[\\/])(?:\.env(?:\.|$)|\.dev\.vars|credentials\.json|secrets?\.(?:json|txt))$/i;
const forbiddenText = /(?:OPENAI_API_KEY|SERPAPI_KEY|CLOUDFLARE_API_TOKEN|password_hash|cardly_session|-----BEGIN (?:RSA|EC|OPENSSH|PRIVATE) KEY-----)/i;
const maxJavaScriptBytes = 1_500_000;

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

if (!existsSync(join(dist, 'index.html'))) throw new Error('dist/index.html не найден. Сначала выполните npm run build.');

const files = walk(dist);
const jsFiles = files.filter(file => /\.m?js$/.test(file));
const jsBytes = jsFiles.reduce((sum, file) => sum + statSync(file).size, 0);
if (jsBytes > maxJavaScriptBytes) {
  throw new Error(`JavaScript в dist занимает ${jsBytes} байт — превышен бюджет ${maxJavaScriptBytes}.`);
}

for (const file of files) {
  const name = relative(root, file);
  if (forbiddenNames.test(name)) throw new Error(`В сборку попал файл с секретом: ${name}`);
  if (!textExtensions.has(name.slice(name.lastIndexOf('.')).toLowerCase())) continue;
  const text = readFileSync(file, 'utf8');
  if (forbiddenText.test(text)) throw new Error(`В сборке найдено потенциально секретное содержимое: ${name}`);
}

const html = readFileSync(join(dist, 'index.html'), 'utf8');
const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => join(dist, match[1]));
for (const asset of assets) if (!existsSync(asset)) throw new Error(`Главная страница ссылается на отсутствующий asset: ${relative(root, asset)}`);

console.log(`Сборка проверена: ${files.length} файлов, ${jsBytes} байт JavaScript.`);
