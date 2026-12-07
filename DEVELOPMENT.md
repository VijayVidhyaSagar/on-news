# ON — Development History & Handoff Guide

> **Audience:** contributors, maintainers, and AI coding agents who need to understand how ON was built, why it works the way it does, and how to continue safely.
>
> **Status:** working prototype with a multilingual news reader, a procedural 3D anchor, a full-screen streaming studio, and both live-server and static GitHub Pages deployments.
>
> **Last updated:** 2026-12-02
>
> **Naming:** ON stands for **Open News Network**. Visible copy, channel labels, and internal identifiers all use the ON namespace: `on.lang`, `on.theme`, `on.player.preferences.v1`, `on-studio-voices`, `on.anchor.autostart`, `ON_LANGUAGES`, `ON_LANGUAGE_ORDER`, `window.__onAnchor`, `ONHandler`, and the `on-*` tooling names.

This file is the canonical development record. [README.md](README.md) explains how to use the site; [STREAMING.md](STREAMING.md) explains how to put it on YouTube. This document explains how the pieces fit together, what has already been tried, and what remains.

## Contents

- [0. How to read this document](#0-how-to-read-this-document)
- [1. Project at a glance](#1-project-at-a-glance)
- [2. Running and verifying the current build](#2-running-and-verifying-the-current-build)
- [3. Development history and checkpoints](#3-development-history-and-checkpoints)
- [4. Architecture](#4-architecture)
- [5. News pipeline and data contracts](#5-news-pipeline-and-data-contracts)
- [6. Main reader internals](#6-main-reader-internals-assetsappjs)
- [7. 3D anchor internals](#7-3d-anchor-internals-assetsanchorjs)
- [8. Studio internals](#8-studio-internals-studiohtml-assetsstudiojs-assetsstudiocss)
- [9. Deployment, security, and streaming](#9-deployment-security-and-streaming)
- [10. Decisions log](#10-decisions-log)
- [11. Known limitations](#11-known-limitations)
- [12. Testing playbook](#12-testing-playbook)
- [13. Extension guides](#13-extension-guides)
- [14. Roadmap](#14-roadmap)
- [15. Conventions and invariants](#15-conventions-and-invariants)
- [16. AI agent handoff checklist](#16-ai-agent-handoff-checklist)
- [17. Glossary](#17-glossary)

---

## 0. How to read this document

- **Sections 1–3** are the orientation and chronological history.
- **Sections 4–9** are the architecture and internals.
- **Sections 10–12** are decisions, limitations, and testing.
- **Sections 13–17** are the extension guide, roadmap, conventions, and AI handoff checklist.

Two caveats before using this as a precise audit trail:

1. **There is no Git history in the original workspace.** At the time of writing, the project directory was not a Git repository and the environment had no `git` binary. The checkpoints below were reconstructed from file modification times, the current source, and the development session record. They describe real work, but phase boundaries and early dates are approximate.
2. **Checkpoints are behavioural, not commit hashes.** Each one lists how to verify it. If you are reading this in a Git repository, map the checkpoints to commits as you like, but do not assume the IDs correspond to tags.

---

## 1. Project at a glance

| Area | Current state |
| --- | --- |
| Product | ON (Open News Network), a listen-first multilingual news site |
| Channels | 8: Tamil `ta`, English `en`, Hindi `hi`, Telugu `te`, Malayalam `ml`, Kannada `kn`, Bengali `bn`, Marathi `mr` |
| UI | Fully translated per channel; Tamil leads the language order |
| Reader | Browser `speechSynthesis` with chunking, voice selection, speed control, auto-advance |
| Optional voice | Offline MMS/VITS neural voice via Transformers.js for `en, ta, hi, bn, kn` |
| 3D anchor | Rigged avatar with ARKit blendshapes, procedural lip sync, gestures, locomotion, camera shots |
| Studio | `studio.html`, a 16:9 broadcast page with selectable scenes, wall screen, lower-third, speech subtitles, ticker, LIVE bug, clock, click-only controls, green-screen and bare modes |
| Live backend | `server.py`, dependency-free Python RSS proxy + static server |
| Static backend | `data/news-<lang>.json` snapshots written every 30 minutes by GitHub Actions |
| Offline data | `data/fallback-<lang>.json`, used when no snapshot is available |
| 3D dependencies | three.js `0.170.0` and `GLTFLoader` from jsDelivr, imported as ES modules |
| Model | `assets/model.glb`, 11.5 MB, 84 nodes, 10 meshes, 1 skin, 73 joints, 0 animation clips |
| Build step | None. Static files, classic scripts, and native ES modules. |
| Deployment | GitHub Pages (static), or any host running `server.py` (live) |
| Streaming | OBS window capture or headless Xvfb + Chromium + ffmpeg; see `STREAMING.md` |

### What "done" means in this project

ON deliberately optimises for:

- **Zero build and zero npm dependencies.** Anyone can serve the directory with Python.
- **Graceful degradation.** No CDN, no WebGL, no voice, or no snapshot should still produce a usable page.
- **Tamil-first editorial identity**, without making the other seven channels second-class.
- **Broadcast-safe motion.** The anchor may gesture, walk, or celebrate, but should never look like a game character on air.
- **A static deployment that stays current.** GitHub Actions fetches RSS; browsers download snapshots and may load preview images from publisher CDNs, but never fetch feeds directly.

---

## 2. Running and verifying the current build

### Live mode (RSS proxy)

```bash
cd /path/to/on-news
python3 server.py
# open http://127.0.0.1:8080/
# open http://127.0.0.1:8080/studio.html
```

`PORT` and `HOST` are configurable; defaults are `8080` and `0.0.0.0`.

### Static mode (GitHub Pages behaviour)

```bash
python3 -m http.server 8081
# open http://127.0.0.1:8081/?static=1
# open http://127.0.0.1:8081/studio.html?static=1
```

Both servers can run at the same time. Static mode skips `/api/news` and reads `data/news-<lang>.json`, then `data/fallback-<lang>.json`.

### Useful URLs

| URL | Purpose |
| --- | --- |
| `/?anchorDebug=1` | Exposes `window.__onAnchor` on the start page |
| `/?static=1&anchorDebug=1` | Same, but with static snapshots |
| `/studio.html` | Full studio, autoplay off, start curtain visible |
| `/studio.html?autoplay=1&controls=0&shot=wide` | Unattended broadcast-style start |
| `/studio.html?scene=teal` | Teal studio backdrop with matching screen glow |
| `/studio.html?green=1` | Chroma-key background for OBS |
| `/studio.html?bare=1` | Presenter only, no overlays or controls |
| `/studio.html?actions=0&advance=0` | Manual, motion-free testing |
| `/studio.html?lang=ta&rate=0.9` | Language and pace-multiplier override (Tamil baseline `0.9` still applies) |

### Local environment caveats seen during development

- Headless Chromium reported **0 speech voices** and forced reduced-motion settings. Real speech and full-amplitude gestures must be checked in a normal desktop browser.
- The workspace snapshots were generated on **2026-11-15** and were stale by the time this document was written. GitHub Actions refreshes them after deployment.
- `tools/stream.sh` was syntax-checked with `bash -n` but could not be executed here because Xvfb and Chromium were not installed.
- A YouTube RTMP stream key and an Oracle Cloud instance were not available for end-to-end streaming tests.

---

## 3. Development history and checkpoints

### 3.1 Timeline

| ID | Approx. date | Theme | Outcome |
| --- | --- | --- | --- |
| C0 | on or before 2026-11-14 | Foundation | Static news UI, Python RSS server, live briefing, fallback data |
| C1 | 2026-11-14 → 2026-11-15 | Multilingual expansion | Eight channels, translated UI, per-language feeds, voices, queues |
| C2 | by 2026-11-30 | Reader hardening | Sentence chunking, voice scoring, retries, auto-advance, progress, themes |
| C3 | 2026-11-15 | Optional neural voice | In-browser MMS/VITS voice for five languages via Transformers.js |
| C4 | 2026-11-15 | Static deployment | Snapshot builder, 30-minute workflow, GitHub Pages mode |
| C5 | 2026-11-30 | 3D anchor | Lazy three.js stage, ARKit lip sync, gestures, idle life, orb fallback |
| C6 | 2026-12-01 | Anchor correctness | World-space bone aiming, framing fixes, Indic matras, autoplay CTA |
| C7 | 2026-12-01 | Motion system | Leg posing, locomotion, action library, camera shots, studio mode |
| C8 | 2026-12-01 | Broadcast studio | `studio.html`, overlays, operator controls, green/bare modes |
| C9 | 2026-12-01 | Streaming production | OBS/Oracle/YouTube guide and headless `stream.sh` |
| C10 | 2026-12-01 | Handoff | This document, cross-links, verification notes |
| C11 | 2026-12-01 → 2026-12-02 | Studio layout polish | Compact lower-third, wider presenter offset, seamless always-visible ticker |
| C12 | 2026-12-02 | Studio customisation | Full headlines, presenter size/align/level, card size/align/level |
| C13 | 2026-12-02 | Studio voice clarity | Per-language pace baseline, neural-voice scoring, voice/pace controls, test voice |
| C14 | 2026-12-03 | Playback and image reliability | Reliable pause/resume, always-visible main-page photos, studio story images |
| C15 | 2026-12-04 | Studio scenes and wall screen | Six selectable backdrops, right-side photo screen, lower-third photos removed, Firefox verification |
| C16 | 2026-12-05 | Studio action set | Four new poses, sixteen action buttons, full live action rotation, Firefox verification |
| C17 | 2026-12-05 | Captions and capture-safe controls | Uncropped wall-screen photos, speech subtitles, click-only operator panel, Firefox verification |
| C18 | 2026-12-06 | Speech continuity and live sources | Sentence-aware chunk gaps, source-prefix spacing, dead/frozen feed replacement, full feed audit |
| C19 | 2026-12-06 | Studio cycle refresh | Finish loaded stories, re-fetch snapshot/API, wait for Play when paused, static-host verification |
| C20 | 2026-12-06 | Start curtain race | Go live clicked during the first load no longer reappears dead; retry after a failed load works |
| C21 | 2026-12-06 | ON rebrand and studio entry | Visible brand is ON (Open News Network); channels are `ON` + native script; ON Studio button added to the main header |
| C22 | 2026-12-07 | Internal ON namespace | Storage keys, globals, anchor API, handler class, workflow bot, and tooling names all migrated from the old name to `on`/`ON` |
| C23 | 2026-12-07 | Studio background music and levels | Looping BGM with on/off, separate speech/music volume, keyboard toggle, and URL parameters |
| C24 | 2026-12-07 | Production and deployment audit | GitHub Pages guide, subpath/custom-domain verification, partial snapshot publishing, static-mode parity, copy and path cleanup |
| C25 | 2026-12-07 | Region-aware language selection | Geo-IP region mapping with browser/English fallback, `?lang=`/`?geo=0`, 24-hour cache, studio English default |

---

### C0 — Foundation: static shell + RSS server

**Goal:** publish a listen-first news briefing without a framework, build step, or database.

**Delivered**

- `index.html` with hero, on-air panel, story list, listen queue, source filter, source health, player dock, settings panel, and footer.
- `assets/styles.css` design system with dark/light themes and responsive layout.
- `assets/app.js` classic-script reader: fetch, normalise rendering, queue, speech, storage, filters, pagination.
- `server.py`: static file server plus `/api/news` and `/api/health`, parallel feed fetching, normalisation, deduplication, per-source limits, and a short cache.
- `feeds.json` as the single source configuration.
- `data/fallback-<lang>.json` so the UI can be demonstrated without the server.
- `start.sh` and `start-browser.sh` for Linux convenience.

**Key files:** `index.html`, `assets/app.js`, `assets/styles.css`, `server.py`, `feeds.json`, `data/fallback-*.json`

**Verification**

```bash
python3 server.py
curl -s 'http://127.0.0.1:8080/api/health' | python3 -m json.tool
curl -s 'http://127.0.0.1:8080/api/news?lang=ta' | python3 -m json.tool | head -40
```

Open the start page; the top story, queue, source list, and player should render. With no network, the fallback data should still render.

**Notes**

- The server is intentionally dependency-free. Do not introduce Flask/FastAPI without a strong reason; the current design runs on a bare Python 3 install.
- Feed parsing uses `xml.etree.ElementTree`, with per-feed error isolation. One broken publisher must not take down the briefing.

---

### C1 — Eight language channels and full UI translation

**Goal:** make every channel feel native rather than an English page with translated headlines.

**Delivered**

- `assets/languages.js` became the registry for language metadata and all interface copy.
- `ON_LANGUAGES` entries for all eight codes with `nativeLabel`, `englishLabel`, `htmlLang`, `speechLang`, `voicePrefix`, and `charsPerSecond`.
- `ON_LANGUAGE_ORDER = ['ta', 'en', 'hi', 'te', 'ml', 'kn', 'bn', 'mr']`.
- Full `I18N` blocks for each language: page title, hero, player labels, queue, source-health copy, settings, warnings, toasts, footer.
- Per-language voice selection, saved per language in player preferences.
- Language switching updates the document language, UI strings, feed fetch, voice list, and anchor language.
- `window.ON_LANGUAGES` and `window.ON_LANGUAGE_ORDER` were exposed because classic-script globals are not visible to the ES-module anchor.

**Key files:** `assets/languages.js`, `assets/app.js`, `index.html`, `feeds.json`

**Verification**

1. Switch through all eight languages in the menu.
2. Confirm the page title, hero, buttons, player labels, queue, source section, and footer are in the selected language.
3. Confirm headlines and source names come from that language's feeds.
4. Confirm the voice picker lists voices for that language or shows the no-voice warning.

**Notes**

- `ta` leads the order and the studio defaults to English. The start page resolves the channel as: `?lang=` → saved manual choice → cached geo-IP → live geo-IP (state/region mapped to a channel) → browser preferred language → English. The lookup is skipped once a manual choice is saved; `?geo=0` disables it for a visit. This keeps regional visitors on their own channel without forcing Tamil on non-Tamil visitors.
- Missing translation keys fall back to English. When adding a language, copy the English block and translate every key; do not leave partial blocks.

---

### C2 — Reader hardening: chunking, voice choice, recovery

**Goal:** make long, multilingual speech reliable in real browsers.

**Delivered**

- Sentence-sized chunking (`MAX_CHUNK_CHARS = 120` in `app.js`; studio uses 140) to avoid Chromium dropping long utterances and to make progress accurate.
- Locale-aware voice ranking (`scoreVoice`): exact language match, local voices, neural/natural names, deduplication of names like `Tamil+Adam`.
- Saved preferences in `localStorage` under `on.player.preferences.v1`: per-language rate, voice URI, and engine (`system` or `offline`), plus auto-advance.
- Retry-once behaviour when a voice fails, then a visible warning rather than silent failure or a frozen player.
- Progress tracked by character count, not by story count.
- Auto-advance, previous/next, stop, speed control, theme persistence (`on.theme`), and language persistence (`on.lang`).
- Voice-list refresh on `voiceschanged`, with a delayed retry for Chromium's initially empty list.
- Autostart attempt once per tab session (`sessionStorage['on.anchor.autostart']`), a 6.5-second watchdog, and a **Tap to hear the anchor** CTA when speech is blocked or a voice dies.
- Source filters, source-health cards, pagination (`PAGE_SIZE = 9`), and a 2-minute auto-refresh in live mode that only runs when the tab is visible and playback is idle.

**Key files:** `assets/app.js`, `index.html`

**Verification**

- Start a story, let it cross several chunks, and confirm the progress bar advances smoothly.
- Change speed mid-briefing; the next chunk should use the new rate.
- Choose a voice, reload, and confirm the choice persists for that language.
- Deny or block speech; the CTA should appear and a tap should recover.
- In live mode, leave the page idle and visible for more than two minutes and confirm the briefing refreshes; it must skip the refresh while speaking or paused.

**Notes**

- The CTA is not cosmetic. Browser autoplay policy is the main reason a news site appears "broken" on first visit.
- Do not replace chunking with one long utterance. It will regress on Chromium network voices.

---

### C3 — Optional offline neural voice

**Goal:** give devices with no usable system voice a natural-sounding, fully client-side option.

**Delivered**

- `assets/offline-tts.js` with lazy Transformers.js loading from jsDelivr.
- MMS VITS ONNX checkpoints for `en`, `ta`, `hi`, `bn`, `kn`; about 38 MB per language, downloaded on demand and cached by the browser.
- Per-language engine preference: `system` by default, `offline` opt-in.
- Chunked synthesis so playback can start before the whole story is rendered.
- "Preparing audio…" state and progress based on audio time.
- CSP updates in `server.py`: `wasm-unsafe-eval`, jsDelivr, Hugging Face hosts, `blob:` for audio and model textures.
- Licence warning: the MMS checkpoints are **CC-BY-NC 4.0** (non-commercial) and are not bundled with the repository.

**Key files:** `assets/offline-tts.js`, `assets/app.js`, `server.py`, `README.md`

**Verification**

- Select the offline engine for Tamil, play a story, and confirm the first chunk starts after model download.
- Reload and confirm the browser reuses its cached model files.
- Confirm Telugu, Malayalam, and Marathi show "not available yet" rather than failing silently.
- Check the browser console for CSP violations when serving through `server.py`.

**Notes**

- This is a **fallback**, not the default. System voices are free, instant, and native to the platform.
- On GitHub Pages there are no COOP/COEP headers, so Transformers.js runs single-threaded. Expect slow first playback on low-end CPUs.
- Do not bundle the checkpoints into the repository. The download size and licence make that a bad trade.

---

### C4 — Static snapshots and GitHub Pages

**Goal:** deploy the whole site without a persistent Python process.

**Delivered**

- `tools/build_snapshot.py` reuses the server's parser and writes one compact `data/news-<lang>.json` per language.
- Snapshot fields: `staticSnapshot: true`, `snapshotGeneratedAt`, plus the normal briefing payload.
- `.github/workflows/update-news.yml`: every 30 minutes and on manual dispatch; fails without committing if every source fails for a language, preserving the last good snapshot.
- Workflow commits with `[skip ci]` and `on-news-bot` identity.
- Front-end static-mode detection: `?static=1`, `*.github.io`, `*.pages.dev`, or `file:`.
- Fallback order: `/api/news` (live only) → `data/news-<lang>.json` → `data/fallback-<lang>.json`.
- Status pill switches from **Live** to **Latest snapshot**, with a one-time explanation.
- `.nojekyll` to stop GitHub from processing asset paths.

**Key files:** `tools/build_snapshot.py`, `.github/workflows/update-news.yml`, `assets/app.js`, `assets/studio.js`, `data/`, `.nojekyll`

**Verification**

```bash
python3 tools/build_snapshot.py
python3 -m http.server 8081
# open http://127.0.0.1:8081/?static=1
```

Check that the status pill says snapshot, the story count is non-zero for every language, and the network panel never calls `/api/news`.

**Snapshot counts at the last recorded build (2026-11-15T10:03Z)**

| Language | Articles | Sources (ok/total) |
| --- | ---: | ---: |
| Tamil `ta` | 70 | 5/6 |
| English `en` | 80 | 7/7 |
| Hindi `hi` | 76 | 6/6 |
| Telugu `te` | 80 | 6/6 |
| Malayalam `ml` | 52 | 4/5 |
| Kannada `kn` | 76 | 6/6 |
| Bengali `bn` | 69 | 5/5 |
| Marathi `mr` | 66 | 5/5 |

Fallback briefings contain 60 stories per language, except Malayalam at 52.

**Notes**

- GitHub's scheduler is best-effort. Thirty minutes is a floor, not a guarantee.
- Static mode is not realtime. If genuinely live headlines matter, keep the RSS proxy or replace it with a serverless equivalent.
- Snapshot generation imports `server.py` directly. Keep `build_briefing()` usable without a running HTTP server.

---

### C5 — 3D anchor integration on the start page

**Goal:** replace the abstract orb with a presenter who reads the briefing, without breaking the site when WebGL or the CDN is unavailable.

**Delivered**

- `assets/model.glb` served locally; three.js and `GLTFLoader` imported lazily from jsDelivr `0.170.0`.
- Anchor stage markup and CSS in `index.html` and `assets/styles.css`: canvas, loader, fallback orb, CTA chip.
- `assets/app.js` anchor bridge: lazy `import()`, mount, language sync, chunk start/sync/finish, pause/resume/stop, CTA visibility.
- Procedural life: blinking, eye saccades, breathing, sway, entrance lift, smile/brow micro-expression.
- ARKit viseme driving and gesture library, authored as world-space bone directions.
- Graceful fallback: if the CDN, WebGL, or model fails, the orb stays and the reader continues.
- Reduced-motion handling: gestures still play at half amplitude rather than disappearing.
- `?anchorDebug=1` inspection hook, inert without the query parameter.

**Key files:** `assets/anchor.js`, `assets/app.js`, `index.html`, `assets/styles.css`, `assets/model.glb`

**Verification**

- Load the start page, press Listen, and confirm the mouth moves while speech plays.
- Disconnect the network or block jsDelivr; the orb should remain and the briefing should still read.
- Enable reduced motion; the anchor should calm down but still gesture.
- With `?anchorDebug=1`, confirm `window.__onAnchor.snapshot().ready` becomes true.

**Model facts that shaped the implementation**

| Property | Value |
| --- | ---: |
| File size | 11,528,232 bytes (~10.99 MiB / 11.5 MB) |
| Nodes | 84 |
| Meshes | 10 |
| Skins | 1 |
| Skin joints | 73 |
| Animations | 0 |
| Materials | 10 |
| Textures / images | 15 / 15 |
| Morph targets | 29, 51, and 4 across three meshes |

The 51-target mesh contains the full ARKit face set (`jawOpen`, `mouthFunnel`, `mouthPucker`, `mouthStretchLeft/Right`, `mouthUpperUpLeft/Right`, `mouthLowerDownLeft/Right`, eye and brow shapes, and so on). The model is Ready Player Me-style, with a humanoid skeleton and complete finger chains.

**Why everything is procedural:** the GLB has zero animation clips. Any "animation" must be generated by rotating bones, blending morph targets, and moving the root in JavaScript.

---

### C6 — Anchor correctness pass

**Goal:** fix the failures that made the first anchor look broken rather than stylised.

**Problems found and fixed**

- **Bone aiming fought the bind pose.** Local-space rotations produced twisted or inverted arms. The fix was to aim bones at world-space directions while preserving each bone's bind twist; gestures are now defined as world-space vectors.
- **Framing was inconsistent across screens.** Camera height, width, and look-at values were consolidated into `SHOTS`, and `resize()` applies them consistently.
- **Indic matras were invisible to lip sync.** Consonant-only classification left Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali, and Marathi mouths nearly closed. Dependent vowel signs are now classified by Unicode range into `open`, `wide`, `round`, or `rest`.
- **Autoplay failure stranded the page.** The watchdog timed out and left a "speaking" state with no sound. It now returns to a clean stopped state and shows the CTA.
- **Dead code and unused gesture paths** were removed to keep the action engine comprehensible.

**Key files:** `assets/anchor.js`

**Verification**

- In each of the eight languages, play a story and watch the mouth for open, wide, round, and closed shapes. Tamil and Bengali are the best stress tests because of their matras.
- Check the anchor is centred and fully visible at desktop, laptop, and narrow widths.
- Block autoplay and confirm the CTA appears within about 6.5 seconds and recovers on tap.

**Notes**

- World-space aiming is the single most important invariant in `anchor.js`. Reverting to naive local Euler rotations will reintroduce the twisted-arm bug.
- If you add a new language, its `charsPerSecond` value directly affects lip-sync timing. Tune it against real speech.

---

### C7 — Locomotion, actions, and camera shots

**Goal:** let the presenter walk, run, and perform broadcast-appropriate actions without baked clips, while staying on mark.

**Delivered**

- `LEG_BONES` and procedural leg posing (`UpLeg`, `Leg`, `Foot`) for walk and run.
- Root motion with smoothstep easing for locomotion; damped return to the mark for poses.
- `SHOTS` with `close`, `medium`, and `wide` framing.
- `ACTIONS`: pose actions from the gesture library and locomotion actions (`walk`, `run`, `walkIn`, `runIn`, `walkOut`, `runOut`).
- `SPEECH_GESTURES`: the subset of gestures used while reading; celebratory and stretch poses are excluded from speech.
- Auto-action scheduling in studio mode: poses while speaking, occasional walk/run between stories, every 20–44 seconds.
- Soft ground shadow that follows the root and can be hidden for chroma key.
- Public API for actions, shots, studio mode, auto-actions, green screen, reset, and state queries.
- Debug snapshot extended with action, shot, studio mode, auto-actions, root X, leg directions, and on-screen hand/foot positions.

**Key files:** `assets/anchor.js`

**Verification**

```js
const a = window.__onAnchor.api;
a.playAction('walkIn');       // should start off-screen right and finish at x = 0
a.playAction('wave');         // should return to x = 0 even if walk was interrupted
a.playAction('run');          // legs and arms should swing
a.setShot('close');           // feet leave frame
a.setShot('wide');            // feet return
a.setGreenScreen(true);       // floor shadow disappears
```

Check `window.__onAnchor.snapshot()` for `rootX`, `legs`, and `screen` positions.

**Bugs fixed during this checkpoint**

- `walkIn` and `runIn` initially started at the mark and walked away from centre. They now set `model.position.x` to `fromX` (1.15 for walk, 1.35 for run) before easing to zero.
- An interrupted walk could leave the anchor off-centre. Pose actions now set `rootX = 0` and glide back.
- Auto-actions initially included `walkIn`/`runIn`, which made the presenter teleport between stories. Auto-actions now use only in-place `walk` and `run`; entrances are reserved for the broadcast open and manual controls.

**Action table**

| Action | Type | Default duration | Behaviour |
| --- | --- | ---: | --- |
| `walk` | locomotion, in place | 2.8 s | Legs and arms swing; root stays put |
| `run` | locomotion, in place | 1.9 s | Faster, larger leg swing and knee bend |
| `walkIn` | locomotion | 2.6 s | Starts at `x = 1.15`, ends at `x = 0` |
| `runIn` | locomotion | 1.9 s | Starts at `x = 1.35`, ends at `x = 0` |
| `walkOut` | locomotion | 2.4 s | Starts at current position, ends at `x = 1.15` |
| `runOut` | locomotion | 1.7 s | Starts at current position, ends at `x = 1.35` |
| `wave` | pose | 2.8 s | Right-hand greeting |
| `point` | pose | 2.2 s | Points right toward a graphic |
| `pointLeft` | pose | 2.2 s | Points left |
| `present` | pose | 2.4 s | Both hands open toward camera |
| `sporty` | pose | 2.3 s | Both fists raised in light celebration |
| `stretch` | pose | 2.8 s | Overhead stretch |

C16 adds `waveLeft`, `weigh`, `chop`, and `explain`; see that checkpoint for the current set.

**Gesture library**

`openBoth`, `openRight`, `weigh`, `pointRight`, `pointLeft`, `chopRight`, `explainLeft`, `waveRight`, `sporty`, `stretch`, `present`. C16 adds `waveLeft`.

`SPEECH_GESTURES` excludes the wave gestures, `sporty`, and `stretch`, so the presenter does not wave or celebrate mid-sentence.

**Camera shots**

| Shot | Camera height | Frame height | Camera Y | Look Y | Use |
| --- | ---: | ---: | ---: | ---: | --- |
| `close` | 1.3 | 1.2 | 1.5 | 1.38 | Face/upper body; feet off-screen |
| `medium` | 1.78 | 1.6 | 1.4 | 1.16 | Default interview framing |
| `wide` | 2.24 | 2.05 | 1.2 | 0.98 | Full body, locomotion visible |

---

### C8 — Full-screen studio page

**Goal:** turn the anchor into a streamable news channel rather than a demo embedded in the article page.

**Delivered**

- `studio.html`: 16:9 stage with anchor, LIVE bug, language pill, clock, date, lower-third, story index, next-story card, ticker, watermark, start curtain, control panel, and status line.
- `assets/studio.css`: broadcast layout, safe margins, responsive scaling, lower-third animation, green-screen mode, bare mode, idle cursor hiding.
- `assets/studio.js`: independent news loader, language switching, anchor mount, speech flow, lower-thirds, progress, auto-advance, controls, keyboard shortcuts, URL synchronisation.
- `studioLink` footer link on the start page, translated in all eight languages.
- Studio language menu derived from `ON_LANGUAGE_ORDER`.
- Static-mode detection matching the main app, so the studio also works on GitHub Pages.
- Green-screen mode sets `#00b140`, hides the floor shadow, and removes the studio background.
- Bare mode hides all overlays and controls for a clean presenter feed.
- Operator panel with language, shot, one-click actions, auto-actions, green screen, auto-advance, pause, next, and hide.
- Auto-hiding controls after 4.5 seconds of inactivity. (C17 replaced this with a click-only panel that stays open until dismissed.)

**Key files:** `studio.html`, `assets/studio.css`, `assets/studio.js`, `assets/languages.js`, `index.html`

**Verification**

- Open `studio.html`, click **Go live**, and confirm the curtain lifts, the lower-third appears, and the first story is read.
- Switch all eight languages; the overlays and headlines should update and the ticker should rebuild.
- Use every action button; the anchor should perform it and return to a broadcast pose.
- Toggle green screen and bare mode and confirm no overlay or shadow remains.
- Press `Space`, `N`, `G`, `H`, `C`, and `1`–`8`.
- With `autoplay=1`, confirm the broadcast starts without a click when a voice exists.
- With no voices, confirm it continues as a silent visual bulletin and still advances.

**Studio URL parameters**

| Parameter | Values | Default | Effect |
| --- | --- | --- | --- |
| `lang` | `ta, en, hi, te, ml, kn, bn, mr` | `ta` | Channel |
| `shot` | `wide, medium, close` | `wide` | Camera framing |
| `green` | `1` | off | Chroma-key background |
| `bare` | `1` | off | Presenter only |
| `autoplay` | `1` | off | Start without a click |
| `controls` | `0` | on | Never show operator panel |
| `actions` | `0` | on | Disable automatic actions |
| `advance` | `0` | on | Stop after the last story |
| `rate` | `0.6`–`1.6` | `1` | Pace multiplier; the language baseline still applies |
| `music` | `0` | on | Turn the studio background music off |
| `musicVolume` | `0`–`1` | `0.3` | Background-music level |
| `speechVolume` | `0`–`1` | `1` | Spoken-news level |
| `static` | `1` | auto | Force snapshot mode |
| `anchorDebug` | any value | off | Expose `window.__onAnchor` |

**Keyboard shortcuts**

| Key | Action |
| --- | --- |
| `Space` | Pause / resume |
| `N` or `ArrowRight` | Next story |
| `G` | Toggle green screen |
| `M` | Toggle background music |
| `H` | Hide controls |
| `C` | Show controls |
| `1`–`8` | Switch to the nth language in `ON_LANGUAGE_ORDER` |

**Studio speech flow**

1. `loadNews()` tries `/api/news` in live mode, then `data/news-<lang>.json`, then `data/fallback-<lang>.json`.
2. Stories are filtered for a title and capped at 60.
3. `showStory(index)` updates the lower-third, next card, ticker, and source tag, then calls the speech path.
4. The story is split at sentence boundaries using the language's `maxChunk` (see C13; English stays at 150, Tamil at 110).
5. Each chunk is spoken with `SpeechSynthesisUtterance` at `state.rate × language baseline`; `onboundary` resyncs the anchor mouth, and `onend` waits for the language's pause before advancing. Sentence-ending chunks use the full pause; chunks continuing a split long sentence use at most 45 ms.
6. If speech is unavailable or a voice fails, the studio continues in silent mode: the progress bar is driven by an estimated duration, and the story still advances.
7. There is a hard-stop watchdog at `1.8 × estimated duration + 8 seconds` to prevent a stuck story.
8. After the last story, it loops unless `advance=0`.

**Notes**

- The studio is a separate page because the article page's hero, queue, and player chrome are wrong for a broadcast. Do not try to make one page serve both layouts with CSS alone.
- The start curtain is deliberate. It gives the operator a chance to set the scene and satisfies the browser gesture requirement for audio.

---

### C9 — Streaming production guide and headless launcher

**Goal:** make it possible to run ON as a 24/7 YouTube channel, not just a local demo.

**Delivered**

- `STREAMING.md`: local studio setup, OBS real-window capture, audio routing, YouTube RTMP, Oracle Cloud free-tier setup, systemd service, performance advice, audio-quality trade-offs, troubleshooting, and a pre-live checklist.
- `tools/stream.sh`: Xvfb display, PulseAudio null sink, Chromium kiosk pointed at the studio, ffmpeg capture, and output to RTMP or a local MP4.
- Environment overrides for URL, resolution, frame rate, bitrate, display, audio sink, and output target.
- Explicit warning that **OBS Browser source (CEF) generally has no `speechSynthesis`**, so the correct approach is capturing a real browser window.

**Key files:** `STREAMING.md`, `tools/stream.sh`, `studio.html`, `studio.js`

**Verification**

```bash
bash -n tools/stream.sh
```

On a machine with Xvfb, Chromium, PulseAudio, and ffmpeg:

```bash
./tools/stream.sh
```

**Notes**

- The headless path is for a cloud VM. On a desktop, OBS window capture is simpler and gives better control.
- Audio is the hard part. `speech-dispatcher`/`espeak-ng` is reliable but robotic. For a permanent channel, use cloud TTS or pre-rendered neural audio.
- The stream key must never be committed. Pass it through an environment variable or a local file ignored by Git.

---

### C10 — Documentation and handoff

**Goal:** make the project understandable without the original session.

**Delivered**

- This file: history, architecture, decisions, limitations, tests, extension guides, roadmap, and AI checklist.
- Cross-reference from `README.md`.
- Verification notes that distinguish "tested locally" from "not testable in this environment".

**Verification**

- Every file referenced in this document exists.
- Every command in the testing section is runnable from the repository root.
- The README and STREAMING links resolve.

---

### C11 — Studio lower-third and ticker polish

**Goal:** stop the story card from covering the presenter and make the bottom ticker visibly scroll from the first moment.

**Problems found**

- The lower-third was up to `960px` wide and grew to `86vw` below 900px. At that breakpoint the anchor stage was shifted only `7%`, so the card sat across the presenter's torso and hands in the wide shot.
- The ticker was one span with `padding-left: 100%` and a `-100%` translation. The first headline started off-screen, so the strip looked empty for several seconds.
- `prefers-reduced-motion: reduce` disabled the ticker animation entirely, leaving a permanently blank strip in environments where that preference is on.

**Delivered**

- The lower-third is now `min(38vw, 720px)` wide and sits above the ticker at `clamp(70px, 8.5vh, 112px)`.
- Below 900px the card is `min(56vw, 560px)`, the summary is hidden, and the wide-shot stage offset increases to `20%`.
- The ticker is built from two identical `.ticker-segment` spans and animates to `-50%`, producing a seamless loop with the first headline visible immediately.
- `setTicker()` measures one segment and keeps the scroll at roughly 90 px/s, clamped to 28–180 seconds, so a short playlist is not too fast and 14 headlines are not unreadable.
- With reduced motion the computed duration is doubled instead of freezing. A frozen strip would hide the headlines entirely.
- `setTicker()` rebuilds the segments with `textContent` (no HTML injection) and restarts the animation for a new language or playlist.
- The ticker shows the localized loading copy while the briefing loads and the localized empty copy if every source fails, so it is never a blank strip.

**Key files:** `assets/studio.css`, `assets/studio.js`

**Verification**

- At 700×554, the wide-shot card ended at `x≈412` while the shifted stage began at `x≈140`; the presenter's body stayed clear of the card and the ticker text was visible.
- In a simulated 1920×1080 iframe, the card was `720px` wide at `x≈58`, the stage was shifted by `288px`, and the ticker track spanned the full width.
- `getAnimations()` reported the ticker as `running`; two segments existed, the transform advanced over time, and the duration reflected the measured segment width.
- Checked `wide`, `medium`, and `close`, plus the reduced-motion path.

**Notes**

- Reduced motion is still respected by slowing the ticker, not by removing it. This is a deliberate broadcast trade-off: the ticker carries information, so a blank strip is worse than slow motion.
- The card is designed for the lower-left safe area. Custom overlays should not be placed there.

---

### C12 — Full headlines and layout customisation

**Goal:** never hide part of a headline, and give the operator control over the presenter and story-card framing without editing CSS.

**Problems found**

- `.lt-headline` used `display: -webkit-box` with `-webkit-line-clamp: 2` and `overflow: hidden`, so long Tamil and English titles ended in an ellipsis.
- Presenter framing and card placement were fixed constants. Changing the card to a different safe area required editing `studio.css`.
- There was no way to reposition the presenter for a intro, a guest, or a full-width card.

**Delivered**

- The headline no longer clamps or truncates. The card grows downward-to-upward as needed and keeps the complete title; `overflow-wrap: anywhere` prevents long unbroken strings from overflowing horizontally.
- Operator controls for presenter size (`small` 85%, `medium` 100%, `large` 115%), alignment (`left`, `center`, `right`), and height (`low`, `normal`, `high`).
- Operator controls for the story card: size (`compact`, `standard`, `wide`), alignment (`left`, `center`, `right`), and height (`low`, `normal`, `high`).
- Layout is applied as `data-*` attributes on `<body>`: `data-model-size`, `data-model-align`, `data-model-level`, `data-card-size`, `data-card-align`, `data-card-level`.
- Presenter customisation is CSS-only on `.studio-stage .anchor-canvas`: `--model-scale`, `--model-x`, and `--model-y`, with `transform-origin: 50% 100%`. The anchor's own root motion, shot transform, and action code are untouched.
- Card customisation uses `--card-width`, `--card-x`, and `--card-bottom` on `.studio-lower-third`, so the visibility transition still works and the card can be left/centre/right aligned.
- New URL parameters (`modelSize`, `modelAlign`, `modelLevel`, `cardSize`, `cardAlign`, `cardLevel`) are persisted by `syncUrl()` when they differ from the defaults, and restored on reload.
- Responsive variants keep each card size and level usable below 900px instead of letting the desktop rule win through specificity.

**Key files:** `studio.html`, `assets/studio.js`, `assets/studio.css`, `README.md`, `STREAMING.md`

**Verification**

- At 1920×1080 with the stage shifted `288px` by the wide shot:
  - default card: `720px` wide at `x≈58`.
  - centre card: `x≈600` (`(1920 − 720) / 2`).
  - right card: `x≈1142` (`1920 − 58 − 720`).
  - compact card: `560px` wide; wide card: `920px` wide.
  - card level moved the bottom edge as expected while staying above the ticker.
- At 700×554 (responsive path): standard `392px`, compact `294px`, wide `504px`; left/centre/right and low/high all stayed inside the 700px frame and above the ticker at `y≈516`.
- Presenter matrix checks: `large` produced `scale(1.15)`, `small` produced `scale(0.85)`, and left/right/low/high produced the expected signed translations.
- A long Tamil headline rendered all lines: `clientHeight === scrollHeight`, `-webkit-line-clamp: none`, `overflow: visible`.
- Reloading a URL with non-default layout parameters restored both the body data attributes and the select values.
- No console errors in live or static mode.

**Notes**

- The card is allowed to grow tall to show the full title. This is deliberate: broadcast readability wins over a fixed card height. Extremely long titles can reach the upper third of the frame; shorten the source headline at the feed level if that becomes a problem.
- The presenter transform scales the whole canvas, not the 3D model. That keeps the anchor API unchanged, but in the `close` shot a very large scale can crop the top of the head. Use `medium` or a lower model level for tight shots.
- Layout choices are operator preferences, not editorial state, so they are not persisted to `localStorage`; the URL is the source of truth.

---

### C13 — Clearer studio speech, especially Tamil

**Goal:** make Tamil sound clear and unhurried in the studio, give the other Indic channels a suitable voice, and leave English behaviour unchanged.

**Problems found**

- The studio used one global `state.rate` and always `pitch: 1`. Tamil inherited the English pace and used the same 140-character chunks, which made long Tamil words and final syllables sound rushed or clipped.
- `pickVoice()` gave neural voices only a small bonus, and the result was invisible to the operator. There was no way to choose or test a better voice.
- speech-dispatcher exposes many `Tamil+Name` pitch presets, all backed by the same robotic espeak engine, and one could win the ranking.
- Voice choice was not remembered, so every reload could silently fall back to a worse engine.

**Delivered**

- `SPEECH_PROFILES` in `assets/studio.js` defines a per-language `baseline` rate, `pitch`, inter-chunk `pause`, `maxChunk`, and a localized test phrase.
- `speechRate()` returns `clamp(state.rate × baseline, 0.6, 1.6)`. `state.rate` remains the operator multiplier, so `?rate=0.8` on Tamil gives an effective `0.72`. The same effective rate is used for the utterance, the duration estimate, and the anchor's lip-sync timing.
- Default effective rates: Tamil `0.9`, Malayalam `0.88`, Hindi `0.92`, Telugu/Kannada/Bengali/Marathi `0.9`, English `1.0`.
- Maximum chunk length is per language: Tamil `110`, Malayalam `105`, Telugu/Kannada/Bengali/Marathi `115`, Hindi `120`, English `150`. A `pause` timer runs after sentence-ending chunks, so engines do not clip the start of the next sentence; chunks that continue the same long sentence use a much shorter gap (45 ms max).
- `scoreVoice()` strongly prefers neural/natural/premium/enhanced/wavenet/Siri names, then Google and Microsoft/Azure, then known Indic voice names. It penalises `espeak`, `robot`, `compact`, `festival`, `pico`, and speech-dispatcher `+` variants.
- `voicesForLanguage()` filters to the active locale, sorts by score, and deduplicates near-identical names, capped at 16 options. `resolveVoice()` prefers the saved `voiceURI` for that language, then the top-scored voice.
- Voice choices are saved per language in `localStorage` under `on-studio-voices` (for example `{"ta":"ta-google"}`). The URL intentionally does not carry a voice URI.
- New operator controls: **Voice**, **Speech pace** (`0.8`–`1.3` multipliers; a custom `?rate=` value is added to the list), and **Test voice**.
- Changing the voice while an unpaused story is active calls `showStory(state.index)`, so the story restarts immediately with the new voice. **Test voice** refuses while a story is active and asks the operator to wait.
- Voice resolution is no longer gated on news fetching. Startup runs `refreshVoices()` concurrently with `loadNews()`, and `switchLanguage()` resolves the new channel's voice before fetching its feed. The picker updates even when the feed request is slow or fails; previously the voice stayed `null` until the fetch completed. The start curtain also restores its normal prompt when moving from a silent channel to one with a voice.
- `syncUrl()` persists a non-default pace multiplier as `rate` (for example `rate=0.80`) and removes it at the default.

**Key files:** `assets/studio.js`, `studio.html`, `assets/studio.css`, `README.md`, `STREAMING.md`

**Verification**

- Mocked `speechSynthesis.getVoices()` with 13 voices (Tamil, English, all Indic channels, plus an unrelated Japanese voice) and loaded the live studio at `http://127.0.0.1:8080/`.
- Tamil ranked `Microsoft Valluvar Online (Natural)` above `Google தமிழ்`, plain `Tamil (India)`, and `Tamil+Adam`, and the picker listed only Tamil voices. English ranked `Microsoft Heera` above Google UK; Hindi selected `Microsoft Swara`; the remaining channels selected their only matching voice.
- **Test voice** produced these effective rates with pace at `1.0`: Tamil `0.9`, English `1.0`, Hindi `0.92`, Telugu `0.9`, Malayalam `0.88`, Kannada `0.9`, Bengali `0.9`, Marathi `0.9`; pitch stayed `1` and the locale was correct for every channel.
- Selecting pace `0.8` wrote `rate=0.80` to the URL. Reload restored the `0.8` select value, the saved Tamil voice, and a Tamil test utterance at `0.72`.
- Changing the voice during an active Tamil story restarted it from the first chunk with the new `voiceURI`; `localStorage` updated to `{"ta":"ta-basic"}`.
- The no-voice path still shows `No voice for this language`, disables the picker, and keeps the bulletin running silently.
- No console errors in live mode.

**Notes**

- **Real audible Tamil was not verified in this environment.** Headless Chromium reports `voiceCount: 0`, and the ranking/pace checks used a mocked `speechSynthesis`. The code improves the odds and the cadence, but it cannot manufacture a neural voice: on a Linux box with only espeak-ng, Tamil remains intelligible rather than natural.
- Keep `state.rate` as a multiplier. Do not bake the baseline into the URL or the pace select, or switching languages will carry the wrong effective speed.
- Do not raise the English baseline or its chunk size; English was explicitly left at its previous behaviour.
- The studio still uses system `speechSynthesis`. The optional 38 MB MMS neural voice remains a main-reader feature; wiring it into the studio would add a long first-chunk delay to a live broadcast.
- Saved voice URIs are specific to a browser profile and OS. A different machine falls back to the best-scored local voice.
- `Tamil+Adam` and similar variants are all espeak pitch presets. The `+` penalty pushes them down, but if that is the only Tamil voice installed, no front-end change can make it sound neural.

---

### C14 — Reliable pause, visible photos, studio story images

**Goal:** make pause actually stop speech in both readers, show article photos on the main page without hovering, and bring publisher images into the studio lower-third without risking the broadcast.

**Problems found**

- Both readers called `speechSynthesis.pause()`. Several engines keep speaking after that call, and others never recover on `resume()`. The UI said "Paused" while audio continued.
- On the main page, `.media-fallback` was absolutely positioned while the `<img>` was a static element. The fallback painted above the photo. Hovering a card applied `transform: scale()`, which created a stacking context and made the photo appear, so the bug looked like a hover-only image.
- Card images also use `loading="lazy"`, so they stay unloaded until the card nears the viewport. That is normal, but it made the stacking bug harder to see during a quick check.
- The studio lower-third had no image element, even though every article already carried an `image` URL from the feed parser.

**Delivered**

- `assets/app.js`
  - `pausePlayback()` now records progress, hard-cancels the utterance, bumps `state.token`, clears the start watchdog, and leaves `chunkIndex`/`chunkCharsBefore` intact. `speechSynthesis.pause()` is no longer called.
  - `resumePlayback()` re-speaks the current chunk through `speakChunk()` with a fresh token. The offline neural voice keeps native audio pause/resume because it is reliable.
  - `speakOfflineChunk()` no longer starts prepared audio when the operator paused while synthesis was still running.
- `assets/studio.js`
  - `togglePause()` uses the same hard-cancel/restart approach. It preserves `chunkIndex`, clears the chunk and watchdog timers, and re-speaks the interrupted chunk on Play.
  - `renderStoryImage()` validates the URL with `safeUrl()` (http/https only), swaps the image, and hides a broken image so the source monogram remains visible.
  - `state.images`, the `ctrlImages` toggle, and `?images=0` control the panel. Toggling re-renders the current story and updates the URL.
  - The pre-start preview now calls `renderStory()`, so the first photo appears behind the start curtain too.
- `assets/styles.css`
  - Lead and card photos are `position: relative; z-index: 1`; the fallback is `z-index: 0`; the bottom gradient is `z-index: 2`; source and time badges are `z-index: 3`. Photos no longer depend on hover to become visible.
- `studio.html` / `assets/studio.css`
  - New `.lt-media` panel between the copy and the story number, with `ltImage` and a monogram fallback.
  - The panel uses a clamped width (`104px`–`190px`) and hides below `640px`, plus on compact cards below `1200px`, so long Tamil headlines keep the left safe area.

**Verification**

- Mocked `speechSynthesis` with a 3-second utterance and loaded temporary live test pages.
- Studio: pause made no new utterance for 1.4 s, `speechSynthesis.pause()` was never called, `cancel()` ran, and Play re-spoke the same chunk text.
- Main reader: the same test showed `is-speaking` removed on pause, no new utterance while paused, and the same chunk restarted on resume.
- Main page, Tamil lead: image loaded at `1200×720`, `elementFromPoint` at the photo centre returned `IMG`, fallback `z-index 0`, photo `z-index 1`. A card photo loaded at `1600×900` and sat above its fallback.
- Studio live: `1200×720` photo rendered in `.lt-media`; toggling **Story images** hid it and wrote `images=0`, toggling back restored it. A deliberately broken URL left the panel visible with the monogram and no uncaught exception.
- Studio static (`?static=1`): `240×134` snapshot photo rendered; no console errors.
- At a 1000 px preview width the lower-third stayed readable; the image hid on compact cards and at phone width. The panel is hidden at `≤640px` and on compact cards at `≤1200px`.

**Notes**

- Pause restarts the interrupted chunk from its beginning. A few words may repeat; no words are skipped. This is the trade-off for engines that cannot pause reliably.
- Publisher images are optional. A missing, blocked, or non-https image shows the monogram and never stops the bulletin.
- Real audible speech was still not available in this environment; the pause checks used a mocked engine. The hard-cancel path is engine-independent, but audible quality remains a local voice concern.
- `images=0` is written only when the panel is disabled. The default URL stays short.

**Key files:** `assets/app.js`, `assets/studio.js`, `assets/styles.css`, `assets/studio.css`, `studio.html`, `README.md`, `STREAMING.md`

---

### C15 — Studio scenes and right-side wall screen

**Goal:** make the studio set feel like a real broadcast studio by adding several attractive, selectable backdrops and a large wall screen on the right, and move publisher photos out of the lower-third so long headlines keep their full width.

**Problems found**

- The studio had one fixed navy backdrop. The operator could change the presenter and card but not the room, so every saved URL looked the same.
- The C14 lower-third photo panel competed with the headline for width and read like a card thumbnail rather than a broadcast image. It also disappeared on compact and narrow cards, so the article photo was often lost.
- The wide-shot presenter offset pushed the anchor to the right third (`translateX(15%)`), exactly where a right-side screen needed to live.
- The `NEXT` card occupied the upper-right corner, which would collide with the new screen.

**Delivered**

- `assets/studio.js`
  - Added `SCENES`/`SCENE_LABELS`, `state.scene`, and `?scene=` parsing with `newsroom` as the default and an invalid-value fallback.
  - Added the `ctrlScene` select, `applyChrome()` dataset write, and `syncUrl()` persistence (the default is omitted, so a plain URL stays short).
  - Replaced `renderStoryImage()` with `renderStoryScreen(story, index)`. It fills the screen source, story index, source initial, and photo; it clears the photo when images are off and keeps the branded fallback visible while loading or after a failure.
  - The **Wall screen photos** toggle and `?images=0` now control the wall screen, not the lower-third. Toggling re-renders the current story and updates the URL.
  - The pre-start preview also fills the screen, so the first photo is ready behind the start curtain.
- `studio.html`
  - Added `.studio-wall-screen` after `.studio-room` and before the presenter stage: bezel, panel, LIVE/source/index chrome, media area, branded fallback (source initial, ON wordmark, LIVE NEWS caption), scan lines, glass glare, and footer.
  - Added the **Scene** select with Newsroom, Amber desk, Teal studio, Midnight, Crimson, and Graphite.
  - Removed the lower-third `.lt-media` figure and its image/monogram IDs.
- `assets/studio.css`
  - Added scene variables (`--room-bg`, `--glow-a`, `--glow-b`, `--floor-bg`, `--grid-line`, `--scene-accent`, `--scene-accent-soft`) and six `body[data-scene]` palettes. The room gradient, practical lights, floor bounce, wall grid, and screen glow all read from those variables.
  - Added the wall-screen bezel/panel/chrome/media/fallback/scan/glare/footer styling. The screen sits behind the presenter: room `z-index: 0`, screen `1`, stage `2`, vignette `3`, with the existing overlays above that.
  - Changed the wide-shot offset to `translateX(-6%)` (and `-10%` at `≤900px`) so the presenter sits between the lower-third and the screen. The offset returns to `0` at `≤640px`, where the screen is hidden.
  - Moved the `NEXT` card to the upper-left, under the brand, so it does not collide with the screen.
  - Hid the wall screen in green-screen and bare modes, and removed the lower-third image styles.
- Documentation: `README.md`, `STREAMING.md`, and this checkpoint.

**Verification**

Firefox 160.0 (headless) was driven through the Marionette protocol against the live server and against `?static=1`. This replaced the earlier Chromium checks for this feature.

- **Scenes:** all six options changed `body.dataset.scene`, the computed `.studio-room` gradient, the screen-glow colour, and `?scene=` in the URL. The default and an invalid `?scene=bogus` both fell back to `newsroom`; reloading a saved `scene=teal` URL restored Teal.
- **Wall screen:** at `1920×1080` the screen rendered at roughly `748×421` on the right (`x≈1102`) with the photo visible. The lower-third rendered on the left (`right≈778`), so the two graphics did not overlap horizontally. The lower-third contained no `<img>`; the only article image was inside the wall screen.
- **Images off / broken:** `?images=0` and the **Wall screen photos** toggle hid the photo, removed `has-photo`, kept the branded ON fallback visible, and wrote `images=0`. Toggling back restored the photo and removed `images=0`. An English story with a missing/broken Guardian image showed the branded fallback with a `T` monogram instead of a broken-image icon.
- **Live and static:** the live `/api/news` path and `?static=1` both populated the screen source, index, and photo. A live Tamil story rendered a `280px`-wide publisher photo on the screen.
- **Pause/resume:** the control changed to **Play** on pause and back to **Pause** on resume without losing the screen or story.
- **Language:** switching to English updated the document language, lower-third, screen source, and story text; the missing Guardian photo exercised the fallback path.
- **Modes and layout:** green-screen mode set the screen to `display: none`; bare mode hid both the screen and lower-third. At `900×600` the screen stayed visible at `306×172` and the lower-third stayed left of it; at `640×480` the screen was hidden and the wide-shot offset returned to `0`.
- **Card alignment:** the default `left` card clears the screen horizontally. With `cardAlign=center` or `right`, the screen lifts to `clamp(96px, 10.5vh, 148px)` and trims to `clamp(300px, 34vw, 680px)` so it stays under the clock and above the card. At `1920×1080` the lifted screen ended at `y≈472` while even the raised card began at `y≈508`; the standard and raised right/centre layouts no longer overlapped. Extreme `cardSize=compact&cardLevel=high` combinations at short viewports still overlap vertically, but the card paints above the screen (`z-index 5` vs `1`), so the headline always stays readable and the card simply covers the screen's lower edge.
- **Layers:** computed z-indexes were room `0`, screen `1`, stage `2`, vignette `3`. The presenter therefore renders in front of the screen, as intended.
- **Console/network:** the studio CSS, JS, language registry, anchor, snapshots, and model all returned `200`/`304`; Firefox's content-console output showed no studio errors during the scene, image, pause, language, mode, and responsive runs. (A deliberate `console.error` was used once to confirm the logging path worked.)

**Notes**

- This supersedes the C14 lower-third image panel. C14 remains the record of the pause and main-page photo work; the `.lt-media` markup and styles no longer exist.
- The screen is intentionally behind the presenter. In `medium` and `close` shots the presenter can overlap the left edge of the screen; the article image and chrome remain readable, and the wide shot is the cleanest framing for a photo-led story.
- The screen is tuned for the default lower-left card. Centre and right card alignments lift and trim it automatically; a very tall compact-and-raised card can still cover its lower edge. Prefer the default card layout for photo-led bulletins.
- C17 later changes the photo fit from `cover` to `contain`, so the full source frame is visible and the branded fallback hides while a photo is displayed.
- `images=0` now means "branded screen fallback", not "hide the lower-third thumbnail". The default URL is unchanged.
- Scene names are validated in one place (`SCENES`); adding a scene needs one option in `studio.html`, one entry in `SCENES`/`SCENE_LABELS`, and one CSS block.
- Real audible speech remains untestable in this environment. The pause/language checks used the real page state, but headless Firefox has no useful installed voices.
- OBS capture, real RTMP, and the offline MMS voice remain outside this checkpoint.

**Key files:** `assets/studio.js`, `assets/studio.css`, `studio.html`, `README.md`, `STREAMING.md`

---

### C16 — Broader action set and live rotation

**Goal:** give the presenter more broadcast-appropriate gestures and make the live bulletin deliberately use the whole set instead of a small handful of story-transition poses.

**Problems found**

- The gesture library already contained `weigh`, `chopRight`, and `explainLeft`, but they were only reachable through the random speech layer; the operator had no buttons for them.
- The live transition picked from `walk`, `present`, `point`, and `sporty` only. `wave`, `pointLeft`, and `stretch` depended on random auto-actions, so an operator could watch a long bulletin without seeing them.
- The random auto-action scheduler could fire while a manual pose was still running and replace it.
- `finishStory()` played a transition action and `showStory()` immediately played a second one, so two poses competed around every story change.

**Delivered**

- `assets/anchor.js`
  - Added a mirrored `waveLeft` gesture and wired its hand travel alongside `waveRight`.
  - Added four actions: `waveLeft`, `weigh`, `chop`, and `explain`.
  - Excluded both wave gestures from `SPEECH_GESTURES`, so the presenter does not greet mid-sentence by accident.
  - Expanded the random auto-action pose pool to all ten non-entrance poses.
  - Auto-actions now wait for the current action to finish (`!action`) instead of interrupting a manual or transition pose.
- `assets/studio.js`
  - `ACTION_LABELS` now exposes sixteen buttons: walk, run, wave, wave left, point, point left, present, weigh, explain, chop, sporty, stretch, walk in, walk out, run in, run out.
  - Added `LIVE_ACTIONS`, a fixed broadcast-safe rotation: present, point, point left, weigh, explain, chop, wave, wave left, walk, sporty, stretch, run.
  - `nextLiveAction()` advances one entry per story transition and filters out walk/run in the `close` shot.
  - `finishStory()` uses that rotation; the duplicate pose call was removed from `showStory()`.
  - `state.liveActionIndex` resets on a fresh broadcast, so every run starts with the same opening rhythm.
- Documentation: `README.md`, `STREAMING.md`, and this checkpoint.

**Verification**

Firefox 160.0 (headless) was driven through Marionette against `?static=1&autoplay=1&anchorDebug=1`.

- **Buttons:** the panel rendered sixteen action buttons in the expected order. Clicking each one produced the matching `snapshot().action` for all sixteen names, including the four new poses and all four entrances/exits. `resetPosition()` returned `rootX` to `0`.
- **New poses:** `weigh` opened both palms, `explain` led with the left hand, `chop` used the right-hand emphasis, and `waveLeft` raised and waved the left hand. Screenshots were checked at 1600×900 and 1920×1080.
- **Live rotation:** browser speech was mocked to end each chunk immediately, then every `playAction` call was recorded. In `wide`, thirteen calls appeared in order: `walkIn`, then `present`, `point`, `pointLeft`, `weigh`, `explain`, `chop`, `wave`, `waveLeft`, `walk`, `sporty`, `stretch`, `run`. In `close`, eleven calls appeared and neither `walk` nor `run` was present.
- **Panel fit:** at 1920×1080 the open panel was `1500×240`; at 900×600 it was `846×420`, with no horizontal or vertical overflow. The action row wrapped to two lines.
- **No console errors** appeared during the button, pose, rotation, or layout checks.

**Notes**

- The rotation excludes `walkIn`/`runIn`/`walkOut`/`runOut`; those remain manual buttons plus the opening `walkIn`, so the presenter never teleports between stories.
- `?actions=0` still disables both the story-transition rotation and the anchor's random auto-actions.
- A new broadcast-safe action needs three additions: an `ACTIONS` entry in `anchor.js`, an `ACTION_LABELS` row in `studio.js`, and (if it should appear live) an entry in `LIVE_ACTIONS`.
- The `close` shot deliberately drops locomotion; use `wide` or `medium` to see the complete rotation.
- Real audible speech quality remains untestable here; the live-rotation check mocked `speechSynthesis.speak` so the story timeline could be exercised quickly.

**Key files:** `assets/anchor.js`, `assets/studio.js`, `README.md`, `STREAMING.md`

---

### C17 — Uncropped screen photos, speech subtitles, and click-only controls

**Goal:** keep the whole publisher photo visible on the wall screen, caption the anchor's speech, and stop ordinary mouse movement from revealing the operator panel during a live capture.

**Problems found**

- `.screen-image` used `object-fit: cover`. Wide studio screens cropped portrait and square article photos, cutting off faces and edges.
- Speech was split into chunks for lip sync, but the chunks were invisible. A viewer could hear a sentence and not see it, and there was no fallback for noisy rooms or muted playback.
- A document-level `mousemove` listener called `showControls()` on every movement. Moving a mouse near the studio during a recording revealed the operator panel. The panel also auto-hid after 4.5 seconds even while an operator was using it, because the old reveal loop was what kept resetting the timer.

**Delivered**

- `assets/studio.css`
  - `.screen-image` now uses `object-fit: contain` with centred positioning and a dark matte, preserving the source aspect ratio.
  - When a photo loads, `.studio-wall-screen.has-photo` hides the branded fallback and darkens `.screen-media`, so letterbox bars stay black instead of showing the ON glyph.
  - Added `.studio-subtitle`: a rounded, blurred caption band above the ticker, right-aligned so it clears the lower-left card. It fades in and out and never receives pointer events.
  - The watermark fades out while a caption is visible, and the subtitle is hidden in bare mode.
  - At `≤900px` the caption narrows; at `≤640px` it becomes a right-hand column so it stays clear of the card while the wall screen is hidden.
- `studio.html`
  - Added `<p class="studio-subtitle" id="studioSubtitle">` between the ticker and the watermark.
  - Changed the controls hint from "Move the mouse for controls" to "Click the studio for controls".
- `assets/studio.js`
  - Added `showSubtitle()` and `hideSubtitle()`.
  - `speakChunk()` shows each chunk when it is queued (and again on `onstart`); the caption remains through the inter-chunk gap.
  - `finishStory()`, `cancelSpeech()`, pause, and language changes clear it.
  - `testVoice()` captions its sample phrase.
  - Silent or failed speech still captions the current chunk so the visual bulletin stays useful.
  - Replaced the `mousemove` reveal with a document `click` toggle. Clicks inside `#studioControls`, the start curtain, links, buttons, selects, inputs, textareas, and labels are ignored, so form controls keep their own behaviour.
  - `showControls()` now forces a reflow and adds `is-open` immediately; it no longer schedules an auto-hide, so the panel stays up until dismissed.
- Documentation: `README.md`, `STREAMING.md`, and this checkpoint.

**Verification**

Firefox 160.0 (headless) was driven through Marionette against `?static=1&autoplay=1&anchorDebug=1`.

- **Aspect ratio:** a `240×134` article photo in a `720×326` screen computed `object-fit: contain`, so the content was letterboxed with side bars rather than stretched or cropped. A synthetic `300×900` portrait image rendered as a tall centred strip with dark bars on both sides. The branded fallback had `opacity: 0` while `has-photo` was set.
- **Fallback:** `?images=0` kept `has-photo` off, hid the `<img>`, and left the branded fallback fully visible (`opacity: 1`, glyph shown).
- **Subtitles:** with mocked speech, the caption text changed from the headline chunk to the description chunk as the story advanced. Pause removed `is-visible`; Play restored it when the interrupted chunk restarted. Story end and language switch clear it.
- **Click-only controls:** repeated `mousemove` events left the panel hidden. A click on the studio opened it (`hidden=false`, `is-open`), a click on a label inside the panel kept it open, and a second studio click hid it. `C` and `H` still opened and closed it. The old 4.5-second auto-hide no longer fires while the panel is in use.
- **Responsive layout:** at `1920×1080` the caption sat at the right of the card (`x≈982`, card right `≈778`); at `900×600` it was `x≈549` against card right `≈531`; at `640×480` it became a right column (`x≈397`, card right `≈378`). No caption/card overlap in the default layout, and the caption stayed above the ticker.
- **Bare mode:** the subtitle, controls, and wall screen all computed `display: none`.
- **No console errors** appeared during the image, caption, control, or responsive checks.

**Notes**

- Captions are chunk-level, matching the lip-sync timeline. There is no per-word highlight or translation step; the text is the same language being spoken.
- `object-fit: contain` intentionally leaves letterbox bars on mismatched aspect ratios. Hiding the fallback when `has-photo` is set is what keeps those bars clean.
- The panel is now persistent by design. Click the studio again, click outside the panel, or press `H` to close it; `C` reopens it.
- The phone layout uses a narrow right-hand caption column. It is a preview-oriented compromise because the lower-third is wide at that breakpoint and the wall screen is hidden.

**Key files:** `assets/studio.css`, `assets/studio.js`, `studio.html`, `README.md`, `STREAMING.md`

---

### C18 — Speech continuity and live-source audit

**Goal:** make sure a spoken story reaches the end of every sentence without an audible mid-sentence break, and confirm every configured feed is still live and current.

**Problems found**

- Studio chunks always waited the full per-language `pause` (90–180 ms), even when a long sentence had been split only to stay under the engine's safe chunk size. That made a single sentence sound like several sentences.
- The reader prefixed the source name without a space (`From The Hindu.PM Modi…`). The chunker corrected it before speaking, but the raw speech text and progress calculation were inconsistent.
- Titles ending in punctuation plus a quote (for example `…చేశానేమో!"`) received an extra period. The sentence splitter then dropped that period, so one non-whitespace character could disappear from the spoken text.
- The chunker fell back to a hard cut at the character limit when it could not find a space in the first 40 characters. That could split a long word across two utterances.
- `mathrubhumi` pointed at `/rss/news.xml`, which now returns `404`.
- `puthiyathalaimurai` used a FeedBurner URL frozen at **2015**.
- `oneindia-bengali` and `oneindia-marathi` returned valid XML but their newest stories were from October and November 2026; the publisher's own site also showed stale dates.

**Delivered**

- `assets/studio.js`
  - `onend` now checks whether the chunk ended a sentence. Sentence-ending chunks keep the full language `pause`; chunks that continue a split long sentence use at most **45 ms**, so the sentence flows instead of sounding finished.
  - `storyText()` no longer adds a second period when the headline already ends with punctuation and a quote.
  - `splitChunks()` preserves punctuation after closing quotes and, when the limit is reached, moves to the next word boundary instead of cutting through a word.
- `assets/app.js`
  - `articleSpeechText()` now inserts a space between the source prefix and the story body, and uses the same headline punctuation guard.
  - `splitSpeechChunks()` gets the same punctuation and word-boundary fixes.
- `feeds.json`
  - Mathrubhumi → `https://www.mathrubhumi.com/rss/news` (current, 14 stories).
  - Puthiyathalaimurai → `https://www.puthiyathalaimurai.com/feed` (current, replaces the 2015 FeedBurner feed).
  - Bengali OneIndia → Google News বাংলা (current; the OneIndia site itself was stale).
  - Marathi OneIndia → Pudhari (current).
- Documentation: this checkpoint and the TTS notes in `README.md`.

**Verification**

- **Chunk completeness:** every live article in all eight languages was passed through the real `storyText()`/`splitChunks()` (studio) and `articleSpeechText()`/`splitSpeechChunks()` (reader) functions. Across all languages there were **0 empty chunks, 0 character losses, 0 word splits, and 0 missing final sentence marks**; no chunk exceeded its configured limit.
- **Queue continuity:** the reader was driven with a mocked `speechSynthesis`; all **3 expected chunks** for the test story were spoken once, in order, through the final sentence.
- **Punctuation regression:** a Telugu headline ending in `…!"` produced `…!` plus the next sentence, with no dropped character and no doubled period.
- **Sentence endings:** the studio now uses the full pause only after `.!?…`; long-sentence continuations use a 45 ms gap.
- **Feed audit:** all 46 feeds returned readable stories after the replacements. The 8 language APIs reported current articles with no stale flag.
- **Firefox 160.0:** no console errors during the chunk and playback checks.

**Notes**

- A long sentence is still split when it exceeds the safe chunk size. That is deliberate: Chromium can drop long utterances. The difference is that the split is now almost gapless, while real sentence boundaries keep the clearer cadence.
- Feed freshness is checked at snapshot/live fetch time. A publisher can still go stale later; `sources[].ok` and `stale` in the API are the runtime signals.

**Key files:** `assets/studio.js`, `assets/app.js`, `feeds.json`, `README.md`

---

### C19 — Studio cycle refresh

**Goal:** a studio left running for hours should finish the stories it has loaded, then pick up the newest published snapshot and start the next cycle without a page reload — including on GitHub Pages, where there is no backend.

**Behaviour**

- Refresh runs only when the last loaded story ends (or is skipped past) **and** auto-advance is on. With `?advance=0` the studio still stops at the end of the list, as before.
- Static mode re-reads `data/news-<lang>.json` (then `data/fallback-<lang>.json`). Live mode re-reads `/api/news?lang=<lang>` and only falls back to snapshots if the API fails.
- If the refresh finishes while the operator has paused, or while auto-advance was switched off during the fetch, the new list is loaded and `state.resumeAdvance` is set; **Play** starts the new cycle.
- If the refresh fails or returns nothing usable, the current list keeps looping. A working live/snapshot list is never replaced by the older offline fallback.
- `state.refreshing` blocks duplicate refreshes. If the language changes mid-fetch, the response is discarded (`'superseded'`) so a stale language can never start speaking.

**Implementation**

- `fetchNews(language = state.lang)` now takes the language explicitly, so a refresh can detect that the channel changed while it was fetching.
- `applyStoryPayload(result)` centralises filtering, the 60-story cap, source label, index reset, and ticker rebuild for both initial loads and refreshes.
- `loadNews()` is now a thin wrapper around `fetchNews()` + `applyStoryPayload()`.
- `refreshCycle()` returns `applied`, `superseded`, `busy`, or `failed`.
- `nextStory()` is `async`; at the end of the list it awaits `refreshCycle()` and only wraps the old list when the refresh failed.

**Verification (Firefox 160.0)**

- **Static refresh:** a test server returned a marker headline on the second `data/news-ta.json` request. The studio played/skipped all 60 loaded stories, made exactly **one** extra snapshot request, rebuilt the ticker, and showed the marker as story `01`. Three extra Next presses during the fetch produced no duplicate request.
- **Paused refresh:** with a delayed response, pressing Space during the fetch loaded the new list but left the play button on **Play** and the index at `60`. Pressing Play advanced to the marker story `01`.
- **Language race:** a delayed Tamil refresh was started, then the operator switched to English. The English list loaded and the late Tamil marker never appeared.
- **Live refresh:** the same end-of-cycle action produced exactly one extra `/api/news?lang=ta` request, no snapshot request, and restarted at `01`.
- **No regressions:** static mode still made zero `/api/news` calls; Python/shell/JSON/HTML/CSS preflight passed.

**Notes**

- GitHub Pages still publishes snapshots every 30 minutes; the studio can only pick up a snapshot that has already been committed and deployed. A cycle shorter than the publish interval simply reloads the same list.
- The main reader is unchanged: it still polls every 2 minutes while idle and visible.

**Key files:** `assets/studio.js`, `README.md`

---

### C20 — Start curtain race

**Symptom:** occasionally the **Go live** curtain came back after it had already faded, and clicking the button again did nothing.

**Root cause**

- `init()` awaited the first news request, then ran `els.start.classList.remove('is-hidden')` in its non-autoplay branch.
- If the operator clicked **Go live** before that request finished, `beginBroadcast()` had already set `state.started = true` and hidden the curtain. When the first request resolved, `init()` re-showed the curtain anyway.
- The button was then dead: `beginBroadcast()` begins with `if (state.started) return;`.

**Fix**

- `init()` only shows the curtain when `!state.started`.
- `beginBroadcast()` treats a click after start as "make sure the curtain is hidden" instead of returning silently.
- The first news request is stored in `state.bootLoad`; a start click joins that promise rather than racing a second fetch. This also removes a case where one load could fail and wipe the list the other had just loaded.
- `init()` clears `state.bootLoad` once the request settles.
- The failed-load path still sets `state.started = false` and restores the curtain, so the operator can retry.

**Verification (Firefox 160.0)**

- Delayed first snapshot + immediate click: curtain stayed hidden after the load settled.
- Normal click after load, and `?autoplay=1`: both started at story `01`.
- First snapshot and fallback forced to fail: the curtain returned, and a second click retried and started successfully.
- Cycle-refresh, paused-refresh, language-race, and live-refresh tests still pass.

**Key files:** `assets/studio.js`

---

### C21 — ON rebrand and studio entry

**Goal:** rename the public site to **ON (Open News Network)** without breaking saved preferences or existing deployments, and make the studio reachable from the main page.

**Changes**

- Public titles, meta descriptions, header brand, footer, player labels, and source fallbacks now use ON.
- Channel names are `ON` plus the language in its own script: `ON தமிழ்`, `ON English`, `ON हिन्दी`, `ON తెలుగు`, `ON മലയാളം`, `ON ಕನ್ನಡ`, `ON বাংলা`, `ON मराठी`.
- Added a prominent **ON Studio** link in the main header, with a compact 375px layout that hides the secondary English label and keeps all header controls on one row.
- Studio wordmarks, ticker label, watermark, start card, wall-screen fallback, source fallbacks, page titles, and voice-test phrases now use ON.
- This checkpoint covered visible copy only; C22 migrates the internal namespace (storage keys, globals, anchor API, handler class, and tooling names) to ON.
- The server's public metadata now reports `ONNews/1.0` and `/api/health` returns `service: "on-news"`.

**Verification (Firefox 160.0)**

- Main page: title, brand, tagline, footer, sources text, player region, and the ON Studio link all render correctly in English and Tamil.
- All eight language-menu options show the ON prefix and the native script.
- Clicking the header button reaches `studio.html`; the studio title, brand, language pill, ticker, watermark, start card, and wall-screen fallback all use ON.
- English and Tamil studio chrome both pass, and the start curtain still starts and hides correctly.
- True 375px viewport: no horizontal overflow, ON Studio remains visible, and the compact language toggle shows only `ON தமிழ்`.
- Cycle-refresh, paused-refresh, language-race, and start-retry tests still pass; Python/shell/JSON/HTML/CSS preflight passes.

**Key files:** `index.html`, `studio.html`, `assets/languages.js`, `assets/app.js`, `assets/studio.js`, `assets/styles.css`, `assets/studio.css`, `server.py`, `README.md`, `STREAMING.md`

---

### C22 — Internal ON namespace

**Goal:** finish the rename so nothing in the project uses the old name, including code identifiers, storage keys, the debug API, the server class, CI identity, and tooling names.

**Changes**

- `ON_LANGUAGES` and `ON_LANGUAGE_ORDER` now replace the earlier prefixed globals in `assets/languages.js`, `assets/app.js`, `assets/studio.js`, and `assets/anchor.js`, including the `window`/`globalThis` bridges.
- Storage keys now live under `on.lang`, `on.theme`, `on.player.preferences.v1`, `on-studio-voices`, and `on.anchor.autostart` (sessionStorage).
- The debug API is `window.__onAnchor`, and the anchor-ready event is `on:anchor-ready`.
- The server request handler class is `ONHandler`.
- The CI commit identity is `on-news-bot`.
- Tooling uses the `on_studio` null sink, the `[on-stream]` log prefix, and `/tmp/on-*` logs/profile.
- Docs and streaming examples updated to the `on` namespace.

**Behaviour note:** renaming the storage keys resets language, theme, voice, and autostart preferences once, because the old keys are no longer read. The rename is intentional and no legacy migration is kept.

**Verification**

- A case-insensitive search for the old project name over the repository (excluding `data/` and `.git/`) returns no matches.
- Python compiles, shell syntax checks, JSON parses, and HTML IDs/asset references are intact.
- Firefox: main page and studio still load, switch languages, start the broadcast, and refresh at the end of a cycle with the new globals and storage keys.

**Key files:** `assets/languages.js`, `assets/app.js`, `assets/studio.js`, `assets/anchor.js`, `server.py`, `tools/stream.sh`, `.github/workflows/update-news.yml`, `README.md`, `DEVELOPMENT.md`, `STREAMING.md`

---

### C23 — Studio background music and levels

**Goal:** add a studio music bed and independent speech/music volume control, exposed both in the operator panel and through the URL.

**Changes**

- `studio.html` loads `assets/on_news_bgm.flac` in a hidden looping `<audio>` with `preload="none"`, so the 16 MB file is fetched only when the broadcast starts.
- State gained `music` (on by default), `musicVolume` (default `0.3`), and `speechVolume` (default `1`). `volumeParam()` reads a true `0` from the URL instead of treating it as missing.
- Speech uses `utterance.volume = state.speechVolume` for both stories and the voice check. Music volume is applied directly to the audio element.
- `syncBgm()` starts/pauses the bed with broadcast state: it plays only while `started && !paused && music`. Play/Pause, story end, and end-of-cycle pause all keep the two in sync. A document click retries playback when autoplay blocked the initial start.
- Operator panel adds **Speech volume**, **Music volume**, and a **Background music** toggle. `M` toggles music from the keyboard; the hint line lists it.
- `syncUrl()` writes `music=0`, `musicVolume=<0–1>`, and `speechVolume=<0–1>` only when they differ from the defaults.
- README, STREAMING, and the parameter tables document the new controls.

**Behaviour notes**

- Music follows Play/Pause rather than running independently, so a paused broadcast is silent apart from any UI feedback.
- Speech-volume changes take effect from the next chunk (the Web Speech API cannot change a live utterance); music-volume changes are immediate.
- In `autoplay=1` mode the browser may still block audio until the first click; the click handler retries the music bed.

**Verification (Firefox 160.0, headless)**

- With `?music=0`, the audio element stays paused; with music on, **Go live** starts it and the volume matches the slider.
- Moving each slider updates the element/utterance volume, the percentage label, and the URL; `0` is preserved as `0`, not dropped.
- `M` and the panel toggle pause/resume the bed, and Play/Pause pauses/resumes it with the broadcast.
- Reloading a URL with `musicVolume=0.15&speechVolume=0.8` restores both sliders and the audio level.

**Key files:** `studio.html`, `assets/studio.js`, `assets/studio.css`, `assets/on_news_bgm.flac`, `README.md`, `DEVELOPMENT.md`, `STREAMING.md`

---

### C24 — Production and deployment audit

**Goal:** verify the whole build on a static host, fix deployment risks, and document GitHub Pages end to end.

**Changes**

- Added `DEPLOYMENT.md`: branch deployment, snapshot workflow, custom domains, limits, caching, launch checklist, troubleshooting, rollback, and alternative static hosts.
- `tools/build_snapshot.py` now writes each language independently. A language where every source fails keeps its previous snapshot while healthy channels still publish; a per-language exception no longer aborts the run. The script exits non-zero only when no language produced a usable snapshot.
- `.github/workflows/update-news.yml` gained a 15-minute job timeout.
- `assets/studio.js` recognises `<html data-mode="static">` in addition to the existing `?static=1`, `*.github.io`, `*.pages.dev`, and `file:` checks, matching `assets/app.js`.
- Replaced the remaining “bilingual” footer/comment copy with “multilingual” and removed the old project folder name from the development guide.
- README now links the deployment guide, documents partial snapshot publishing and the custom-domain API fallback, and reflects the CDN-loaded optional modules.

**Verification**

- Static preflight: all 8 `news-*.json` and 8 `fallback-*.json` files parse, every snapshot has matching `language`/`articleCount`, unique article IDs, and only known `sourceId`s; all HTML `src`/`href` targets exist; no duplicate IDs; no root-absolute asset paths.
- Firefox, static mode: all 8 channels render on the main page and the studio; source filters, load-more, settings, theme toggle, player dock, and the operator panel work.
- Firefox, live mode: `/api/news` returns 80 English stories from 7/7 sources; invalid language returns 400; `/api/health` reports `on-news`; language switching and the studio audio path work.
- Simulated GitHub Pages project path (`/on/`): every asset and data file loads through relative URLs; no root-absolute requests.
- Simulated custom domain without an API (`/api/news` → 404): the main page and studio fall back to snapshots and render.
- Audio: BGM starts with the broadcast, pauses/resumes with Play/Pause, follows the `M` key and panel toggle, and preserves `music=0` and true-zero volumes. Speech and music sliders update labels and URL independently.
- Layout: no horizontal overflow at 1600×900 or 390×844; the operator panel fits both.
- No page errors or unhandled rejections were captured during the interaction runs.

**Known limits**

- GitHub Pages cannot set custom security headers, so the local server's CSP/HSTS-style headers do not apply in production.
- The 16 MB FLAC is fine for the current footprint but is the largest per-session bandwidth cost; transcode to Opus/MP3 if studio traffic grows.
- This workspace has no `git` binary, so the audit changes remain uncommitted.

**Key files:** `DEPLOYMENT.md`, `README.md`, `DEVELOPMENT.md`, `tools/build_snapshot.py`, `.github/workflows/update-news.yml`, `assets/studio.js`, `index.html`, `assets/styles.css`

---

### C25 — Region-aware language selection

**Goal:** a first-time visitor lands on the channel for their region (Tamil Nadu → Tamil, Kerala → Malayalam, and so on) without overriding a manual choice, and the studio defaults to English.

**Changes**

- `assets/app.js` resolves the reader language in this order: `?lang=` → saved `on.lang` → 24-hour geo cache (`on.geo.lang`) → live `ipwho.is` lookup → browser language → English.
- The region map covers Indian states/UTs that have a supported channel, plus Sri Lanka → Tamil and Bangladesh → Bengali. Unsupported states/regions fall through to the browser language, then English.
- The lookup is capped at 1.5 seconds, sends `no-referrer`, and is skipped when a manual choice exists or `?geo=0` is present. A manual pick during an in-flight lookup sets `manualLanguageChoice` and wins.
- Auto-detected languages are not persisted as a manual choice; only an explicit click (or an existing saved key) is. `?lang=` applies to the current visit.
- The main reader now accepts `?lang=` for links and testing.
- `assets/studio.js` defaults to English instead of Tamil when `?lang=` is absent.
- `server.py` CSP `connect-src` allows `https://ipwho.is` so live mode can perform the lookup.
- README, DEPLOYMENT, and the decision table document the chain, mapping, privacy, and opt-out.

**Verification**

- Region mapping verified for TN/PY, TG/AP, KA, KL/LD, WB/TR/AN, MH, UP/DL, LK, BD, US/CA, and Punjab (no match).
- Mocked `ipwho.is` end to end for every mapped region: the page switched channel, wrote the 24-hour cache, and produced no page errors.
- Verified `?lang=` override (not persisted), `?geo=0` (no request, no cache), fresh vs stale cache, saved-choice override, failed request, the 1.5-second timeout, and a manual click during an in-flight lookup.
- Studio verified to open on English and switch with `?lang=ta`.
- The sandbox browser has no external network, so the live `ipwho.is` request could not be exercised directly. The endpoint's CORS header (`access-control-allow-origin: *`) and response shape were confirmed with `curl`, and the full flow was exercised with a mocked response.

**Key files:** `assets/app.js`, `assets/studio.js`, `server.py`, `README.md`, `DEPLOYMENT.md`, `DEVELOPMENT.md`

---

## 4. Architecture

### 4.1 High-level shape

```text
                         ┌──────────────────────────────┐
                         │        GitHub Actions        │
                         │  every 30 min (best effort)  │
                         └──────────────┬───────────────┘
                                        │ tools/build_snapshot.py
                                        ▼
                    ┌─────────────────────────────────────┐
                    │ data/news-<lang>.json  (snapshots)  │
                    │ data/fallback-<lang>.json (offline) │
                    └──────────────┬──────────────────────┘
                                   │
        ┌──────────────────────────┴──────────────────────────┐
        │                                                     │
        ▼                                                     ▼
┌─────────────────┐                                  ┌─────────────────┐
│   index.html    │                                  │   studio.html   │
│  assets/app.js  │                                  │ assets/studio.js│
│ assets/styles   │                                  │ assets/studio.css│
└────────┬────────┘                                  └────────┬────────┘
         │                                                    │
         │ lazy import                                        │ lazy import
         ▼                                                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                          assets/anchor.js                             │
│  three.js 0.170.0 + GLTFLoader (CDN)  →  assets/model.glb (local)    │
│  lip sync · gestures · locomotion · shots · debug API                 │
└──────────────────────────────────────────────────────────────────────┘

Live mode only:
browser → server.py → feeds.json → publisher RSS
        ← /api/news normalised JSON
```

### 4.2 Runtime modes

| Mode | Trigger | News source | Speech | Use |
| --- | --- | --- | --- | --- |
| Live | `python3 server.py` | `/api/news` | `speechSynthesis` | Local development, self-hosting |
| Static | GitHub Pages, `?static=1`, `file:` | `data/news-<lang>.json` → fallback | `speechSynthesis` | Public deployment |
| Silent | No voices or speech failure | Same as above | None, visual only | Headless or restricted browsers |
| Offline anchor | CDN/WebGL/model failure | Same as above | Still works | Low-end devices, blocked CDNs |

### 4.3 File responsibilities

| File | Responsibility | Notes |
| --- | --- | --- |
| `index.html` | Start-page shell | Hero, on-air panel, stories, queue, sources, player, settings, anchor stage |
| `studio.html` | Broadcast shell | 16:9 stage, wall screen, overlays, start curtain, controls |
| `assets/app.js` | Main reader | RSS fetch, rendering, queue, TTS, preferences, anchor bridge |
| `assets/studio.js` | Broadcast controller | News load, scenes, wall screen, lower-thirds, TTS, actions, keyboard, URL state |
| `assets/anchor.js` | 3D presenter | Model load, lip sync, gestures, actions, shots, public API |
| `assets/languages.js` | Registry + translations | Eight language entries, eight full `I18N` blocks, order |
| `assets/offline-tts.js` | Neural fallback voice | Transformers.js + MMS checkpoints |
| `assets/styles.css` | Start-page design system | Themes, layout, player, anchor stage, responsive rules |
| `assets/studio.css` | Broadcast styling | Scenes, wall screen, overlays, green/bare modes, safe margins |
| `assets/model.glb` | Avatar asset | ARKit blendshapes, 73 joints, no clips |
| `assets/favicon.svg` | Brand mark | Also used in README |
| `server.py` | Live server | Static files, RSS fetch/normalise/cache, health, CSP |
| `feeds.json` | Source configuration | Per-language feed lists and accents |
| `data/news-*.json` | Live snapshots | Written by Actions |
| `data/fallback-*.json` | Last-resort briefings | Committed, hand-refreshable |
| `tools/build_snapshot.py` | Snapshot builder | Imports `server.py` |
| `tools/refresh_fallback.py` | Fallback refresher | Requires a running server |
| `tools/stream.sh` | Headless streamer | Xvfb + PulseAudio + Chromium + ffmpeg |
| `.github/workflows/update-news.yml` | Scheduled refresh | 30-minute cron, manual dispatch |
| `start.sh` | Local launcher | `python3 server.py` |
| `start-browser.sh` | Speech-capable browser | Adds `--enable-speech-dispatcher` |
| `STREAMING.md` | Streaming guide | OBS, Oracle, YouTube, troubleshooting |
| `README.md` | User-facing docs | Features, API, deployment, voice support |

### 4.4 Script loading

| Page | Scripts |
| --- | --- |
| `index.html` | `languages.js` and `app.js`, both `defer`, classic scripts |
| `studio.html` | `languages.js` classic, `studio.js` as `type="module"` |

`anchor.js` is never loaded by a `<script>` tag. It is dynamically imported by `app.js` or `studio.js`, so a CDN failure cannot block first paint.

---

## 5. News pipeline and data contracts

### 5.1 `feeds.json`

```json
{
  "languages": {
    "ta": {
      "label": "தமிழ்",
      "locale": "ta-IN",
      "feeds": [
        {
          "id": "bbc-tamil",
          "name": "BBC Tamil",
          "feed": "https://feeds.bbci.co.uk/tamil/rss.xml",
          "homepage": "https://www.bbc.com/tamil",
          "accent": "#c73a2b"
        }
      ]
    }
  }
}
```

Current source counts: Tamil 6, English 7, Hindi 6, Telugu 6, Malayalam 5, Kannada 6, Bengali 5, Marathi 5.

Optional feed flags:

- `useDescription: false` suppresses noisy aggregator summaries (useful for Google News).
- Source `id` should be stable; it is used in de-duplication and health reporting.

### 5.2 Server constants

```python
CACHE_TTL = 150              # seconds
FETCH_TIMEOUT = 12           # seconds per feed
MAX_FEED_BYTES = 3_500_000   # 3.5 MB
PER_SOURCE_LIMIT = 14        # max stories kept from one feed
TOTAL_LIMIT = 80             # max stories in one briefing
```

Feeds are fetched in parallel with a `ThreadPoolExecutor`. Each source reports `ok`, `count`, `latencyMs`, and `error`, so the UI can show source health rather than hiding partial failure.

### 5.3 `GET /api/news?lang=<code>`

- Supported codes: `ta, en, hi, te, ml, kn, bn, mr`.
- Any other code returns `400` with the supported list.
- `&refresh=1` bypasses the 150-second cache.
- Cache states in the response: `hit`, `miss`, or `stale`.
- `stale: true` is set when all feeds fail but a previous payload is available.

Response shape:

```json
{
  "language": "ta",
  "generatedAt": "2026-11-15T10:03:23+00:00",
  "articleCount": 70,
  "sourceCount": 6,
  "okSourceCount": 5,
  "stale": false,
  "cache": "miss",
  "cacheAgeSeconds": 0,
  "articles": [
    {
      "id": "5e9d0a9c282067de",
      "title": "…",
      "description": "…",
      "link": "https://…",
      "image": "https://…",
      "publishedAt": "2026-11-15T09:58:00+00:00",
      "source": "News18 தமிழ்",
      "sourceId": "news18-tamil",
      "sourceHomepage": "https://tamil.news18.com",
      "accent": "#d62828"
    }
  ],
  "sources": [
    {
      "id": "news18-tamil",
      "name": "News18 தமிழ்",
      "ok": true,
      "count": 14,
      "latencyMs": 831,
      "error": null
    }
  ]
}
```

### 5.4 `GET /api/health`

Returns a small JSON payload describing server status and cache entries. Use it for uptime checks and smoke tests.

### 5.5 Snapshots

`tools/build_snapshot.py`:

1. Imports `server.py`.
2. Loads `feeds.json`.
3. Calls `server.build_briefing(language)` for each language.
4. Adds `staticSnapshot: true` and `snapshotGeneratedAt`.
5. Writes compact UTF-8 JSON to `data/news-<lang>.json`.
6. Exits non-zero if every source failed for a language, so the workflow does not replace a good snapshot with an empty one.

### 5.6 Front-end source selection

Both `app.js` and `studio.js` follow the same order:

```text
if not static:
    try /api/news?lang=<lang>
if that fails or is skipped:
    try data/news-<lang>.json
if that fails:
    try data/fallback-<lang>.json
if that fails:
    show an empty state, never an infinite loader
```

The main app paginates at 9 stories per page. The studio uses up to 60 stories for the run.

---

## 6. Main reader internals (`assets/app.js`)

### 6.1 State and storage

| Key | Purpose |
| --- | --- |
| `on.lang` | Last selected language |
| `on.theme` | `light` or `dark` |
| `on.player.preferences.v1` | Per-language rate, voice URI, engine, and `autoNext` |
| `on.anchor.autostart` (sessionStorage) | Ensures the anchor autostart is attempted once per tab |

`readStorage` and `writeStorage` are defensive: private mode or disabled storage must not break the page.

### 6.2 Rendering

- Top story, page of stories, listen queue, source filters, source-health cards, ticker, and source section.
- Every user-visible string goes through `data-i18n`, `data-i18n-html`, or `data-i18n-aria`.
- Language switching re-renders labels, story text, queue, sources, and the anchor language.
- The theme follows the saved preference or the OS preference.

### 6.3 Speech path

```text
articleSpeechText(article)
  → splitSpeechChunks() at sentence boundaries, max 120 chars
  → for each chunk:
       SpeechSynthesisUtterance
       voice = best match for language
       anchor.startChunk({ text, lang, rate })
       onboundary → anchor.syncChar(charIndex)
       onend → anchor.finishChunk(); next chunk
       onerror → retry once, then warn or fall back
  → after the last chunk: mark progress complete and auto-advance if enabled
```

- Progress is character-based, so it stays meaningful across chunks.
- The offline engine path uses `audio.currentTime / audio.duration` instead.
- The anchor receives the same chunk text, so its mouth timeline matches the speech rather than approximating from the whole story.

### 6.4 Autoplay and recovery

- Autostart is attempted once per tab session.
- A 6.5-second watchdog checks whether speech actually began.
- If not, the player returns to a clean stopped state and shows the CTA.
- Tapping the CTA retries with the required user gesture.
- A voice failure mid-briefing also surfaces the CTA instead of silently freezing.

### 6.5 Anchor bridge

`anchorCall(method, ...args)` is the only coupling between the reader and the 3D module. It tolerates the module not being loaded yet. When adding anchor features, extend the anchor's public API and call it through this bridge rather than importing anchor internals into `app.js`.

---

## 7. 3D anchor internals (`assets/anchor.js`)

### 7.1 Lifecycle

```text
mountAnchor()
  → create renderer, scene, camera, lights
  → load model.glb with GLTFLoader
  → collect bones and morph targets
  → set ready, hide loader, show canvas
  → start render loop
  → resolve public API
```

If any step fails, `mountAnchor()` rejects, the loader is hidden, and the orb fallback remains.

### 7.2 Bone groups

| Group | Bones |
| --- | --- |
| Arms | `LeftShoulder`, `LeftArm`, `LeftForeArm`, `LeftHand`, and right equivalents |
| Torso | `Hips`, `Spine`, `Spine1`, `Spine2`, `Neck`, `Neck1`, `Neck2`, `Head` |
| Eyes | `LeftEye`, `RightEye` |
| Legs | `LeftUpLeg`, `LeftLeg`, `LeftFoot`, and right equivalents |
| Fingers | Complete thumb/index/middle/ring/pinky chains on both hands |

### 7.3 Lip sync

1. `buildTimeline(text, code, rate)` walks Unicode code points.
2. `visemeFor(ch)` maps Latin and Indic characters to `rest`, `closed`, `round`, `wide`, `open`, `fricative`, or `consonant`.
3. `dependentVowel(ch)` classifies matras by Unicode block:
   - Devanagari, Bengali, Tamil, Telugu, Kannada, Malayalam, and others.
4. `VISEMES` defines target blendshape weights for each class.
5. The render loop damps current morph weights toward the target.
6. Speech `boundary` events call `syncChar(charIndex)` to correct drift.
7. `finishChunk()` closes the mouth and resets the timeline.

`charsPerSecond` comes from the language registry, so timing differs per language. If lip sync looks fast or slow for a channel, tune that number before touching the viseme table.

### 7.4 Gesture application

- Gestures are arrays of world-space directions keyed by bone name.
- `aimBone(bone, direction)` rotates the bone so its local up axis points along the direction, while preserving the bind-pose twist.
- Omitted bones fall back to `BASE_DIRS`, so a gesture only needs to specify the arm chain it changes.
- Gesture blends are damped in and out; they do not snap.
- `SPEECH_GESTURES` is the safe subset used while reading.

### 7.5 Action state machine

- `startAction(name, options)` validates the name and `ready` state.
- Locomotion actions set `actionFromX`, `actionToX`, and `rootX`.
- Pose actions set `rootX = 0`, activate the gesture, and hold it for the duration.
- `updateAction(time, dt)` eases locomotion with smoothstep; poses glide back to the mark with `damp`.
- `endAction()` clears the action and, for poses, releases the gesture.
- `updateLegs(time, dt)` blends walk/run leg targets and returns to a neutral stance when idle.
- Auto-actions are scheduled only when `studioMode && autoActions && ready && !entranceStart && !action`, so a manual or story-transition pose is never interrupted.
- The live bulletin rotates `LIVE_ACTIONS` on each story transition; `close` filters out `walk` and `run`.

### 7.6 Public API

```js
const anchor = await mountAnchor();

anchor.playAction('sporty');
anchor.setShot('wide');          // close | medium | wide
anchor.setStudioMode(true);
anchor.setAutoActions(true);
anchor.setGreenScreen(true);
anchor.resetPosition();
anchor.getShot();
anchor.getAction();
anchor.setLanguage('ta');
anchor.showCta(false);
anchor.isReady();
```

Speech hooks:

```js
anchor.startChunk({ text, lang, rate });
anchor.syncChar(charIndex);
anchor.syncProgress(ratio);      // used by the offline audio path
anchor.finishChunk();
anchor.pause();
anchor.resume();
anchor.stop();
```

### 7.7 Debug API

Add `?anchorDebug=1` to a page that mounts the anchor:

```js
window.__onAnchor.api;        // same public API
window.__onAnchor.snapshot(); // ready, speaking, paused, gesture, action, shot,
                                 // studioMode, autoActions, rootX, morphs, arms,
                                 // legs, world quaternions, screen positions
window.__onAnchor.hold('pointRight'); // force a gesture
window.__onAnchor.release();          // release it
```

`hold()` and `release()` are development helpers. They are inert unless the query parameter is present.

### 7.8 Invariants

- **World-space aiming.** Do not replace `aimBone` with naive local Euler rotations.
- **Return to the mark.** Any pose action must end with `rootX = 0`.
- **No auto entrances.** Automatic actions use in-place `walk`/`run` only.
- **Procedural only.** The model has no clips; do not call `AnimationMixer` unless a future model ships clips.
- **Shadow follows the root**, and must hide in green-screen mode.
- **Reduced motion is respected** without removing all expression.

---

## 8. Studio internals (`studio.html`, `assets/studio.js`, `assets/studio.css`)

### 8.1 Layout

The stage is a 16:9 screen with:

- Anchor canvas and orb fallback.
- Top bar: LIVE bug, language pill, clock, date.
- Lower-third: a compact lower-left card with source, tag, headline, summary, progress, and story index. It is deliberately narrower than the old full-width card so the presenter stays visible in the wide shot. The headline is never line-clamped or truncated; the card grows to fit the full title.
- Next-story card.
- Ticker: two duplicated text segments that scroll as one seamless loop and start visible instead of entering from off-screen.
- Subtitles: the current spoken chunk, shown in a band above the ticker and cleared on pause, story end, skip, or language change.
- Watermark.
- Start curtain with a **Go live** button.
- Operator controls, opened by clicking the studio and closed by clicking outside, clicking the studio again, or pressing `H`.
- Status line for polite announcements.

### 8.2 Startup sequence

```text
init()
  → applyChrome()
  → start clock
  → buildControls()
  → bindEvents()
  → syncUrl()
  → mountAnchor()               (async, not blocking)
  → refreshVoices()             (starts immediately, concurrent with loadNews)
  → loadNews()
  → await refreshVoices()
  → applyChrome()
  → if autoplay=1: beginBroadcast()
    else: show start curtain
```

### 8.3 State

Important fields in `state`:

- `lang`, `shot`, `green`, `bare`, `images`, `autoActions`, `autoAdvance`, `allowControls`, `rate`.
- `modelSize`, `modelAlign`, `modelLevel`, `cardSize`, `cardAlign`, `cardLevel`.
- `started`, `paused`, `stories`, `index`, `source`, `token`.
- `chunks`, `chunkIndex`, `chunkChars`, `storyChars`, `storyDuration`, `playElapsed`, `storyActive`, `silent`.
- `speechAvailable`, `voices`, `voice`, `voiceByLang` (restored from `on-studio-voices`).
- `chunkTimer` for the pause between chunks; `advanceTimer` for the gap before the next story.

`token` is incremented on language changes, skips, and pause/resume, so stale speech callbacks cannot advance or speak over the new state. `testToken` separately invalidates voice-check utterances.

### 8.4 Controls

- Language select.
- Voice select (curated and scored for the active language; disabled when no voice exists).
- Speech pace select (`0.8`–`1.3` multipliers, plus any custom `?rate=`) and **Test voice**.
- Shot select.
- Scene select (Newsroom, Amber desk, Teal studio, Midnight, Crimson, Graphite).
- Model size, alignment, and height selects.
- Card size, alignment, and height selects.
- Action buttons (sixteen): walk, run, wave, wave left, point, point left, present, weigh, explain, chop, sporty, stretch, walk in, walk out, run in, run out.
- Auto actions checkbox.
- Green screen checkbox.
- Auto advance checkbox.
- Wall-screen photos checkbox (`images=0` when off; the branded screen fallback remains).
- Pause/play.
- Next story.
- Hide.

`applyLayout()` mirrors the six layout fields to `body.dataset` and back to the selects. `applyChrome()` also writes `body.dataset.scene` and the scene select. CSS owns the actual numbers, so the JS never touches canvas, card, or backdrop geometry directly. `syncUrl()` writes a layout parameter only when it differs from its default; the defaults are `medium`, `center`, `normal`, `standard`, `left`, `normal`. `scene` is written only when it is not `newsroom`.

`populateVoiceControl()` rebuilds the picker from `voicesForLanguage()` and selects `state.voice`. `syncPaceControl()` renders the multiplier options and the current value. A voice change stores the `voiceURI` in `voiceByLang`, saves `on-studio-voices`, and restarts an active unpaused story. A pace change updates `state.rate`, syncs the URL, and applies from the next chunk. **Test voice** speaks the language's sample phrase only when no story is active.

The panel is opened only by a click on the studio (or `C`), never by mouse movement. A document-level click handler toggles it and ignores clicks inside `#studioControls`, the start curtain, links, buttons, selects, inputs, textareas, and labels, so using a control does not close the panel. `showControls()` forces a reflow before adding `is-open` and does not schedule an auto-hide; `hideControls()` runs from a second studio click, a click outside the panel, the **Hide** button, or `H`. `bare=1` and `controls=0` prevent the panel from appearing in a capture, and the cursor is hidden whenever the panel is closed.

### 8.5 Broadcast flow

- On start, the curtain hides and `beginBroadcast()` plays `walkIn` when auto-actions are enabled.
- `applyChrome()` calls `applyLayout()`, so the saved presenter/card framing is applied before the first frame and whenever the language or shot changes.
- The ticker shows localized loading/empty copy immediately, then fills with the first 14 headlines as soon as the briefing loads, using two identical segments for a seamless loop.
- After a short delay, the first story's lower-third appears and speech begins.
- `startSpeech()` splits the story at the language's `maxChunk`, resolves the effective `speechRate()`, and speaks one chunk at a time. `onend` waits for the profile's short `pause`, then speaks the next chunk.
- `speakChunk()` calls `showSubtitle(chunk)` when the chunk is queued and again on `onstart`; `finishStory()`, `cancelSpeech()`, pause, skip, and language changes call `hideSubtitle()`. The caption stays visible through the inter-chunk gap, matching the spoken chunk rather than a wall-clock estimate.
- `renderStory()` updates the headline, summary, story number, next-up card, and `renderStoryScreen()`. The wall screen shows the source, story index, source initial, and photo at the photo's original aspect ratio (`object-fit: contain`); it keeps the branded fallback visible while a photo loads, hides it when the photo is displayed, and returns to it when the photo is missing, broken, unsafe, or disabled.
- Pause hard-cancels speech and keeps `chunkIndex`; Play re-speaks that chunk. Native pause is used only for the main reader's offline audio.
- Story end plays the next entry from `LIVE_ACTIONS` (broadcast poses plus in-place walk/run; no locomotion in `close`), then advances after a short "next in" interval. The anchor's random auto-actions continue during speech and wait for any running action to finish.
- After the last story, it loops unless `advance=0`.
- Green screen toggles the background and shadow together and hides the wall screen, lower-third, and room chrome.
- Language switch resets the old voice, resolves the new channel's voice *before* fetching news, updates the picker, reloads news, and re-enters from the side when started.
- Voice change during an active unpaused story restarts that story from the first chunk, so the operator hears the new engine immediately.
- Pace change applies from the next chunk and persists as `rate` in the URL.

### 8.6 Failure behaviour

| Failure | Behaviour |
| --- | --- |
| No `/api/news` | Falls back to snapshot, then offline briefing |
| No snapshot | Uses fallback, shows source as offline |
| No voices | Runs a silent visual bulletin and still advances |
| Speech blocked | Shows status, keeps overlays moving |
| Voice error mid-story | Retries that chunk once with the browser default voice, then continues silently |
| Slow or failed news fetch on language switch | Voice picker still updates first; news then falls back to snapshot/offline |
| WebGL fails | Orb stays, audio and overlays continue |
| CDN fails | Orb stays, audio and overlays continue |
| Story never ends | Hard-stop watchdog advances after the estimated timeout |

---

## 9. Deployment, security, and streaming

### 9.1 GitHub Pages

1. Push the repository to GitHub.
2. Set **Settings → Pages → Deploy from a branch → `main` / root**.
3. Keep `.nojekyll`.
4. Let the snapshot workflow run on the default branch.
5. Open `https://<user>.github.io/<repo>/`.

No build step is required. The static site serves HTML, CSS, classic scripts, native ES modules, JSON, and the GLB directly.

### 9.2 Live server

```bash
PORT=8080 HOST=0.0.0.0 python3 server.py
```

The server sets a Content-Security-Policy for pages that allows:

- `script-src` with `'wasm-unsafe-eval'` and `cdn.jsdelivr.net`.
- `connect-src` with Hugging Face hosts and `blob:`.
- `media-src` with `blob:`.

The `blob:` allowance is required by both the offline voice and `GLTFLoader` (embedded textures).

If you put `server.py` behind a reverse proxy, preserve these headers or update them deliberately. GitHub Pages sets no CSP, so the same page may behave differently locally and in production when a CDN is blocked.

### 9.3 Streaming

`STREAMING.md` is the detailed guide. The short version:

- **OBS on a desktop:** open `studio.html` in a real browser, capture the window, capture desktop audio, and send it to YouTube RTMP. Do **not** use an OBS Browser source for speech; CEF generally has no `speechSynthesis`.
- **Oracle Cloud / headless Linux:** run Xvfb, a PulseAudio null sink, Chromium in kiosk mode, and ffmpeg. `tools/stream.sh` wires this together.
- **Audio quality:** browser TTS is free but depends on installed voices. `espeak-ng` is robotic. For a permanent channel, use cloud neural TTS or pre-rendered audio.
- **Secrets:** never commit an RTMP stream key.

### 9.4 Privacy and attribution

- Static deployments fetch feeds from GitHub's runners, not from visitors' browsers.
- Every story links back to its publisher.
- Headlines and summaries remain the property of their publications.
- The avatar model is **not** covered by the code licence. Verify redistribution rights before publishing.

---

## 10. Decisions log

| # | Decision | Rationale | Alternatives considered | Consequence |
| --- | --- | --- | --- | --- |
| D1 | No build step, no npm | Anyone can serve the folder with Python; long-term maintainability | Vite/React, Next.js | Manual DOM code; no component framework |
| D2 | `speechSynthesis` first | Free, zero download, native language packs, works on major platforms | Cloud TTS, espeak-ng WASM, pre-rendered audio | Quality depends on the device; Linux Chromium needs a flag |
| D3 | No espeak-ng WASM | Robotic voice undermines a news broadcast | Bundled espeak | Linux without voices uses the optional neural model or silent mode |
| D4 | Optional MMS neural voice | Natural offline fallback for unsupported devices | Always-on neural, cloud proxy | 38 MB per language, CC-BY-NC licence, slow first load |
| D5 | Static snapshots + Actions | Free hosting, no server to maintain, no visitor-to-publisher traffic | Realtime proxy, serverless function | Up to ~30+ minutes of latency; workflow can be delayed |
| D6 | Server-side RSS normalisation | Consistent schema, deduplication, source health, CORS avoidance | Client-side RSS parsing | Live mode needs Python; static mode needs the snapshot job |
| D7 | Eight separate channels | Editorial clarity and correct voices/feeds per language | One mixed feed | More configuration and translation work |
| D8 | Tamil-first order, region-aware default | Reflects the product identity without forcing Tamil on everyone; regional visitors land on their own channel | Always Tamil, always English, browser-only | Adds one external geo-IP request when no choice is saved; VPN and shared-carrier IPs can misclassify |
| D9 | `assets/anchor.js` as a lazy ES module | CDN/WebGL failure must not block the page | Bundled three.js, inline script | Requires network for three.js; module scope complicates globals |
| D10 | Procedural animation | The model has no clips | Re-export with baked clips, use a different avatar | More code; foot sliding and limited realism |
| D11 | World-space bone aiming | Local rotations twisted the arms | IK solver, local Euler poses | Robust gestures, but directions must be authored in world space |
| D12 | ARKit blendshape lip sync | The model provides a full face rig | Jaw-only rotation, audio analysis | Needs a viseme table and per-language timing |
| D13 | Separate studio page | Broadcast layout and article layout are incompatible | CSS-only mode on the index page | Duplicate news/speech logic; must keep both in sync |
| D14 | Green-screen and bare modes | Real production workflows need clean keys and clean feeds | Post-processing only | Extra CSS and shadow handling |
| D15 | OBS real-window capture | CEF Browser source lacks speech | OBS Browser source | Requires a desktop session or Xvfb on a server |
| D16 | Dependency-free Python server | Runs on a bare cloud VM | Flask/FastAPI + feedparser | Manual XML parsing and HTTP handling |
| D17 | Character-based progress | Chunked speech makes time-based progress jumpy | Timer only | Requires boundary events; falls back to timers when absent |
| D18 | Keep fallback briefings committed | The UI must be demonstrable offline | Generate on demand only | Repository size grows; fallback data can go stale |
| D19 | Per-language speech baseline and chunk size | Indic voices clip and rush at English pace; clarity mattered more than one global speed | Keep one rate, bundle espeak WASM | Two pace concepts (operator multiplier × language baseline); English unchanged |
| D20 | Voice preference in `localStorage`, pace in the URL | A voice URI is device-specific and would pollute a shareable studio URL; pace is a directable operator choice | Put both in the URL, put both in storage | The same URL can sound different on another machine; voice choices are per browser profile |

---

## 11. Known limitations

### 11.1 Speech

- Voice quality and availability are controlled by the OS and browser, not the site.
- Chromium on Linux needs `--enable-speech-dispatcher`; this cannot be fixed from JavaScript.
- Headless Chromium commonly reports zero voices.
- Some engines stop long utterances; chunking mitigates but does not eliminate this.
- `boundary` events are inconsistent across engines, so lip sync can drift slightly.
- The offline neural voice is single-threaded on GitHub Pages (no COOP/COEP), so first playback can be slow.
- Telugu, Malayalam, and Marathi have no compatible offline checkpoint yet.
- MMS checkpoints are non-commercial (CC-BY-NC 4.0).
- The per-language baseline and shorter Tamil chunks improve cadence, but they cannot make espeak-ng sound neural. Voice quality still depends on which engines the OS exposes.
- Voice preferences are saved per browser profile. A saved `voiceURI` may not exist on another machine, in which case the studio falls back to the best-scored local voice.

### 11.2 3D anchor

- The model is 11.5 MB with 15 textures; mobile and cloud VMs pay a loading cost.
- There are no animation clips, so locomotion is procedural and can show foot sliding.
- Finger bones exist but use only a basic curl; hand poses are not fully authored.
- Facial expression range is limited to smile, brow, blink, and eye movement.
- The model is a stylised avatar, not a photoreal presenter.
- The model's redistribution rights are separate from the code licence.

### 11.3 Broadcast

- Browser TTS on headless Linux is not broadcast quality.
- Cloud TTS is the realistic path for a permanent channel, but adds cost and a service dependency.
- OBS Browser source cannot be assumed to speak.
- An RTMP key and cloud environment were not available to test end-to-end.
- `tools/stream.sh` has only been syntax-checked in this workspace.
- A full headline makes the card taller. A very long title can reach the upper third of the frame; the card cannot both show every word and stay short.
- Presenter size scales the whole canvas. In the `close` shot, `large` can crop the top of the head; use `medium` or `modelLevel=low` for tight framing.
- Layout preferences live in the URL, not `localStorage`, so each operator is responsible for saving their studio URL.
- Pause restarts the interrupted speech chunk from its beginning. This is deliberate because native browser pause is unreliable; a few words may repeat.
- The wall screen hides below 640 px and in green-screen/bare modes. It shows a branded fallback when `images=0` is set or a publisher photo is missing, blocked, or unsafe. A displayed photo keeps its original aspect ratio and is letterboxed rather than cropped. Publisher photos are optional and can fail without stopping the bulletin.
- Subtitles are visible whenever the anchor speaks, except in bare mode. They mirror the current speech chunk and are not a separate translation track.

### 11.4 Data and deployment

- Snapshots are only as fresh as the last successful workflow run.
- GitHub scheduled workflows can be delayed.
- Feed formats and publisher markup change; parsing is defensive but not omniscient.
- Snapshot and fallback data in this workspace are from 2026-11-15 and are stale.
- Article images are publisher-hosted. Some CDNs block hotlinking or expire thumbnails; the UI falls back to a source monogram.
- There is no automated test suite. Verification is manual and browser-based.
- There is no Git history in the original workspace, so this document is the main historical record.

### 11.5 Accessibility and internationalisation

- Eight languages are supported, but not every language has a good installed voice.
- Right-to-left languages are not supported.
- Translation quality should be reviewed by native speakers before a public launch.
- Reduced motion is respected, but the anchor still moves; users who need a fully static page do not have a dedicated switch.
- The studio ticker doubles its computed duration under reduced motion rather than stopping, because a frozen strip hides the headlines. This is a deliberate broadcast trade-off, not an oversight.

---

## 12. Testing playbook

### 12.1 Pre-flight

```bash
python3 -m py_compile server.py tools/build_snapshot.py tools/refresh_fallback.py
bash -n start.sh start-browser.sh tools/stream.sh
python3 - <<'PY'
import json, pathlib
for p in sorted(pathlib.Path('data').glob('*.json')):
    json.loads(p.read_text())
print('all data JSON parsed')
PY
```

### 12.2 API smoke test

```bash
python3 server.py &
sleep 1
curl -s 'http://127.0.0.1:8080/api/health' | python3 -m json.tool
for lang in ta en hi te ml kn bn mr; do
  curl -s "http://127.0.0.1:8080/api/news?lang=$lang" \
    | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["language"], d["articleCount"], d["okSourceCount"], "/", d["sourceCount"])'
done
curl -s -o /dev/null -w '%{http_code}\n' 'http://127.0.0.1:8080/api/news?lang=xx'
```

Expected: every language returns articles, and an unsupported code returns `400`.

### 12.3 Start-page smoke test

1. Open `http://127.0.0.1:8080/`.
2. Confirm the hero, top story, story grid, queue, sources, and player render.
3. Press **Listen to the briefing**.
4. Confirm speech starts, the title and source update, and the progress bar moves.
5. Confirm the 3D anchor's mouth moves and it gestures.
6. Use previous, next, pause, resume, stop, and speed. Pause must stop audio immediately (the UI may repeat the interrupted chunk from its start on resume) and never leave the engine talking.
7. Confirm the lead story and card photos are visible without hovering; a failed photo shows the source monogram.
8. Switch all eight languages and confirm copy, headlines, and voice list.
9. Toggle the theme; reload and confirm it persists.
10. Apply a source filter; confirm the story list and count update.
11. Open the browser console; there should be no uncaught errors.

### 12.4 Static-mode smoke test

```bash
python3 -m http.server 8081
# open http://127.0.0.1:8081/?static=1
```

Confirm:

- The status pill says snapshot, not live.
- The network panel does not call `/api/news`.
- Every language loads from `data/news-<lang>.json`.
- Temporarily rename a snapshot and confirm the fallback loads.
- Rename both and confirm the empty state appears instead of a spinner.

### 12.5 Studio smoke test

1. Open `http://127.0.0.1:8080/studio.html`.
2. Click **Go live**; the curtain lifts and the first story appears.
3. Confirm the LIVE bug, clock, lower-third, wall screen, next card, ticker, and subtitle band.
4. Confirm the lower-third stays in the lower-left safe area, the wall screen stays on the right, and neither covers the presenter in `wide`.
5. Confirm the story card shows the complete headline: no ellipsis, and `scrollHeight === clientHeight` on `#ltHeadline`.
6. Confirm the ticker shows headline text immediately and scrolls; check it again with reduced motion enabled.
7. Confirm the operator panel is click-only: move the mouse over the studio and it must stay hidden; click the studio and it opens; click a control and it stays open; click the studio again, click outside it, or press `H` and it closes; `C` opens it again.
8. With the panel open, try every model size/alignment/height and card size/alignment/height combination. Watch that the card stays above the ticker and inside the frame.
9. Switch through all six scenes. Confirm the room, practical lights, floor, wall grid, and screen glow change, and that a non-default scene is written to `?scene=` and restored on reload.
10. Confirm the wall screen shows the article photo when one exists. Check `object-fit` is `contain` and the photo keeps its natural aspect ratio; use a portrait or square image and confirm dark letterbox bars rather than a crop. Confirm the fallback is hidden while the photo is visible.
11. Confirm the wall screen falls back to the branded ON panel on a broken URL, and switches to that fallback with **Wall screen photos** or `?images=0`. Confirm the lower-third itself has no photo.
12. Check the wall screen at `1920×1080`, a laptop-sized preview, and a phone-width preview; it should hide at phone width. With the default card it clears the lower-third horizontally; with **Centre** or **Right** card alignment it should lift clear of the card and stay below the clock.
13. Watch the subtitles while the anchor reads. Each spoken chunk should appear in the band above the ticker; the caption should stay through the gap and change with the next chunk. Pause must clear it, Play must restore the current chunk, and a skip or language change must clear it.
14. Confirm green-screen and bare modes hide the wall screen and subtitles along with the other overlays, and that bare mode hides the controls too.
15. Confirm the **Voice** picker lists voices for the active language (or shows the no-voice warning with the control disabled). In each language, press **Test voice** while no story is playing and confirm the sample is audible, intelligible, and captioned.
16. Change the voice during an active story; it should restart immediately with the new voice. Change the pace and confirm the next chunk uses the new speed.
17. Set pace to `0.8`; confirm `rate=0.80` appears in the URL. Reload and confirm both the select value and the per-language voice are restored.
18. Reload; confirm non-default scene and layout choices survive in the URL and the selects.
19. Switch all eight languages.
20. Try all sixteen action buttons; each should play and return to a broadcast pose. With auto-actions on, let several stories finish and confirm the transition poses keep changing through the full live rotation.
21. Toggle auto-actions, green screen, auto-advance, and wall-screen photos.
22. Press `Space`, `N`, `G`, `H`, `C`, and `1`–`8`.
23. Reload with `?green=1`; confirm the background is `#00b140`, the wall screen is hidden, and the shadow is gone.
24. Reload with `?bare=1`; confirm no overlays, subtitles, or controls are visible.
25. Reload with `?autoplay=1&controls=0`; confirm unattended start and that layout still applies.
26. Reload with `?actions=0`; confirm auto-actions stay off.
27. Reload with `?advance=0`; confirm the last story stops instead of looping.

### 12.6 Anchor debug checks

```js
// On /?anchorDebug=1 or /studio.html?anchorDebug=1
const a = window.__onAnchor.api;
const s = window.__onAnchor.snapshot();

s.ready;          // true once the model is loaded
s.shot;           // 'wide' by default in the studio
s.rootX;          // 0 at rest

a.playAction('walkIn');
// sample snapshot().rootX over time: starts near 1.15, ends at 0

a.playAction('wave');
// should hold the wave and glide back to x = 0

a.setShot('close');
// snapshot().screen.LeftFoot.y should be off-screen / not visible

a.setShot('wide');
// feet should return to frame

a.setGreenScreen(true);
// floor shadow hidden
```

Check that `snapshot().legs` contains six entries and that `arms` and `world` contain the expected bone names.

### 12.7 Language-specific checks

| Check | Why |
| --- | --- |
| Tamil and Bengali matras | Stress test for dependent-vowel visemes |
| Tamil voice and pace | Most likely channel to be rushed or assigned an espeak voice; use **Test voice** and try a neural voice if available |
| Hindi and Marathi Devanagari | Shared script, different feeds and timing |
| Telugu and Kannada | Long agglutinative words, chunk boundaries |
| Malayalam | Smallest snapshot; tests fallback and source health |
| English | Baseline voice quality and speed |

### 12.8 What cannot be verified headlessly

- Real voice output and voice quality.
- Full-amplitude gestures under `prefers-reduced-motion`.
- OBS capture and audio routing.
- YouTube RTMP ingest.
- Oracle Cloud systemd service.
- Mobile Safari and Android Chrome behaviour.

State these gaps explicitly in any handoff rather than claiming they were tested.

---

## 13. Extension guides

### 13.1 Add a language

Three files cooperate.

1. **`assets/languages.js`**
   - Add an entry to `ON_LANGUAGES` with `nativeLabel`, `englishLabel`, `htmlLang`, `speechLang`, `voicePrefix`, and `charsPerSecond`.
   - Add the code to `ON_LANGUAGE_ORDER` in the intended menu position.
   - Add a full `I18N` block. Copy `en` and translate every key; missing keys fall back to English.
2. **`feeds.json`**
   - Add the same code with at least one working RSS feed, homepage, and accent colour.
3. **Build and test**
   - Run `python3 tools/build_snapshot.py`.
   - Open the start page and studio, switch to the new language, and verify copy, headlines, voice list, and lip sync.

No changes are needed in `server.py`, the workflow, or the language menus; they are registry-driven.

**Optional offline voice:** add an entry to `OFFLINE_VOICES` in `assets/offline-tts.js` only if a Transformers.js-compatible quantised MMS checkpoint exists. Document the licence.

### 13.2 Add an RSS source

1. Append an object to the language's `feeds` array in `feeds.json`.
2. Use a stable `id`, a human-readable `name`, the feed URL, the homepage, and an accent colour.
3. Set `useDescription: false` for aggregators with noisy summaries.
4. Restart the live server.
5. Regenerate fallbacks if you want them to include the new source:

```bash
python3 tools/refresh_fallback.py   # server must be running
```

6. Run `python3 tools/build_snapshot.py` to update static snapshots immediately.

### 13.3 Add a gesture

1. Add an entry to `GESTURES` in `assets/anchor.js`:

```js
{
  name: 'emphasisRight',
  RightArm: [-0.5, -0.3, 0.7],
  RightForeArm: [0.1, 0.3, 0.95],
  RightHand: [0.05, 0.45, 0.9],
}
```

2. Directions are **world space**: `+X` is the model's left, `+Y` is up, `+Z` is toward the camera.
3. If the gesture is safe while reading, it is automatically included in `SPEECH_GESTURES` unless its name is in the exclusion list.
4. To expose it as an action, add a pose entry to `ACTIONS`:

```js
emphasis: { type: 'pose', gesture: 'emphasisRight', duration: 2.0 },
```

5. Add it to the studio's `ACTION_LABELS` if operators should see a button.
6. Add the action name to `LIVE_ACTIONS` in `studio.js` if the live rotation should use it. Leave entrances and exits out of that list.
7. Verify with `hold('emphasisRight')` and `playAction('emphasis')`.

### 13.4 Add a locomotion action

1. Add an entry to `ACTIONS` with `type: 'loco'`, `mode: 'walk' | 'run'`, `duration`, and either `inPlace: true` or `fromX`/`toX`.
2. Keep entrances out of the automatic pool unless you also change `scheduleAutoAction`.
3. Add in-place locomotion to `LIVE_ACTIONS` if it should appear between stories; `nextLiveAction()` already strips it in the `close` shot.
4. Verify that the action ends at a valid mark and that the next pose returns to `x = 0`.

### 13.5 Add a camera shot

1. Add an entry to `SHOTS`:

```js
profile: { height: 1.6, width: 1.4, cameraY: 1.45, lookY: 1.2 },
```

2. Add the name to the studio's shot `<select>` in `studio.html`.
3. Accept it in `studio.js`'s `state.shot` validation and URL parameters.
4. Verify that hands and feet remain in frame for the intended action set.

### 13.6 Add a studio scene

1. Add an `<option>` to `#ctrlScene` in `studio.html`.
2. Add the same value to `SCENES` and `SCENE_LABELS` in `assets/studio.js`.
3. Add a `body[data-scene="<name>"]` block in `assets/studio.css` overriding `--room-bg`, `--glow-a`, `--glow-b`, `--floor-bg`, `--grid-line`, `--scene-accent`, and `--scene-accent-soft`.
4. Load `?scene=<name>` and confirm the room, lights, floor, grid, and wall-screen glow change without moving the overlays.
5. Confirm the value is written to the URL only when it is not `newsroom`, and that an invalid value falls back to `newsroom`.

### 13.7 Add a studio overlay

1. Add markup inside `.studio-screen` in `studio.html`.
2. Style it in `assets/studio.css`, respecting safe margins and the existing overlay z-index.
3. Populate it from `assets/studio.js` in `applyChrome()` or `showStory()`.
4. Hide it in bare mode and make sure it does not overlap the lower-left lower-third, the right-side wall screen, or the bottom ticker.
5. Check it at 16:9, 4:3, and narrow preview widths, in `wide`, `medium`, and `close` shots.

### 13.8 Replace the avatar

1. Export a humanoid GLB with the same or compatible bone names (`Hips`, `Spine`, `LeftArm`, `LeftUpLeg`, and so on).
2. Include ARKit blendshapes if you want the existing lip sync and expressions to work.
3. Keep the file small: apply Draco/meshopt and resize textures.
4. Replace `assets/model.glb`.
5. Run `?anchorDebug=1` and check `snapshot().arms`, `legs`, `morphs`, and `screen`.
6. Adjust `SHOTS` and `BASE_DIRS` if the proportions differ.

If the new model ships animation clips, you can add an `AnimationMixer`, but keep procedural lip sync, gestures, and shots. Do not assume clips exist.

### 13.9 Add a cloud TTS proxy

1. Create a serverless function that accepts `{ lang, text }` and returns audio.
2. Keep the API key on the server; never send it to the browser.
3. In `app.js`, add an engine option alongside `system` and `offline`.
4. Play the returned audio through an `<audio>` element and drive progress from `currentTime`.
5. Call `anchor.startChunk`, `syncProgress`, and `finishChunk` so lip sync still works.
6. Document cost, latency, caching, and rate limits.
7. Do not remove the system-voice path; it is the zero-cost default.

### 13.10 Add automated checks

There is no test suite today. The highest-value additions would be:

- A Python test for `parse_feed`, `normalise_title`, de-duplication, and `build_briefing` with fixture XML.
- A JSON schema check for snapshots and fallbacks.
- A Playwright smoke test for language switching and the studio start flow.
- A link checker for `README.md`, `DEVELOPMENT.md`, and `STREAMING.md`.
- A GitHub Actions job that runs `py_compile`, `bash -n`, and the JSON checks on every push.

Keep browser tests tolerant of zero voices; assert layout and state transitions, not audio.

---

## 14. Roadmap

### P0 — correctness and trust

1. **Add a real test suite** for the server parser and the front-end smoke paths.
2. **Fix snapshot staleness visibility.** Show `snapshotGeneratedAt` and a warning when a snapshot is older than a threshold.
3. **Add a static-page deep-link check.** Verify all pages work under a repository subpath, not just `/`.
4. **Harden the fallback path.** Ensure a corrupt snapshot does not block the fallback.
5. **Document model licensing** in the repository, not only in the README.

### P1 — broadcast quality

1. **Reduce model size** with Draco/meshopt and 1–2K textures. Target 3–5 MB.
2. **Bake a short idle and walk loop** to remove foot sliding; keep procedural gestures, lip sync, and shots.
3. **Add foot IK** so planted feet stay planted.
4. **Author finger poses** for `present`, `point`, and `sporty`.
5. **Add expression presets** for concern, emphasis, and punctuation-driven nods.
6. **Add a virtual set**: desk, backdrop, light rig, or a pre-rendered plate.
7. **Tune per-language lip sync** against real voices.
8. **Add a dedicated reduced-motion / static-presenter mode.**

### P2 — operations and reach

1. **Cloud neural TTS** with caching for a permanent YouTube channel.
2. **Pre-rendered audio** for top stories as a fallback when no voice exists.
3. **A serverless RSS proxy** for genuinely live static deployments.
4. **Playlist scheduling** (morning/evening bulletins, sport, weather blocks).
5. **A second camera angle and cut automation** between wide and close.
6. **Per-word caption highlighting and a second translated subtitle track.**
7. **Analytics and source-health dashboards.**
8. **More languages**, subject to voice and translation review.

### P3 — polish

1. **Theme variants** for the studio (regional colours, channel branding).
2. **Lower-third templates** for breaking news, sports, and weather.
3. **An operator "rehearse" mode** that runs the show without streaming.
4. **A model LOD** for mobile and 720p streams.
5. **Accessibility audit** for keyboard, screen reader, and contrast.

---

## 15. Conventions and invariants

### 15.1 Code style

- Vanilla JavaScript, no framework, no bundler.
- `app.js` and `languages.js` are classic scripts; `studio.js`, `anchor.js`, and `offline-tts.js` are ES modules.
- Two-space indentation in JS, CSS, and HTML.
- Prefer small functions with explicit names over clever abstractions.
- Keep comments explanatory, especially around browser quirks and animation math.
- Do not add a dependency unless it removes more complexity than it introduces.

### 15.2 Language rules

- Language codes are the single key across feeds, snapshots, voices, URLs, and UI.
- `ON_LANGUAGE_ORDER` controls menus and the studio's `1`–`8` shortcuts.
- Every new user-visible string needs a key in all eight `I18N` blocks.
- Tamil leads the order; the studio defaults to English.
- Main-page language order: `?lang=` → saved choice → geo-IP cache → live geo-IP → browser language → English.
- Geo-IP is a single `ipwho.is` request, skipped when a manual choice is saved or `?geo=0` is present.
- Do not hardcode locale strings in HTML when a translation key exists.

### 15.3 Data rules

- `feeds.json` is the only source list.
- Snapshot files are generated, not hand-edited.
- Fallback files are committed, not generated at runtime.
- Keep the API field names stable: `articleCount`, `sourceCount`, `okSourceCount`, `generatedAt`, `stale`, `articles`, `sources`.
- Preserve `staticSnapshot` and `snapshotGeneratedAt` in static files.

### 15.4 Anchor rules

- The model has no clips; motion is procedural.
- Use world-space directions for gestures.
- Pose actions return to `x = 0`.
- Auto-actions never teleport the presenter.
- Hide the shadow in green-screen mode.
- Respect reduced motion without flattening the performance.
- Keep the anchor optional; the site must work without it.

### 15.5 Studio rules

- The operator panel and cursor must never appear in a capture. The panel is click-only; mouse movement must not reveal it.
- `bare=1` hides every overlay and control, including subtitles.
- `green=1` sets `#00b140` and hides the shadow.
- The lower-third stays in the lower-left safe area and the wall screen in the upper-right safe area; verify neither covers the presenter at 16:9 and at small preview widths.
- The wall screen sits behind the presenter (`z-index` below the stage) and above the room. It is hidden in green-screen, bare, and phone-width previews.
- Wall-screen photos preserve their source aspect ratio (`object-fit: contain`); never switch back to `cover` without an explicit cropping decision.
- Subtitles follow speech chunks, clear on pause/end/skip/language change, stay clear of the default lower-third, and are hidden in bare mode.
- The wide shot shifts the presenter slightly left, not right, so the lower-third and screen stay clear. Keep that offset in sync if either safe area changes.
- The ticker must show text immediately and loop without a visible jump; keep it moving slowly under reduced motion rather than leaving a blank strip.
- Speech failure must not stop the visual bulletin.
- The studio must work from static snapshots.
- Never commit stream keys or credentials.

### 15.6 Definition of done for a change

A change is complete when:

1. It works in live mode and static mode, or the difference is documented.
2. All eight languages still render and switch.
3. The start page and studio both load without console errors.
4. The anchor still loads, or the orb fallback works when it does not.
5. Speech still starts, pauses, resumes, and advances.
6. Keyboard and mobile layouts are not broken.
7. The relevant docs are updated.
8. Any untested platform is named explicitly in the handoff.

---

## 16. AI agent handoff checklist

### 16.1 Before changing anything

- Read this file, then `README.md`, then `STREAMING.md` if the task involves capture or streaming.
- Inspect the current files; do not trust this document over the code if they disagree.
- Confirm whether the task is live mode, static mode, or both.
- Check for uncommitted or unfamiliar work before deleting or rewriting files.
- Identify whether a real browser with voices is available. If not, plan to state that audio was not verified.

### 16.2 While working

- Keep the no-build, no-framework architecture.
- Make the smallest change that satisfies the task.
- Preserve public behaviour unless the task explicitly changes it.
- Update all eight language blocks for any new UI string.
- Keep the anchor optional and the studio operable without voices.
- Do not introduce a robotic TTS engine as a default.
- Do not commit secrets, model files you lack rights to, or generated caches.

### 16.3 After working

Run the checks that apply:

```bash
python3 -m py_compile server.py tools/build_snapshot.py tools/refresh_fallback.py
bash -n start.sh start-browser.sh tools/stream.sh
python3 - <<'PY'
import json, pathlib
for p in sorted(pathlib.Path('data').glob('*.json')):
    json.loads(p.read_text())
print('data ok')
PY
```

Then, in a browser:

- Start page: speech, language switch, theme, filters, anchor.
- Static page: no `/api/news` call, snapshot label, fallback path.
- Studio: start, lower-third, actions, green/bare, keyboard, auto-advance.
- Debug: `?anchorDebug=1`, `snapshot()`, `playAction`, `setShot`.

### 16.4 Closeout

Update this file when you:

- Add or remove a checkpoint-worthy feature.
- Change an architectural decision.
- Add a limitation or remove one.
- Change a public API, URL parameter, or storage key.
- Add a new language, source, action, or shot.

In your final message, state:

- What changed.
- What you verified and how.
- What you could not verify and why.
- Any follow-up work or risks.

### 16.5 Copy-paste handoff prompt

```text
You are continuing work on ON, a vanilla-JS multilingual news site with a
procedural 3D anchor and a full-screen streaming studio. Read DEVELOPMENT.md
first, then README.md. Do not add a build step or framework.

Current priorities:
1. Preserve live mode (server.py + /api/news) and static mode
   (data/news-<lang>.json + GitHub Pages).
2. Preserve all eight language channels and full UI translation.
3. Keep speechSynthesis as the default voice; the offline MMS voice is opt-in.
4. Keep the anchor optional: the orb fallback must work if three.js, WebGL, or
   the model fails.
5. In the studio, overlays and controls must never appear in a capture when
   bare=1 or controls=0.

Before editing, inspect the relevant files and confirm the current behaviour.
After editing, run py_compile, bash -n, JSON validation, and a browser smoke
test of the start page and studio. Report what you verified and what you could
not test (especially real audio and OBS/RTMP).
```

---

## 17. Glossary

| Term | Meaning |
| --- | --- |
| Anchor | The 3D presenter in `assets/anchor.js` |
| ARKit blendshapes | Standard 52-ish facial morph targets used for lip sync and expression |
| Action | A named pose or locomotion sequence in `ACTIONS` |
| Bare mode | `bare=1`, presenter only, no overlays or controls |
| Briefing | The normalised list of stories for one language |
| Chunk | A sentence-sized piece of text sent to the speech engine |
| CTA | The **Tap to hear the anchor** recovery chip |
| Fallback | `data/fallback-<lang>.json`, the last-resort offline briefing |
| Gesture | An arm/hand pose defined by world-space bone directions |
| Green mode | `green=1`, chroma-key background with the shadow hidden |
| Live mode | `server.py` serving `/api/news` from RSS |
| Mark | The presenter's centre position, `rootX = 0` |
| MMS | Meta Massively Multilingual Speech model family used for the offline voice |
| Shot | Camera framing: `close`, `medium`, or `wide` |
| Snapshot | A static JSON briefing written by GitHub Actions |
| Static mode | GitHub Pages or `?static=1`, reading snapshots instead of `/api/news` |
| Studio | `studio.html`, the full-screen broadcast page |
| Viseme | A mouth shape class used to drive blendshapes from text |

---

*End of document. If you add a significant feature, add a checkpoint above rather than leaving the next contributor to reconstruct it.*
