# ON · Open News Network

ON (Open News Network) is a multilingual, listen-first news site. It pulls live headlines from multiple RSS feeds across eight Indian-language channels, then reads the briefing aloud in the browser with the Web Speech API. Every language is deliberately kept as a separate channel with its own feeds, voice, reading queue, and interface copy. Channel names keep the language in its own script (for example `ON தமிழ்`, `ON English`, `ON हिन्दी`).

![ON](assets/favicon.svg)

> **Building or maintaining ON?** Read **[DEVELOPMENT.md](DEVELOPMENT.md)** for the development history, checkpoints, architecture, decisions, testing playbook, and AI handoff guide.

> **Deploying ON?** Read **[DEPLOYMENT.md](DEPLOYMENT.md)** for GitHub Pages setup, custom domains, snapshot automation, launch checks, and troubleshooting.

> **Naming:** ON stands for **Open News Network**. The visible brand, channel labels, and internal identifiers all use the ON namespace — `on.lang`, `on.theme`, `on.player.preferences.v1`, `on-studio-voices`, `on.anchor.autostart`, `ON_LANGUAGES`, `ON_LANGUAGE_ORDER`, `window.__onAnchor`, `ONHandler`, and the `on-*` tooling names.

## What is included

- **Live RSS aggregation** for Tamil, English, Hindi, Telugu, Malayalam, Kannada, Bengali, and Marathi, fetched server-side and normalised into one JSON briefing per language.
- **Eight language channels** with independent reading queues, voice settings, and fully translated UI copy. Channels are labelled `ON` plus the language in its own script. Tamil leads the language menu. The first visit is chosen by region-aware detection: a saved manual choice wins, otherwise a geo-IP lookup maps the visitor's state/region to the nearest channel, then the browser language, then English.
- **Listen-first player** with play/pause, stop, next/previous story, speed, voice choice, and auto-advance.
- **Publisher photos** on the lead story, news cards, and the studio wall screen, with a source-monogram fallback when an image is missing or blocked.
- **3D news anchor** on the start page: a rigged avatar that reads each story with lip sync and hand gestures, and falls back to the animated orb when WebGL or the model is unavailable.
- **Optional offline neural voice** (beta) that runs entirely in the browser, for devices with no usable system voice.
- **A lightweight Python server** for RSS fetching, parsing, caching, and static-file serving. No build step and no package install; the optional 3D anchor and offline voice load their modules from a CDN and degrade gracefully when it is unavailable.
- **Offline fallback briefings** in `data/` so the UI can still be previewed without the live server.
- **Editorial front-end** with a top story, queue panel, source filters, source health, and dark/light themes.

## Run it locally

```bash
./start.sh
# or
python3 server.py
```

Then open:

```text
http://localhost:8080
```

Press **Listen to the briefing** once. Browsers require a user gesture before speech can start; after that, the newsreader can continue automatically.

### Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8080` | Server port |
| `HOST` | `0.0.0.0` | Bind address |

Example:

```bash
PORT=3000 python3 server.py
```

## Language selection

The main reader chooses a channel in this order:

