chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === 'scrapePage') {
        const html = document.documentElement.outerHTML;
        sendResponse({ html: html, url: window.location.href });
    }
    // Возвращать true здесь не обязательно, если ответ синхронный
});