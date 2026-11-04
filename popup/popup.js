import { TASKS } from '../config.js';

const K = {
    site: 'site',
    task: 'task',
    status: 'status',
    stats: 'stats',
    lastError: 'last_error',
};

const $ = id => document.getElementById(id);

// ---------- Рендер задач ----------
function renderTaskOptions(selectedKey) {
    const sel = $('task');
    sel.innerHTML = '';

    for (const t of TASKS) {
        const opt = document.createElement('option');
        opt.value = t.key;
        opt.textContent = t.title + (t.implemented ? '' : '  (в разработке)');
        if (!t.implemented) opt.disabled = true;
        sel.appendChild(opt);
    }

    // выбираем сохранённую задачу, если она реализована,
    // иначе — первую реализованную
    const saved = TASKS.find(t => t.key === selectedKey && t.implemented);
    if (saved) {
        sel.value = saved.key;
    } else {
        const first = TASKS.find(t => t.implemented);
        if (first) sel.value = first.key;
    }
}

function currentTask() {
    const key = $('task').value;
    return TASKS.find(t => t.key === key) || null;
}

// ---------- Рендер состояния ----------
function renderStatus(status) {
    const b = $('statusBadge');
    b.textContent = status;
    b.className = 'badge badge-' + status;

    const running = status === 'running';
    $('startBtn').disabled = running;
    $('stopBtn').disabled = !running;
    $('site').disabled = running;
    $('task').disabled = running;
}

function renderStats(s) {
    $('pagesProcessed').textContent = s.pagesProcessed ?? 0;
    $('productsFound').textContent = s.productsFound ?? 0;
    $('categoriesDone').textContent = s.categoriesDone ?? 0;
}

function renderError(e) {
    $('error').textContent = e || '';
}

// ---------- Загрузка состояния из storage ----------
async function loadState() {
    const s = await chrome.storage.local.get(Object.values(K));

    if (s[K.site]) $('site').value = s[K.site];

    renderTaskOptions(s[K.task]);
    renderStatus(s[K.status] || 'idle');
    renderStats(s[K.stats] || {});
    renderError(s[K.lastError] || '');
}

// ---------- Обмен с service worker ----------
function send(action, payload = {}) {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action, ...payload }, res => {
            if (chrome.runtime.lastError) {
                return reject(new Error(chrome.runtime.lastError.message));
            }
            resolve(res || { ok: false, error: 'no response' });
        });
    });
}

// ---------- Обработчики ----------
$('site').addEventListener('change', async () => {
    await chrome.storage.local.set({ [K.site]: $('site').value });
});

$('task').addEventListener('change', async () => {
    await chrome.storage.local.set({ [K.task]: $('task').value });
});

$('startBtn').addEventListener('click', async () => {
    const site = $('site').value;
    const task = currentTask();

    if (!task || !task.implemented) {
        return renderError('Задача не реализована');
    }
    if (!task.sites.includes(site)) {
        return renderError(`Задача «${task.title}» не поддерживает сайт «${site}»`);
    }

    await chrome.storage.local.set({
        [K.site]: site,
        [K.task]: task.key,
        [K.lastError]: '',
    });
    renderError('');

    const res = await send('start', { site, task: task.key });
    if (!res.ok) renderError(res.error);

    await loadState();
});

$('stopBtn').addEventListener('click', async () => {
    await send('stop');
    await loadState();
});

$('resetBtn').addEventListener('click', async () => {
    await send('resetStats');
    await loadState();
});

// ---------- Поллинг состояния ----------
const poll = setInterval(loadState, 1000);
window.addEventListener('unload', () => clearInterval(poll));

// первичная загрузка
loadState();