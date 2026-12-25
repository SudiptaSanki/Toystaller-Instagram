// player.js
// Toystaller: Instagram Edition embedded media viewer.
// Supports HD videos/reels and photos, 90-degree rotation with upright horizontal controls,
// rotation-aware fullscreen scaling, optional DASH audio sync, and direct downloads.

(function () {
    'use strict';

    const params = new URLSearchParams(window.location.search);
    const mediaUrl = params.get('url');
    const explicitType = (params.get('type') || '').toLowerCase();
    const audioUrl = params.get('audio');
    const posterUrl = params.get('poster');
    const postUrl = params.get('postUrl');
    const missing = params.get('missing') === '1';

    const playerStage = document.getElementById('playerStage');
    const videoPlayer = document.getElementById('videoPlayer');
    const audioPlayer = document.getElementById('audioPlayer');
    const imageViewer = document.getElementById('imageViewer');
    const controlsBar = document.getElementById('controlsBar');
    const videoSeekRow = document.getElementById('videoSeekRow');
    const videoControlsRow = document.getElementById('videoControlsRow');
    const imageControlsRow = document.getElementById('imageControlsRow');
    const errorPanel = document.getElementById('errorPanel');
    const errorPoster = document.getElementById('errorPoster');
    const errorTitle = document.getElementById('errorTitle');
    const errorMessage = document.getElementById('errorMessage');
    const errorOpenPostBtn = document.getElementById('errorOpenPostBtn');
    const errorDlBtn = document.getElementById('errorDlBtn');
    const errorDirectLink = document.getElementById('errorDirectLink');
    const unmuteBanner = document.getElementById('unmuteBanner');

    // Header buttons
    const rotateLeftBtn = document.getElementById('rotateLeftBtn');
    const rotateRightBtn = document.getElementById('rotateRightBtn');
    const resetRotateBtn = document.getElementById('resetRotateBtn');
    const resetRotateLabel = document.getElementById('resetRotateLabel');
    const fullscreenBtn = document.getElementById('fullscreenBtn');
    const fullscreenLabel = document.getElementById('fullscreenLabel');
    const fullscreenIcon = document.getElementById('fullscreenIcon');
    const dlBtn = document.getElementById('dlBtn');
    const dlBtnLabel = document.getElementById('dlBtnLabel');
    const dlAudioBtn = document.getElementById('dlAudioBtn');
    const copyBtn = document.getElementById('copyBtn');

    // Video controls
    const seekBar = document.getElementById('seekBar');
    const playPauseBtn = document.getElementById('playPauseBtn');
    const playPauseIcon = document.getElementById('playPauseIcon');
    const muteBtn = document.getElementById('muteBtn');
    const muteIcon = document.getElementById('muteIcon');
    const volumeBar = document.getElementById('volumeBar');
    const timeDisplay = document.getElementById('timeDisplay');
    const speedBtn = document.getElementById('speedBtn');
    const stageRotateLeftBtn = document.getElementById('stageRotateLeftBtn');
    const stageRotateRightBtn = document.getElementById('stageRotateRightBtn');
    const stageResetRotateBtn = document.getElementById('stageResetRotateBtn');
    const stageFullscreenBtn = document.getElementById('stageFullscreenBtn');
    const stageFullscreenIcon = document.getElementById('stageFullscreenIcon');

    // Image controls
    const zoomOutBtn = document.getElementById('zoomOutBtn');
    const zoomInBtn = document.getElementById('zoomInBtn');
    const zoomLabel = document.getElementById('zoomLabel');
    const imgRotateLeftBtn = document.getElementById('imgRotateLeftBtn');
    const imgRotateRightBtn = document.getElementById('imgRotateRightBtn');
    const imgResetRotateBtn = document.getElementById('imgResetRotateBtn');
    const imgFullscreenBtn = document.getElementById('imgFullscreenBtn');
    const imgFullscreenIcon = document.getElementById('imgFullscreenIcon');

    // Footer & Toast
    const resText = document.getElementById('resolutionText');
    const qualityPill = document.getElementById('qualityPill');
    const rotationStatus = document.getElementById('rotationStatus');
    const audioSep = document.getElementById('audioSep');
    const audioStatusText = document.getElementById('audioStatusText');
    const shortcutHint = document.getElementById('shortcutHint');
    const statusToast = document.getElementById('statusToast');
    const statusToastText = document.getElementById('statusToastText');

    // Missing video stream from Home Feed: show clear prompt to open Reel directly
    if (missing || !mediaUrl) {
        if (missing) {
            videoPlayer.style.display = 'none';
            imageViewer.style.display = 'none';
            controlsBar.style.display = 'none';
            unmuteBanner.style.display = 'none';
            rotateLeftBtn.style.display = 'none';
            rotateRightBtn.style.display = 'none';
            resetRotateBtn.style.display = 'none';
            fullscreenBtn.style.display = 'none';
            dlBtn.style.display = 'none';
            dlAudioBtn.style.display = 'none';
            copyBtn.style.display = 'none';

            if (posterUrl && errorPoster) {
                errorPoster.src = posterUrl;
                errorPoster.style.display = 'block';
            }
            if (errorTitle) {
                errorTitle.textContent = 'Open this Reel directly to watch and download';
            }
            if (errorMessage) {
                errorMessage.textContent = postUrl
                    ? 'Instagram did not expose the full video stream on the Home Feed for this Reel. Open the Reel on its own page, then click the Toystaller button there to load the HD video.'
                    : 'Instagram did not expose the full video stream on the Home Feed for this Reel. Click the Reel on Instagram to open its own page, then click the Toystaller button there to load the HD video.';
            }
            if (errorOpenPostBtn && postUrl) {
                errorOpenPostBtn.href = postUrl;
                errorOpenPostBtn.style.display = 'inline-flex';
            }
            if (errorDlBtn) errorDlBtn.style.display = 'none';
            if (errorDirectLink) errorDirectLink.style.display = 'none';
            if (errorPanel) errorPanel.style.display = 'flex';
            if (resText) {
                resText.textContent = 'Open Reel page to load video';
                resText.style.color = '#d8dbe0';
            }
            if (qualityPill) qualityPill.style.display = 'none';
            if (rotationStatus) rotationStatus.style.display = 'none';
            if (audioSep) audioSep.style.display = 'none';
            if (audioStatusText) audioStatusText.style.display = 'none';
            if (shortcutHint) shortcutHint.textContent = 'Home Feed did not include a direct video stream';
            return;
        }

        document.body.innerHTML = `
            <div style="color:#e4e6eb;font-family:sans-serif;text-align:center;margin-top:28vh;padding:0 20px;">
                <h2 style="margin-bottom:10px;">No media link specified</h2>
                <p style="color:#8a8d91;font-size:14px;">Close this tab and click a Toystaller button on an Instagram post, reel, story, or profile item.</p>
            </div>
        `;
        return;
    }

    const lowerUrl = mediaUrl.toLowerCase();
    const looksLikeImage = /\.(jpg|jpeg|png|gif|webp|bmp|heic)(\?|$)/i.test(lowerUrl);
    const isVideo = explicitType === 'video' || (explicitType !== 'image' && !looksLikeImage && (
        lowerUrl.includes('.mp4') ||
        lowerUrl.includes('.m4v') ||
        lowerUrl.includes('.webm') ||
        lowerUrl.includes('/video/') ||
        lowerUrl.includes('mime=video') ||
        lowerUrl.includes('/v/t50.') ||
        lowerUrl.includes('/v/t16.') ||
        lowerUrl.includes('/v/t2/')
    ));

    const activeMediaEl = isVideo ? videoPlayer : imageViewer;

    // Viewer state
    let rotation = 0;
    const zoomLevels = [1, 1.5, 2, 3];
    let zoomIndex = 0;
    const speedLevels = [0.5, 1, 1.25, 1.5, 2];
    let speedIndex = 1;
    let isSeeking = false;
    let toastTimer = null;
    let hideControlsTimer = null;

    const SVG_PLAY = '<polygon points="5 3 19 12 5 21 5 3"></polygon>';
    const SVG_PAUSE = '<rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect>';
    const SVG_VOLUME_ON = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
    const SVG_VOLUME_OFF = '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><line x1="23" y1="9" x2="17" y2="15"></line><line x1="17" y1="9" x2="23" y2="15"></line>';
    const SVG_EXPAND = '<polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line>';
    const SVG_COMPRESS = '<polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line>';

    function showToast(msg, duration = 2400) {
        if (!statusToast || !statusToastText) return;
        statusToastText.textContent = msg;
        statusToast.style.display = 'flex';
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            statusToast.style.display = 'none';
        }, duration);
    }

    function formatTime(seconds) {
        if (!isFinite(seconds) || seconds < 0) return '0:00';
        const total = Math.floor(seconds);
        const h = Math.floor(total / 3600);
        const m = Math.floor((total % 3600) / 60);
        const s = total % 60;
        if (h > 0) {
            return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        return `${m}:${String(s).padStart(2, '0')}`;
    }

    function normalizeAngle(deg) {
        return ((deg % 360) + 360) % 360;
    }

    function getNaturalDimensions() {
        if (isVideo) {
            return { w: videoPlayer.videoWidth || 0, h: videoPlayer.videoHeight || 0 };
        }
        return { w: imageViewer.naturalWidth || 0, h: imageViewer.naturalHeight || 0 };
    }

    function updateRotationUI() {
        const angle = normalizeAngle(rotation);
        const isRotated = angle !== 0;

        rotationStatus.textContent = `Rotation: ${angle}°`;
        resetRotateLabel.textContent = `${angle}°`;
        stageResetRotateBtn.textContent = `${angle}°`;
        imgResetRotateBtn.textContent = `${angle}°`;

        if (isRotated) {
            rotationStatus.classList.add('rotation-active');
            resetRotateBtn.classList.remove('btn-secondary');
            resetRotateBtn.classList.add('btn-accent-outline');
            resetRotateBtn.title = 'Reset rotation to 0 degrees (0)';
            stageResetRotateBtn.classList.add('ctrl-btn-accent');
            stageResetRotateBtn.title = 'Reset rotation to 0 degrees (0)';
            imgResetRotateBtn.classList.add('ctrl-btn-accent');
            imgResetRotateBtn.title = 'Reset rotation to 0 degrees (0)';
        } else {
            rotationStatus.classList.remove('rotation-active');
            resetRotateBtn.classList.remove('btn-accent-outline');
            resetRotateBtn.classList.add('btn-secondary');
            resetRotateBtn.title = 'Current rotation: 0 degrees';
            stageResetRotateBtn.classList.remove('ctrl-btn-accent');
            stageResetRotateBtn.title = 'Current rotation: 0 degrees';
            imgResetRotateBtn.classList.remove('ctrl-btn-accent');
            imgResetRotateBtn.title = 'Current rotation: 0 degrees';
        }
    }

    // Core layout math: ensures rotated 90/270 media fills the horizontal stage cleanly
    // in both normal mode and fullscreen mode without clipping.
    function updateMediaLayout(skipTransition = false) {
        const stageW = playerStage.clientWidth;
        const stageH = playerStage.clientHeight;
        if (!stageW || !stageH) return;

        const { w: natW, h: natH } = getNaturalDimensions();
        const angle = normalizeAngle(rotation);

        if (skipTransition) {
            activeMediaEl.classList.add('no-transition');
        }

        if (!natW || !natH) {
            activeMediaEl.style.width = '';
            activeMediaEl.style.height = '';
            activeMediaEl.style.maxWidth = '100%';
            activeMediaEl.style.maxHeight = '100%';
            activeMediaEl.style.transform = `rotate(${rotation}deg)`;
            updateRotationUI();
            if (skipTransition) {
                requestAnimationFrame(() => activeMediaEl.classList.remove('no-transition'));
            }
            return;
        }

        const isQuarterTurn = angle === 90 || angle === 270;
        const baseScale = isQuarterTurn
            ? Math.min(stageW / natH, stageH / natW)
            : Math.min(stageW / natW, stageH / natH);

        const zoomFactor = isVideo ? 1 : zoomLevels[zoomIndex];
        const finalScale = baseScale * zoomFactor;

        const cssW = Math.round(natW * finalScale);
        const cssH = Math.round(natH * finalScale);

        activeMediaEl.style.width = `${cssW}px`;
        activeMediaEl.style.height = `${cssH}px`;
        activeMediaEl.style.maxWidth = 'none';
        activeMediaEl.style.maxHeight = 'none';
        activeMediaEl.style.transform = `rotate(${rotation}deg)`;

        if (!isVideo) {
            if (zoomFactor > 1) {
                imageViewer.classList.add('is-zoomed');
                zoomLabel.textContent = `${Math.round(zoomFactor * 100)}%`;
            } else {
                imageViewer.classList.remove('is-zoomed');
                zoomLabel.textContent = 'Fit';
            }
        }

        updateRotationUI();

        if (skipTransition) {
            requestAnimationFrame(() => activeMediaEl.classList.remove('no-transition'));
        }
    }

    function rotateBy(deltaDeg) {
        rotation += deltaDeg;
        updateMediaLayout(false);
        const angle = normalizeAngle(rotation);
        showToast(`Rotated to ${angle}°`, 1400);
        revealControlsTemporarily();
    }

    function resetRotation() {
        if (normalizeAngle(rotation) === 0 && rotation === 0) return;
        rotation = 0;
        updateMediaLayout(false);
        showToast('Rotation reset to 0°', 1400);
        revealControlsTemporarily();
    }

    // Fullscreen handling (targets #playerStage so rotation & upright controls stay intact)
    function isFullscreenActive() {
        return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    }

    function updateFullscreenIcons() {
        const fs = isFullscreenActive();
        const iconMarkup = fs ? SVG_COMPRESS : SVG_EXPAND;
        fullscreenIcon.innerHTML = iconMarkup;
        stageFullscreenIcon.innerHTML = iconMarkup;
        imgFullscreenIcon.innerHTML = iconMarkup;
        fullscreenLabel.textContent = fs ? 'Exit Fullscreen' : 'Fullscreen';
    }

    function toggleFullscreen() {
        if (isFullscreenActive()) {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
            } else if (document.webkitExitFullscreen) {
                document.webkitExitFullscreen();
            }
        } else {
            if (playerStage.requestFullscreen) {
                playerStage.requestFullscreen().catch(() => {});
            } else if (playerStage.webkitRequestFullscreen) {
                playerStage.webkitRequestFullscreen();
            }
        }
    }

    document.addEventListener('fullscreenchange', () => {
        updateFullscreenIcons();
        updateMediaLayout(true);
        requestAnimationFrame(() => updateMediaLayout(true));
        setTimeout(() => updateMediaLayout(true), 100);
        revealControlsTemporarily();
    });
    document.addEventListener('webkitfullscreenchange', () => {
        updateFullscreenIcons();
        updateMediaLayout(true);
    });

    // Auto-hide controls while playing after inactivity
    function revealControlsTemporarily() {
        controlsBar.classList.remove('controls-hidden');
        playerStage.classList.remove('cursor-hidden');
        clearTimeout(hideControlsTimer);

        if (isVideo && !videoPlayer.paused) {
            hideControlsTimer = setTimeout(() => {
                controlsBar.classList.add('controls-hidden');
                if (isFullscreenActive()) {
                    playerStage.classList.add('cursor-hidden');
                }
            }, 2500);
        }
    }

    playerStage.addEventListener('mousemove', revealControlsTemporarily);
    playerStage.addEventListener('pointerdown', revealControlsTemporarily);
    controlsBar.addEventListener('mouseenter', () => {
        clearTimeout(hideControlsTimer);
        controlsBar.classList.remove('controls-hidden');
        playerStage.classList.remove('cursor-hidden');
    });

    // Quality badge helper
    function formatQualityLabel(w, h) {
        const longSide = Math.max(w, h);
        if (longSide >= 2560) return { tag: '2K QHD', pill: '2K Ultra HD' };
        if (longSide >= 1920) return { tag: '1080p', pill: 'Full HD 1080p' };
        if (longSide >= 1280) return { tag: '720p', pill: 'HD 720p' };
        if (longSide >= 850) return { tag: '480p', pill: 'HQ 480p' };
        return { tag: 'Original', pill: 'Original Quality' };
    }

    // Download helper
    function buildFilename(url, suffix, defaultExt) {
        try {
            const pathParts = new URL(url).pathname.split('/').filter(Boolean);
            const last = pathParts.pop() || '';
            const cleanBase = last.replace(/[^a-zA-Z0-9._-]/g, '');
            if (cleanBase && cleanBase.length >= 6) {
                const dotIdx = cleanBase.lastIndexOf('.');
                const stem = dotIdx > 0 ? cleanBase.slice(0, dotIdx) : cleanBase;
                const ext = dotIdx > 0 ? cleanBase.slice(dotIdx) : `.${defaultExt}`;
                return `Instagram_${stem.slice(0, 48)}${suffix}${ext}`;
            }
        } catch (e) {}
        return `Instagram_${Date.now()}${suffix}.${defaultExt}`;
    }

    function downloadSingle(url, filename, onDone) {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
            chrome.runtime.sendMessage({
                action: 'downloadMedia',
                url: url,
                filename: filename
            }, (response) => {
                if (chrome.runtime.lastError || !response || !response.success) {
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = filename;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                }
                if (onDone) onDone();
            });
        } else {
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            if (onDone) onDone();
        }
    }

    function triggerPrimaryDownload() {
        if (isVideo) {
            const isPaired = Boolean(audioUrl);
            const videoFile = buildFilename(mediaUrl, isPaired ? '_video' : '', 'mp4');
            downloadSingle(mediaUrl, videoFile, () => {
                showToast(isPaired ? 'Downloading video and audio files' : 'Video download started');
            });
            if (isPaired) {
                setTimeout(() => {
                    const audioFile = buildFilename(audioUrl, '_audio', 'mp4');
                    downloadSingle(audioUrl, audioFile);
                }, 600);
            }
        } else {
            let ext = 'jpg';
            if (lowerUrl.includes('.png')) ext = 'png';
            else if (lowerUrl.includes('.webp')) ext = 'webp';
            else if (lowerUrl.includes('.gif')) ext = 'gif';
            const imgFile = buildFilename(mediaUrl, '', ext);
            downloadSingle(mediaUrl, imgFile, () => {
                showToast('Photo download started');
            });
        }
    }

    // Error panel setup
    errorDirectLink.href = mediaUrl;
    errorDlBtn.addEventListener('click', triggerPrimaryDownload);
    if (errorOpenPostBtn && postUrl) {
        errorOpenPostBtn.href = postUrl;
    }

    function showVideoUnavailablePrompt(msg, titleText = 'Could not load video directly') {
        videoPlayer.pause();
        videoPlayer.style.display = 'none';
        imageViewer.style.display = 'none';
        controlsBar.style.display = 'none';
        unmuteBanner.style.display = 'none';
        if (posterUrl && errorPoster) {
            errorPoster.src = posterUrl;
            errorPoster.style.display = 'block';
        }
        if (errorTitle) errorTitle.textContent = titleText;
        errorMessage.textContent = msg;
        if (errorOpenPostBtn && postUrl) {
            errorOpenPostBtn.href = postUrl;
            errorOpenPostBtn.style.display = 'inline-flex';
            errorDlBtn.className = 'btn btn-secondary';
        } else {
            errorDlBtn.className = 'btn btn-primary';
        }
        errorPanel.style.display = 'flex';
        resText.textContent = 'Preview unavailable';
        resText.style.color = '#ff7675';
    }

    function showError(msg) {
        showVideoUnavailablePrompt(msg, 'Media preview could not load');
    }

    // Wire header actions
    rotateLeftBtn.addEventListener('click', () => rotateBy(-90));
    rotateRightBtn.addEventListener('click', () => rotateBy(90));
    resetRotateBtn.addEventListener('click', resetRotation);
    fullscreenBtn.addEventListener('click', toggleFullscreen);
    dlBtn.addEventListener('click', triggerPrimaryDownload);

    copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(mediaUrl).then(() => {
            showToast('Link copied to clipboard');
        }).catch(() => {
            showToast('Could not copy link');
        });
    });

    // ResizeObserver keeps media perfectly sized when stage changes
    if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => updateMediaLayout(true));
        ro.observe(playerStage);
    }
    window.addEventListener('resize', () => updateMediaLayout(true));

    // ============================================================
    // Video Mode
    // ============================================================
    if (isVideo) {
        videoPlayer.style.display = 'block';
        videoSeekRow.style.display = 'flex';
        videoControlsRow.style.display = 'flex';
        imageControlsRow.style.display = 'none';
        dlBtnLabel.textContent = audioUrl ? 'Download Video + Audio' : 'Download HD Video';
        shortcutHint.textContent = 'Space: Play/Pause, L/R: Rotate, F: Fullscreen';

        if (posterUrl) {
            videoPlayer.poster = posterUrl;
        }
        videoPlayer.src = mediaUrl;

        function updatePlayPauseIcon() {
            playPauseIcon.innerHTML = videoPlayer.paused ? SVG_PLAY : SVG_PAUSE;
        }

        function updateMuteIcon() {
            muteIcon.innerHTML = (videoPlayer.muted || videoPlayer.volume === 0) ? SVG_VOLUME_OFF : SVG_VOLUME_ON;
        }

        function togglePlayPause() {
            if (videoPlayer.paused) {
                videoPlayer.play().catch(() => {});
            } else {
                videoPlayer.pause();
            }
            revealControlsTemporarily();
        }

        function toggleMute() {
            videoPlayer.muted = !videoPlayer.muted;
            if (!videoPlayer.muted && videoPlayer.volume === 0) {
                videoPlayer.volume = 1;
                volumeBar.value = '1';
            }
            updateMuteIcon();
            revealControlsTemporarily();
        }

        // Click video to play/pause, double-click for fullscreen
        videoPlayer.addEventListener('click', togglePlayPause);
        videoPlayer.addEventListener('dblclick', (e) => {
            e.preventDefault();
            toggleFullscreen();
        });

        playPauseBtn.addEventListener('click', togglePlayPause);
        muteBtn.addEventListener('click', toggleMute);

        volumeBar.addEventListener('input', () => {
            const vol = parseFloat(volumeBar.value);
            videoPlayer.volume = vol;
            videoPlayer.muted = vol === 0;
            updateMuteIcon();
        });

        seekBar.addEventListener('input', () => {
            isSeeking = true;
            if (videoPlayer.duration && isFinite(videoPlayer.duration)) {
                const target = (parseFloat(seekBar.value) / 1000) * videoPlayer.duration;
                timeDisplay.textContent = `${formatTime(target)} / ${formatTime(videoPlayer.duration)}`;
            }
        });
        seekBar.addEventListener('change', () => {
            if (videoPlayer.duration && isFinite(videoPlayer.duration)) {
                videoPlayer.currentTime = (parseFloat(seekBar.value) / 1000) * videoPlayer.duration;
            }
            isSeeking = false;
            revealControlsTemporarily();
        });

        speedBtn.addEventListener('click', () => {
            speedIndex = (speedIndex + 1) % speedLevels.length;
            const rate = speedLevels[speedIndex];
            videoPlayer.playbackRate = rate;
            speedBtn.textContent = `${rate}x`;
            showToast(`Playback speed: ${rate}x`, 1200);
        });

        stageRotateLeftBtn.addEventListener('click', () => rotateBy(-90));
        stageRotateRightBtn.addEventListener('click', () => rotateBy(90));
        stageResetRotateBtn.addEventListener('click', resetRotation);
        stageFullscreenBtn.addEventListener('click', toggleFullscreen);

        videoPlayer.addEventListener('play', () => {
            updatePlayPauseIcon();
            revealControlsTemporarily();
        });
        videoPlayer.addEventListener('pause', () => {
            updatePlayPauseIcon();
            controlsBar.classList.remove('controls-hidden');
            playerStage.classList.remove('cursor-hidden');
            clearTimeout(hideControlsTimer);
        });
        videoPlayer.addEventListener('volumechange', () => {
            updateMuteIcon();
            if (!videoPlayer.muted) {
                volumeBar.value = String(videoPlayer.volume);
            }
        });
        videoPlayer.addEventListener('timeupdate', () => {
            if (isSeeking) return;
            const dur = videoPlayer.duration;
            const cur = videoPlayer.currentTime;
            if (dur && isFinite(dur)) {
                seekBar.value = String(Math.round((cur / dur) * 1000));
                timeDisplay.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
            }
        });

        videoPlayer.addEventListener('loadedmetadata', () => {
            const w = videoPlayer.videoWidth;
            const h = videoPlayer.videoHeight;
            if (!w || !h) {
                showVideoUnavailablePrompt(
                    'This stream loaded without video frames (audio-only or restricted on the Home Feed). Open the Reel on its own page to extract the full HD video.',
                    'Open this Reel directly to load video'
                );
                return;
            }
            const { tag, pill } = formatQualityLabel(w, h);
            resText.textContent = `${w} × ${h} (${tag})`;
            qualityPill.textContent = pill;
            timeDisplay.textContent = `${formatTime(0)} / ${formatTime(videoPlayer.duration)}`;
            updateMediaLayout(true);
            revealControlsTemporarily();
        });

        videoPlayer.addEventListener('error', () => {
            showVideoUnavailablePrompt(
                postUrl
                    ? 'Instagram CDN restricted inline video playback. Open the Reel on its own page to extract the full HD video, or try downloading the file.'
                    : 'Instagram CDN restricted inline video playback. Click "Download File" to save the MP4, or open the direct CDN link.',
                'Could not load video directly'
            );
        });

        // Try autoplay; fall back to muted autoplay with unmute button if blocked
        videoPlayer.play().catch(() => {
            videoPlayer.muted = true;
            updateMuteIcon();
            unmuteBanner.style.display = 'flex';
            videoPlayer.play().catch(() => {});
        });

        unmuteBanner.addEventListener('click', (e) => {
            e.stopPropagation();
            videoPlayer.muted = false;
            if (audioUrl && audioPlayer) {
                audioPlayer.currentTime = videoPlayer.currentTime;
                audioPlayer.muted = false;
                audioPlayer.play().catch(() => {});
            }
            updateMuteIcon();
            unmuteBanner.style.display = 'none';
            revealControlsTemporarily();
        });

        // Optional paired DASH audio sync
        if (audioUrl && audioPlayer) {
            audioPlayer.src = audioUrl;
            dlAudioBtn.style.display = 'inline-flex';
            audioStatusText.textContent = 'Synchronized Audio';

            let audioUnlocked = false;
            const startPairedAudio = () => {
                if (audioUnlocked) return;
                audioPlayer.currentTime = videoPlayer.currentTime;
                audioPlayer.muted = videoPlayer.muted;
                audioPlayer.volume = videoPlayer.volume;
                audioPlayer.playbackRate = videoPlayer.playbackRate;
                audioPlayer.play().then(() => {
                    audioUnlocked = true;
                    unmuteBanner.style.display = 'none';
                }).catch(() => {
                    unmuteBanner.style.display = 'flex';
                });
            };

            const unlockGesture = () => {
                startPairedAudio();
                window.removeEventListener('click', unlockGesture);
                window.removeEventListener('keydown', unlockGesture);
                window.removeEventListener('pointerdown', unlockGesture);
            };
            window.addEventListener('click', unlockGesture);
            window.addEventListener('keydown', unlockGesture);
            window.addEventListener('pointerdown', unlockGesture);

            videoPlayer.addEventListener('play', () => {
                if (audioUnlocked) {
                    audioPlayer.currentTime = videoPlayer.currentTime;
                    audioPlayer.play().catch(() => {});
                } else {
                    startPairedAudio();
                }
            });
            videoPlayer.addEventListener('playing', () => {
                if (audioUnlocked) {
                    audioPlayer.currentTime = videoPlayer.currentTime;
                    audioPlayer.play().catch(() => {});
                }
            });
            videoPlayer.addEventListener('pause', () => audioPlayer.pause());
            videoPlayer.addEventListener('seeking', () => { audioPlayer.currentTime = videoPlayer.currentTime; });
            videoPlayer.addEventListener('seeked', () => { audioPlayer.currentTime = videoPlayer.currentTime; });
            videoPlayer.addEventListener('timeupdate', () => {
                if (Math.abs(audioPlayer.currentTime - videoPlayer.currentTime) > 0.15) {
                    audioPlayer.currentTime = videoPlayer.currentTime;
                }
            });
            videoPlayer.addEventListener('ratechange', () => { audioPlayer.playbackRate = videoPlayer.playbackRate; });
            videoPlayer.addEventListener('volumechange', () => {
                audioPlayer.volume = videoPlayer.volume;
                audioPlayer.muted = videoPlayer.muted;
            });

            dlAudioBtn.addEventListener('click', () => {
                const audioFile = buildFilename(audioUrl, '_audio', 'mp4');
                downloadSingle(audioUrl, audioFile, () => {
                    showToast('Audio download started');
                });
            });
        } else {
            audioStatusText.textContent = 'Direct Video Stream';
        }
    } else {
        // ============================================================
        // Image Mode
        // ============================================================
        imageViewer.style.display = 'block';
        videoSeekRow.style.display = 'none';
        videoControlsRow.style.display = 'none';
        imageControlsRow.style.display = 'flex';
        dlBtnLabel.textContent = 'Download HD Photo';
        audioSep.style.display = 'none';
        audioStatusText.style.display = 'none';
        shortcutHint.textContent = 'L/R: Rotate, F: Fullscreen, 0: Reset';

        imageViewer.src = mediaUrl;

        imageViewer.addEventListener('load', () => {
            const w = imageViewer.naturalWidth;
            const h = imageViewer.naturalHeight;
            if (w && h) {
                const { tag, pill } = formatQualityLabel(w, h);
                resText.textContent = `${w} × ${h} (${tag})`;
                qualityPill.textContent = pill;
            }
            updateMediaLayout(true);
        });

        imageViewer.addEventListener('error', () => {
            showError('Instagram CDN restricted inline image preview. Click "Download File" to save the image, or open the direct CDN link.');
        });

        imageViewer.addEventListener('click', () => {
            zoomIndex = (zoomIndex === 0) ? 1 : 0;
            updateMediaLayout(false);
        });

        zoomInBtn.addEventListener('click', () => {
            zoomIndex = Math.min(zoomIndex + 1, zoomLevels.length - 1);
            updateMediaLayout(false);
        });
        zoomOutBtn.addEventListener('click', () => {
            zoomIndex = Math.max(zoomIndex - 1, 0);
            updateMediaLayout(false);
        });

        imgRotateLeftBtn.addEventListener('click', () => rotateBy(-90));
        imgRotateRightBtn.addEventListener('click', () => rotateBy(90));
        imgResetRotateBtn.addEventListener('click', resetRotation);
        imgFullscreenBtn.addEventListener('click', toggleFullscreen);
    }

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

        const key = e.key.toLowerCase();

        if (key === 'l' || key === '[') {
            e.preventDefault();
            rotateBy(-90);
        } else if (key === 'r' || key === ']') {
            e.preventDefault();
            rotateBy(90);
        } else if (key === '0') {
            e.preventDefault();
            resetRotation();
        } else if (key === 'f') {
            e.preventDefault();
            toggleFullscreen();
        } else if (isVideo && (key === ' ' || key === 'k')) {
            e.preventDefault();
            if (videoPlayer.paused) videoPlayer.play().catch(() => {});
            else videoPlayer.pause();
        } else if (isVideo && key === 'm') {
            e.preventDefault();
            videoPlayer.muted = !videoPlayer.muted;
            revealControlsTemporarily();
        } else if (isVideo && e.key === 'ArrowLeft') {
            e.preventDefault();
            videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 5);
            revealControlsTemporarily();
        } else if (isVideo && e.key === 'ArrowRight') {
            e.preventDefault();
            if (isFinite(videoPlayer.duration)) {
                videoPlayer.currentTime = Math.min(videoPlayer.duration, videoPlayer.currentTime + 5);
            }
            revealControlsTemporarily();
        }
    });

    updateRotationUI();
    updateFullscreenIcons();
})();
