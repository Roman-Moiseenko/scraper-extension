export const SEL = {
    // Контейнеры карточек товаров в листинге
    productCard: [
        '[data-auto-id="product-card"]',
        '.product-card',
        'article[data-testid="product-card"]',
        '.glass-product-card',
    ].join(', '),

    // Ссылка внутри карточки
    productLink: 'a[href]',

    // Пагинация
    nextPage: [
        'a[rel="next"]',
        'a[aria-label="Next"]',
        'a[aria-label="Następna strona"]',
        '[data-auto-id="pagination-next"]',
    ].join(', '),
};