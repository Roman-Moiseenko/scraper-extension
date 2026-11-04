import { fetchNextCategoryUrl, sendCategoryResult, fetchNextProductUrl, sendProductResult } from './api.js';
import { parseInOffscreen } from './parser.js';
import { fetchPage } from './fetcher.js';
import {
    getSite,
    getTask,
    getStatus,
    setStatus,
    bumpStats,
    setLastError,
} from './state.js';
import { getSiteModule } from '../sites/index.js';
import { TASKS } from '../config.js';

// ---------- Настройки выполнения ----------
const MAX_PAGES_PER_TICK = 100;                 // предохранитель
const TICK_TIME_BUDGET_MS = 4 * 60 * 1000;      // < 5 мин лимита alarm-хендлера
const MIN_DELAY_MS = 500;
const MAX_DELAY_MS = 1500;

// ---------- Внутреннее состояние ----------
let runningLock = false;

function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
}

function randomDelay() {
    return MIN_DELAY_MS + Math.random() * (MAX_DELAY_MS - MIN_DELAY_MS);
}

// ---------- Точка входа ----------
export async function tick() {
    if (runningLock) return;
    runningLock = true;

    const startedAt = Date.now();
    try {
        if ((await getStatus()) !== 'running') return;

        const taskKey = await getTask();
        const task = TASKS.find(t => t.key === taskKey);

        if (!task) {
            await setLastError(`Неизвестная задача: ${taskKey}`);
            await setStatus('error');
            return;
        }

        if (!task.implemented) {
            await setLastError(`Задача не реализована: ${taskKey}`);
            await setStatus('error');
            return;
        }

        switch (task.key) {
            case 'list-products':
                await tickListProducts(startedAt);
                break;

            case 'product-details':
                await tickProductDetails(startedAt);
                break;

            case 'availability':
                await setStatus('error');
                await setLastError('Обработчик availability ещё не реализован');
                break;

            default:
                await setStatus('error');
                await setLastError(`Нет обработчика для задачи: ${task.key}`);
        }
    } catch (e) {
        await setLastError('tick: ' + e.message);
        await setStatus('error');
    } finally {
        runningLock = false;
    }
}

// ---------- Задача №1: список товаров ----------
async function tickListProducts(startedAt) {
    const siteKey = await getSite();
    const site = getSiteModule(siteKey);

    if (!site) {
        await setLastError(`Неизвестный сайт: ${siteKey}`);
        await setStatus('error');
        return;
    }

    for (let i = 0; i < MAX_PAGES_PER_TICK; i++) {
        if (Date.now() - startedAt > TICK_TIME_BUDGET_MS) return;
        if ((await getStatus()) !== 'running') return;

        // 1) запросить у сервера следующую страницу
        let next;
        try {
            next = await fetchNextCategoryUrl(siteKey);
        } catch (e) {
            await setLastError('next: ' + e.message);
            await setStatus('error');
            return;
        }

        if (!next || next.done || !next.url) {
            await setStatus('done');
            return;
        }

        const { id, url } = next;

        // 2) скачать HTML (fetch → fallback hidden tab)
        let html;
        try {
            html = await fetchPage(url);
        } catch (e) {
            await setLastError('fetch: ' + e.message);
            // сообщаем серверу, чтобы строка не залипла — тот же URL на повтор
            try {
                await sendCategoryResult(siteKey, {
                    id,
                    products: [],
                    is_last_page: false,
                    next_page_url: url,
                    error: e.message,
                });
            } catch (_) { /* игнорируем */ }
            await setStatus('error');
            return;
        }

        // 3) распарсить
        let parsed;
        try {
            parsed = await parseInOffscreen(siteKey, 'parseCategoryPage', { html, pageUrl: url });
        } catch (e) {
            await setLastError('parse: ' + e.message);
            try {
                await sendCategoryResult(siteKey, {
                    id,
                    products: [],
                    is_last_page: false,
                    next_page_url: url,
                    error: e.message,
                });
            } catch (_) { /* игнорируем */ }
            await setStatus('error');
            return;
        }

        // 4) отправить результат на сервер
        try {
            await sendCategoryResult(siteKey, {
                id,
                products: parsed.products,
                is_last_page: !parsed.nextPageUrl,
                next_page_url: parsed.nextPageUrl,
                error: null,
            });
        } catch (e) {
            await setLastError('result: ' + e.message);
            await setStatus('error');
            return;
        }

        // 5) обновить локальные счётчики
        await bumpStats({
            pagesProcessed: 1,
            productsFound: parsed.products.length,
            categoriesDone: parsed.nextPageUrl ? 0 : 1,
        });

        // 6) пауза, чтобы не долбить сервер
        await sleep(randomDelay());
    }
}

