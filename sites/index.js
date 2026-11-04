import adidas from './adidas/index.js';

const MODULES = { adidas };

export function getSiteModule(key) {
    return MODULES[key] || null;
}

export function listSites() {
    return Object.values(MODULES).map(m => ({ key: m.key, hosts: m.hosts }));
}