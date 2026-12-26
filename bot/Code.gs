/**
 * СВАДЕБНЫЙ ФОТОГРАФ — заявки с лендинга + Telegram-бот (один скрипт).
 *
 * Схема:
 *   форма на лендинге --POST--> doPost(e) --> лист «Фотограф» в таблице
 *                                         --> уведомление в Telegram (BOT_TOKEN, CHAT_ID)
 *   Telegram (webhook)  --POST--> doPost(e) --> handleBotUpdate(update) --> ответы бота
 */

const SPREADSHEET_ID = '1EuG2JF9yL45IQXcxr6eZst4qNYeZ1SiLay4vhd-t5Bw';
const SHEET_NAME = 'Фотограф';
const SITE_URL = 'https://tabot1971-ux.github.io/svadebnyj-fotograf/';
const DUPLICATE_WINDOW_SECONDS = 120; // защита от двойного клика по кнопке

// Адрес веб-приложения (тот же, что LEADS_ENDPOINT в script.js лендинга).
// Нужен, чтобы setWebhook знал, куда Telegram будет присылать сообщения.
const WEBHOOK_URL = 'https://script.google.com/macros/s/AKfycbw2dCkcM4QIzxXls_lR0moqgKVj9c3Rn7zYeY1eh7RjAZyfjJUVzTnzbOhRrCkbDYScrg/exec';

/* ================= Входные точки веб-приложения ================= */

/** GET-запрос: проверка, что сервис жив */
function doGet() {
  return json({ ok: true, service: 'wedding-photographer-leads' });
}

/** POST: сюда стучатся и форма лендинга, и Telegram (webhook) */
function doPost(e) {
  // Telegram присылает JSON → это обновление для бота
  const isTelegram = e && e.postData && /application\/json/i.test(e.postData.type || '');
  if (isTelegram) {
    const expected = PropertiesService.getScriptProperties().getProperty('WEBHOOK_KEY') || '';
    const key = getQueryParam(e, 'key');
    Logger.log('TG update: keyMatch=' + (key === expected) + ', queryString=' + (e.queryString || ''));
    if (expected && key !== expected) return json({ ok: false, error: 'forbidden' });

    let update = {};
    try {
      update = JSON.parse(e.postData.contents);
    } catch (err) {
      return json({ ok: false, error: 'bad_json' });
    }
    try {
      handleBotUpdate(update);
    } catch (err) {
      Logger.log('bot error: ' + err);
    }
    return json({ ok: true });
  }

  // Иначе — заявка с лендинга (application/x-www-form-urlencoded)
  return handleLead(e);
}

/* ================= Заявки с лендинга ================= */

function handleLead(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);

    const p = (e && e.parameter) || {};
    const phone = normalizePhone(p.phone);
    if (!phone) return json({ ok: false, error: 'phone' });

    const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
    if (!sheet) return json({ ok: false, error: 'sheet_not_found' });

    const comment = String(p.comment || '').slice(0, 1000);
    const parts = parseComment(comment);
    const now = new Date();

    // Дубль: та же заявка пришла меньше 2 минут назад
    const lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      const prev = sheet.getRange(lastRow, 1, 1, 3).getValues()[0];
      const prevTime = prev[0] instanceof Date ? prev[0].getTime() : stampToMs(prev[0]);
      if (normalizePhone(prev[2]) === phone &&
          Math.abs(now.getTime() - prevTime) < DUPLICATE_WINDOW_SECONDS * 1000) {
        return json({ ok: true, duplicate: true });
      }
    }

    // Пишем строку в лист «Фотограф»
    writeLeadRow(sheet, now, parts.name, phone, parts.callDate, parts.callTime, parts.pkg, comment, 'сайт');

    // Уведомление в Telegram (тебе в личку)
    const adminChatId = PropertiesService.getScriptProperties().getProperty('CHAT_ID');
    if (adminChatId) {
      sendMessage(adminChatId, [
        '📩 <b>Новая заявка с лендинга</b>',
        '👤 Имя: ' + escapeHtml(parts.name || '—'),
        '📞 Телефон: ' + escapeHtml(phone),
        '🗓 Созвониться: ' + escapeHtml((parts.callDate || '—') + (parts.callTime ? ', ' + parts.callTime : '')),
        '📦 Пакет: ' + escapeHtml(parts.pkg || 'не выбран'),
        '📝 Комментарий: ' + escapeHtml(comment || '—'),
        '🌐 Страница: ' + escapeHtml(String(p.page || '—')),
        '✅ Согласие на ПДн: ' + (String(p.consent || '') === 'yes' ? 'да' : 'нет')
      ].join('\n'));
    }

    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err).slice(0, 200) });
  } finally {
    try { lock.releaseLock(); } catch (err2) {}
  }
}

