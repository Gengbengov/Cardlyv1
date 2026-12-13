import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const { homepage } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function connectionError(error) {
  const root = error.cause ?? error;
  const code = root.code ?? root.errors?.[0]?.code;
  if (['ENOTFOUND', 'EAI_AGAIN', 'EAI_NONAME'].includes(code)) {
    return 'DNS не вернул адрес сайта (' + code + '). Если домен только создан, повторите проверку через несколько минут.';
  }
  if (String(code).startsWith('ERR_TLS_') || String(code).includes('CERT') || String(code).startsWith('ERR_SSL_')) {
    return 'Не удалось установить защищённое соединение TLS (' + code + ').';
  }
  if (error.name === 'TimeoutError' || ['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) return 'Истекло время ожидания ответа.';
  return 'Ошибка соединения (' + (code || root.message || 'нет ответа') + ').';
}

export async function checkSite(url, expectedAsset, request = fetch) {
  const get = async (path, status = 200) => {
    let response;
    try {
      response = await request(url + path, {
        headers: { 'User-Agent': 'Cardly-Release/1.0' },
        redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10000),
      });
    } catch (error) {
      throw new Error('GET ' + path + ' — ' + connectionError(error), { cause: error });
    }
    if (response.status !== status) {
      await response.body?.cancel();
      throw new Error('GET ' + path + ' — HTTP ' + response.status + '. Ожидался HTTP ' + status + '.');
    }
    return response;
  };
  const page = await (await get('/')).text();
  const asset = page.match(/src="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  if (!asset || (expectedAsset && expectedAsset !== asset)) throw new Error('Главная страница ещё не обновилась.');
  const script = await get(asset);
  await script.body?.cancel();
  if (!script.headers.get('Content-Type')?.includes('javascript')) throw new Error('Сервер не вернул JavaScript для ' + asset);
  const session = await (await get('/api/session')).json().catch(() => null);
  if (!session || session.user !== null || !['off', 'email'].includes(session.mail)) {
    throw new Error('Проверьте API входа и настройки почты на сервере.');
  }
  const decks = await (await get('/api/decks', 401)).json().catch(() => null);
  if (!decks?.error) throw new Error('Не удалось проверить доступ к наборам.');
  return session;
}

export async function verifySite(url, asset, log = console.log) {
  let lastError;
  // For a new subdomain, DNS may still be propagating after Wrangler succeeds.
  for (const wait of asset ? [0, 2000, 5000, 10000, 15000, 30000, 30000] : [0]) {
    if (wait) await delay(wait);
    try {
      const session = await checkSite(url, asset);
      log('Сайт доступен — ' + url);
      log('Проверены главная страница, JavaScript, API сеанса и закрытый доступ к наборам.');
      if (session.mail === 'off') log('Отправка кодов и восстановление пароля по почте отключены.');
      if (!session.googleEnabled) log('Вход через Google отключён.');
      return;
    } catch (error) {
      if (asset && !lastError) log('Жду ответа опубликованной версии. ' + error.message);
      lastError = error;
    }
  }
  throw lastError;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const url = process.argv[2] || homepage;
  if (!/^https:\/\/cardly\.[a-z0-9-]+\.workers\.dev\/?$/.test(url)) {
    console.error('Укажите адрес Cardly на workers.dev.');
    process.exitCode = 1;
  } else {
    const origin = new URL(url).origin;
    console.log('Проверяю ' + origin);
    verifySite(origin).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