// ---------- Задача №2: данные о товаре ----------
async function tickProductDetails(startedAt) {
    const siteKey = await getSite();
    const site = getSiteModule(siteKey);

    if (!site) {
        await setLastError(`Неизвестный сайт: ${siteKey}`);
        await setStatus('error');
        return;
    }

    const lang = site.lang ?? null;

    for (let i = 0; i < MAX_PAGES_PER_TICK; i++) {
        if (Date.now() - startedAt > TICK_TIME_BUDGET_MS) return;
        if ((await getStatus()) !== 'running') return;

        // 1) запросить у сервера следующую ссылку на товар
        let next;
        try {
            next = await fetchNextProductUrl(siteKey, lang);
        } catch (e) {
            await setLastError('next: ' + e.message);
            await setStatus('error');
            return;
        }

        if (!next || next.done || !next.url) {
            await setStatus('done');
            return;
        }

        const { id, url } = next;

        const reportError = async (message) => {
            try {
                await sendProductResult(siteKey, { id, lang, product: null, error: message });
            } catch (_) { /* игнорируем */ }
        };

        // 2) скачать страницу товара
        let html;
        try {
            html = await fetchPage(url);
        } catch (e) {
            await setLastError('fetch: ' + e.message);
            await reportError(e.message);
            await setStatus('error');
            return;
        }

        // 3) распарсить товар
        let product;
        try {
            product = await parseInOffscreen(siteKey, 'parseProductPage', { html, pageUrl: url });
        } catch (e) {
            await setLastError('parse: ' + e.message);
            await reportError(e.message);
            await setStatus('error');
            return;
        }

        if (!product || !product.id) {
            const err = 'Товар не распознан (пустой результат парсинга)';
            await setLastError('parse: ' + err);
            await reportError(err);
            await setStatus('error');
            return;
        }

        // 4) наличие размеров — отдельный JSON-эндпоинт (не критично)
        let sizes = [];
        try {
            if (typeof site.availabilityUrl === 'function' && typeof site.parseAvailability === 'function') {
                const productId = product.id || product.sku;
                const availUrl = site.availabilityUrl(productId);
                const availText = await fetchPage(availUrl);   // fetch → hidden tab fallback (проходит Akamai)
                sizes = await parseInOffscreen(siteKey, 'parseAvailability', { html: availText, sku: productId });
            }
        } catch (e) {
            // размеры не критичны — товар отправим и без них
            console.warn('[tick] availability: ' + e.message);
        }
        product.sizes = Array.isArray(sizes) ? sizes : [];

        // 5) отправить результат на сервер
        try {
            await sendProductResult(siteKey, { id, lang, product, error: null });
        } catch (e) {
            await setLastError('result: ' + e.message);
            await setStatus('error');
            return;
        }

        // 6) обновить локальные счётчики
        await bumpStats({
            pagesProcessed: 1,
            productsFound: 1,
        });

        // 7) пауза
        await sleep(randomDelay());
    }
}

export async function ensureAlarm() {
    const existing = await chrome.alarms.get('scraper-tick');
    if (!existing) {
        chrome.alarms.create('scraper-tick', { periodInMinutes: 0.5 });
    }
}