1. **`?lang=<code>`** — an explicit link or test override (applies to that visit).
2. **A saved manual choice** (`localStorage` key `on.lang`) from a previous visit.
3. **Cached geo-IP result** (`on.geo.lang`, valid for 24 hours).
4. **Live geo-IP lookup** ([ipwho.is](https://ipwho.is/)) — the visitor's state/region is mapped to the nearest supported channel.
5. **Browser/OS language** (`navigator.languages`).
6. **English**.

Geo-IP mapping for India:

| Region | Channel |
| --- | --- |
| Tamil Nadu, Puducherry | Tamil |
| Telangana, Andhra Pradesh | Telugu |
| Karnataka | Kannada |
| Kerala, Lakshadweep | Malayalam |
| West Bengal, Tripura, Andaman and Nicobar Islands | Bengali |
| Maharashtra | Marathi |
| Uttar Pradesh, Bihar, Madhya Pradesh, Rajasthan, Haryana, Delhi, Uttarakhand, Chhattisgarh, Jharkhand, Himachal Pradesh, Chandigarh | Hindi |

Outside India, Sri Lanka maps to Tamil and Bangladesh to Bengali. States with no matching channel (Punjab, Gujarat, Odisha, Assam, Jammu and Kashmir, Ladakh, the North-East) fall through to the browser language, then English.

The lookup is skipped when a manual choice is saved, so a visitor who has picked a channel is never re-routed. It stops after 1.5 seconds and falls back silently if the service is slow or blocked.

Privacy and control:

- `?geo=0` disables the lookup for that page load.
- `?lang=en` (or any channel) forces a language for that visit without overwriting a saved choice.
- The lookup is one HTTPS request to `ipwho.is`; no personal data is included, but the visitor's IP is necessarily visible to that service, as with any external request.

The studio defaults to **English** when no `?lang=` is present. Use `?lang=ta` (or another channel) for a specific broadcast.

## Source configuration

All feed sources live in `feeds.json`. Each language has its own list:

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

To add a source, append an object to the relevant language list and restart the server. The server fetches sources in parallel, de-duplicates stories, and limits each feed so one noisy publisher cannot dominate the page. After changing sources, refresh the offline briefings with:

```bash
python3 tools/refresh_fallback.py   # server must be running
```

`useDescription: false` can be set for aggregator feeds such as Google News to suppress their noisy summary markup.

## Server API

### `GET /api/news?lang=ta`

Supported language codes: `ta`, `en`, `hi`, `te`, `ml`, `kn`, `bn`, `mr`. A request without `lang` defaults to `en`; any other code returns `400` with the list of supported languages.

Returns a normalised briefing:

```json
{
  "language": "ta",
  "generatedAt": "2026-11-14T10:24:57+00:00",
  "articleCount": 61,
  "sourceCount": 5,
  "okSourceCount": 5,
  "stale": false,
  "articles": [
    {
      "id": "5e9d0a9c282067de",
      "title": "…",
      "description": "…",
      "link": "https://…",
      "image": "https://…",
      "publishedAt": "2026-11-14T10:21:31+00:00",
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

Append `&refresh=1` to bypass the short server cache.

### `GET /api/health`

Simple server and cache status endpoint.

## How TTS works

The browser-side reader uses `speechSynthesis` and `SpeechSynthesisUtterance`. Each language channel requests its own locale voice (`ta-IN`, `en-IN`, `hi-IN`, `te-IN`, `ml-IN`, `kn-IN`, `bn-IN`, `mr-IN`). The UI lets users choose an available device voice per language and adjust playback speed.

Each story is spoken in short, sentence-sized chunks. This keeps long articles from being cut off (Chromium silences network voices after roughly 15 seconds) and makes the progress bar track speech more accurately. If a chosen voice fails, ON retries that chunk once with the browser's default voice.

Indic voices often sound rushed at 1.0×, so the studio uses a slower per-language baseline: Tamil `0.9`, Malayalam `0.88`, Hindi `0.92`, and Telugu/Kannada/Bengali/Marathi `0.9`. English stays at `1.0`. The studio's speed control multiplies that baseline. Studio chunks are also shorter for Indic languages (about 105–120 characters instead of 150). A full pause is kept between sentences; when a long sentence has to be split for engine reliability, the next piece follows almost immediately so the sentence still sounds continuous.

Voice availability depends on the operating system and browser. If no voice is installed for the active language, ON shows a warning instead of pretending that the language is supported.

### Voice support by platform

| Platform | Works with no setup? | Typical quality |
|---|---|---|
| Windows (Chrome, Edge, Firefox) | Yes — SAPI/OneCore voices | Good, includes Tamil |
| macOS / iOS (Safari, Chrome) | Yes — system voices | Best, natural |
| Android (Chrome) | Yes — Google TTS | Good, includes Tamil |
| Linux (Firefox) | Yes — speech-dispatcher | Depends on installed engines |
| Linux (Chrome, Brave, Edge) | Needs `--enable-speech-dispatcher` | Depends on installed engines |

`speechSynthesis` is the right default for a static site: it is free, has zero download, follows the visitor's own language packs, and works on every major platform. The one real gap is Chromium on Linux, where the browser does not connect to the system speech service unless a flag is set. No website can bypass that — it is a browser sandbox decision, not something the page can change.

If guaranteed voice quality on every device matters more than zero cost, the two realistic upgrades are:

- **A serverless TTS proxy.** A tiny Cloudflare Worker (or similar) holds an API key for Azure Speech, Google Cloud TTS, or ElevenLabs and returns audio for the current story. This gives natural neural Tamil and 100+ languages on every browser, including Linux Chromium. It is no longer fully static, but it stays serverless and the key never reaches the browser. Cost is per character; Azure and Google both have free monthly tiers.
- **Pre-generated audio.** A GitHub Action renders each snapshot to MP3 with a neural voice and commits it next to the JSON. Playback is then an `<audio>` tag, so it works everywhere with no runtime cost — but every story needs synthesis time and storage, and new headlines lag behind the snapshot.

Bundling a robotic voice engine in WebAssembly (for example espeak-ng) does remove the Linux flag requirement, but its output sounds mechanical. That is why ON does not ship one. Instead it offers an optional neural voice, described next.

### Optional offline neural voice (beta)

Devices with no usable system voice can download a neural voice that runs entirely in the browser. It is opt-in, never the default, and configured per language in the player settings under **Voice & pace**.

- **Engines:** MMS VITS checkpoints exported to ONNX and executed by [Transformers.js](https://github.com/huggingface/transformers.js) (loaded from jsDelivr).
- **Download size:** about 38 MB per language (quantised `q8`), fetched on demand and cached by the browser.
- **Availability:** `en`, `ta`, `hi`, `bn`, `kn`. Telugu, Malayalam and Marathi currently have no compatible Transformers.js build, so those channels show “not available yet”.
- **Performance:** inference is WASM. On GitHub Pages there are no COOP/COEP headers, so it runs single-threaded and can be several times slower than real time on low-end CPUs. Reading is chunked, so playback starts after the first chunk rather than the whole story; the player shows “Preparing audio…” while each chunk is synthesised.

| Language | Model |
|---|---|
| English | `Xenova/mms-tts-eng` |
| Tamil | `payam1394/traxlate-mms-tts-tam` |
| Hindi | `Xenova/mms-tts-hin` |
| Bengali | `payam1394/traxlate-mms-tts-ben` |
| Kannada | `onnx-community/mms-tts-kan-ONNX` |

> **Licensing:** the MMS checkpoints are released under **CC-BY-NC 4.0** (non-commercial). They are downloaded from Hugging Face at runtime and are not bundled with this repository. If you plan to run ON commercially, use the system voice, a licensed cloud TTS, or a commercially licensed model instead.

Because the offline voice loads a CDN module and remote model files, the local `server.py` relaxes its Content-Security-Policy for pages (`script-src` allows `'wasm-unsafe-eval'` and `cdn.jsdelivr.net`; `connect-src` allows Hugging Face hosts and `blob:`; `media-src` allows `blob:`). The `blob:` entry is also required by the 3D anchor, because `GLTFLoader` reads the model's embedded textures through blob URLs. GitHub Pages sets no CSP, so this only matters for local development or if you add your own headers.

## 3D news anchor

The start page shows a 3D presenter built from `assets/model.glb`. It reads along with the briefing: the mouth follows the spoken text, the hands gesture while a story is being read, and the head, eyes and chest keep small idle movements so the presenter never looks frozen.

The model is a rigged Ready Player Me-style avatar with ARKit blendshapes but **no baked animation clips**, so everything is generated in the browser:

- **Lip sync** builds a per-character timeline from the text being spoken (using each language's `charsPerSecond` rate) and drives `jawOpen`, `mouthClose`, `mouthFunnel`, `mouthPucker`, `mouthStretch*`, `mouthUpperUp*` and `mouthLowerDown*`. Speech `boundary` events resync the timeline while a chunk plays, and dependent vowel signs (matras) are classified by Unicode range so Tamil, Hindi, Telugu, Malayalam, Kannada, Bengali and Marathi mouths open correctly.
- **Gestures** are authored poses (`openBoth`, `openRight`, `weigh`, `pointRight`, `pointLeft`, `chopRight`, `explainLeft`, `present`, `waveRight`, `waveLeft`, `sporty`, `stretch`). They are applied by aiming the shoulder, upper-arm, forearm and hand bones at world-space directions, which preserves the bind-pose twist and works even while the spine is moving.
- **Life** comes from blinking, eye saccades, breathing, a gentle sway and an entrance lift when the model finishes loading.
- **Locomotion and actions** drive the leg chains (`UpLeg`, `Leg`, `Foot`) and the root position, so the presenter can walk, run, or shift across the studio without baked clips. A soft ground shadow follows the root.

### Studio actions

The anchor can perform short, broadcast-friendly actions. Poses are gesture
layers with a fixed duration; locomotion moves the root and swings the legs,
arms and spine together.

| Action | Type | What it looks like |
| --- | --- | --- |
| `present` | pose | Both hands open toward the camera |
| `wave` / `waveLeft` | pose | Right- or left-hand greeting |
| `point` / `pointLeft` | pose | Points to the story graphic |
| `weigh` | pose | Both palms open, weighing two sides of a story |
| `explain` | pose | Left hand open in an explaining beat |
| `chop` | pose | Short right-hand emphasis chop |
| `sporty` | pose | Both fists raised in a light celebration |
| `stretch` | pose | Overhead stretch |
| `walk` / `run` | locomotion | Walks or runs on the spot |
| `walkIn` / `runIn` | locomotion | Enters from off-screen right to centre |
| `walkOut` / `runOut` | locomotion | Exits to the right |

On the start page the presenter stays planted while speaking and gestures
naturally. In the studio page, `setStudioMode(true)` enables automatic actions:
poses while reading, and occasional walking or running between stories. The
live bulletin also rotates every broadcast-safe action between stories, in a
fixed order, so the whole pose-and-locomotion set is exercised. Entrances and
exits stay on the buttons and the opening walk-in, and a `close` shot skips the
locomotion entries. The module's public API is:

```js
anchor.playAction('sporty');
anchor.setShot('wide');        // close | medium | wide
anchor.setStudioMode(true);
anchor.setAutoActions(true);
anchor.resetPosition();
anchor.getShot();
anchor.getAction();
```

### Loading and autoplay

The anchor module is imported lazily, so the page still paints and reads the news if the CDN is unreachable. `three.js` and `GLTFLoader` are loaded as ES modules from `cdn.jsdelivr.net` (pinned to `0.170.0`); the model itself is served from the repository. If the CDN, WebGL or the model fails, the stage keeps the animated orb and the site behaves normally.

Browsers do not allow `speechSynthesis` to start without a user gesture. ON therefore attempts one autostart per tab session, waits 6.5 seconds for speech to begin, and then returns to a clean stopped state with a **Tap to hear the anchor** chip. Tapping the chip retries playback with the gesture the browser requires. The same chip appears if a voice fails mid-briefing. Visitors who prefer reduced motion still get gestures, at half amplitude.

For development, add `?anchorDebug=1` to the URL to expose `window.__onAnchor` with `snapshot()`, `hold(name)` and `release()` helpers. `snapshot()` also reports the current action, camera shot, root X position, leg directions and the on-screen positions of the hands and feet. It is inert without the query parameter.

> **Model rights:** `assets/model.glb` is not covered by the code licence. Make sure you have the right to redistribute the avatar and its textures before publishing the site.

## Live studio page

`studio.html` is a separate, full-screen 16:9 page designed for streaming. It
reuses the same news snapshots and the same 3D anchor, and adds a broadcast
layer: LIVE bug, clock, lower-third with source and headline, a next-story
card, a scrolling ticker, speech subtitles above the ticker, and a large wall
screen on the right for publisher photos (letterboxed, never cropped). Six
selectable backdrops — **Newsroom**, **Amber desk**, **Teal studio**,
**Midnight**, **Crimson**, and **Graphite** — change the room gradient,
practical lights, floor bounce, wall grid, and screen glow. The lower-third
stays in the lower-left safe area and the wall screen in the right safe area;
the wide shot shifts the presenter slightly left so neither graphic covers the
walk cycle. The ticker starts with visible text and loops seamlessly. It runs
story after story, looping by default.

When auto-advance is on, the studio finishes the stories it has already loaded,
then fetches a newer list before starting the next pass. On GitHub Pages it
re-reads `data/news-<lang>.json`; with the Python server it re-reads
`/api/news?lang=<lang>`. If the refresh is paused, or auto-advance is switched
off while it fetches, the new list is loaded but playback waits for **Play**. If
no newer list is available, the current stories loop again.

```bash
python3 server.py                 # http://localhost:8080/studio.html
# or
python3 -m http.server 8081       # http://localhost:8081/studio.html
```

URL parameters:

| Parameter | Values | Default |
| --- | --- | --- |
| `lang` | `ta`, `en`, `hi`, `te`, `ml`, `kn`, `bn`, `mr` | `en` |
| `shot` | `wide`, `medium`, `close` | `wide` |
| `scene` | `newsroom`, `amber`, `teal`, `midnight`, `crimson`, `graphite` | `newsroom` |
| `green` | `1` for a chroma-key background | off |
| `bare` | `1` to show only the presenter (no overlays) | off |
| `autoplay` | `1` to start without a click | off |
| `controls` | `0` to never show the operator panel | on |
| `actions` | `0` to disable automatic actions | on |
| `advance` | `0` to stop after the last story | on |
| `images` | `0` to replace wall-screen photos with the branded fallback | on |
| `rate` | `0.6`–`1.6` pace multiplier (language baseline applies) | `1` |
| `music` | `0` to turn the studio background music off | on |
| `musicVolume` | `0`–`1` background-music level | `0.3` |
| `speechVolume` | `0`–`1` spoken-news level | `1` |
| `modelSize` | `small` (85%), `medium` (100%), `large` (115%) | `medium` |
| `modelAlign` | `left`, `center`, `right` | `center` |
| `modelLevel` | `low`, `normal`, `high` | `normal` |
| `cardSize` | `compact`, `standard`, `wide` | `standard` |
| `cardAlign` | `left`, `center`, `right` | `left` |
| `cardLevel` | `low`, `normal`, `high` | `normal` |

Example:

```text
https://<user>.github.io/<repo>/studio.html?lang=ta&shot=wide&autoplay=1&controls=0
```

Click the studio (or press `C`) for the operator panel: language, voice,
speech pace, speech and music volume sliders, a **Test voice** button, shot,
scene, model size/alignment/height, story-card size/alignment/height, one-click
actions, auto-actions, green screen, auto-advance, wall-screen photos,
background music, pause and next story. Non-default scene, layout, pace, and
audio choices are written to the URL and restored on reload, so a saved studio
URL keeps its framing, backdrop, speed, and mix. The panel opens only on a
click — never on mouse movement — and stays open until you click the studio
again, click outside it, or press `H`. The cursor hides when the broadcast
starts and whenever the panel closes, so incidental movement cannot reveal
controls in a capture. Keyboard shortcuts: `Space`, `N`, `G`, `M`, `H`, `C`,
and `1`–`8`.

The studio loops `assets/on_news_bgm.flac` under the anchor. Music starts with
the broadcast, follows Play/Pause, and can be switched off with the
**Background music** toggle, the `M` shortcut, or `?music=0`. The two sliders
keep speech and music independent; music defaults to `0.3` and speech to `1`.
Any non-default mix is written to the URL (`music=0`, `musicVolume=0.25`,
`speechVolume=0.9`) so a copied link reproduces it. Speech-volume changes apply
from the next chunk, while music volume changes immediately.

The **Voice** picker lists the best voices for the active language and hides
near-duplicate mechanical variants. ON scores neural/natural/Google/
Microsoft voices ahead of espeak-style engines and automatically picks the
highest-scored voice the first time. A voice you choose is saved for that
language in `localStorage` (`on-studio-voices`) and restored on the next
visit; the voice URI is not added to the URL. Changing the voice during an
active story restarts that story so you hear the new voice immediately.
**Test voice** speaks a short phrase in the selected language, but only while
no story is playing.

The story headline is never truncated. The card grows to fit the full title in
Tamil or English instead of ending in an ellipsis. When the article has a
publisher photo, it is shown on the large wall screen at its original aspect
ratio — letterboxed instead of cropped, so faces and edges stay intact. The
lower-third never carries a photo, so long Tamil headlines keep their full
width. If the photo is missing, blocked, unsafe, or disabled with `?images=0`,
the screen shows a branded ON fallback with the source's initial. The screen
hides on phone-width previews. With the default lower-left card, the two
graphics stay clear of each other in the wide shot; **Centre** and **Right**
card alignments lift and trim the screen automatically. Images are optional and
never delay the first headline.

Every spoken chunk is also mirrored to a subtitle band above the ticker, so
viewers can read along. Captions appear when the studio queues a speech chunk,
stay up through the short inter-chunk gap, and clear on pause, story end, or a
language change. They sit to the right of the lower-third, stay out of the
ticker, and are hidden in bare mode.

Pause is a hard stop, not a browser-level suspend. Some speech engines keep
talking after `speechSynthesis.pause()` or refuse to resume, so both the studio
and the main reader cancel the current utterance and re-speak that chunk from
its beginning when you press Play. The offline neural voice still uses native
audio pause because it is reliable.

If no voice is installed for a language, the studio keeps running as a silent
visual bulletin (headlines, progress and actions still work) instead of
freezing. See **[STREAMING.md](STREAMING.md)** for OBS and Oracle Cloud setups,
audio capture, RTMP and troubleshooting.

## Next improvements for the model

The current model is a rigged humanoid with ARKit blendshapes and a full finger
and leg skeleton. The following would make the biggest difference:

1. **Ship a smaller model.** `model.glb` is 11.5 MB. Apply Draco or meshopt
   geometry compression and resize textures to 1024–2048 px (KTX2/WebP where
   supported). A 3–5 MB model loads much faster on mobile and cloud VMs.
2. **Bake a short idle and walk cycle.** Procedural legs cannot avoid a little
   foot sliding. A 2–4 second idle and a 1-second walk loop in Blender, exported
   as glTF clips, would give more natural weight transfer. The procedural system
   can keep handling gestures, lip sync and shot cuts.
3. **Add foot IK.** If the floor is visible, pin the planted foot and bend the
   knee instead of rotating both legs around the hip.
4. **Use the finger bones.** The rig has complete thumb/index/middle/ring/pinky
   chains, but they only use a static curl. Authored open-hand, point and fist
   poses would make `present`, `point` and `sporty` read much better.
5. **Add expression presets.** Beyond the smile and brow lift, a concerned brow,
   a small head tilt and an emphasis nod keyed to punctuation would make the
   reading feel less uniform.
6. **Add an LOD.** A low-poly copy for 720p streams or mobile, swapping by
   viewport size, keeps frame time predictable.
7. **Build a virtual set.** A simple desk, backdrop and studio light rig (or a
   pre-rendered background plate with the anchor keyed over it) reads more like
   a news channel than a floating presenter.
8. **Cloud or neural voice.** For a permanent YouTube channel, render stories
   with a neural Indic TTS and play the audio in the page. Browser
   `speechSynthesis` is the right default for visitors, but espeak-ng on a
   headless Linux server is not broadcast quality.

## Static deployment (GitHub Pages)

ON is designed to run as a fully static site. News comes from JSON snapshots that a scheduled GitHub Action writes into `data/`.

> Full step-by-step instructions, custom-domain setup, launch checks, limits, and troubleshooting are in **[DEPLOYMENT.md](DEPLOYMENT.md)**. The summary below is the quick path.

### 1. Push the repository to GitHub

```bash
git init
git add .
git commit -m "ON news site"
git branch -M main
git remote add origin git@github.com:<user>/<repo>.git
git push -u origin main
```

### 2. Enable Pages

In the repository, open **Settings → Pages** and set:

- **Source:** Deploy from a branch
- **Branch:** `main`, folder `/ (root)`

No build step is needed. The `.nojekyll` file at the repository root stops GitHub from running Jekyll, which would otherwise ignore some asset paths.

The site is then served from `https://<user>.github.io/<repo>/`.

### 3. Let the snapshot workflow run

`.github/workflows/update-news.yml` runs every 30 minutes (and on demand from the **Actions** tab):

1. `tools/build_snapshot.py` fetches every feed in `feeds.json`.
2. It writes one JSON file per language: `data/news-ta.json`, `news-en.json`, `news-hi.json`, `news-te.json`, `news-ml.json`, `news-kn.json`, `news-bn.json`, and `news-mr.json`.
3. It commits them with `[skip ci]`, which triggers a Pages rebuild.

Scheduled workflows only run on the default branch. Each language is written independently: if every source fails for one language, that channel keeps its previous snapshot while the other channels still publish. If no language produces a usable snapshot, the workflow exits without committing.

The front-end detects static hosting automatically (`*.github.io`, `*.pages.dev`, `?static=1`, or `<html data-mode="static">`) and skips `/api/news` entirely:

1. `data/news-<lang>.json` — the latest scheduled snapshot.
2. `data/fallback-<lang>.json` — the bundled offline briefing, used only if the snapshot is missing.

The status pill shows **Latest snapshot** instead of **Live**, and a one-time notice explains that the briefing refreshes when a new snapshot is published.

### 4. Preview static mode locally

```bash
python3 -m http.server 8081
# then open http://localhost:8081/?static=1
```

`?static=1` forces snapshot mode without waiting for a deploy. Keep `python3 server.py` on port 8080 for live development; both modes can run at the same time.

### Refresh cadence

GitHub's scheduler is best-effort and can be delayed under load, so treat 30 minutes as a floor rather than a guarantee. To change it, edit the `cron` line in `.github/workflows/update-news.yml`. Shorter intervals do not make the site realtime — for genuinely live headlines you need the RSS proxy from `server.py` or a serverless equivalent.

Two client behaviours sit on top of the 30-minute publish:

- The main reader re-fetches its snapshot every **2 minutes**, but only while the tab is visible and playback is idle (not speaking or paused).
- The studio re-fetches **after it finishes a full pass** through the loaded stories, when auto-advance is on. A long-running stream therefore picks up the next snapshot without a page reload, while a studio with `advance=0` stays on its current list until Play or a language change.

On a recognised static host, static mode never calls `/api/news`; both refreshes re-read `data/news-<lang>.json` and fall back to `data/fallback-<lang>.json` only when no snapshot is available.

A custom domain hides the `*.github.io` hostname, so the page first tries `/api/news`, gets a 404 on GitHub Pages, and then falls back to the snapshots automatically. For a zero-request fallback, use `?static=1` in links or set `data-mode="static"` on the `<html>` element.

## Voice engine troubleshooting (Linux)

On Linux the speech chain is `speechSynthesis → speech-dispatcher → espeak-ng`. Chromium-based browsers do **not** connect to speech-dispatcher unless they are started with a flag, which is why they often report zero voices.

Check the system engine first:

```bash
spd-say -L | grep -i tamil   # should list Tamil voices
spd-say -l ta "வணக்கம்"       # should speak aloud
```

If `spd-say` works but ON says the browser cannot see any voices:

- **Firefox** works out of the box because it talks to speech-dispatcher directly.
- **Brave / Chrome / Edge / Vivaldi** must be launched with `--enable-speech-dispatcher`. Quit the browser completely first — the flag is ignored if a process is already running — then:

  ```bash
  brave-browser --enable-speech-dispatcher http://localhost:8080
  ```

  `./start-browser.sh` does this for you. To make it permanent, add the flag to the `Exec=` line of the browser's `.desktop` entry.

Once voices appear, choose one under **Voice & pace** in the player settings.

If `spd-say` fails too, install the engine:

```bash
sudo apt install speech-dispatcher speech-dispatcher-espeak-ng espeak-ng
```

espeak-ng ships a broad set of language voices, including Tamil and English, so most channels can be tested offline with it. They sound robotic but reliable; for more natural speech, use Chrome/Edge network voices where available, or the optional neural voice described above.

If Tamil sounds rushed or clipped, open the studio panel and check two things: the **Voice** picker should show a neural/natural Google or Microsoft voice before the espeak variants, and **Speech pace** should stay at **Normal · 1.0×** (the Tamil baseline then produces an effective rate of 0.9×). Choose a slower pace if the anchor still clips long words. The studio already penalises speech-dispatcher `Tamil+Name` variants, but you can still pick the plain `Tamil` voice manually. On Linux, `espeak-ng` is intelligible rather than natural; a cloud or pre-rendered neural voice is the only way to get broadcast-quality Tamil from that engine.

## Files

```text
.
├── index.html          Static UI shell
├── studio.html         Full-screen 16:9 broadcast page for streaming
├── assets/app.js       Front-end news + TTS reader
├── assets/studio.js    Studio controller (scenes, wall screen, lower-thirds, TTS, actions)
├── assets/anchor.js    3D anchor: lip sync, gestures, actions, locomotion
├── assets/model.glb    Rigged anchor model (ARKit blendshapes)
├── assets/languages.js Language registry + UI translations
├── assets/offline-tts.js  Optional neural voice (Transformers.js)
├── assets/styles.css   Design system and layout
├── assets/studio.css   Broadcast overlay styles
├── assets/on_news_bgm.flac  Looping studio background music
├── assets/favicon.svg  Site icon
├── server.py           RSS fetch/cache/parse server (live mode)
├── feeds.json          Curated source list (8 languages)
├── data/               Snapshots + last-resort offline briefings
├── tools/build_snapshot.py    Write data/news-<lang>.json
├── tools/refresh_fallback.py  Regenerate the offline briefings
├── tools/stream.sh     Headless Xvfb + Chromium + ffmpeg → YouTube RTMP
├── STREAMING.md        OBS and Oracle Cloud streaming guide
├── DEPLOYMENT.md       GitHub Pages deployment, custom domains, and launch checklist
├── DEVELOPMENT.md      Development history, architecture, and AI handoff guide
├── .github/workflows/update-news.yml  Scheduled snapshot refresh
├── start.sh            Convenience launcher
└── start-browser.sh    Launch a browser with speech support (Linux)
```

### Adding a language

Three files cooperate:

1. `assets/languages.js` — add an `ON_LANGUAGES` entry, add the code to `ON_LANGUAGE_ORDER`, and add a full `I18N` block (copy `en` and translate; missing keys fall back to English).
2. `feeds.json` — add the same code with its RSS sources.
3. Nothing else: `server.py`, `build_snapshot.py`, the snapshot workflow, the language menu, and the voice picker are all registry-driven. Run `python3 tools/build_snapshot.py` to publish the new channel.

## Privacy and attribution

ON reads public RSS summaries and links every story back to its publisher. Headlines and summaries remain the property of their respective publications. Static deployments fetch feeds from GitHub's runners; visitors' browsers never fetch RSS directly. They download the resulting JSON snapshots and may load preview images from publisher CDNs (with `referrerpolicy="no-referrer"`).
