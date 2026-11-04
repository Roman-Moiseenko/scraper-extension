import { ensureAlarm, tick } from './runner.js';
import { setStatus, resetStats, setLastError } from './state.js';

ensureAlarm();

chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === 'scraper-tick') {
        tick().catch(e => setLastError('tick: ' + e.message));
    }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.target === 'offscreen') return false;
    (async () => {
        try {
            switch (msg.action) {
                case 'start': {
                    await setLastError('');
                    await chrome.storage.local.set({ task: msg.task || 'list-products', site: msg.site || 'adidas' });
                    await setStatus('running');
                    tick().catch(e => setLastError('tick: ' + e.message));
                    sendResponse({ ok: true, status: 'running' });
                    break;
                }
                case 'stop': {
                    await setStatus('stopped');
                    sendResponse({ ok: true, status: 'stopped' });
                    break;
                }
                case 'resetStats': {
                    await resetStats();
                    sendResponse({ ok: true });
                    break;
                }
                default:
                    sendResponse({ ok: false, error: 'unknown action' });
            }
        } catch (e) {
            sendResponse({ ok: false, error: e.message });
        }
    })();
    return true;
});