/**
 * Записывает одну заявку в лист «Фотограф».
 * Колонки C–H (телефон, дата, время, пакет, комментарий, источник) сохраняем как ТЕКСТ:
 * иначе Google Таблицы превращают «+7…» в число, а «2026-12-26» и «15:00» — в даты.
 */
function writeLeadRow(sheet, when, name, phone, callDate, callTime, pkg, comment, source) {
  const row = sheet.getLastRow() + 1;
  sheet.getRange(row, 1, 1, 8).setNumberFormat('@'); // весь ряд — текстовый формат
  sheet.getRange(row, 1, 1, 8).setValues([[
    Utilities.formatDate(when, 'Europe/Moscow', 'dd.MM.yyyy HH:mm:ss'),
    name || '',
    phone || '',
    callDate || '',
    callTime || '',
    pkg || '',
    comment || '',
    source || ''
  ]]);
}

/** Разбирает комментарий вида:
 *  «Имя: Иван | Удобная дата звонка: 2026-12-25 | Удобное время звонка: 14:00 | Пакет: Полный день (95 000 ₽)» */
function parseComment(comment) {
  const get = (label) => {
    const m = comment.match(new RegExp(label + '\\s*:\\s*([^|]*)'));
    return m ? m[1].trim() : '';
  };
  return {
    name: get('Имя'),
    callDate: get('Удобная дата звонка'),
    callTime: get('Удобное время звонка'),
    pkg: get('Пакет')
  };
}

/** Из телефона оставляем только цифры и приводим к виду +7XXXXXXXXXX */
function normalizePhone(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 11) return '+' + digits;
  if (digits.length === 10) return '+7' + digits;
  return '';
}

/** «25.12.2026 16:00:00» (Москва, UTC+3) → миллисекунды. Нужна для старых строк, где дата записана текстом */
function stampToMs(stamp) {
  const m = String(stamp).match(/^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return 0;
  return Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6]) - 3 * 3600 * 1000;
}

/* ================= Telegram-бот ================= */

/** Главный «диспетчер»: сюда попадает каждое обновление от Telegram */
function handleBotUpdate(update) {
  if (update.message) {
    onBotMessage(update.message);
  } else if (update.callback_query) {
    onBotCallback(update.callback_query);
  }
}

