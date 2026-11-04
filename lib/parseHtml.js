/**
 * Парсит HTML-строку в инертный DocumentFragment.
 * Не выполняет inline-скрипты и не регистрирует обработчики (в отличие от прямого DOMParser).
 * @param {string} html
 * @returns {DocumentFragment}
 */
export function parseHtml(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    return template.content;
}