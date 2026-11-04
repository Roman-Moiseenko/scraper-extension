import { API_BASE, API_KEY } from '../config.js';

async function post(path, body) {
    const base = API_BASE.replace(/\/+$/, '');
    const res = await fetch(base + path, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'X-Api-Key': API_KEY,
        },
        body: JSON.stringify(body ?? {}),
    });
    const text = await res.text();
    if (!res.ok) {
        throw new Error(`API ${path} → ${res.status}: ${text.slice(0, 500)}`);
    }
    try { return JSON.parse(text); } catch { return { ok: true }; }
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