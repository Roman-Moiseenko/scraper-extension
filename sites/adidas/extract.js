import { SEL } from './selectors.js';

// Количество товаров на одной странице PLP (шаг пагинации)
const PRODUCTS_PER_PAGE = 48;

// SKU — в конце URL: .../{slug}/{SKU}.html или .../{SKU}.html (fallback-путь)
export function skuFromUrl(url) {
    if (!url) return null;
    const m = url.match(/\/([A-Z0-9]{4,10})\.html?(?:[?#].*)?$/i);
    return m ? m[1].toUpperCase() : null;
}

function absolutize(href, base) {
    try { return new URL(href, base).toString(); } catch { return null; }
}

// Извлечь JSON из <script id="__NEXT_DATA__" type="application/json">
function extractNextData(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const el = doc.querySelector('script#__NEXT_DATA__[type="application/json"]');
    if (!el || !el.textContent) return null;
    try { return JSON.parse(el.textContent); } catch { return null; }
}

// Товары из props.pageProps.products: { id, url, ... }
function extractFromNextData(data) {
    const list = data?.props?.pageProps?.products;
    if (!Array.isArray(list)) return [];

    const seen = new Set();
    const products = [];
    for (const p of list) {
        if (!p || !p.id || !p.url) continue;
        const sku = String(p.id);
        if (seen.has(sku)) continue;
        seen.add(sku);
        products.push({ sku, url: p.url });
    }
    return products;
}

// Fallback: парсинг DOM через селекторы (если __NEXT_DATA__ нет)
function extractFromDom(html, pageUrl) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const products = [];
    const seen = new Set();

    const push = (href) => {
        const abs = absolutize(href, pageUrl);
        if (!abs) return;
        const sku = skuFromUrl(abs);
        if (!sku || seen.has(sku)) return;
        seen.add(sku);
        products.push({ sku, url: abs });
    };

    doc.querySelectorAll(SEL.productCard).forEach(card => {
        const a = card.querySelector(SEL.productLink);
        if (a) push(a.getAttribute('href'));
    });

    if (products.length === 0) {
        doc.querySelectorAll('a[href$=".html"]').forEach(a => {
            push(a.getAttribute('href'));
        });
    }

    return products;
}

// Следующая страница: ?start=N, шаг 48. Если на странице меньше 48 товаров — это последняя.
function nextPageFromUrl(pageUrl, count) {
    if (count < PRODUCTS_PER_PAGE) return null;
    try {
        const u = new URL(pageUrl);
        const start = parseInt(u.searchParams.get('start') || '0', 10) || 0;
        u.searchParams.set('start', String(start + PRODUCTS_PER_PAGE));
        return u.toString();
    } catch {
        return null;
    }
}

export function extractCategoryPage(html, pageUrl) {
    const data = extractNextData(html);
    const products = data ? extractFromNextData(data) : extractFromDom(html, pageUrl);
    const nextPageUrl = nextPageFromUrl(pageUrl, products.length);

    // отладка: страница, каждый товар и следующая страница
    console.log(`[list] page=${pageUrl} products=${products.length} nextPage=${nextPageUrl || '-'}`);
    for (const p of products) {
        console.log(`[list]   ${p.sku}  ${p.url}`);
    }

    return { products, nextPageUrl };
}

// ---------- Задача №2: карточка товара ----------

// attribute_list.gender → whom («для кого»)
const GENDER_TO_WHOM = {
    U: ['Для всех', 'Для него', 'Для нее'],
    M: ['Для него'],
    W: ['Для нее'],
    K: ['Для ребенка'],
};

// Убрать Cloudinary-трансформации из URL картинки:
// .../images/w_500,f_auto,q_auto/<public_id>  →  .../images/<public_id>
function stripImageTransform(url) {
    if (!url) return url;
    return url.replace(/(\/images\/)[^/]+\//, '$1');
}

function toWeight(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = parseFloat(String(value).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
}

// Универсальное приведение к числу (цены, вес)
function toNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = parseFloat(String(value).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
}

function extractProductImages(viewList) {
    if (!Array.isArray(viewList)) return [];
    const images = [];
    const seen = new Set();
    for (const item of viewList) {
        if (!item || (item.type !== 'standard' && item.type !== 'other')) continue;
        const url = stripImageTransform(item.image_url);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        images.push(url);
    }
    return images;
}

/**
 * Распарсить страницу товара в контрактный объект product.
 * Источник данных: props.pageProps.dehydratedState.queries[0].state.data
 * @deprecated Используйте extractProductDetail (JSON /gw/prd/details/{id}/detail)
 * @param {string} html
 * @param {string} pageUrl
 * @returns {object}
 */
export function extractProductPage(html, pageUrl) {
    const data = extractNextData(html);
    if (!data) throw new Error('__NEXT_DATA__ не найден');

    const d = data?.props?.pageProps?.dehydratedState?.queries?.[0]?.state?.data;
    if (!d || !d.id) throw new Error('Данные товара не найдены в dehydratedState.queries[0].state.data');

    const attr = d.attribute_list || {};
    const pricing = d.pricing_information || {};
    const desc = d.product_description || {};

    return {
        id: d.id,
        name: d.name ?? '',
        sku: d.id,
        description: desc.text ?? '',
        priceSell: pricing.currentPrice ?? null,
        priceBase: pricing.standard_price ?? null,
        images: extractProductImages(d.view_list),
        color: attr.search_color ? [attr.search_color] : [],
        model: d.base_model_number ?? '',
        series: d.model_number ?? '',
        whom: GENDER_TO_WHOM[attr.gender] || [],
        material: Array.isArray(attr.base_material) ? attr.base_material : [],
        url: pageUrl,
        weight: toWeight(attr.weight),
        surface: Array.isArray(attr.surface) ? attr.surface : [],
        sizes: [],
    };
}

// Извлечь картинки из _embedded.gallery_media (ответ /gw/prd/details/{id}/detail)
function extractDetailImages(gallery) {
    if (!Array.isArray(gallery)) return [];
    const images = [];
    const seen = new Set();
    for (const item of gallery) {
        if (!item || item.type !== 'image') continue;
        const url = stripImageTransform(item.large?.href || item.small?.href);
        if (!url || seen.has(url)) continue;
        seen.add(url);
        images.push(url);
    }
    return images;
}

/**
 * Распарсить JSON-ответ /gw/prd/details/{id}/detail в контрактный объект product.
 * @param {string|object} input — тело ответа (JSON-строка или уже распарсенный объект)
 * @param {string} pageUrl
 * @returns {object}
 */
export function extractProductDetail(input, pageUrl) {
    const data = parseAnyJson(input);
    if (!data || !data.product_id) throw new Error('Данные товара не найдены (detail JSON)');

    return {
        id: data.product_id,
        name: data.product_name ?? '',
        sku: data.product_id,
        description: data.description?.text ?? data.purpose_summary ?? '',
        priceSell: toNumber(data.discount_price),
        priceBase: toNumber(data.original_price),
        images: extractDetailImages(data._embedded?.gallery_media),
        color: data.color ? [data.color] : [],
        model: data.model_number ?? '',
        series: '',
        whom: GENDER_TO_WHOM[data.gender] || [],
        material: [],
        url: data.product_url || pageUrl,
        weight: null,
        surface: [],
        sizes: [],
    };
}

// Распарсить ответ availability: это может быть чистый JSON (fetchDirect)
// или HTML с JSON внутри <pre> (fallback через скрытую вкладку).
function parseAnyJson(text) {
    if (text && typeof text === 'object') return text;
    if (typeof text !== 'string') return null;
    const s = text.trim();
    try { return JSON.parse(s); } catch {}
    const doc = new DOMParser().parseFromString(s, 'text/html');
    const pre = doc.querySelector('pre');
    if (pre) {
        try { return JSON.parse(pre.textContent.trim()); } catch {}
    }
    try { return JSON.parse(doc.body.innerText.trim()); } catch {}
    return null;
}

/**
 * Распарсить ответ /api/products/{id}/cached/availability.
 * Формат: { id, availability_status, variation_list: [{sku, availability, availability_status, size}] }.
 * Цены в этом ответе нет, поэтому price = null; цены товара берутся из detail-эндпоинта.
 * @param {string|object} text — тело ответа (JSON-строка или уже распарсенный объект)
 * @param {string} _sku — не используется, оставлен для совместимости сигнатуры
 * @returns {{ size: string, sku: string, available: boolean, price: null }[]}
 */
export function extractAvailability(text, _sku) {
    const data = parseAnyJson(text);
    if (!data) return [];

    const sizes = [];
    const seen = new Set();

    const push = (node) => {
        if (!node || typeof node !== 'object') return;
        if (node.availability_status !== 'IN_STOCK' || !node.sku || !node.size) return;
        if (seen.has(node.sku)) return;
        seen.add(node.sku);
        sizes.push({ size: node.size, sku: node.sku, available: true, price: null });
    };

    // Основной формат: variation_list
    const list = Array.isArray(data.variation_list) ? data.variation_list : [];
    for (const item of list) push(item);

    // Fallback: если variation_list нет — рекурсивный поиск IN_STOCK по всему ответу
    if (sizes.length === 0) {
        function walk(node) {
            if (!node || typeof node !== 'object') return;
            if (Array.isArray(node)) {
                for (const item of node) walk(item);
                return;
            }
            push(node);
            for (const value of Object.values(node)) walk(value);
        }
        walk(data);
    }

    return sizes;
}
