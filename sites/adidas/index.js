import { extractCategoryPage, extractProductPage, extractAvailability } from './extract.js';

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
     * @param {string} html
     * @param {string} pageUrl
     * @returns {object} контрактный product
     */
    parseProductPage(html, pageUrl) {
        return extractProductPage(html, pageUrl);
    },

    /**
     * URL эндпоинта наличия размеров для товара.
     * @param {string} id — id товара (например JI0079)
     * @returns {string}
     */
    availabilityUrl(id) {
        return `https://www.adidas.pl/api/products/${id}/availability`;
    },

    /**
     * @param {string|object} text — тело ответа availability (JSON или HTML с JSON в <pre>)
     * @param {string} sku
     * @returns {{ size:string, sku:string, available:boolean, price:null }[]}
     */
    parseAvailability(text, sku) {
        return extractAvailability(text, sku);
    },
};