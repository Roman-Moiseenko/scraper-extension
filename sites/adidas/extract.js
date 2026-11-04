import { SEL } from './selectors.js';

// Количество товаров на одной странице PLP (шаг пагинации)
const PRODUCTS_PER_PAGE = 48;

// SKU — в конце URL: .../{slug}/{SKU}.html или .../{SKU}.html (fallback-путь)
function skuFromUrl(url) {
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
