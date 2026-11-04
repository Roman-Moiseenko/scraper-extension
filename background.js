chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    // Когда popup запускает парсинг
    if (message.action === 'startScraping') {
        startScrapingLoop(message.brandUrl)
            .then(() => sendResponse({ success: true }))
            .catch(err => sendResponse({ success: false, error: err.message }));

        return true; // КРИТИЧНО: оставляем канал открытым для асинхронного ответа
    }
});

async function startScrapingLoop(brandUrl) {
    // 1. Открываем вкладку с брендом (или используем активную)
    // 2. Ждём загрузки страницы
    // 3. Отправляем команду content.js на сбор HTML
    // 4. Получаем HTML, отправляем на Laravel API
    // 5. Получаем ответ: список URL для следующего шага
    // 6. Для каждого URL повторяем цикл, пока сервер не вернёт пустой список
}