import { API_BASE, API_KEY } from '../config.js';

async function request(method, path, body) {
    const base = API_BASE.replace(/\/+$/, '');
    const options = {
        method,
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'X-Api-Key': API_KEY,
        },
    };
    if (body !== undefined && body !== null) {
        options.body = JSON.stringify(body);
    }
    const res = await fetch(base + path, options);
    const text = await res.text();
    if (!res.ok) {
        throw new Error(`API ${path} → ${res.status}: ${text.slice(0, 500)}`);
    }
    try { return JSON.parse(text); } catch { return { ok: true }; }
}

function post(path, body) {
    return request('POST', path, body);
}

/**
 * Запросить у сервера следующую страницу категории для бренда.
 * @param {string} brand
 * @returns {Promise<{ id?: number, url?: string, done?: boolean }>}
 */
export async function fetchNextCategoryUrl(brand) {
    return post('/api/scraper-categories/next', { brand });
}

/**
 * Отправить результат обработки одной страницы категории.
 * Внутри расширения — snake_case, наружу (Laravel) — camelCase.
 *
 * @param {string} brand
 * @param {{
 *   id: number,
 *   products: {sku:string, url:string}[],
 *   is_last_page: boolean,
 *   next_page_url: string|null,
 *   error: string|null,
 * }} payload
 */
export async function sendCategoryResult(brand, payload) {
    const body = {
        brand,
        id: payload.id,
        products: payload.products,
        isLastPage: payload.is_last_page,
        nextPageUrl: payload.next_page_url,
        error: payload.error,
    };
    return post('/api/scraper-categories/result', body);
}

/**
 * Запросить у сервера следующую ссылку на товар для парсинга деталей.
 * @param {string} brand
 * @param {string|null} lang — язык/локаль сайта (для adidas — 'pl')
 * @returns {Promise<{ id?: number, url?: string, done?: boolean }>}
 */
export async function fetchNextProductUrl(brand, lang) {
    return post('/api/scraper-products/next', { brand, lang: lang ?? null });
}

/**
 * Запросить у сервера следующую ссылку на товар для проверки наличия размеров.
 * @param {string} brand
 * @param {string|null} lang — язык/локаль сайта (для adidas — 'pl')
 * @returns {Promise<{ id?: number, url?: string, done?: boolean }>}
 */
export async function fetchNextAvailableUrl(brand, lang) {
    return post('/api/scraper-available/next', { brand, lang: lang ?? null });
}

/**
 * Отправить результат обработки одного товара.
 * В отличие от категорий — здесь один объект product и нет next_page_url.
 *
 * @param {string} brand
 * @param {{
 *   id: number,
 *   lang: string|null,
 *   product: object|null,
 *   error: string|null,
 * }} payload
 */
export async function sendProductResult(brand, payload) {
    const body = {
        brand,
        id: payload.id,
        lang: payload.lang ?? null,
        product: payload.product ?? null,
        error: payload.error ?? null,
    };
    return post('/api/scraper-products/result', body);
}

/**
 * Отправить результат задачи «наличие размеров».
 * Контракт бэкенда: { id, brand, priceBase, priceSell, sizes }.
 *
 * @param {string} brand
 * @param {{
 *   id: number,
 *   priceBase: number|null,
 *   priceSell: number|null,
 *   sizes: {size:string, sku:string, available:boolean, price:number|null}[],
 * }} payload
 */
export async function sendAvailabilityResult(brand, payload) {
    const body = {
        id: payload.id,
        brand,
        priceBase: payload.priceBase ?? null,
        priceSell: payload.priceSell ?? null,
        sizes: payload.sizes ?? [],
    };
    return post('/api/scraper-available/result', body);
}

/**
 * Удалить товар из очереди: товар исчез с сайта.
 * DELETE /api/scraper-products/remove?productId=...
 * productId — это id, полученный из ответа /api/scraper-products/next.
 *
 * @param {number} productId — id текущей записи в очереди scraper_products
 */
export async function removeProduct(productId) {
    return request('DELETE', `/api/scraper-products/remove?productId=${encodeURIComponent(productId)}`);
}