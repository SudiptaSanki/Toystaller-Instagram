// content_script.js
// Toystaller: Instagram Edition (v2.0)
// Coordinates page interceptor injection, overlay button creation, fresh media resolution,
// and opening media inside the embedded viewer tab (player.html).

let toystallerBooted = false;

function bootToystaller() {
    if (toystallerBooted) return;
    toystallerBooted = true;

    const scriptsToInject = [
        'platforms/instagram.js',
        'page_interceptor.js'
    ];

    let currentScriptIdx = 0;
    const injectNext = () => {
        if (currentScriptIdx >= scriptsToInject.length) return;
        const script = document.createElement('script');
        script.src = chrome.runtime.getURL(scriptsToInject[currentScriptIdx]);
        script.onload = () => {
            script.remove();
            currentScriptIdx++;
            injectNext();
        };
        (document.head || document.documentElement).appendChild(script);
    };
    injectNext();

    injectDownloadButtons();
    setInterval(injectDownloadButtons, 1200);

    const mediaObserver = new MutationObserver(scheduleInject);
    if (document.documentElement) {
        mediaObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
}

// Keep insertion order fresh so the newest intercepted stream sits at the end
const pageInterceptedVideoUrls = new Set();
window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'toystaller_video_urls' && Array.isArray(e.data.urls)) {
        e.data.urls.forEach(rawUrl => {
            if (!rawUrl || typeof rawUrl !== 'string') return;
            const cleaned = rawUrl
                .replace(/\\\//g, '/')
                .replace(/&amp;/g, '&')
                .replace(/\\u0026/g, '&')
                .replace(/([?&])bytestart=\d+&?/g, '$1')
                .replace(/([?&])byteend=\d+&?/g, '$1')
                .replace(/[?&]$/, '')
                .trim();
            if (!cleaned || cleaned.toLowerCase().startsWith('blob:')) return;
            pageInterceptedVideoUrls.delete(cleaned);
            pageInterceptedVideoUrls.add(cleaned);
        });
    }
});

function safeSendMessage(msg, callback) {
    try {
        if (!chrome.runtime || !chrome.runtime.id) return;
        chrome.runtime.sendMessage(msg, (response) => {
            if (chrome.runtime.lastError) {
                console.warn('Toystaller: extension context invalidated, please reload page.');
                return;
            }
            if (callback) callback(response);
        });
    } catch (e) {
        console.warn('Toystaller: extension context invalidated, please reload page.');
    }
}

function isUsableMediaUrl(urlStr) {
    if (!urlStr || typeof urlStr !== 'string') return false;
    const lower = urlStr.toLowerCase();
    if (lower.startsWith('blob:') || lower.startsWith('data:')) return false;
    if (lower.includes('//www.instagram.com') || lower.includes('//instagram.com')) return false;
    return lower.startsWith('http://') || lower.startsWith('https://');
}

function isValidVideoCandidate(url) {
    if (!isUsableMediaUrl(url)) return false;
    const lower = url.toLowerCase();
    if (lower.includes('bytestart') || lower.includes('byteend')) return false;
    if (lower.includes('videocover') || lower.includes('/image/') || lower.includes('.jpg') || lower.includes('.jpeg') || lower.includes('.png') || lower.includes('.webp')) return false;
    if (lower.includes('.m3u8') || lower.includes('.mpd') || lower.includes('stream_type=dash')) return false;
    return true;
}

// Prefer the most recently intercepted valid video stream so we never return a stale Reel
function pickMostRecentVideoUrl(urls) {
    if (!urls || urls.length === 0) return null;
    for (let i = urls.length - 1; i >= 0; i--) {
        if (isValidVideoCandidate(urls[i])) {
            return urls[i];
        }
    }
    return null;
}

function isRawMediaTab() {
    if (document.contentType && (document.contentType.startsWith('video/') || document.contentType.startsWith('image/'))) {
        return true;
    }
    if (document.body && document.body.children.length === 1) {
        const child = document.body.firstElementChild;
        if (child && (child.tagName === 'VIDEO' || child.tagName === 'IMG')) {
            return true;
        }
    }
    return false;
}

