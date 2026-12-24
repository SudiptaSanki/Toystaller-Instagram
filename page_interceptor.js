// page_interceptor.js
// Runs in the MAIN page context. Intercepts fetch/XHR and SSR JSON payloads,
// indexes Instagram media by shortcode/pk, parses DASH manifests, and provides
// accurate single-item React Fiber extraction so Reels never open the wrong video.

(function () {
    'use strict';
    if (window.__toystallerInterceptorLoaded) return;
    window.__toystallerInterceptorLoaded = true;

    const MAX_RECENT_VIDEOS = 100;
    const LIST_KEYS = new Set(['edges', 'items', 'clips', 'nodes', 'reels_media', 'feed_items', 'suggested_users', 'xdt_api__v1__clips__home__connection_v2']);
    const SHORTCODE_REGEX = /\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/;

    // Structured media caches
    const mediaByCode = new Map();
    const mediaByPk = new Map();
    const recentVideos = [];
    let ssrScriptsScanned = false;

    const getPlatform = () => {
        return (window.ToystallerPlatforms && window.ToystallerPlatforms['instagram']) || {};
    };

    function cleanUrl(raw) {
        if (!raw || typeof raw !== 'string') return '';
        return raw
            .replace(/\\\//g, '/')
            .replace(/&amp;/g, '&')
            .replace(/\\u0026/g, '&')
            .trim();
    }

    function isUsableHttpUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const lower = url.toLowerCase();
        if (!lower.startsWith('https://') && !lower.startsWith('http://')) return false;
        if (lower.includes('blob:') || lower.includes('data:')) return false;
        if (lower.includes('//www.instagram.com') || lower.includes('//instagram.com')) return false;
        return true;
    }

    function isVideoUrl(url) {
        if (!isUsableHttpUrl(url)) return false;
        const lower = url.toLowerCase();
        if (lower.includes('.jpg') || lower.includes('.jpeg') || lower.includes('.png') || lower.includes('.webp') || lower.includes('/image/')) {
            return false;
        }
        return lower.includes('.mp4') || lower.includes('.m4v') || lower.includes('.webm') ||
            lower.includes('/video/') || lower.includes('mime=video') ||
            lower.includes('/v/t50.') || lower.includes('/v/t16.') || lower.includes('/v/t2/') ||
            (lower.includes('cdninstagram.com') && lower.includes('video'));
    }

    function parseDashManifest(xmlStr) {
        if (!xmlStr || typeof xmlStr !== 'string' || !xmlStr.includes('<MPD')) {
            return { videoUrl: null, audioUrl: null };
        }
        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(xmlStr, 'application/xml');
            if (doc.querySelector('parsererror')) return { videoUrl: null, audioUrl: null };

            let bestVideo = null;
            let bestVideoScore = -1;
            let bestAudio = null;
            let bestAudioBandwidth = -1;

            const adaptationSets = doc.querySelectorAll('AdaptationSet');
            for (const set of adaptationSets) {
                const contentType = (set.getAttribute('contentType') || '').toLowerCase();
                const mimeType = (set.getAttribute('mimeType') || '').toLowerCase();
                const isVideoSet = contentType === 'video' || mimeType.startsWith('video/');
                const isAudioSet = contentType === 'audio' || mimeType.startsWith('audio/');

                const reps = set.querySelectorAll('Representation');
                for (const rep of reps) {
                    const repMime = (rep.getAttribute('mimeType') || mimeType).toLowerCase();
                    const baseEl = rep.querySelector('BaseURL');
                    const baseUrl = baseEl ? cleanUrl(baseEl.textContent) : '';
                    if (!isUsableHttpUrl(baseUrl)) continue;

                    const bandwidth = parseInt(rep.getAttribute('bandwidth') || '0', 10) || 0;
                    const width = parseInt(rep.getAttribute('width') || '0', 10) || 0;
                    const height = parseInt(rep.getAttribute('height') || '0', 10) || 0;

                    if (isVideoSet || repMime.startsWith('video/')) {
                        const score = (Math.max(width, height) * 1000000) + bandwidth;
                        if (score > bestVideoScore) {
                            bestVideoScore = score;
                            bestVideo = baseUrl;
                        }
                    } else if (isAudioSet || repMime.startsWith('audio/')) {
                        if (bandwidth >= bestAudioBandwidth) {
                            bestAudioBandwidth = bandwidth;
                            bestAudio = baseUrl;
                        }
                    }
                }
            }

            return { videoUrl: bestVideo, audioUrl: bestAudio };
        } catch (e) {
            return { videoUrl: null, audioUrl: null };
        }
    }

    function extractBestPosterFromItem(obj) {
        if (!obj || typeof obj !== 'object') return null;

        if (obj.image_versions2 && Array.isArray(obj.image_versions2.candidates) && obj.image_versions2.candidates.length > 0) {
            const valid = obj.image_versions2.candidates.filter(c => c && isUsableHttpUrl(c.url));
            if (valid.length > 0) {
                valid.sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
                return cleanUrl(valid[0].url);
            }
        }
        if (typeof obj.display_url === 'string' && isUsableHttpUrl(obj.display_url)) {
            return cleanUrl(obj.display_url);
        }
        if (Array.isArray(obj.display_resources) && obj.display_resources.length > 0) {
            const valid = obj.display_resources.filter(r => r && isUsableHttpUrl(r.src));
            if (valid.length > 0) {
                valid.sort((a, b) => (b.config_width || 0) - (a.config_width || 0));
                return cleanUrl(valid[0].src);
            }
        }
        if (Array.isArray(obj.candidates) && obj.candidates.length > 0) {
            const valid = obj.candidates.filter(c => c && isUsableHttpUrl(c.url));
            if (valid.length > 0) {
                valid.sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
                return cleanUrl(valid[0].url);
            }
        }
        return null;
    }

    function extractBestVideoFromItem(obj) {
        if (!obj || typeof obj !== 'object') return { videoUrl: null, audioUrl: null };

        let videoUrl = null;
        let audioUrl = null;

        // 1. Progressive video_versions (contains muxed audio + video)
        if (Array.isArray(obj.video_versions) && obj.video_versions.length > 0) {
            const valid = obj.video_versions.filter(v => v && isUsableHttpUrl(v.url) && !v.url.toLowerCase().includes('bytestart'));
            if (valid.length > 0) {
                valid.sort((a, b) => ((b.height || 0) * (b.width || 0)) - ((a.height || 0) * (a.width || 0)));
                videoUrl = cleanUrl(valid[0].url);
            }
        }

        // 2. Direct video URL fields
        if (!videoUrl) {
            const directFields = ['video_url', 'videoUrl', 'playback_url', 'progressiveUrl', 'streamingUrl'];
            for (const field of directFields) {
                if (typeof obj[field] === 'string' && isUsableHttpUrl(obj[field])) {
                    videoUrl = cleanUrl(obj[field]);
                    break;
                }
            }
        }

        // 3. DASH manifest fallback (and optional companion audio extraction)
        const dashStr = obj.video_dash_manifest || (obj.dash_info && obj.dash_info.video_dash_manifest);
        if (typeof dashStr === 'string' && dashStr.includes('<MPD')) {
            const dash = parseDashManifest(dashStr);
            if (!videoUrl && dash.videoUrl) {
                videoUrl = dash.videoUrl;
                audioUrl = dash.audioUrl;
            }
        }

        return { videoUrl, audioUrl };
    }

    function recordRecentVideo(videoUrl, audioUrl) {
        if (!videoUrl || videoUrl.toLowerCase().includes('bytestart')) return;
        const existingIdx = recentVideos.findIndex(v => v.url === videoUrl);
        if (existingIdx !== -1) recentVideos.splice(existingIdx, 1);
        recentVideos.push({ url: videoUrl, audioUrl: audioUrl || null, timestamp: Date.now() });
        if (recentVideos.length > MAX_RECENT_VIDEOS) {
            recentVideos.shift();
        }
    }

    function upsertMediaCache(code, pk, entry) {
        if (!entry.videoUrl && !entry.posterUrl) return;
        const now = Date.now();
        if (code) {
            const prev = mediaByCode.get(code) || {};
            mediaByCode.set(code, {
                videoUrl: entry.videoUrl || prev.videoUrl || null,
                audioUrl: entry.videoUrl ? (entry.audioUrl || null) : (prev.audioUrl || null),
                posterUrl: entry.posterUrl || prev.posterUrl || null,
                updatedAt: now
            });
        }
        if (pk) {
            const key = String(pk);
            const prev = mediaByPk.get(key) || {};
            mediaByPk.set(key, {
                videoUrl: entry.videoUrl || prev.videoUrl || null,
                audioUrl: entry.videoUrl ? (entry.audioUrl || null) : (prev.audioUrl || null),
                posterUrl: entry.posterUrl || prev.posterUrl || null,
                updatedAt: now
            });
        }
    }

    function indexMediaObjects(obj, seen = new Set(), depth = 0, dispatchedVideos = new Set()) {
        if (depth > 16 || !obj || typeof obj !== 'object') return dispatchedVideos;
        if (seen.has(obj)) return dispatchedVideos;
        seen.add(obj);

        if (Array.isArray(obj)) {
            for (let i = 0; i < obj.length; i++) {
                indexMediaObjects(obj[i], seen, depth + 1, dispatchedVideos);
            }
            return dispatchedVideos;
        }

        const code = typeof obj.code === 'string' ? obj.code : (typeof obj.shortcode === 'string' ? obj.shortcode : null);
        const pk = obj.pk || obj.id;
        const hasMediaHint = Boolean(
            obj.video_versions || obj.video_url || obj.video_dash_manifest ||
            obj.dash_info || obj.image_versions2 || obj.display_url || obj.display_resources
        );

        if (hasMediaHint) {
            const { videoUrl, audioUrl } = extractBestVideoFromItem(obj);
            const posterUrl = extractBestPosterFromItem(obj);
            if (videoUrl || posterUrl) {
                if (code || pk) {
                    upsertMediaCache(code, pk, { videoUrl, audioUrl, posterUrl });
                }
                if (videoUrl) {
                    recordRecentVideo(videoUrl, audioUrl);
                    dispatchedVideos.add(videoUrl);
                }
            }
        }

        const keys = Object.keys(obj);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            const val = obj[key];
            if (val && typeof val === 'object') {
                indexMediaObjects(val, seen, depth + 1, dispatchedVideos);
            } else if (typeof val === 'string' && isVideoUrl(val) && !val.toLowerCase().includes('bytestart')) {
                const cleaned = cleanUrl(val);
                const platform = getPlatform();
                if (!platform.shouldSkipReactValue || !platform.shouldSkipReactValue(cleaned, key, true)) {
                    recordRecentVideo(cleaned, null);
                    dispatchedVideos.add(cleaned);
                }
            }
        }

        return dispatchedVideos;
    }

    function dispatchVideoUrls(urls) {
        if (!urls || urls.size === 0) return;
        window.postMessage({
            type: 'toystaller_video_urls',
            urls: Array.from(urls)
        }, '*');
    }

    function scanSsrScripts() {
        if (ssrScriptsScanned) return;
        ssrScriptsScanned = true;
        try {
            const scripts = document.querySelectorAll('script[type="application/json"]');
            const found = new Set();
            for (const script of scripts) {
                const text = script.textContent;
                if (!text || text.length < 40) continue;
                if (!text.includes('video_versions') && !text.includes('video_url') &&
                    !text.includes('video_dash_manifest') && !text.includes('image_versions2')) {
                    continue;
                }
                try {
                    const parsed = JSON.parse(text);
                    indexMediaObjects(parsed, new Set(), 0, found);
                } catch (e) {}
            }
            dispatchVideoUrls(found);
        } catch (e) {}
    }

    // Intercept fetch
    const originalFetch = window.fetch;
    window.fetch = async function (...args) {
        const response = await originalFetch.apply(this, args);
        try {
            const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
            if (
                reqUrl.includes('instagram.com') ||
                reqUrl.includes('graph.') ||
                reqUrl.includes('/api/v') ||
                reqUrl.includes('graphql')
            ) {
                const clone = response.clone();
                clone.json().then(data => {
                    const foundVideos = indexMediaObjects(data);
                    dispatchVideoUrls(foundVideos);
                }).catch(() => {});
            }
        } catch (e) {}
        return response;
    };

    // Intercept XHR
    const OriginalXHR = window.XMLHttpRequest;
    function PatchedXHR() {
        const xhr = new OriginalXHR();
        const originalOpen = xhr.open.bind(xhr);
        let reqUrl = '';
        xhr.open = function (method, url, ...rest) {
            reqUrl = url || '';
            return originalOpen(method, url, ...rest);
        };
        xhr.addEventListener('load', function () {
            try {
                if (
                    reqUrl.includes('instagram.com') ||
                    reqUrl.includes('/api/v') ||
                    reqUrl.includes('graphql')
                ) {
                    const data = JSON.parse(this.responseText);
                    const foundVideos = indexMediaObjects(data);
                    dispatchVideoUrls(foundVideos);
                }
            } catch (e) {}
        });
        return xhr;
    }
    PatchedXHR.prototype = OriginalXHR.prototype;
    window.XMLHttpRequest = PatchedXHR;

    // Extract shortcode specifically scoped to this media element
    function getShortcodeForElement(el) {
        let node = el;
        for (let depth = 0; node && node !== document.body && node !== document.documentElement && depth < 10; depth++) {
            const role = (node.getAttribute && node.getAttribute('role') || '').toLowerCase();
            if (role === 'main') break;

            if (node.tagName && node.tagName.toLowerCase() === 'a') {
                const href = node.getAttribute('href') || '';
                const m = href.match(SHORTCODE_REGEX);
                if (m && m[1]) return m[1];
            }

            if (node.querySelector) {
                // Only inspect a link if this container is tightly scoped (not a giant feed list)
                const links = node.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]');
                if (links.length === 1) {
                    const href = links[0].getAttribute('href') || '';
                    const m = href.match(SHORTCODE_REGEX);
                    if (m && m[1]) return m[1];
                }
                if (links.length > 3) {
                    break;
                }
            }

            node = node.parentElement;
        }

        const pathMatch = window.location.pathname.match(SHORTCODE_REGEX);
        if (pathMatch && pathMatch[1]) return pathMatch[1];
        return null;
    }

    function extractMediaResult(obj, isVideoContext) {
        const { videoUrl, audioUrl } = extractBestVideoFromItem(obj);
        const posterUrl = extractBestPosterFromItem(obj);
        if (isVideoContext) {
            if (videoUrl) return { url: videoUrl, audioUrl: audioUrl || null, posterUrl: posterUrl || null };
            return null;
        }
        if (posterUrl) return { url: posterUrl, audioUrl: null, posterUrl };
        return null;
    }

    // Single-item React object scanner that refuses to blindly grab from multi-item feed arrays
    function searchSingleItemObject(obj, targetCode, isVideoContext, seen = new Set(), depth = 0) {
        if (depth > 8 || !obj || typeof obj !== 'object') return null;
        if (seen.has(obj)) return null;
        seen.add(obj);

        if (Array.isArray(obj)) {
            if (!targetCode) {
                // Only traverse single-item arrays when no shortcode is known
                if (obj.length === 1) {
                    return searchSingleItemObject(obj[0], targetCode, isVideoContext, seen, depth + 1);
                }
                return null;
            }
            // With a known shortcode, only enter matching items
            for (let i = 0; i < obj.length; i++) {
                const item = obj[i];
                if (item && typeof item === 'object') {
                    const itemCode = item.code || item.shortcode || (item.node && (item.node.code || item.node.shortcode));
                    if (itemCode === targetCode) {
                        const res = searchSingleItemObject(item, targetCode, isVideoContext, seen, depth + 1);
                        if (res) return res;
                    }
                }
            }
            return null;
        }

        const objCode = obj.code || obj.shortcode || null;

        // If this object has a DIFFERENT shortcode than the target, skip it entirely
        if (targetCode && objCode && objCode !== targetCode) {
            return null;
        }

        // Direct extraction if object carries media fields
        const direct = extractMediaResult(obj, isVideoContext);
        if (direct) {
            if (!targetCode || !objCode || objCode === targetCode) {
                return direct;
            }
        }

        // Also allow matching inside a `media` or `node` wrapper
        const keys = Object.keys(obj);
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (key === 'return' || key === 'sibling' || key === 'child' || key === '_owner' || key === 'parent' || key === 'stateNode') {
                continue;
            }
            const val = obj[key];
            if (!val || typeof val !== 'object') continue;

            if (LIST_KEYS.has(key) && Array.isArray(val) && !targetCode) {
                continue;
            }
            const nested = searchSingleItemObject(val, targetCode, isVideoContext, seen, depth + 1);
            if (nested) return nested;
        }

        return null;
    }

    function getFiberForElement(el) {
        if (!el) return null;
        const keys = Object.keys(el);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$')) {
                return el[k];
            }
        }
        return null;
    }

    function getPropsForElement(el) {
        if (!el) return null;
        const keys = Object.keys(el);
        for (let i = 0; i < keys.length; i++) {
            if (keys[i].startsWith('__reactProps$')) {
                return el[keys[i]];
            }
        }
        return null;
    }

    function extractMediaFromReact(el, isVideoContext) {
        if (!el) return null;
        const targetCode = getShortcodeForElement(el);

        // Step A: Walk up the element's own React Fiber return chain (up to 30 hops)
        let fiber = getFiberForElement(el);
        for (let hop = 0; fiber && hop < 30; hop++) {
            if (fiber.memoizedProps) {
                const hit = searchSingleItemObject(fiber.memoizedProps, targetCode, isVideoContext);
                if (hit) return hit;
            }
            if (fiber.memoizedState && fiber.memoizedState.memoizedState && typeof fiber.memoizedState.memoizedState === 'object') {
                const hit = searchSingleItemObject(fiber.memoizedState.memoizedState, targetCode, isVideoContext);
                if (hit) return hit;
            }
            fiber = fiber.return;
        }

        // Step B: Exact lookup in indexed media cache by shortcode
        if (targetCode) {
            let cached = mediaByCode.get(targetCode);
            if (!cached) {
                scanSsrScripts();
                cached = mediaByCode.get(targetCode);
            }
            if (cached) {
                if (isVideoContext && cached.videoUrl) {
                    return { url: cached.videoUrl, audioUrl: cached.audioUrl || null, posterUrl: cached.posterUrl || null };
                }
                if (!isVideoContext && cached.posterUrl) {
                    return { url: cached.posterUrl, audioUrl: null, posterUrl: cached.posterUrl };
                }
            }
        }

        // Step C: Limited DOM parent walk (max 6 levels to stay inside the single post/reel card)
        let current = el;
        for (let i = 0; i < 6 && current && current !== document.body; i++) {
            const props = getPropsForElement(current);
            if (props) {
                const hit = searchSingleItemObject(props, targetCode, isVideoContext);
                if (hit) return hit;
            }
            current = current.parentElement;
        }

        return null;
    }

    // Initial passive SSR scan once DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(scanSsrScripts, 300), { once: true });
    } else {
        setTimeout(scanSsrScripts, 300);
    }

    // Handle URL lookup requests from content_script.js
    window.addEventListener('message', (e) => {
        if (!e.data || e.data.type !== 'magic_get_react_url' || !e.data.id) return;
        const id = e.data.id;
        const isVideo = e.data.isVideo !== undefined ? e.data.isVideo : true;
        const el = document.querySelector(`[data-magic-id="${id}"]`);

        let result = null;
        if (el) {
            result = extractMediaFromReact(el, isVideo);
        }

        window.postMessage({
            type: 'magic_response_react_url_' + id,
            url: result ? result.url : null,
            audioUrl: result ? result.audioUrl : null,
            posterUrl: result ? result.posterUrl : null
        }, '*');
    });
})();
