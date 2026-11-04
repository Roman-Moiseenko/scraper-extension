import { setLastError } from './state.js';

const WAF_MARKERS = [
    'Błąd HTTP 403',
    'alert związany z bezpieczeństwem',
    'Reference Error:',
    'Access Denied',
];

function looksLikeWaf(html) {
    if (!html) return false;
    return WAF_MARKERS.some(m => html.includes(m));
}

async function fetchDirect(url, timeoutMs = 20000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, {
            method: 'GET',
            credentials: 'include',
            redirect: 'follow',
            signal: controller.signal,
            headers: {
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'pl-PL,pl;q=0.9,en;q=0.8',
            },
        });
        if (!res.ok) return { ok: false, status: res.status, html: '' };
        return { ok: true, status: res.status, html: await res.text() };
    } finally {
        clearTimeout(timer);
    }
}

async function fetchViaHiddenTab(url, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
        let tabId = null;
        let finished = false;

        const cleanup = async () => {
            chrome.tabs.onUpdated.removeListener(listener);
            if (tabId != null) {
                try { await chrome.tabs.remove(tabId); } catch {}
            }
        };
        const done = async (fn, arg) => {
            if (finished) return;
            finished = true;
            await cleanup();
            fn(arg);
        };

        const listener = async (updatedTabId, info) => {
            if (updatedTabId !== tabId || info.status !== 'complete') return;
            // даём странице 1.5с на гидрацию
            setTimeout(async () => {
                try {
                    const [{ result }] = await chrome.scripting.executeScript({
                        target: { tabId },
                        func: () => document.documentElement.outerHTML,
                    });
                    await done(resolve, result);
                } catch (e) {
                    await done(reject, e);
                }
            }, 1500);
        };

        chrome.tabs.create({ url, active: false })
            .then(tab => {
                tabId = tab.id;
                chrome.tabs.onUpdated.addListener(listener);
                setTimeout(() => done(reject, new Error('hidden tab timeout')), timeoutMs);
            })
            .catch(e => done(reject, e));
    });
}

export async function fetchPage(url) {
    try {
        const r = await fetchDirect(url);
        if (r.ok && r.html && !looksLikeWaf(r.html)) return r.html;
    } catch (e) {
        await setLastError('fetchDirect: ' + e.message);
    }
    const html = await fetchViaHiddenTab(url);
    if (looksLikeWaf(html)) throw new Error('WAF challenge returned even via hidden tab');
    return html;
}