const FALLBACK_PLATFORM = {
    name: 'fallback',
    hasActiveModal() { return false; },
    isInsideModal() { return false; },
    isThumbnail(media) {
        if (media.tagName.toLowerCase() !== 'img') return false;
        const rect = media.getBoundingClientRect();
        const naturalW = media.naturalWidth || media.width;
        const naturalH = media.naturalHeight || media.height;
        if (naturalW >= 200 && naturalH >= 200) return false;
        if (naturalW < 100 || naturalH < 100) return true;
        if (rect.width < 100 || rect.height < 100) return true;
        return false;
    },
    getButtonScale() { return 1; },
    filterBackgroundUrls(candidates) { return candidates; }
};

const PlatformManager = {
    getPlatform() {
        const platforms = window.ToystallerPlatforms;
        if (platforms && platforms['instagram']) return platforms['instagram'];
        if (window.ToystallerActivePlatform) return window.ToystallerActivePlatform;
        return FALLBACK_PLATFORM;
    }
};

function getFilenamePart(urlStr) {
    try {
        const parts = new URL(urlStr).pathname.split('/');
        const name = parts.pop();
        return (name && name.length > 5) ? name : null;
    } catch (e) {
        return null;
    }
}

function getHighResImageUrlFromDOM(media) {
    let finalUrl = media.currentSrc || media.src || '';

    if (media.srcset) {
        const srcsetItems = media.srcset.split(',').map(s => s.trim().split(' '));
        if (srcsetItems.length > 0) {
            const largest = srcsetItems.sort((a, b) => {
                const wA = parseInt(a[1] || '0', 10) || 0;
                const wB = parseInt(b[1] || '0', 10) || 0;
                return wB - wA;
            })[0];
            if (largest && largest[0]) {
                finalUrl = largest[0];
            }
        }
    }

    return isUsableMediaUrl(finalUrl) ? finalUrl : null;
}

function getPosterFromDOM(media) {
    const posterAttr = media.getAttribute('poster');
    if (isUsableMediaUrl(posterAttr)) return posterAttr;

    let current = media;
    for (let i = 0; i < 4 && current; i++) {
        const img = current.querySelector ? current.querySelector('img') : null;
        if (img) {
            const candidate = getHighResImageUrlFromDOM(img);
            if (candidate) return candidate;
        }
        current = current.parentElement;
    }
    return null;
}

function openViewer(payload) {
    if (!payload || !isUsableMediaUrl(payload.url)) {
        alert('Could not find a valid media URL yet.\n\nMake sure the media has finished loading or started playing, then click again.');
        return;
    }
    safeSendMessage({
        action: 'openInNewTab',
        url: payload.url,
        audioUrl: payload.audioUrl || null,
        posterUrl: payload.posterUrl || null,
        isVideo: Boolean(payload.isVideo),
        pageUrl: window.location.href
    });
}

function resolveMediaFresh(media, isVideo, callback) {
    const reqId = Math.random().toString(36).substring(2, 15);
    media.setAttribute('data-magic-id', reqId);

    let resolved = false;
    const finish = (res) => {
        if (resolved) return;
        resolved = true;
        window.removeEventListener('message', handler);
        callback(res);
    };

    const handler = (ev) => {
        if (!ev.data || ev.data.type !== 'magic_response_react_url_' + reqId) return;
        if (ev.data.url && isUsableMediaUrl(ev.data.url)) {
            finish({
                url: ev.data.url,
                audioUrl: ev.data.audioUrl || null,
                posterUrl: ev.data.posterUrl || (isVideo ? getPosterFromDOM(media) : null),
                isVideo: isVideo
            });
        } else {
            resolveMediaFallback(media, isVideo, finish);
        }
    };

    window.addEventListener('message', handler);
    window.postMessage({ type: 'magic_get_react_url', id: reqId, isVideo: isVideo }, '*');

    setTimeout(() => {
        if (!resolved) {
            resolveMediaFallback(media, isVideo, finish);
        }
    }, 350);
}

