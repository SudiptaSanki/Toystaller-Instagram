window.ToystallerPlatforms = window.ToystallerPlatforms || {};

(function() {
    // ============================================================
    // Instagram Section Route Map (v2.0)
    // ============================================================
    //
    // URL Pattern                                    -> Section
    // --------------------------------------------------------------
    // [Any URL when dialog open]                     -> modal
    // /                                              -> feed
    // /reels/ or /reel/<id>/                         -> reels
    // /stories/<username>/<id>/                      -> stories
    // /direct/ or /direct/inbox/ or /direct/t/<id>/  -> direct
    // /explore/ or /explore/tags/<tag>/              -> explore
    // /p/<shortcode>/ or /tv/<id>/                   -> post_standalone
    // /<username>/                                   -> profile_posts
    // /<username>/reels/                             -> profile_reels
    // /<username>/tagged/                            -> profile_tagged
    // /<username>/saved/                             -> profile_saved
    // /<username>/reposts/                           -> profile_reposts
    // /<username>/channels/                          -> profile_channels
    // /<username>/followers/ or /following/          -> profile_social
    // /accounts/*, /nametag/, /session/login/        -> settings (ignored)
    // ============================================================

    let activeReelCache = { timestamp: 0, video: null };

    const instagramPlatform = {
        name: 'instagram',
        version: 'v2.0',
        specialization: 'Per-page Instagram media extraction and embedded viewer for Profile Grids, Reels, Stories, Feed, DMs, Explore, Modals, and Standalone Posts.',

        // --- Shared Modal Helper ---
        getVisibleLargeDialogs() {
            const dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
            const visible = [];
            for (const d of dialogs) {
                if (!d.isConnected) continue;
                const style = window.getComputedStyle(d);
                if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
                const rect = d.getBoundingClientRect();
                if (rect.width > window.innerWidth * 0.4 && rect.height > window.innerHeight * 0.4) {
                    visible.push(d);
                }
            }
            return visible;
        },

        // --- Active Reel Picker (single centered video only) ---
        getActiveReelVideo() {
            const now = Date.now();
            if (now - activeReelCache.timestamp < 50 && activeReelCache.video && activeReelCache.video.isConnected) {
                return activeReelCache.video;
            }

            const videos = document.querySelectorAll('video');
            const viewportCenterY = window.innerHeight / 2;
            let bestVideo = null;
            let bestDistance = Infinity;

            for (const v of videos) {
                if (!v.isConnected) continue;
                const rect = v.getBoundingClientRect();
                if (rect.width < 180 || rect.height < 250) continue;

                const visTop = Math.max(rect.top, 0);
                const visBottom = Math.min(rect.bottom, window.innerHeight);
                const visHeight = Math.max(0, visBottom - visTop);
                if (visHeight < rect.height * 0.35) continue;

                const centerY = rect.top + rect.height / 2;
                const dist = Math.abs(centerY - viewportCenterY);
                if (dist < bestDistance) {
                    bestDistance = dist;
                    bestVideo = v;
                }
            }

            activeReelCache = { timestamp: now, video: bestVideo };
            return bestVideo;
        },

        // --- Route & Section Detection ---
        getSection() {
            const path = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';

            if (this.hasActiveModal()) return 'modal';

            if (path === '/' || path === '') return 'feed';
            if (path.startsWith('/reels') || path.startsWith('/reel/')) return 'reels';
            if (path.startsWith('/stories/')) return 'stories';
            if (path.startsWith('/direct/')) return 'direct';
            if (path.startsWith('/explore/')) return 'explore';
            if (path.startsWith('/p/') || path.startsWith('/tv/')) return 'post_standalone';

            if (path.startsWith('/accounts/') || path.startsWith('/nametag') ||
                path.startsWith('/session/') || path.startsWith('/emails/') ||
                path.startsWith('/legal/') || path.startsWith('/about/') ||
                path.startsWith('/developer/') || path.startsWith('/web/')) {
                return 'settings';
            }

            const segments = path.split('/').filter(Boolean);
            if (segments.length >= 2) {
                const tab = segments[1];
                if (tab === 'reels')    return 'profile_reels';
                if (tab === 'tagged')   return 'profile_tagged';
                if (tab === 'saved')    return 'profile_saved';
                if (tab === 'reposts')  return 'profile_reposts';
                if (tab === 'channels') return 'profile_channels';
                if (tab === 'followers' || tab === 'following' || tab === 'mutualfollowers') {
                    return 'profile_social';
                }
                if (tab === 'guides')   return 'profile_guides';
            }

            return 'profile_posts';
        },

        isProfileSection(section) {
            return section && section.startsWith('profile_');
        },

        isProfileGridSection(section) {
            return ['profile_posts', 'profile_reels', 'profile_tagged', 'profile_reposts', 'profile_saved'].includes(section);
        },

        // --- Poster-over-Video Dedup Helper ---
        isPosterForVisibleVideo(img) {
            if (!img || img.tagName.toLowerCase() !== 'img') return false;
            const imgRect = img.getBoundingClientRect();
            const imgArea = imgRect.width * imgRect.height;
            if (imgArea <= 0) return false;

            const container = img.closest('li, article, [role="dialog"]') ||
                (img.parentElement && img.parentElement.parentElement);
            if (!container) return false;

            const videos = container.querySelectorAll('video');
            for (const v of videos) {
                if (!v.isConnected) continue;
                const vRect = v.getBoundingClientRect();
                if (vRect.width < 100 || vRect.height < 100) continue;
                const vArea = vRect.width * vRect.height;

                const interLeft = Math.max(imgRect.left, vRect.left);
                const interTop = Math.max(imgRect.top, vRect.top);
                const interRight = Math.min(imgRect.right, vRect.right);
                const interBottom = Math.min(imgRect.bottom, vRect.bottom);
                const interW = interRight - interLeft;
                const interH = interBottom - interTop;
                if (interW <= 0 || interH <= 0) continue;

                const interArea = interW * interH;
                if (interArea / Math.min(imgArea, vArea) >= 0.45) {
                    return true;
                }
            }
            return false;
        },

        // --- Corner Placement Config Per Section ---
        getPlatformConfig() {
            const section = this.getSection();

            if (section === 'modal') {
                return { preferredCorners: ['top-left', 'bottom-left', 'top-right'], padding: 14 };
            }
            if (section === 'feed') {
                return { preferredCorners: ['top-left'], padding: 12, lockCorner: true };
            }
            if (section === 'reels') {
                return { preferredCorners: ['top-left'], padding: 14, lockCorner: true };
            }
            if (section === 'stories') {
                return { preferredCorners: ['top-left'], padding: 16, topOffset: 48, lockCorner: true };
            }
            if (section === 'direct') {
                return { preferredCorners: ['top-left', 'top-right'], padding: 8 };
            }
            if (section === 'explore') {
                return { preferredCorners: ['top-right', 'top-left', 'bottom-right'], padding: 6 };
            }
            if (section === 'post_standalone') {
                return { preferredCorners: ['top-left', 'bottom-left', 'top-right'], padding: 12 };
            }
            if (this.isProfileGridSection(section)) {
                return { preferredCorners: ['top-right', 'top-left', 'bottom-right'], padding: 8 };
            }
            return { preferredCorners: ['top-left', 'bottom-left', 'top-right'], padding: 12 };
        },

        // --- Modal Detection ---
        hasActiveModal() {
            return this.getVisibleLargeDialogs().length > 0;
        },

        getActiveModal() {
            const dialogs = this.getVisibleLargeDialogs();
            return dialogs.length > 0 ? dialogs[dialogs.length - 1] : null;
        },

        isInsideModal(media) {
            if (!media) return false;
            const dialogs = this.getVisibleLargeDialogs();
            for (const d of dialogs) {
                if (d.contains(media)) return true;
            }
            return false;
        },

        getHoverHost(media) {
            if (!media) return null;
            const section = this.getSection();
            const mediaRect = media.getBoundingClientRect();

            // On Reels, walk up at most 5 parents matching the video frame closely
            // so we never bind hover to the full-viewport snap-scroll container.
            if (section === 'reels') {
                if (mediaRect.width === 0 || mediaRect.height === 0) return media;
                let host = media;
                let node = media.parentElement;
                for (let depth = 0; node && depth < 5; depth++, node = node.parentElement) {
                    const rect = node.getBoundingClientRect();
                    if (rect.width < 40 || rect.height < 40) break;
                    const wRatio = rect.width / mediaRect.width;
                    const hRatio = rect.height / mediaRect.height;
                    if (wRatio >= 0.85 && wRatio <= 1.25 && hRatio >= 0.85 && hRatio <= 1.25) {
                        host = node;
                    } else {
                        break;
                    }
                }
                return host;
            }

            const aagv = media.closest('div._aagv');
            if (aagv) return aagv;

            const li = media.closest('li');
            if (li && mediaRect.width > 0 && mediaRect.height > 0) {
                const liRect = li.getBoundingClientRect();
                if (liRect.width <= mediaRect.width * 1.6 && liRect.height <= mediaRect.height * 1.6) {
                    return li;
                }
            }

            return null;
        },

        // --- Thumbnail / Eligibility Filter (per section) ---
        isThumbnail(media) {
            if (!media) return true;
            const tagName = media.tagName.toLowerCase();
            const rect = media.getBoundingClientRect();
            const naturalW = media.naturalWidth || media.width || rect.width;
            const naturalH = media.naturalHeight || media.height || rect.height;

            const section = this.getSection();

            if (section === 'settings' || section === 'profile_social' || section === 'profile_guides') {
                return true;
            }

            if (section === 'modal') {
                if (!this.isInsideModal(media)) return true;

                if (rect.width < 90 || rect.height < 90) return true;
                if (naturalW < 90 || naturalH < 90) return true;
                if (tagName === 'img' && this.isPosterForVisibleVideo(media)) return true;

                const inComments = media.closest('ul:not([class*="carousel" i]), [aria-label*="comment" i], [role="log"]');
                if (inComments) {
                    const isCarouselSlide = media.closest('li[tabindex], li[class*="carousel" i], ul > li:only-child');
                    if (!isCarouselSlide && rect.width < 200) return true;
                }

                const role = (media.getAttribute('role') || '').toLowerCase();
                if ((role === 'presentation' || role === 'none') && rect.width < 150) {
                    return true;
                }

                return false;
            }

            if (section === 'profile_posts') {
                const isHeaderAvatar = media.closest('header');
                if (isHeaderAvatar) {
                    return rect.width < 60 || naturalW < 60;
                }
                if (media.closest('[role="menu"], [aria-label*="highlight" i]')) return true;
                if (media.closest('a[href^="/p/"], a[href^="/reel/"], article')) {
                    return rect.width < 80 || rect.height < 80;
                }
                return rect.width < 120 || rect.height < 120;
            }

            if (section === 'profile_reels') {
                const isHeaderAvatar = media.closest('header');
                if (isHeaderAvatar) {
                    return rect.width < 60 || naturalW < 60;
                }
                if (media.closest('[role="menu"], [aria-label*="highlight" i]')) return true;
                if (media.closest('a[href^="/reel/"], a[href^="/p/"], article')) {
                    return rect.width < 80 || rect.height < 80;
                }
                if (tagName === 'video') {
                    return rect.width < 80 || rect.height < 80;
                }
                return rect.width < 120 || rect.height < 120;
            }

            if (section === 'profile_tagged' || section === 'profile_reposts') {
                const isHeaderAvatar = media.closest('header');
                if (isHeaderAvatar) {
                    return rect.width < 60 || naturalW < 60;
                }
                if (media.closest('[role="menu"], [aria-label*="highlight" i]')) return true;
                if (media.closest('a[href^="/p/"], a[href^="/reel/"], article')) {
                    return rect.width < 80 || rect.height < 80;
                }
                return rect.width < 120 || rect.height < 120;
            }

            if (section === 'profile_saved') {
                const isHeaderAvatar = media.closest('header');
                if (isHeaderAvatar) {
                    return rect.width < 60 || naturalW < 60;
                }
                if (media.closest('[role="menu"], [aria-label*="highlight" i]')) return true;
                if (media.closest('a[href^="/p/"], a[href^="/reel/"], a[href*="/saved/"], article')) {
                    return rect.width < 80 || rect.height < 80;
                }
                return rect.width < 120 || rect.height < 120;
            }

            if (section === 'profile_channels') {
                const isHeaderAvatar = media.closest('header');
                if (isHeaderAvatar) {
                    return rect.width < 60 || naturalW < 60;
                }
                if (rect.width < 150 || rect.height < 120) return true;
                const style = window.getComputedStyle(media);
                if (style.borderRadius && (style.borderRadius.includes('50%') || parseInt(style.borderRadius, 10) > 30)) {
                    if (rect.width < 80) return true;
                }
                return false;
            }

            // REELS PAGE (/reels/, /reel/<id>/): strictly one overlay on the active centered video
            if (section === 'reels') {
                if (tagName !== 'video') return true;
                return media !== this.getActiveReelVideo();
            }

            if (section === 'feed') {
                if (media.closest('[role="menu"], [aria-label*="stories" i], header')) return true;
                if (rect.width < 80 || rect.height < 80) return true;
                if (tagName === 'img' && this.isPosterForVisibleVideo(media)) return true;
                if (media.closest('article')) {
                    return rect.width < 150;
                }
                return rect.width < 150 || rect.height < 150;
            }

            if (section === 'post_standalone') {
                if (rect.width < 80 || rect.height < 80) return true;
                if (naturalW < 80 || naturalH < 80) return true;
                if (tagName === 'img' && this.isPosterForVisibleVideo(media)) return true;
                const inComments = media.closest('ul:not([class*="carousel" i]), [aria-label*="comment" i], [role="log"]');
                if (inComments) {
                    const isCarouselSlide = media.closest('li[tabindex], li[class*="carousel" i], ul > li:only-child');
                    if (!isCarouselSlide && rect.width < 200) return true;
                }
                if (media.closest('article')) {
                    return rect.width < 150;
                }
                return rect.width < 150 || rect.height < 150;
            }

            if (section === 'stories') {
                const screenCenterX = window.innerWidth / 2;
                const isCentered = rect.left <= screenCenterX && rect.right >= screenCenterX;
                if (!isCentered) return true;
                if (rect.width < 200) return true;
                if (tagName === 'img' && this.isPosterForVisibleVideo(media)) return true;
                return false;
            }

            if (section === 'direct') {
                if (rect.width < 150 || rect.height < 120) return true;
                if (media.closest('[role="list"], [role="listbox"], [role="navigation"]')) return true;
                const style = window.getComputedStyle(media);
                if (style.borderRadius && (style.borderRadius.includes('50%') || parseInt(style.borderRadius, 10) > 30)) return true;
                if (tagName === 'img' && this.isPosterForVisibleVideo(media)) return true;
                return false;
            }

            if (section === 'explore') {
                if (rect.width < 80 || rect.height < 80) return true;
                if (media.closest('a[href^="/p/"], a[href^="/reel/"], article')) {
                    return false;
                }
                return rect.width < 120 || rect.height < 120;
            }

            if (tagName === 'img' && this.isPosterForVisibleVideo(media)) return true;
            if (naturalW >= 150 && naturalH >= 150 && rect.width >= 100 && rect.height >= 100) return false;
            return true;
        },

        // --- Button Scale Per Section ---
        getButtonScale(media) {
            const section = this.getSection();
            if (section === 'modal')           return 1.0;
            if (section === 'reels')           return 1.0;
            if (section === 'post_standalone') return 1.0;
            if (section === 'stories')         return 1.0;
            if (section === 'direct')          return 0.85;
            if (section === 'explore')         return 0.85;

            if (this.isProfileSection(section)) {
                return media.closest('header') ? 0.85 : 0.9;
            }

            const rect = media.getBoundingClientRect();
            const minSide = Math.min(rect.width, rect.height);
            if (minSide < 180) return 0.75;
            if (minSide < 280) return 0.85;
            return 1.0;
        },

        // --- React Fiber Extraction ---
        useDirectDownload: false,
        useReactThumbnail: true,

        isInternalUrl(url) {
            const lower = (url || '').toLowerCase();
            return lower.includes('//www.instagram.com') || lower.includes('//instagram.com');
        },

        shouldSkipReactValue(val) {
            const lowerVal = (val || '').toLowerCase();
            return lowerVal.includes('//www.instagram.com') || lowerVal.includes('//instagram.com');
        },

        looksLikeReactImage(val, key) {
            const lowerVal = (val || '').toLowerCase();
            const lowerKey = (key || '').toLowerCase();
            return (
                lowerKey.includes('image') ||
                lowerKey.includes('thumbnail') ||
                lowerKey.includes('cover') ||
                lowerKey.includes('display_url') ||
                lowerVal.includes('.jpg') ||
                lowerVal.includes('.png') ||
                lowerVal.includes('.webp') ||
                lowerVal.includes('.heic') ||
                lowerVal.includes('/image/') ||
                (lowerVal.includes('cdninstagram.com') && !lowerVal.includes('video'))
            );
        },

        looksLikeReactVideo(val) {
            const lowerVal = (val || '').toLowerCase();
            return (lowerVal.includes('cdninstagram.com') && lowerVal.includes('video')) || lowerVal.includes('.mp4');
        },

        extractPriorityReactUrl(val, isVideoContext) {
            if (!val || typeof val !== 'object') return null;

            if (isVideoContext) {
                if (Array.isArray(val.video_versions) && val.video_versions.length > 0) {
                    const valid = val.video_versions.filter(v => v && typeof v.url === 'string' && !v.url.startsWith('blob:'));
                    if (valid.length > 0) {
                        valid.sort((a, b) => (b.height || 0) - (a.height || 0));
                        return valid[0].url;
                    }
                }
                if (typeof val.video_url === 'string' && val.video_url.startsWith('http') && !val.video_url.includes('blob:')) {
                    return val.video_url;
                }
                if (typeof val.videoUrl === 'string' && val.videoUrl.startsWith('http') && !val.videoUrl.includes('blob:')) {
                    return val.videoUrl;
                }
                if (typeof val.playback_url === 'string' && val.playback_url.startsWith('http') && !val.playback_url.includes('blob:')) {
                    return val.playback_url;
                }
                if (typeof val.progressiveUrl === 'string' && val.progressiveUrl.startsWith('http')) {
                    return val.progressiveUrl;
                }
                if (typeof val.streamingUrl === 'string' && val.streamingUrl.startsWith('http')) {
                    return val.streamingUrl;
                }
            } else {
                if (val.image_versions2 && Array.isArray(val.image_versions2.candidates) && val.image_versions2.candidates.length > 0) {
                    const valid = val.image_versions2.candidates.filter(c => c && typeof c.url === 'string' && !c.url.startsWith('blob:'));
                    if (valid.length > 0) {
                        valid.sort((a, b) => (b.width || 0) - (a.width || 0));
                        return valid[0].url;
                    }
                }
                if (typeof val.display_url === 'string' && val.display_url.startsWith('http') && !val.display_url.includes('blob:')) {
                    return val.display_url;
                }
                if (Array.isArray(val.display_resources) && val.display_resources.length > 0) {
                    const valid = val.display_resources.filter(r => r && typeof r.src === 'string' && !r.src.startsWith('blob:'));
                    if (valid.length > 0) {
                        valid.sort((a, b) => (b.config_width || 0) - (a.config_width || 0));
                        return valid[0].src;
                    }
                }
                if (Array.isArray(val.candidates) && val.candidates.length > 0) {
                    const valid = val.candidates.filter(c => c && typeof c.url === 'string' && !c.url.startsWith('blob:'));
                    if (valid.length > 0) {
                        valid.sort((a, b) => (b.width || 0) - (a.width || 0));
                        return valid[0].url;
                    }
                }
            }
            return null;
        },

        filterBackgroundUrls(candidates) {
            return (candidates || []).filter(u => {
                const lower = (u || '').toLowerCase();
                if (lower.includes('/image/') || lower.includes('.jpg') || lower.includes('.jpeg') || lower.includes('.png') || lower.includes('.webp')) {
                    return false;
                }
                return lower.includes('cdninstagram.com') || lower.includes('fbcdn.net') || lower.includes('.mp4');
            });
        },

        extractVideoUrlFromDOM() {
            return null;
        }
    };

    window.ToystallerPlatforms['instagram'] = instagramPlatform;
    window.ToystallerPlatform = instagramPlatform;
    window.ToystallerActivePlatform = instagramPlatform;
})();
