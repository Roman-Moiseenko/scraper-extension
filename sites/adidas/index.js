import { extractCategoryPage } from './extract.js';

export default {
    key: 'adidas',
    hosts: ['https://www.adidas.pl'],

    /**
     * @param {string} html
     * @param {string} pageUrl
     * @returns {{ products: {sku:string,url:string}[], nextPageUrl: string|null }}
     */
    parseCategoryPage(html, pageUrl) {
        return extractCategoryPage(html, pageUrl);
    },
};