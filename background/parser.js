let creating = null;

async function ensureOffscreen() {
    if (creating) {
        await creating;
        return;
    }

    creating = chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['DOM_PARSER'],
        justification: 'Parse HTML fetched from brand websites',
    }).catch(err => {
        // документ уже создан другим вызовом — это не ошибка
        if (!String(err).includes('Only a single offscreen document')) {
            throw err;
        }
    });

    try {
        await creating;
    } finally {
        creating = null;
    }
}

export async function parseInOffscreen(siteKey, method, payload) {
    await ensureOffscreen();

    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage(
            { target: 'offscreen', action: 'parse', siteKey, method, ...payload },
            (res) => {
                if (chrome.runtime.lastError) {
                    return reject(new Error(chrome.runtime.lastError.message));
                }
                if (!res) return reject(new Error('no response from offscreen'));
                if (!res.ok) return reject(new Error(res.error || 'parse failed'));
                resolve(res.result);
            }
        );
    });
}