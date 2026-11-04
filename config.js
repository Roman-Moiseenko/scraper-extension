export const API_BASE = 'http://127.0.0.1:8000';
export const API_KEY  = 'tNCq3q4xN9pykuPWts6mrgJ3ydhr2CUmPcguvsXsxLtTLpiF';
export const TASKS = [
    {
        key: 'list-products',
        title: 'Собрать список товаров',
        hint: 'Обход категорий с пагинацией → products',
        implemented: true,
        sites: ['adidas'],
    },
    {
        key: 'product-details',
        title: 'Получить данные о товарах',
        hint: 'Для каждого товара из очереди → детали',
        implemented: false,
        sites: ['adidas'],
    },
    {
        key: 'availability',
        title: 'Цены и наличие размеров',
        hint: 'Парсинг цены и доступности размеров',
        implemented: false,
        sites: ['adidas'],
    },
];