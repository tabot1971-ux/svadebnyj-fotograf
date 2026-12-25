/**
 * РЕЛЕЙ для Telegram-бота (Cloudflare Worker).
 *
 * Зачем: Telegram требует, чтобы webhook отвечал 200 OK, а Google Apps Script
 * на POST отвечает редиректом 302. Этот Worker принимает запрос от Telegram,
 * передаёт его в Apps Script и сразу возвращает Telegram 200 OK.
 *
 * Схема: Telegram → Cloudflare Worker (этот код) → Google Apps Script (doPost)
 *
 * Секрет: полный адрес Apps Script вместе с ключом (?key=…) хранится НЕ в коде,
 * а в настройках Worker: Settings → Variables and Secrets → GAS_URL (тип Secret).
 * В репозитории секретов нет.
 */

export default {
  async fetch(request, env) {
    // Для проверки в браузере (GET): просто показать, что релей работает
    if (request.method !== 'POST') {
      return new Response('Wedding bot relay is running', { status: 200 });
    }

    if (!env.GAS_URL) {
      return new Response('GAS_URL secret is not set', { status: 500 });
    }

    const body = await request.text();

    try {
      // Передаём обновление в Apps Script. redirect: 'manual' — не идём по 302-редиректу,
      // нам важен сам факт, что doPost выполнился.
      await fetch(env.GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body,
        redirect: 'manual'
      });
    } catch (err) {
      // ошибку не пробрасываем: Telegram всё равно должен получить 200 OK
    }

    return new Response('OK', { status: 200 });
  }
};
