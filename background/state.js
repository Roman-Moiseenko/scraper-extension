const KEYS = {
    SITE: 'site',
    TASK: 'task',
    STATUS: 'status',
    STATS: 'stats',
    LAST_ERROR: 'last_error',
};

export async function getSite() {
    const data = await chrome.storage.local.get(KEYS.SITE);
    return data[KEYS.SITE] || 'adidas';
}

export async function setSite(site) {
    await chrome.storage.local.set({ [KEYS.SITE]: site });
}

export async function getStatus() {
    const data = await chrome.storage.local.get(KEYS.STATUS);
    return data[KEYS.STATUS] || 'idle';
}

export async function setStatus(status) {
    await chrome.storage.local.set({ [KEYS.STATUS]: status });
}

export async function getStats() {
    const data = await chrome.storage.local.get(KEYS.STATS);
    return data[KEYS.STATS] || { pagesProcessed: 0, productsFound: 0, categoriesDone: 0 };
}

export async function bumpStats(delta) {
    const s = await getStats();
    const next = {
        pagesProcessed: s.pagesProcessed + (delta.pagesProcessed || 0),
        productsFound: s.productsFound + (delta.productsFound || 0),
        categoriesDone: s.categoriesDone + (delta.categoriesDone || 0),
    };
    await chrome.storage.local.set({ [KEYS.STATS]: next });
    return next;
}

export async function resetStats() {
    const zero = { pagesProcessed: 0, productsFound: 0, categoriesDone: 0 };
    await chrome.storage.local.set({ [KEYS.STATS]: zero });
    return zero;
}

export async function setLastError(msg) {
    await chrome.storage.local.set({ [KEYS.LAST_ERROR]: msg || '' });
}

export async function getTask() {
    const data = await chrome.storage.local.get(KEYS.TASK);
    return data[KEYS.TASK] || 'list-products';
}