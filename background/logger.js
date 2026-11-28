// Сохранение логов в файл через chrome.downloads (папка Downloads).
// Service worker не имеет прямого доступа к файловой системе пользователя,
// поэтому файл формируем как Blob и отдаём на скачивание.

export async function downloadJsonFile(filename, data) {
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    try {
        return await chrome.downloads.download({
            url,
            filename,
            saveAs: false,
        });
    } finally {
        // даём Chrome время забрать blob, затем освобождаем объектный URL
        setTimeout(() => URL.revokeObjectURL(url), 5000);
    }
}
