import { getSiteModule } from './sites/index.js';

console.log('[offscreen] ready');

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.target !== 'offscreen') return;

    if (msg.action === 'parse') {
        try {
            const site = getSiteModule(msg.siteKey);
            if (!site) throw new Error(`Unknown site: ${msg.siteKey}`);

            let result;
            switch (msg.method) {
                case 'parseCategoryPage':
                    result = site.parseCategoryPage(msg.html, msg.pageUrl);
                    break;
                case 'parseProductPage':
                    result = site.parseProductPage(msg.html, msg.pageUrl, msg.sku);
                    break;
                case 'parseProductDetail':
                    result = site.parseProductDetail(msg.html, msg.pageUrl, msg.sku);
                    break;
                case 'parseAvailability':
                    result = site.parseAvailability(msg.html, msg.sku);
                    break;
                default:
                    throw new Error(`Unknown method: ${msg.method}`);
            }

            sendResponse({ ok: true, result });
        } catch (e) {
            console.error('[offscreen] parse failed', e);
            sendResponse({ ok: false, error: e.message });
        }
        return true;   // асинхронный ответ
    }

    sendResponse({ ok: false, error: 'unknown action' });
});