export const API_BASE = 'https://sport-shopper.ru'; //http://127.0.0.1:8000  https://sport-shopper.ru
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
        implemented: true,
        sites: ['adidas'],
    },
    {
        key: 'availability',
        title: 'Наличие размеров',
        hint: 'Парсинг доступности размеров',
        implemented: true,
        sites: ['adidas'],
    },
];