function resolveMediaFallback(media, isVideo, callback) {
    if (!isVideo) {
        const url = media.tagName.toLowerCase() === 'video'
            ? getPosterFromDOM(media)
            : getHighResImageUrlFromDOM(media);
        callback(url ? { url, audioUrl: null, posterUrl: null, isVideo: false } : null);
        return;
    }

    const currentSrc = media.currentSrc || media.src || '';
    const posterUrl = getPosterFromDOM(media);

    // 1. Direct non-blob video source on element
    if (isUsableMediaUrl(currentSrc)) {
        callback({ url: currentSrc, audioUrl: null, posterUrl, isVideo: true });
        return;
    }

    // 2. <source> child tag
    const sourceTag = media.querySelector ? media.querySelector('source') : null;
    if (sourceTag && isUsableMediaUrl(sourceTag.src)) {
        callback({ url: sourceTag.src, audioUrl: null, posterUrl, isVideo: true });
        return;
    }

    // 3. Match by filename against page-intercepted URLs
    const platform = PlatformManager.getPlatform();
    const recentPageUrls = Array.from(pageInterceptedVideoUrls);
    const filteredPage = platform.filterBackgroundUrls
        ? platform.filterBackgroundUrls(recentPageUrls, true)
        : recentPageUrls;

    const currentName = getFilenamePart(currentSrc);
    if (currentName && filteredPage.length > 0) {
        const matches = filteredPage.filter(u => getFilenamePart(u) === currentName);
        const matchedBest = pickMostRecentVideoUrl(matches);
        if (matchedBest) {
            callback({ url: matchedBest, audioUrl: null, posterUrl, isVideo: true });
            return;
        }
    }

    // 4. Most recent valid page-intercepted video URL
    const recentBest = pickMostRecentVideoUrl(filteredPage);
    if (recentBest) {
        callback({ url: recentBest, audioUrl: null, posterUrl, isVideo: true });
        return;
    }

    // 5. Last resort: background webRequest cache
    safeSendMessage({ action: 'getMediaUrls', mediaType: 'video' }, (response) => {
        if (response && response.urls && response.urls.length > 0) {
            const filteredBg = platform.filterBackgroundUrls
                ? platform.filterBackgroundUrls(response.urls, true)
                : response.urls;
            const bgBest = pickMostRecentVideoUrl(filteredBg);
            if (bgBest) {
                callback({ url: bgBest, audioUrl: null, posterUrl, isVideo: true });
                return;
            }
        }
        callback(null);
    });
}

function injectDownloadButtons() {
    if (isRawMediaTab()) return;

    const platform = PlatformManager.getPlatform();
    const hasModal = platform.hasActiveModal();

    if (window.magicOverlayManager) {
        window.magicOverlayManager.updateAllPositions();
    }

    const mediaElements = document.querySelectorAll('video, img');

    mediaElements.forEach(media => {
        if (platform.isThumbnail(media)) return;
        if (hasModal && !platform.isInsideModal(media)) return;

        if (window.magicOverlayManager && !window.magicOverlayManager.overlays.has(media)) {
            const isVideo = media.tagName.toLowerCase() === 'video';
            const scale = platform.getButtonScale(media);

            const createButtonsFn = () => {
                const buttons = [];

                const makeBtnStyle = (bgColor) => `
                    padding: ${Math.round(7 * scale)}px;
                    background-color: ${bgColor};
                    color: white;
                    border: 1.5px solid rgba(255,255,255,0.85);
                    border-radius: 7px;
                    cursor: pointer;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    pointer-events: auto;
                    opacity: 0.72;
                    transition: opacity 0.15s ease, background-color 0.15s ease;
                    box-shadow: 0 2px 6px rgba(0,0,0,0.45);
                    margin: 0 3px;
                `;

                const iconSize = Math.round(16 * scale);

                // Primary Button: Open Video/Image in embedded viewer tab
                // Always visible from creation so overlay container width never jumps
                const openBtn = document.createElement('button');
                openBtn.className = 'magic-open-btn';
                openBtn.type = 'button';
                openBtn.title = isVideo ? 'Open video in Toystaller viewer' : 'Open photo in Toystaller viewer';
                openBtn.innerHTML = `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>`;
                openBtn.style.cssText = makeBtnStyle('rgba(30,30,30,0.82)');

                openBtn.addEventListener('mouseenter', () => {
                    openBtn.style.opacity = '1';
                    openBtn.style.backgroundColor = 'rgba(52, 152, 219, 0.95)';
                });
                openBtn.addEventListener('mouseleave', () => {
                    openBtn.style.opacity = '0.72';
                    openBtn.style.backgroundColor = 'rgba(30,30,30,0.82)';
                });
                openBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    // Resolve fresh on click so recycled Reels <video> nodes never open stale videos
                    resolveMediaFresh(media, isVideo, (result) => {
                        if (result && result.url) {
                            openViewer(result);
                        } else if (isVideo) {
                            alert('Could not find the video URL yet.\n\nMake sure the reel has started playing, then click again.');
                        } else {
                            alert('Could not find a high-resolution image URL for this item.');
                        }
                    });
                });
                buttons.push(openBtn);

                // Secondary Button: Open Thumbnail/Poster (videos) or Photo (images) in embedded viewer tab
                const imgBtn = document.createElement('button');
                imgBtn.className = 'magic-img-btn';
                imgBtn.type = 'button';
                imgBtn.title = isVideo ? 'Open video cover in Toystaller viewer' : 'Open photo in Toystaller viewer';
                imgBtn.innerHTML = `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>`;
                imgBtn.style.cssText = makeBtnStyle('rgba(30,30,30,0.82)');

                imgBtn.addEventListener('mouseenter', () => {
                    imgBtn.style.opacity = '1';
                    imgBtn.style.backgroundColor = 'rgba(225, 48, 108, 0.95)';
                });
                imgBtn.addEventListener('mouseleave', () => {
                    imgBtn.style.opacity = '0.72';
                    imgBtn.style.backgroundColor = 'rgba(30,30,30,0.82)';
                });
                imgBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    resolveMediaFresh(media, false, (result) => {
                        if (result && result.url) {
                            openViewer({ url: result.url, isVideo: false });
                        } else {
                            alert('No cover image available for this media.');
                        }
                    });
                });
                buttons.push(imgBtn);

                return buttons;
            };

            if (window.magicOverlayManager) {
                window.magicOverlayManager.addOverlay(media, createButtonsFn);
            }
        }
    });
}