/** Сообщение от пользователя (текст, команды, контакт) */
function onBotMessage(msg) {
  const chatId = msg.chat.id;
  const firstName = (msg.from && msg.from.first_name) ? msg.from.first_name : '';
  const text = String(msg.text || '').trim();
  const adminChatId = PropertiesService.getScriptProperties().getProperty('CHAT_ID');

  if (/^\/start/i.test(text)) {
    clearState(chatId);
    sendWelcome(chatId, firstName);
    return;
  }
  if (/^\/help/i.test(text)) {
    if (String(chatId) === String(adminChatId)) {
      sendMessage(chatId, 'Админ-команды:\n/start — меню\n/leads — последние 5 заявок\n/stats — статистика\n/reply chat_id текст — ответить клиенту в боте\n/отмена — прервать анкету');
    } else {
      sendMessage(chatId, 'Команды:\n/start — меню\n/help — эта справка\n/отмена — прервать заполнение заявки');
    }
    return;
  }
  if (/^(\/cancel|отмена)$/i.test(text)) {
    clearState(chatId);
    sendMessage(chatId, 'Хорошо, отменил. /start — открыть меню.');
    return;
  }

  // Если пользователь сейчас заполняет анкету — продолжаем диалог
  const state = getState(chatId);
  if (state) {
    continueLead(chatId, msg);
    return;
  }

  if (msg.contact) {
    sendMessage(chatId, 'Спасибо! Чтобы оставить заявку, нажмите /start → «Оставить заявку».');
    return;
  }
  if (!text) {
    sendMessage(chatId, 'Я понимаю только текст 🙂 Нажмите /start, чтобы открыть меню.');
    return;
  }
  if (String(chatId) === String(adminChatId)) {
    if (/^\/leads/i.test(text)) { cmdLeads(chatId); return; }
    if (/^\/stats/i.test(text)) { cmdStats(chatId); return; }
    if (/^\/reply/i.test(text)) { cmdReply(chatId, text); return; }
    sendMessage(chatId, 'Команды: /start — меню, /help — справка.');
    return;
  }

  // Клиент просто написал вопрос — передаём Александру
  const who = firstName + (msg.from && msg.from.username ? ' (@' + msg.from.username + ')' : '');
  sendMessage(adminChatId, '💬 <b>Сообщение от ' + escapeHtml(who) + '</b>\n' +
    'chat_id: <code>' + chatId + '</code>\n\n' + escapeHtml(text) +
    '\n\nОтветить: <code>/reply ' + chatId + ' ваш текст</code>');
  sendMessage(chatId, 'Спасибо! Передал Александру — он ответит вам здесь, в Telegram.');
}

/* ================= Админ-команды (только для CHAT_ID) ================= */

/** /leads — последние 5 заявок */
function cmdLeads(adminChatId) {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  if (!sheet) { sendMessage(adminChatId, 'Лист «' + SHEET_NAME + '» не найден.'); return; }
  const last = sheet.getLastRow();
  if (last < 2) { sendMessage(adminChatId, 'Заявок пока нет.'); return; }
  const start = Math.max(2, last - 4);
  const rows = sheet.getRange(start, 1, last - start + 1, 8).getValues().reverse();
  const lines = rows.map(function(r, i) {
    return (i + 1) + ') ' + fmtLeadDate(r[0]) + ' — ' + (r[1] || '—') + ', ' + (r[2] || '—') +
      '\n   Созвониться: ' + fmtLeadDay(r[3]) + ', ' + fmtLeadTime(r[4]) +
      ' · ' + (r[5] || '—') + ' · ' + (r[7] || '—');
  });
  sendMessage(adminChatId, '📋 <b>Последние заявки</b>\n\n' + escapeHtml(lines.join('\n\n')));
}

