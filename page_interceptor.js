// page_interceptor.js
// Runs in the MAIN page context. Intercepts fetch/XHR and SSR JSON payloads,
// indexes Instagram media by shortcode/pk/poster-asset-key, parses DASH manifests
// namespace-safely, filters out audio-only streams, and provides accurate
// single-item React Fiber extraction so Reels never open the wrong video.

(function () {
    'use strict';
    if (window.__toystallerInterceptorLoaded) return;
    window.__toystallerInterceptorLoaded = true;

    const MAX_RECENT_VIDEOS = 100;
    const LIST_KEYS = new Set(['edges', 'items', 'clips', 'nodes', 'reels_media', 'feed_items', 'suggested_users', 'xdt_api__v1__clips__home__connection_v2']);
    const SHORTCODE_REGEX = /\/(reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/;

    // Structured media caches
    const mediaByCode = new Map();
    const mediaByPk = new Map();
    const mediaByAssetKey = new Map();
    const recentVideos = [];
    const scannedSsrScripts = new WeakSet();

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

    function isAudioOnlyUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const lower = url.toLowerCase();
        if (lower.includes('.m4a') || lower.includes('mime=audio') ||
            lower.includes('heaac') || lower.includes('dash_audio') ||
            lower.includes('_audio')) {
            return true;
        }
        try {
            const parsed = new URL(url);
            const efg = parsed.searchParams.get('efg');
            if (efg) {
                const decoded = atob(efg.replace(/-/g, '+').replace(/_/g, '/')).toLowerCase();
                if ((decoded.includes('audio') || decoded.includes('heaac')) && !decoded.includes('video')) {
                    return true;
                }
            }
        } catch (e) {}
        return false;
    }

    function isVideoUrl(url) {
        if (!isUsableHttpUrl(url)) return false;
        if (isAudioOnlyUrl(url)) return false;
        const lower = url.toLowerCase();
        if (lower.includes('.jpg') || lower.includes('.jpeg') || lower.includes('.png') || lower.includes('.webp') || lower.includes('/image/')) {
            return false;
        }
        return lower.includes('.mp4') || lower.includes('.m4v') || lower.includes('.webm') ||
            lower.includes('/video/') || lower.includes('mime=video') ||
            lower.includes('/v/t50.') || lower.includes('/v/t16.') || lower.includes('/v/t2/') ||
            (lower.includes('cdninstagram.com') && lower.includes('video'));
    }

    function extractAssetKeyFromUrl(urlStr) {
        if (!urlStr || typeof urlStr !== 'string') return null;
        try {
            const pathname = new URL(urlStr).pathname;
            const last = pathname.split('/').pop() || '';
            const stem = last.replace(/\.(jpg|jpeg|png|webp|heic|mp4|m4v|webm)$/i, '');
            if (stem && stem.length >= 10) return stem;
        } catch (e) {}
        return null;
    }

    function getElementsByLocalName(parent, tagName) {
        const direct = parent.getElementsByTagName(tagName);
        if (direct && direct.length > 0) return direct;
        if (parent.getElementsByTagNameNS) {
            return parent.getElementsByTagNameNS('*', tagName);
        }
        return [];
    }

    function parseDashManifest(xmlStr) {
        if (!xmlStr || typeof xmlStr !== 'string' || !xmlStr.includes('<MPD')) {
            return { videoUrl: null, audioUrl: null };
        }
        try {
            const parser = new DOMParser();
            const doc = parser.parseFromString(xmlStr, 'application/xml');
            if (getElementsByLocalName(doc, 'parsererror').length > 0) {
                return { videoUrl: null, audioUrl: null };
            }

            let bestVideo = null;
            let bestVideoScore = -1;
            let bestAudio = null;
            let bestAudioBandwidth = -1;

            const adaptationSets = getElementsByLocalName(doc, 'AdaptationSet');
            for (const set of adaptationSets) {
                const contentType = (set.getAttribute('contentType') || '').toLowerCase();
                const mimeType = (set.getAttribute('mimeType') || '').toLowerCase();
                const isVideoSet = contentType === 'video' || mimeType.startsWith('video/');
                const isAudioSet = contentType === 'audio' || mimeType.startsWith('audio/');

                const reps = getElementsByLocalName(set, 'Representation');
                for (const rep of reps) {
                    const repMime = (rep.getAttribute('mimeType') || mimeType).toLowerCase();
                    const baseEls = getElementsByLocalName(rep, 'BaseURL');
                    const baseEl = baseEls && baseEls.length > 0 ? baseEls[0] : null;
                    const baseUrl = baseEl ? cleanUrl(baseEl.textContent) : '';
                    if (!isUsableHttpUrl(baseUrl)) continue;

                    const bandwidth = parseInt(rep.getAttribute('bandwidth') || '0', 10) || 0;
                    const width = parseInt(rep.getAttribute('width') || '0', 10) || 0;
                    const height = parseInt(rep.getAttribute('height') || '0', 10) || 0;

                    if (isAudioSet || repMime.startsWith('audio/') || isAudioOnlyUrl(baseUrl)) {
                        if (bandwidth >= bestAudioBandwidth) {
                            bestAudioBandwidth = bandwidth;
                            bestAudio = baseUrl;
                        }
                    } else if (isVideoSet || repMime.startsWith('video/')) {
                        const score = (Math.max(width, height) * 1000000) + bandwidth;
                        if (score > bestVideoScore) {
                            bestVideoScore = score;
                            bestVideo = baseUrl;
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

    function collectPosterKeysFromItem(obj) {
        const keys = new Set();
        const addUrl = (u) => {
            const k = extractAssetKeyFromUrl(u);
            if (k) keys.add(k);
        };
        if (obj.image_versions2 && Array.isArray(obj.image_versions2.candidates)) {
            for (const c of obj.image_versions2.candidates) {
                if (c && c.url) addUrl(c.url);
            }
        }
        if (typeof obj.display_url === 'string') addUrl(obj.display_url);
        if (Array.isArray(obj.display_resources)) {
            for (const r of obj.display_resources) {
                if (r && r.src) addUrl(r.src);
            }
        }
        return keys;
    }

    function extractBestVideoFromItem(obj) {
        if (!obj || typeof obj !== 'object') return { videoUrl: null, audioUrl: null };

        let videoUrl = null;
        let audioUrl = null;

        // 1. Progressive video_versions (contains muxed audio + video)
        if (Array.isArray(obj.video_versions) && obj.video_versions.length > 0) {
            const valid = obj.video_versions.filter(v =>
                v && isUsableHttpUrl(v.url) &&
                !v.url.toLowerCase().includes('bytestart') &&
                !isAudioOnlyUrl(v.url)
            );
            if (valid.length > 0) {
                valid.sort((a, b) => ((b.height || 0) * (b.width || 0)) - ((a.height || 0) * (a.width || 0)));
                videoUrl = cleanUrl(valid[0].url);
            }
        }

        // 2. Direct video URL fields
        if (!videoUrl) {
            const directFields = ['video_url', 'videoUrl', 'playback_url', 'progressiveUrl', 'streamingUrl'];
            for (const field of directFields) {
                const candidate = obj[field];
                if (typeof candidate === 'string' && isUsableHttpUrl(candidate) && !isAudioOnlyUrl(candidate)) {
                    videoUrl = cleanUrl(candidate);
                    break;
                }
            }
        }

        // 3. DASH manifest fallback (and optional companion audio extraction)
        const dashStr = obj.video_dash_manifest || (obj.dash_info && obj.dash_info.video_dash_manifest);
        if (typeof dashStr === 'string' && dashStr.includes('<MPD')) {
            const dash = parseDashManifest(dashStr);
            if (!videoUrl && dash.videoUrl && !isAudioOnlyUrl(dash.videoUrl)) {
                videoUrl = dash.videoUrl;
                audioUrl = dash.audioUrl;
            }
        }

        return { videoUrl, audioUrl };
    }

    function recordRecentVideo(videoUrl, audioUrl) {
        if (!videoUrl || videoUrl.toLowerCase().includes('bytestart') || isAudioOnlyUrl(videoUrl)) return;
        const existingIdx = recentVideos.findIndex(v => v.url === videoUrl);
        if (existingIdx !== -1) recentVideos.splice(existingIdx, 1);
        recentVideos.push({ url: videoUrl, audioUrl: audioUrl || null, timestamp: Date.now() });
        if (recentVideos.length > MAX_RECENT_VIDEOS) {
            recentVideos.shift();
        }
    }

    function upsertMediaCache(code, pk, entry, posterKeys) {
        if (!entry.videoUrl && !entry.posterUrl) return;
        const now = Date.now();
        const record = {
            videoUrl: entry.videoUrl || null,
            audioUrl: entry.videoUrl ? (entry.audioUrl || null) : null,
            posterUrl: entry.posterUrl || null,
            updatedAt: now
        };
        if (code) {
            const prev = mediaByCode.get(code) || {};
            mediaByCode.set(code, {
                videoUrl: record.videoUrl || prev.videoUrl || null,
                audioUrl: record.videoUrl ? record.audioUrl : (prev.audioUrl || null),
                posterUrl: record.posterUrl || prev.posterUrl || null,
                updatedAt: now
            });
        }
        if (pk) {
            const key = String(pk);
            const prev = mediaByPk.get(key) || {};
            mediaByPk.set(key, {
                videoUrl: record.videoUrl || prev.videoUrl || null,
                audioUrl: record.videoUrl ? record.audioUrl : (prev.audioUrl || null),
                posterUrl: record.posterUrl || prev.posterUrl || null,
                updatedAt: now
            });
        }
        if (entry.videoUrl && posterKeys && posterKeys.size > 0) {
            for (const assetKey of posterKeys) {
                mediaByAssetKey.set(assetKey, record);
            }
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
                const posterKeys = videoUrl ? collectPosterKeysFromItem(obj) : null;
                if (code || pk || (posterKeys && posterKeys.size > 0)) {
                    upsertMediaCache(code, pk, { videoUrl, audioUrl, posterUrl }, posterKeys);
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

    // Incremental SSR scan using WeakSet so newly streamed Relay JSON scripts are picked up
    function scanSsrScripts() {
        try {
            const scripts = document.querySelectorAll('script[type="application/json"]');
            const found = new Set();
            for (const script of scripts) {
                if (scannedSsrScripts.has(script)) continue;
                scannedSsrScripts.add(script);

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

    function extractUniquePostInfo(scopeEl) {
        if (!scopeEl || !scopeEl.querySelectorAll) return null;
        const links = scopeEl.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], a[href*="/tv/"]');
        const found = new Map();
        for (const a of links) {
            const href = a.getAttribute('href') || '';
            const m = href.match(SHORTCODE_REGEX);
            if (m && m[2]) {
                const kind = m[1] === 'reels' ? 'reel' : m[1];
                if (!found.has(m[2])) {
                    found.set(m[2], `https://www.instagram.com/${kind}/${m[2]}/`);
                }
            }
        }
        if (found.size === 1) {
            const [[code, postUrl]] = found.entries();
            return { code, postUrl };
        }
        return null;
    }

    function getPostInfoForElement(el) {
        if (!el) return { code: null, postUrl: null };

        // 1. Check enclosing carousel slide first
        const slideLi = el.closest ? el.closest('li') : null;
        if (slideLi) {
            const liInfo = extractUniquePostInfo(slideLi);
            if (liInfo) return liInfo;
        }

        // 2. Check enclosing article or modal dialog (handles multiple links sharing the same shortcode)
        const postContainer = el.closest ? el.closest('article, [role="dialog"]') : null;
        if (postContainer) {
            const postInfo = extractUniquePostInfo(postContainer);
            if (postInfo) return postInfo;
        }

        // 3. Walk up ancestors (up to 12 levels, stopping before [role="main"])
        let node = el;
        for (let depth = 0; node && node !== document.body && node !== document.documentElement && depth < 12; depth++) {
            const role = (node.getAttribute && node.getAttribute('role') || '').toLowerCase();
            if (role === 'main') break;

            if (node.tagName && node.tagName.toLowerCase() === 'a') {
                const href = node.getAttribute('href') || '';
                const m = href.match(SHORTCODE_REGEX);
                if (m && m[2]) {
                    const kind = m[1] === 'reels' ? 'reel' : m[1];
                    return { code: m[2], postUrl: `https://www.instagram.com/${kind}/${m[2]}/` };
                }
            }

            const info = extractUniquePostInfo(node);
            if (info) return info;

            node = node.parentElement;
        }

        // 4. Fallback to current URL path
        const pathMatch = window.location.pathname.match(SHORTCODE_REGEX);
        if (pathMatch && pathMatch[2]) {
            const kind = pathMatch[1] === 'reels' ? 'reel' : pathMatch[1];
            return { code: pathMatch[2], postUrl: `https://www.instagram.com/${kind}/${pathMatch[2]}/` };
        }

        return { code: null, postUrl: null };
    }

    function findNearbyPosterAssetKeys(el) {
        const keys = new Set();
        const addUrl = (u) => {
            const k = extractAssetKeyFromUrl(u);
            if (k) keys.add(k);
        };

        if (el.getAttribute) {
            const p = el.getAttribute('poster');
            if (p) addUrl(p);
        }

        const scope = el.closest ? (el.closest('li, article, [role="dialog"]') || el.parentElement) : el.parentElement;
        if (scope && scope.querySelectorAll) {
            const elRect = el.getBoundingClientRect();
            const imgs = scope.querySelectorAll('img');
            for (const img of imgs) {
                const iRect = img.getBoundingClientRect();
                if (iRect.width < 100 || iRect.height < 100) continue;
                // Only match imgs roughly overlapping this video element
                if (elRect.width > 0 && elRect.height > 0) {
                    const interW = Math.min(elRect.right, iRect.right) - Math.max(elRect.left, iRect.left);
                    const interH = Math.min(elRect.bottom, iRect.bottom) - Math.max(elRect.top, iRect.top);
                    if (interW <= 0 || interH <= 0) continue;
                }
                if (img.currentSrc) addUrl(img.currentSrc);
                if (img.src) addUrl(img.src);
            }
        }
        return keys;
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

    function searchSingleItemObject(obj, targetCode, isVideoContext, seen = new Set(), depth = 0) {
        if (depth > 8 || !obj || typeof obj !== 'object') return null;
        if (seen.has(obj)) return null;
        seen.add(obj);

        if (Array.isArray(obj)) {
            if (!targetCode) {
                if (obj.length === 1) {
                    return searchSingleItemObject(obj[0], targetCode, isVideoContext, seen, depth + 1);
                }
                return null;
            }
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

        if (targetCode && objCode && objCode !== targetCode) {
            return null;
        }

        const direct = extractMediaResult(obj, isVideoContext);
        if (direct) {
            if (!targetCode || !objCode || objCode === targetCode) {
                return direct;
            }
        }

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
            // Support direct single-item wrappers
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
        if (!el) return { url: null, audioUrl: null, posterUrl: null, postUrl: null };
        const { code: targetCode, postUrl } = getPostInfoForElement(el);

        // Step A: Walk up the element's own React Fiber return chain (up to 30 hops)
        let fiber = getFiberForElement(el);
        for (let hop = 0; fiber && hop < 30; hop++) {
            if (fiber.memoizedProps) {
                const hit = searchSingleItemObject(fiber.memoizedProps, targetCode, isVideoContext);
                if (hit) return { ...hit, postUrl };
            }
            if (fiber.memoizedState && fiber.memoizedState.memoizedState && typeof fiber.memoizedState.memoizedState === 'object') {
                const hit = searchSingleItemObject(fiber.memoizedState.memoizedState, targetCode, isVideoContext);
                if (hit) return { ...hit, postUrl };
            }
            fiber = fiber.return;
        }

        // Step B: Incremental SSR scan + exact lookup in mediaByCode
        if (targetCode) {
            let cached = mediaByCode.get(targetCode);
            if (!cached) {
                scanSsrScripts();
                cached = mediaByCode.get(targetCode);
            }
            if (cached) {
                if (isVideoContext && cached.videoUrl) {
                    return { url: cached.videoUrl, audioUrl: cached.audioUrl || null, posterUrl: cached.posterUrl || null, postUrl };
                }
                if (!isVideoContext && cached.posterUrl) {
                    return { url: cached.posterUrl, audioUrl: null, posterUrl: cached.posterUrl, postUrl };
                }
            }
        }

        // Step C: Match video via nearby poster image asset key
        if (isVideoContext) {
            scanSsrScripts();
            const posterKeys = findNearbyPosterAssetKeys(el);
            for (const assetKey of posterKeys) {
                const cachedByAsset = mediaByAssetKey.get(assetKey);
                if (cachedByAsset && cachedByAsset.videoUrl) {
                    return {
                        url: cachedByAsset.videoUrl,
                        audioUrl: cachedByAsset.audioUrl || null,
                        posterUrl: cachedByAsset.posterUrl || null,
                        postUrl
                    };
                }
            }
        }

        // Step D: Limited DOM parent walk (max 6 levels)
        let current = el;
        for (let i = 0; i < 6 && current && current !== document.body; i++) {
            const props = getPropsForElement(current);
            if (props) {
                const hit = searchSingleItemObject(props, targetCode, isVideoContext);
                if (hit) return { ...hit, postUrl };
            }
            current = current.parentElement;
        }

        return { url: null, audioUrl: null, posterUrl: null, postUrl };
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(scanSsrScripts, 300), { once: true });
    } else {
        setTimeout(scanSsrScripts, 300);
    }

    window.addEventListener('message', (e) => {
        if (!e.data || e.data.type !== 'magic_get_react_url' || !e.data.id) return;
        const id = e.data.id;
        const isVideo = e.data.isVideo !== undefined ? e.data.isVideo : true;
        const el = document.querySelector(`[data-magic-id="${id}"]`);

        const result = el
            ? extractMediaFromReact(el, isVideo)
            : { url: null, audioUrl: null, posterUrl: null, postUrl: null };

        window.postMessage({
            type: 'magic_response_react_url_' + id,
            url: result.url || null,
            audioUrl: result.audioUrl || null,
            posterUrl: result.posterUrl || null,
            postUrl: result.postUrl || null
        }, '*');
    });
})();