let injectTimer = null;
function scheduleInject() {
    if (injectTimer) return;
    injectTimer = setTimeout(() => {
        injectTimer = null;
        injectDownloadButtons();
    }, 150);
}

bootToystaller();

// --- Dashboard UI Injection ---
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'toggleDashboard') {
        toggleDashboardOverlay();
        sendResponse({ success: true });
    }
});

let dashboardHost = null;

function toggleDashboardOverlay() {
    if (dashboardHost) {
        dashboardHost.remove();
        dashboardHost = null;
        return;
    }

    dashboardHost = document.createElement('div');
    dashboardHost.style.cssText = 'position: fixed; top: 20px; right: 20px; z-index: 2147483647;';
    document.body.appendChild(dashboardHost);

    const shadow = dashboardHost.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
        <style>
            :host {
                all: initial;
                font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            }
            .dashboard {
                width: 320px;
                background: rgba(20, 20, 24, 0.94);
                backdrop-filter: blur(14px);
                -webkit-backdrop-filter: blur(14px);
                border: 1px solid rgba(255, 255, 255, 0.1);
                border-radius: 12px;
                padding: 18px;
                color: #fff;
                box-shadow: 0 10px 36px rgba(0, 0, 0, 0.5);
            }
            .header {
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 12px;
            }
            .header h2 {
                margin: 0;
                font-size: 16px;
                font-weight: 700;
                color: #fff;
            }
            .close-btn {
                background: none;
                border: none;
                color: #aaa;
                cursor: pointer;
                font-size: 20px;
                padding: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                width: 24px;
                height: 24px;
                border-radius: 4px;
            }
            .close-btn:hover { color: #fff; background: rgba(255,255,255,0.1); }
            .info-row {
                font-size: 12.5px;
                color: #aaa;
                padding: 4px 0 8px;
            }
            .specialization {
                margin-top: 8px;
                padding: 12px;
                background: rgba(255, 255, 255, 0.05);
                border-radius: 8px;
                font-size: 12px;
                line-height: 1.55;
                color: #ddd;
                border-left: 3px solid #e1306c;
            }
        </style>

        <div class="dashboard">
            <div class="header">
                <h2>Toystaller: Instagram Edition v2.0</h2>
                <button class="close-btn" id="closeBtn" title="Close">&times;</button>
            </div>
            <div class="info-row">
                Active on Instagram
            </div>
            <div class="specialization">
                <strong>What is new in v2.0:</strong><br/>
                • Embedded media viewer tab with branding<br/>
                • Rotate videos left or right (90°) and reset<br/>
                • Rotation-aware fullscreen with upright controls<br/>
                • Fixed Reels button movement and video matching
            </div>
        </div>
    `;

    shadow.getElementById('closeBtn').addEventListener('click', toggleDashboardOverlay);
}