/** Красивое отображение ячеек даты/времени (и для новых текстовых, и для старых Date-строк) */
function fmtLeadDate(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Moscow', 'dd.MM.yyyy HH:mm');
  return String(v || '—').trim();
}
function fmtLeadDay(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Moscow', 'dd.MM.yyyy');
  const s = String(v || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? m[3] + '.' + m[2] + '.' + m[1] : (s || '—');
}
function fmtLeadTime(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Moscow', 'HH:mm');
  return String(v || '—').trim();
}

/** /stats — статистика заявок */
function cmdStats(adminChatId) {
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  if (!sheet) { sendMessage(adminChatId, 'Лист «' + SHEET_NAME + '» не найден.'); return; }
  const last = sheet.getLastRow();
  if (last < 2) { sendMessage(adminChatId, 'Заявок пока нет.'); return; }
  const rows = sheet.getRange(2, 1, last - 1, 8).getValues();
  const todayKey = Utilities.formatDate(new Date(), 'Europe/Moscow', 'yyyy-MM-dd');
  let today = 0, site = 0, tg = 0;
  rows.forEach(function(r) {
    let d = r[0];
    if (!(d instanceof Date)) {
      const ms = stampToMs(d);
      d = ms ? new Date(ms) : null;
    }
    if (d && Utilities.formatDate(d, 'Europe/Moscow', 'yyyy-MM-dd') === todayKey) today++;
    if (String(r[7]).toLowerCase() === 'telegram') tg++; else site++;
  });
  sendMessage(adminChatId, '📊 <b>Статистика заявок</b>\n\nВсего: ' + rows.length + '\nСегодня: ' + today + '\nС сайта: ' + site + '\nИз Telegram-бота: ' + tg);
}

/** /reply <chat_id> текст — ответить клиенту в боте */
function cmdReply(adminChatId, text) {
  const m = text.match(/^\/reply\s+(\d+)\s+([\s\S]+)/i);
  if (!m) {
    sendMessage(adminChatId, 'Формат: /reply &lt;chat_id&gt; текст сообщения\nНапример: <code>/reply 123456789 Здравствуйте! Перезвоню в 15:00.</code>');
    return;
  }
  const to = m[1];
  const body = m[2].trim();
  sendMessage(to, '💬 <b>Ответ от Александра:</b>\n\n' + escapeHtml(body));
  sendMessage(adminChatId, '✅ Отправлено клиенту (chat_id ' + to + ').');
}

/** Нажатие на кнопку под сообщением (callback_query) */
function onBotCallback(cq) {
  const chatId = cq.message.chat.id;
  const firstName = (cq.from && cq.from.first_name) ? cq.from.first_name : '';
  const data = String(cq.data || '');
  answerCallback(cq.id);

  if (data === 'menu') { clearState(chatId); sendWelcome(chatId, firstName); return; }
  if (data === 'packages') { sendPackages(chatId); return; }
  if (data === 'portfolio') { sendPortfolio(chatId); return; }
  if (data === 'contact') { sendContact(chatId); return; }
  if (data === 'question') { sendMessage(chatId, '💬 Напишите ваш вопрос одним сообщением — я передам его Александру, и он ответит вам здесь, в Telegram.', backMenu()); return; }
  if (data === 'lead') { startLead(chatId); return; }
  if (data.indexOf('pkg:') === 0) { onPackageChosen(chatId, data.slice(4)); return; }
  if (data === 'skip_comment') { onCommentSkipped(chatId, cq.from); return; }
}

/* ================= Анкета «Оставить заявку» ================= */

const STATE_PREFIX = 'STATE_';

function getState(chatId) {
  const raw = PropertiesService.getScriptProperties().getProperty(STATE_PREFIX + chatId);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (err) { return null; }
}

function setState(chatId, state) {
  PropertiesService.getScriptProperties().setProperty(STATE_PREFIX + chatId, JSON.stringify(state));
}

function clearState(chatId) {
  PropertiesService.getScriptProperties().deleteProperty(STATE_PREFIX + chatId);
}

/** Шаг 1: спрашиваем имя */
function startLead(chatId) {
  setState(chatId, { step: 'name', data: {} });
  sendMessage(chatId, '📅 Отлично! Оставим заявку на звонок — это займёт меньше минуты.\n\nПродолжая, вы соглашаетесь на <a href="' + SITE_URL + 'privacy.html">обработку персональных данных</a> для связи по этой заявке.\n\n<b>Шаг 1 из 5.</b> Как вас зовут?');
}

/** Продолжение анкеты: смотрим, на каком шаге пользователь */
function continueLead(chatId, msg) {
  const state = getState(chatId);
  if (!state) return;
  const step = state.step;
  const data = state.data || {};
  const text = String(msg.text || '').trim();

  if (step === 'name') {
    if (text.length < 2) {
      sendMessage(chatId, 'Пожалуйста, напишите имя (хотя бы 2 буквы).');
      return;
    }
    data.name = text.slice(0, 60);
    setState(chatId, { step: 'phone', data: data });
    sendMessage(chatId, 'Приятно познакомиться, ' + escapeHtml(data.name) + '! 👋\n\n<b>Шаг 2 из 5.</b> Отправьте номер телефона кнопкой ниже или напишите его вручную (например, +7 900 123-45-67).', {
      keyboard: [[{ text: '📱 Отправить мой номер', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true
    });
    return;
  }

  if (step === 'phone') {
    const raw = (msg.contact && msg.contact.phone_number) ? msg.contact.phone_number : text;
    const phone = normalizePhone(raw);
    if (!phone) {
      sendMessage(chatId, 'Не получилось распознать номер 🙈 Напишите телефон в формате +7 900 123-45-67.');
      return;
    }
    data.phone = phone;
    setState(chatId, { step: 'date', data: data });
    sendMessage(chatId, 'Записал: ' + phone + '\n\n<b>Шаг 3 из 5.</b> 🗓 Когда вам удобно, чтобы Александр позвонил? Напишите дату, например: 28.12.2026', { remove_keyboard: true });
    return;
  }

  if (step === 'date') {
    if (text.length < 2) {
      sendMessage(chatId, 'Напишите, пожалуйста, дату звонка (например, 28.12.2026).');
      return;
    }
    data.callDate = text.slice(0, 40);
    setState(chatId, { step: 'time', data: data });
    sendMessage(chatId, '<b>Шаг 4 из 5.</b> ⏰ А во сколько удобно? Например: 15:00');
    return;
  }

  if (step === 'time') {
    if (text.length < 2) {
      sendMessage(chatId, 'Напишите, пожалуйста, удобное время (например, 15:00).');
      return;
    }
    data.callTime = text.slice(0, 40);
    setState(chatId, { step: 'package', data: data });
    sendMessage(chatId, '<b>Шаг 5 из 5.</b> 📦 Выберите пакет:', {
      inline_keyboard: [
        [{ text: 'Церемония — 45 000 ₽', callback_data: 'pkg:Церемония (45 000 ₽)' }],
        [{ text: 'Полный день — 95 000 ₽', callback_data: 'pkg:Полный день (95 000 ₽)' }],
        [{ text: 'Всё включено — 140 000 ₽', callback_data: 'pkg:Всё включено (140 000 ₽)' }],
        [{ text: 'Пока не решил(а)', callback_data: 'pkg:не выбран' }]
      ]
    });
    return;
  }

  if (step === 'comment') {
    data.comment = text.slice(0, 500);
    finishLead(chatId, msg.from, data);
    return;
  }

  // Неизвестный шаг — сбрасываем
  clearState(chatId);
  sendMessage(chatId, 'Что-то пошло не так. Нажмите /start, чтобы начать заново.');
}

/** Пользователь выбрал пакет кнопкой */
function onPackageChosen(chatId, pkg) {
  const state = getState(chatId);
  if (!state || state.step !== 'package') {
    sendMessage(chatId, 'Нажмите /start, чтобы открыть меню.');
    return;
  }
  state.data.pkg = pkg;
  state.step = 'comment';
  setState(chatId, state);
  sendMessage(chatId, 'Остался последний штрих ✍️\n\nДобавьте комментарий к заявке (дата свадьбы, площадка, пожелания) — или нажмите «Пропустить».', {
    inline_keyboard: [[{ text: 'Пропустить', callback_data: 'skip_comment' }]]
  });
}

/** Пользователь нажал «Пропустить» на шаге комментария */
function onCommentSkipped(chatId, from) {
  const state = getState(chatId);
  if (!state || state.step !== 'comment') return;
  state.data.comment = '';
  finishLead(chatId, from, state.data);
}

/** Финал: пишем заявку в таблицу, уведомляем Александра, отвечаем клиенту */
function finishLead(chatId, from, data) {
  const now = new Date();
  const sheet = SpreadsheetApp.openById(SPREADSHEET_ID).getSheetByName(SHEET_NAME);
  if (sheet) {
    writeLeadRow(sheet, now, data.name || '', data.phone || '', data.callDate || '',
      data.callTime || '', data.pkg || 'не выбран', data.comment || '', 'telegram');
  }

  const adminChatId = PropertiesService.getScriptProperties().getProperty('CHAT_ID');
  const uname = (from && from.username) ? '@' + from.username : '—';
  sendMessage(adminChatId, [
    '📩 <b>Новая заявка из Telegram-бота</b>',
    '👤 Имя: ' + escapeHtml(data.name || '—'),
    '📞 Телефон: ' + escapeHtml(data.phone || '—'),
    '🗓 Созвониться: ' + escapeHtml((data.callDate || '—') + ', ' + (data.callTime || '—')),
    '📦 Пакет: ' + escapeHtml(data.pkg || 'не выбран'),
    '📝 Комментарий: ' + escapeHtml(data.comment || '—'),
    '💬 Telegram: ' + escapeHtml(uname) + ' (chat_id ' + chatId + ')'
  ].join('\n'));

  clearState(chatId);
  sendMessage(chatId, '✅ <b>Заявка принята!</b>\n\nСпасибо, ' + escapeHtml(data.name || '') + '! Александр перезвонит вам ' + escapeHtml(data.callDate || '') + ' в ' + escapeHtml(data.callTime || '') + '.\n\nЕсли планы изменятся — просто напишите сюда.', mainMenu());
}

function mainMenu() {
  return {
    inline_keyboard: [
      [{ text: '📅 Оставить заявку', callback_data: 'lead' }],
      [{ text: '🖼 Портфолио', callback_data: 'portfolio' }, { text: '📦 Пакеты и цены', callback_data: 'packages' }],
      [{ text: '💬 Задать вопрос', callback_data: 'question' }, { text: '📞 Связаться', callback_data: 'contact' }]
    ]
  };
}

function backMenu() {
  return { inline_keyboard: [[{ text: '⬅️ В меню', callback_data: 'menu' }]] };
}

function sendWelcome(chatId, firstName) {
  const hello = firstName ? 'Здравствуйте, ' + escapeHtml(firstName) + '! 👋' : 'Здравствуйте! 👋';
  sendMessage(chatId, hello + '\n\nЯ — бот Александра, свадебного фотографа (Москва и Подмосковье).\n\nЗдесь можно посмотреть пакеты и цены, портфолио, задать вопрос или оставить заявку на звонок. Выберите пункт меню:', mainMenu());
}

function sendPackages(chatId) {
  sendMessage(chatId, [
    '📦 <b>Пакеты и цены</b>',
    '',
    '<b>Церемония — 45 000 ₽</b>',
    '• до 4 часов съёмки',
    '• превью (15 фото) за 3 дня',
    '• срок сдачи материала 30 дней',
    '',
    '<b>Полный день — 95 000 ₽</b> (часто выбирают)',
    '• до 10 часов съёмки',
    '• Love Story в подарок',
    '• превью за 3 дня, срок сдачи 45 дней',
    '',
    '<b>Всё включено — 140 000 ₽</b>',
    '• до 10 часов съёмки, второй фотограф',
    '• Love Story в подарок',
    '• превью (15 фото) на следующее утро',
    '• печать мини-бука, срок сдачи 30 дней',
    '',
    'Цены актуальны для Москвы и Московской области.'
  ].join('\n'), {
    inline_keyboard: [
      [{ text: '📅 Оставить заявку', callback_data: 'lead' }],
      [{ text: '⬅️ В меню', callback_data: 'menu' }]
    ]
  });
}

function sendPortfolio(chatId) {
  sendMessage(chatId, '🖼 <b>Портфолио</b>\n\nЛучшие кадры, пакеты и условия — на сайте-лендинге:\n<a href="' + SITE_URL + '">tabot1971-ux.github.io/svadebnyj-fotograf</a>\n\nМожно посмотреть пакеты и оставить заявку на звонок.', {
    inline_keyboard: [
      [{ text: '🌐 Открыть сайт', url: SITE_URL }],
      [{ text: '📦 Пакеты и цены', callback_data: 'packages' }, { text: '📅 Оставить заявку', callback_data: 'lead' }],
      [{ text: '⬅️ В меню', callback_data: 'menu' }]
    ]
  });
}

function sendContact(chatId) {
  sendMessage(chatId, '📞 <b>Связаться</b>\n\nОставьте заявку на звонок — Александр перезвонит в удобное для вас время. Или просто напишите вопрос в этот чат.', {
    inline_keyboard: [
      [{ text: '📅 Оставить заявку', callback_data: 'lead' }],
      [{ text: '💬 Задать вопрос', callback_data: 'question' }, { text: '⬅️ В меню', callback_data: 'menu' }]
    ]
  });
}

/* ================= Методы Telegram Bot API ================= */

/** Отправить сообщение. replyMarkup — необязательная клавиатура (inline_keyboard) */
function sendMessage(chatId, text, replyMarkup) {
  const token = PropertiesService.getScriptProperties().getProperty('BOT_TOKEN');
  if (!token || !chatId) return;
  const payload = {
    chat_id: chatId,
    text: text,
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true }
  };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  return UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

/** «Погасить» часики у нажатой кнопки */
function answerCallback(callbackQueryId, text) {
  const token = PropertiesService.getScriptProperties().getProperty('BOT_TOKEN');
  if (!token) return;
  UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/answerCallbackQuery', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ callback_query_id: callbackQueryId, text: text || '' }),
    muteHttpExceptions: true
  });
}

/* ================= Настройка webhook ================= */

/**
 * Запусти ОДИН раз из редактора: подключит Telegram к веб-приложению.
 * Ключ безопасности (WEBHOOK_KEY) создаётся сам и сохраняется в «Свойствах скрипта».
 */
function setWebhook() {
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty('BOT_TOKEN');
  if (!token) {
    Logger.log('Нет BOT_TOKEN в свойствах скрипта');
    return;
  }

  // Если в «Свойствах скрипта» задан WORKER_URL (релей Cloudflare) — ставим webhook на него.
  // Если нет — напрямую на веб-приложение (Google отвечает 302, Telegram это не примет).
  const workerUrl = props.getProperty('WORKER_URL');
  let url;
  if (workerUrl) {
    url = workerUrl;
  } else {
    let key = props.getProperty('WEBHOOK_KEY');
    if (!key) {
      key = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
      props.setProperty('WEBHOOK_KEY', key);
    }
    url = WEBHOOK_URL + '?key=' + encodeURIComponent(key);
  }

  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/setWebhook', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ url: url, allowed_updates: ['message', 'callback_query'] }),
    muteHttpExceptions: true
  });
  Logger.log(res.getContentText());
}

/** Показать, что сейчас знает Telegram о webhook (для проверки) */
function getWebhookInfo() {
  const token = PropertiesService.getScriptProperties().getProperty('BOT_TOKEN');
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getWebhookInfo', { muteHttpExceptions: true });
  Logger.log(res.getContentText());
}

/* ================= Вспомогательные ================= */

/** Значение параметра из query string (?key=...) — надёжно и для GET, и для POST с JSON */
function getQueryParam(e, name) {
  const p = (e && e.parameter) || {};
  if (p[name]) return p[name];
  const m = String((e && e.queryString) || '').match(new RegExp('(?:^|&)' + name + '=([^&]*)'));
  return m ? decodeURIComponent(m[1]) : '';
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Тест: запусти эту функцию вручную (кнопка ▶) — в Telegram придёт проверочное сообщение */
function testTelegram() {
  const adminChatId = PropertiesService.getScriptProperties().getProperty('CHAT_ID');
  sendMessage(adminChatId, '✅ Проверка связи: скрипт фотографа работает, сообщения доходят.');
}
