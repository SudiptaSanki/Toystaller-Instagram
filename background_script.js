// background_script.js
// Listens for Instagram CDN media requests, handles downloads, and opens media
// inside the branded Toystaller: Instagram Edition embedded viewer tab (player.html).

const interceptedMedia = {};

const mediaExtensions = ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv', '.flv', '.wmv', '.m4v', '.m4a'];
const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.heic'];

function cleanMediaUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    return rawUrl
        .replace(/\\\//g, '/')
        .replace(/&amp;/g, '&')
        .replace(/\\u0026/g, '&')
        .replace(/([?&])bytestart=\d+&?/g, '$1')
        .replace(/([?&])byteend=\d+&?/g, '$1')
        .replace(/[?&]$/, '')
        .trim();
}

function isInvalidOrPlaylistUrl(url) {
    if (!url) return true;
    const lower = url.toLowerCase();
    return (
        lower.startsWith('blob:') ||
        lower.startsWith('data:') ||
        lower.includes('.m3u8') ||
        lower.includes('.mpd')
    );
}

chrome.webRequest.onResponseStarted.addListener(
    (details) => {
        const { tabId, url, type } = details;
        if (tabId < 0 || !url) return;

        const lowerUrl = url.toLowerCase();
        const isCdn = lowerUrl.includes('cdninstagram.com') || lowerUrl.includes('fbcdn.net');
        if (!isCdn && type !== 'media' && type !== 'image') return;
        if (lowerUrl.includes('//www.instagram.com') || lowerUrl.includes('//instagram.com')) return;

        const isVideo = (type === 'media' && isCdn) ||
            (isCdn && (
                mediaExtensions.some(ext => lowerUrl.includes(ext)) ||
                lowerUrl.includes('mime=video') ||
                lowerUrl.includes('/video/') ||
                lowerUrl.includes('/v/t50.') ||
                lowerUrl.includes('/v/t16.') ||
                lowerUrl.includes('/v/t2/')
            ));

        const isImage = !isVideo && (
            (type === 'image' && isCdn) ||
            (isCdn && imageExtensions.some(ext => lowerUrl.includes(ext)))
        );

        if (!isVideo && !isImage) return;

        if (!interceptedMedia[tabId]) {
            interceptedMedia[tabId] = { video: new Set(), img: new Set() };
        }

        if (isVideo) {
            const cleaned = cleanMediaUrl(url);
            if (!isInvalidOrPlaylistUrl(cleaned)) {
                // Keep insertion order fresh by deleting and re-adding
                interceptedMedia[tabId].video.delete(cleaned);
                interceptedMedia[tabId].video.add(cleaned);
            }
        } else if (isImage) {
            if (!url.toLowerCase().startsWith('data:')) {
                interceptedMedia[tabId].img.add(url);
            }
        }
    },
    { urls: ["<all_urls>"] }
);

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'getMediaUrls') {
        const tabId = sender.tab ? sender.tab.id : request.tabId;
        const mediaType = request.mediaType;
        const tabMedia = interceptedMedia[tabId];
        const urls = tabMedia && tabMedia[mediaType] ? Array.from(tabMedia[mediaType]) : [];
        sendResponse({ urls: urls });
        return;
    }

    if (request.action === 'downloadMedia') {
        const url = request.url || '';
        if (!url || url.toLowerCase().startsWith('blob:') || url.toLowerCase().startsWith('data:')) {
            sendResponse({ success: false, error: 'Invalid media URL for download.' });
            return;
        }
        const downloadOptions = {
            url: url,
            saveAs: true
        };
        if (request.filename) {
            downloadOptions.filename = request.filename;
        }
        chrome.downloads.download(downloadOptions, (downloadId) => {
            if (chrome.runtime.lastError) {
                console.error('Download failed:', chrome.runtime.lastError);
                sendResponse({ success: false, error: chrome.runtime.lastError.message });
            } else {
                sendResponse({ success: true, downloadId: downloadId });
            }
        });
        return true;
    }

    if (request.action === 'openInNewTab') {
        const url = cleanMediaUrl(request.url || '');
        const lowerUrl = url.toLowerCase();

        if (!url || lowerUrl.startsWith('blob:') || lowerUrl.startsWith('data:')) {
            sendResponse({ success: false, error: 'Invalid media URL.' });
            return;
        }

        const isImageExt = /\.(jpg|jpeg|png|gif|webp|bmp|heic)(\?|$)/i.test(lowerUrl);
        const isVideo = request.isVideo === true || (!isImageExt && (
            lowerUrl.includes('.mp4') ||
            lowerUrl.includes('.m4v') ||
            lowerUrl.includes('.webm') ||
            lowerUrl.includes('/video/') ||
            lowerUrl.includes('mime=video') ||
            lowerUrl.includes('/v/t50.') ||
            lowerUrl.includes('/v/t16.') ||
            lowerUrl.includes('/v/t2/')
        ));

        let targetUrl = chrome.runtime.getURL('player.html') +
            '?url=' + encodeURIComponent(url) +
            '&type=' + (isVideo ? 'video' : 'image');

        if (request.audioUrl && !request.audioUrl.toLowerCase().startsWith('blob:')) {
            targetUrl += '&audio=' + encodeURIComponent(cleanMediaUrl(request.audioUrl));
        }
        if (request.posterUrl && !request.posterUrl.toLowerCase().startsWith('blob:')) {
            targetUrl += '&poster=' + encodeURIComponent(request.posterUrl);
        }
        if (request.pageUrl) {
            targetUrl += '&source=' + encodeURIComponent(request.pageUrl);
        }

        const tabProps = { url: targetUrl };
        if (sender.tab && sender.tab.windowId) {
            tabProps.windowId = sender.tab.windowId;
            if (typeof sender.tab.index === 'number') {
                tabProps.index = sender.tab.index + 1;
            }
        }

        chrome.tabs.create(tabProps, () => {
            if (chrome.runtime.lastError) {
                console.warn('Toystaller: tabs.create failed, falling back:', chrome.runtime.lastError.message);
                chrome.tabs.create({ url: targetUrl }, () => {
                    if (chrome.runtime.lastError) {
                        chrome.tabs.create({ url: url });
                    }
                });
            }
        });
        sendResponse({ success: true });
        return true;
    }
});

chrome.tabs.onRemoved.addListener((tabId) => {
    delete interceptedMedia[tabId];
});
