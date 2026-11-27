import {
    extractCategoryPage,
    extractProductPage,
    extractProductDetail,
    extractAvailability,
    skuFromUrl,
} from './extract.js';

export default {
    key: 'adidas',
    hosts: ['https://www.adidas.pl'],
    lang: 'pl',

    /**
     * @param {string} html
     * @param {string} pageUrl
     * @returns {{ products: {sku:string,url:string}[], nextPageUrl: string|null }}
     */
    parseCategoryPage(html, pageUrl) {
        return extractCategoryPage(html, pageUrl);
    },

    /**
     * Извлечь SKU товара из URL карточки.
     * @param {string} url
     * @returns {string|null}
     */
    skuFromUrl(url) {
        return skuFromUrl(url);
    },

    /**
     * URL JSON-эндпоинта с деталями товара (без парсинга всей страницы).
     * @param {string} id — код товара (например JQ1978)
     * @returns {string}
     */
    detailUrl(id) {
        return `https://www.adidas.pl/gw/prd/details/${id}/detail`;
    },

    /**
     * Распарсить JSON-ответ /gw/prd/details/{id}/detail.
     * @param {string|object} text — тело ответа (JSON-строка или объект)
     * @param {string} pageUrl
     * @returns {object} контрактный product
     */
    parseProductDetail(text, pageUrl) {
        return extractProductDetail(text, pageUrl);
    },

    /**
     * Распарсить страницу товара из HTML (старый путь).
     * @deprecated Используйте parseProductDetail (JSON-эндпоинт detail)
     * @param {string} html
     * @param {string} pageUrl
     * @returns {object} контрактный product
     */
    parseProductPage(html, pageUrl) {
        return extractProductPage(html, pageUrl);
    },

    /**
     * URL эндпоинта наличия размеров для товара.
     * @deprecated Используйте cachedAvailabilityUrl
     * @param {string} id — id товара (например JI0079)
     * @returns {string}
     */
    availabilityUrl(id) {
        return `https://www.adidas.pl/api/products/${id}/availability`;
    },

    /**
     * URL эндпоинта кэшированного наличия (содержит IN_STOCK по размерам).
     * @param {string} id — код товара (например JQ1978)
     * @returns {string}
     */
    cachedAvailabilityUrl(id) {
        return `https://www.adidas.pl/api/products/${id}/cached/availability`;
    },

    /**
     * @param {string|object} text — тело ответа availability (JSON или HTML с JSON в <pre>)
     * @param {string} sku
     * @returns {{ size:string, sku:string, available:boolean, price:number|null }[]}
     */
    parseAvailability(text, sku) {
        return extractAvailability(text, sku);
    },
};
