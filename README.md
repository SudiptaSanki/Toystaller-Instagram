<div align="center">

# Toystaller: Instagram Edition (v2.0)

**Embedded HD Media Viewer, Video Rotator, and Extractor for Instagram**

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-brightgreen.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Target](https://img.shields.io/badge/Target-Instagram-E4405F?logo=instagram&logoColor=white)](https://instagram.com)
[![Global Repo](https://img.shields.io/badge/Main%20Project-Toystaller%20Global-blue)](https://github.com/SudiptaSanki/Toystaller)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Technical Guide](https://img.shields.io/badge/Deep%20Docs-DETAILS.md-purple)](DETAILS.md)

*A standalone, client-side Chromium extension specialized for Instagram that opens Reels, Stories, Posts, Profile media, and DM attachments in a branded viewer tab with 90-degree video rotation, rotation-aware fullscreen, and direct HD downloads.*

---

### Official Repositories & Documentation
* **Main Global Multi-Platform Suite:** [https://github.com/SudiptaSanki/Toystaller](https://github.com/SudiptaSanki/Toystaller) *(Instagram, Facebook, LinkedIn, WhatsApp)*
* **Instagram Specialized Edition:** [https://github.com/SudiptaSanki/Toystaller-Instagram](https://github.com/SudiptaSanki/Toystaller-Instagram)
* **Deep Technical Specification & Architecture:** [`DETAILS.md`](DETAILS.md)

</div>

---

## Overview

**Toystaller: Instagram Edition** runs 100% client-side in your browser against Instagram's React app. Instead of opening raw CDN links, clicking any overlay button now opens a branded **Toystaller: Instagram Edition Viewer** tab (`player.html`) with:

- **Branded Dark Media Viewer**: Supports both HD Videos/Reels and uncompressed Photos/Covers with quality readout and direct download buttons.
- **90-Degree Video & Photo Rotation**: Rotate sideways 16:9 Reels left (`L`) or right (`R`) in 90-degree steps, and reset (`0`) anytime.
- **Rotation-Aware Fullscreen**: Press `F` or click **Fullscreen** to watch rotated Reels edge-to-edge on a widescreen monitor while keeping the custom control bar upright and horizontal.
- **Stable Reels Overlay**: Locks the overlay to the single active centered Reel in `/reels/` with fixed `top-left` placement, no layout-shifting button jumps, and fresh shortcode-matched extraction on click so recycled video elements do not open the wrong Reel.

---

## Features & Section Support

| Instagram Section | Supported Media | Extraction Capability | UI & Behavior |
| :--- | :--- | :--- | :--- |
| **Profile Grid (`/<username>/`)** | Images, Reels & Video Previews | Full-res photos, original video streams, high-res avatar | Hover over grid tiles for overlay buttons; toggleable from popup |
| **Post & Reel Modals (`[role="dialog"]`)** | Single Photos, Videos, Carousels | Maximum resolution candidates, master MP4s | Isolates overlays inside the active visible modal |
| **Reels Feed (`/reels/`, `/reel/<id>/`)** | Vertical & Rotated Horizontal Videos | Shortcode-matched React Fiber + DASH manifest fallback | Locked `top-left` corner on the active centered video only |
| **Main Feed (`/`)** | Single Posts, Videos, Carousels | Highest width image from `srcset` or React Fiber URL | Ignores story tray avatars; toggleable from popup |
| **Stories (`/stories/<username>/<id>/`)** | Video Stories & Photos | Active story media stream | Locked `top-left` below the story progress bar |
| **Direct Messages (`/direct/`)** | Shared Photos & Videos | Original quality media attachments | Compact button scaling; toggleable from popup |

---

## Viewer Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Space` / `K` | Play or pause (video mode) |
| `ArrowLeft` / `ArrowRight` | Seek back or forward 5 seconds |
| `M` | Mute or unmute |
| `L` / `[` | Rotate left 90° |
| `R` / `]` | Rotate right 90° |
| `0` | Reset rotation to 0° |
| `F` | Toggle rotation-aware fullscreen |

---

## Architecture & Flow

```mermaid
flowchart TD
    subgraph Browser Context
        subgraph MAIN World Page Context
            P[Instagram React App] -->|React Fiber & SSR JSON| PI[page_interceptor.js]
            N[Fetch / XHR Traffic] -->|Index by shortcode & DASH| PI
            PI -->|window.postMessage| CS
        end

        subgraph Content Script Isolated World
            CS[content_script.js] -->|Coordinates| OM[overlay_manager.js]
            OM -->|rAF sync & locked corner| DOM[Overlay Buttons]
            CS -->|chrome.runtime.sendMessage| BG[background_script.js]
        end

        subgraph Service Worker & Viewer Tab
            BG -->|CDN Referer & CORP headers| DNR[declarativeNetRequest rules.json]
            BG -->|Opens branded tab| PL[player.html + player.js]
            PL -->|Direct save| DL[chrome.downloads API]
        end
    end
```

---

## Installation Guide

To install **Toystaller: Instagram Edition** on Chromium browsers (Chrome, Brave, Edge, Opera, Vivaldi, Arc):

1. Clone or download this repository:
   ```bash
   git clone https://github.com/SudiptaSanki/Toystaller-Instagram.git
   ```
2. Open your browser's Extensions page (`chrome://extensions/`, `brave://extensions/`, `edge://extensions/`).
3. Enable **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the root `Toystaller-Instagram/` folder (the folder containing `manifest.json`).
5. Pin **Toystaller: Instagram Edition** in the toolbar and refresh any open Instagram tab.

This repository is the standalone **Toystaller: Instagram Edition**, versioned independently from the main multi-platform Toystaller suite.

---

## How to Use

1. **Open Video or Photo in Viewer**: Hover over a post, reel, story, or profile item and click the **Blue button** to open the HD video/photo in the Toystaller Viewer tab.
2. **Open Video Cover**: Click the **Pink/Red image button** on a video to open its cover thumbnail in the viewer.
3. **Rotate Sideways Reels**: Inside the viewer tab, click **Rotate Left** or **Rotate Right** (or press `L`/`R`), then click **Fullscreen** (`F`).
4. **Download**: Click **Download HD Video** or **Download HD Photo** in the viewer header. When a DASH stream provides separate audio, **Download Audio** appears as well.
5. **Popup Toggles**: Click the Toystaller toolbar icon to turn overlays on or off for Grid Thumbnails, Feed Posts, Stories, and DM Media. Reels and opened modals always remain enabled.

---

## Project Structure

```text
Toystaller-Instagram/
├── manifest.json            # Extension manifest (MV3, v2.0)
├── background_script.js     # Service Worker: webRequest, downloads, viewer routing
├── content_script.js        # Content script: button injection & fresh resolution
├── overlay_manager.js       # rAF-throttled positioning, hover stability & modal isolation
├── page_interceptor.js      # Main-world Fetch/XHR/SSR indexer & DASH parser
├── player.html              # Branded embedded media viewer UI
├── player.js                # Viewer logic: rotation, fullscreen, controls, downloads
├── popup.html               # Toolbar popup UI
├── popup.js                 # Per-section toggle persistence
├── rules.json               # DeclarativeNetRequest CDN headers (cdninstagram & fbcdn)
├── Toystaller_logo.png      # Extension branding & icons
├── platforms/
│   └── instagram.js         # Instagram route detection, active Reel picker & filters
├── DETAILS.md               # Technical architecture documentation
├── LICENSE                  # MIT License
└── README.md                # Project documentation
```

---

## Privacy & Security

- **100% Client-Side**: No user data, cookies, authentication tokens, or media URLs are sent to external servers.
- **Zero Third-Party Trackers**: Pure vanilla JavaScript with no analytics or external dependencies.
- **Direct CDN Streams**: Media loads directly from Instagram CDNs (`*.cdninstagram.com`, `*.fbcdn.net`).

---

## Contributing & Support

- Main Multi-Platform Repository: [https://github.com/SudiptaSanki/Toystaller](https://github.com/SudiptaSanki/Toystaller)
- Issues & Pull Requests: [GitHub Issues](https://github.com/SudiptaSanki/Toystaller-Instagram/issues)
