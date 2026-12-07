# Streaming ON Studio to YouTube

`studio.html` is a full-screen, 16:9 broadcast page made for live streaming. It
shows the 3D anchor, a lower-third with the current story, a large wall screen
for publisher photos, a ticking headline band, a LIVE bug and a clock. Six
selectable studio backdrops change the room and the screen glow. It reads the
same snapshots as the main site, so it works on GitHub Pages with no server.

This guide covers two paths:

1. **OBS on your own computer** — easiest and best quality.
2. **Oracle Cloud free tier (headless)** — a 24/7 channel with no desktop.

There is also a short section on audio, because browser TTS is the one part
that needs care when you capture a page.

---

## 1. Open the studio page locally

```bash
python3 server.py          # live RSS, port 8080
# or
python3 -m http.server 8081  # static snapshots
```

Open:

```text
http://localhost:8080/studio.html
```

Click **Go live** once. The first tap is what lets the browser and the speech
engine start; after that the channel runs story after story.

The page also works from GitHub Pages:

```text
https://<user>.github.io/<repo>/studio.html
```

### URL parameters

| Parameter | Values | Default | What it does |
| --- | --- | --- | --- |
| `lang` | `ta`, `en`, `hi`, `te`, `ml`, `kn`, `bn`, `mr` | `ta` | Language channel |
| `shot` | `wide`, `medium`, `close` | `wide` | Camera framing (`wide` shows the full body) |
| `scene` | `newsroom`, `amber`, `teal`, `midnight`, `crimson`, `graphite` | `newsroom` | Studio backdrop and wall-screen glow |
| `green` | `1` | off | Chroma-key green background (also hides the floor shadow) |
| `bare` | `1` | off | Presenter only, no lower-third/ticker/branding |
| `autoplay` | `1` | off | Start without a click (needs an audio-friendly browser) |
| `controls` | `0` | on | Never show the operator panel |
| `actions` | `0` | on | Disable automatic story-transition and idle actions |
| `advance` | `0` | on | Stop after the last story instead of looping |
| `images` | `0` | on | Replace wall-screen photos with the branded fallback |
| `rate` | `0.6`–`1.6` | `1` | Pace multiplier; the language baseline still applies |
| `music` | `0` | on | Turn the studio background music off |
| `musicVolume` | `0`–`1` | `0.3` | Background-music level |
| `speechVolume` | `0`–`1` | `1` | Spoken-news level |
| `modelSize` | `small`, `medium`, `large` | `medium` | Presenter scale (85/100/115%) |
| `modelAlign` | `left`, `center`, `right` | `center` | Presenter horizontal position |
| `modelLevel` | `low`, `normal`, `high` | `normal` | Presenter height in frame |
| `cardSize` | `compact`, `standard`, `wide` | `standard` | Story-card width |
| `cardAlign` | `left`, `center`, `right` | `left` | Story-card horizontal position |
| `cardLevel` | `low`, `normal`, `high` | `normal` | Story-card height above the ticker |
| `anchorDebug` | `1` | off | Expose `window.__onAnchor` for inspection |

A typical streaming URL:

```text
https://<user>.github.io/<repo>/studio.html?lang=ta&shot=wide&autoplay=1&controls=0
```

### Operator controls

Click anywhere on the studio (or press `C`) to show the panel. It contains:

- language, voice, speech pace, speech and music volume sliders, and a
  **Test voice** button;
- camera shot, scene, and sixteen one-click actions (walk, run, wave, wave
  left, point, point left, present, weigh, explain, chop, sporty, stretch,
  walk-in/out, run-in/out);
- model size, alignment, and height;
- story-card size, alignment, and height;
- auto-actions, green screen, auto-advance, wall-screen photo, and background
  music toggles;
- pause, next story, and hide.

The studio loops `assets/on_news_bgm.flac` under the anchor. It starts with the
broadcast, follows Play/Pause, and is captured by `tools/stream.sh` because it
plays through the same browser audio sink as the speech. Use `?music=0` to
mute it, `?musicVolume=0–1` to set the bed level, and `?speechVolume=0–1` to
set the anchor level. Non-default values are written back to the studio URL.

The panel is click-only: moving the mouse over the studio never reveals it.
It stays open until you click the studio again, click outside the panel, or
press `H`; `C` reopens it. The cursor hides while the panel is closed, so a
stray mouse movement cannot put controls or a pointer in the capture.

With auto-actions on, the opening uses **Walk in** and every story transition
plays the next action in a fixed rotation: present, point, point left, weigh,
explain, chop, wave, wave left, walk, sporty, stretch, run. The rotation skips
walk and run in the `close` shot, never interrupts a running action with a
random one, and starts again from the top on a fresh broadcast. Entrances and
exits stay manual. Use `?actions=0` to disable all automatic movement.

The voice picker ranks neural/natural/Google/Microsoft voices ahead of espeak
and speech-dispatcher `Tamil+Name` variants. The chosen voice is saved per
language in `localStorage`, not in the URL, and is restored automatically.
Changing the voice while a story is playing restarts that story with the new
voice. **Test voice** speaks a short sample in the selected language and is
meant to be used before going live or between stories.

Speech pace is a multiplier over a per-language baseline: Tamil `0.9`,
Malayalam `0.88`, Hindi `0.92`, the other Indic channels `0.9`, English `1.0`.
The studio also uses shorter chunks and a small gap between chunks for Indic
languages, which makes Tamil words and final syllables noticeably clearer. A
non-default pace is stored in the URL as `rate` and restored on reload.

The story card always shows the complete headline; it grows instead of
truncating long titles with an ellipsis. Non-default scene and layout choices
are added to the URL, so reloading or reopening a saved studio URL restores the
same backdrop, framing, and speed.

When an article has a publisher photo, it is shown on the large wall screen at
its original aspect ratio. The screen uses a letterbox (`object-fit: contain`)
rather than cropping, so the full frame stays visible; the bars stay dark
because the branded fallback is hidden whenever a photo is displayed. The
lower-third never carries a photo, so long Tamil headlines keep their full
width. The screen can be switched off with the **Wall screen photos** toggle or
`?images=0`; it then shows a branded ON fallback with the source's first
letter, and does the same automatically if the image is missing, blocked, or
unsafe. The screen hides on phone-width previews. Publisher images are loaded
over HTTPS with `referrerpolicy="no-referrer"`; they are never required for the
bulletin to run.

The screen is laid out for the default lower-left story card. If you move the
card to **Centre** or **Right**, the screen lifts into the top-right band and
trims slightly so the two graphics stay apart. A very tall compact-and-raised
card can still cover the screen's lower edge; the headline stays on top, but the
default card layout is the best choice for photo-led bulletins.

Subtitles follow the anchor's speech chunks and appear in a band above the
ticker, to the right of the lower-third. Each chunk is shown when the studio
queues it for speech and stays through the short gap before the next chunk.
Pause, story end, a skip, or a language change clears the caption. The band uses the
same script font as the lower-third, wraps instead of truncating, and moves to
a narrow right-hand column on phone previews so it does not cover the card.
Bare mode hides it along with the rest of the overlays.

The six backdrops are deliberately subtle enough to sit behind the presenter
without fighting the lower-third or the ticker. **Newsroom** is the default
navy/amber look; **Amber desk** and **Crimson** are warmer, **Teal studio** and
**Midnight** are cooler, and **Graphite** is neutral. The scene also changes the
practical lights, floor bounce, wall grid, and the glow around the wall screen,
so switching scenes reads as a different set rather than a colour wash. Scenes
are saved as `?scene=<name>` only when they differ from the default.

Pause hard-cancels the current speech utterance and re-speaks that chunk from
the start when you resume. This is intentional: several browser speech engines
ignore `speechSynthesis.pause()` or never recover from it. The offline neural
voice is unaffected because native audio pause is reliable.

Keyboard: `Space` pause, `N` next, `G` green screen, `C` show controls,
`H` hide controls, `1`–`8` switch language. The panel is click-only and stays
open until you dismiss it; the cursor hides when it closes, so neither appears
in the capture.

The lower-left block is reserved for the lower-third, the upper-right area for
the wall screen, and the bottom strip for the ticker. The wide shot shifts the
presenter slightly left so the lower-third and the screen stay clear of the
walk cycle. Keep custom OBS overlays out of those safe areas.

---

## 2. Stream with OBS (recommended)

OBS gives you the best control over audio, bitrate and scene switching.

> **Use a real browser window, not OBS's Browser source.** OBS embeds CEF, and
> CEF usually does **not** implement `speechSynthesis` at all — the page would
> look perfect and stay silent. Capture a real Chrome/Chromium/Firefox window
> instead. The OBS Browser source is only appropriate if you supply audio some
> other way (for example a cloud-TTS `<audio>` track).

### 2.1 Open the studio in a real browser

1. Start ON (`python3 server.py`) or use your GitHub Pages URL.
2. Open the studio URL in **Chrome, Chromium, Edge or Firefox**, for example:

   ```text
   http://localhost:8080/studio.html?lang=ta&shot=wide&controls=0
   ```

3. Click **Go live** once so the browser allows speech.
4. Put the window on a 1920×1080 display and press `F11` for full screen. If you
   only have one screen, resize the window to 16:9 and use OBS **Window
   Capture** with a 1920×1080 canvas.

Audio tip: Windows and macOS have good built-in neural voices. On Linux,
Chromium needs `--enable-speech-dispatcher`, and `speech-dispatcher` must be
installed. Launch the studio through the helper, for example:

```bash
./start-browser.sh "http://localhost:8080/studio.html?lang=ta&shot=wide"
```

Firefox works without the flag.

### 2.2 Create the OBS scene

1. Install [OBS Studio](https://obsproject.com/).
2. Add **Window Capture** and select the browser window. Crop it to 16:9 if the
   window has browser chrome; `F11` full screen avoids that.
3. Set the canvas to 1920×1080 in **Settings → Video**.
4. Add **Audio Output Capture** (Windows: *Desktop Audio*) as described below
   so the voice is recorded alongside the picture.

In **Settings → Output → Streaming**, set:

- Encoder: `x264` (or NVENC/QuickSync if available)
- Rate control: `CBR`
- Bitrate: `4500–6000 Kbps` for 1080p30
- Keyframe interval: `2 s`
- Preset: `veryfast` (x264)

### 2.3 Capture the speech audio

`speechSynthesis` is generated by the operating system's speech engine, not by
an `<audio>` element inside the page, so a window capture alone will not carry
it. Add an audio capture source:

Pick one of these:

- **Windows / macOS:** add **Audio Output Capture** (called *Desktop Audio* on
  Windows). It records the system output, including browser TTS. On macOS,
  install [BlackHole](https://existential.audio/blackhole/) or Loopback and
  route the browser to it.
- **Linux (PipeWire/PulseAudio):** add **Audio Output Capture** and choose the
  monitor of the sink the browser uses. For example:

  ```bash
  pactl list short sinks          # find your sink, e.g. alsa_output.pci...
  # In OBS choose "Monitor of <sink>"
  ```

- **Prefer per-app capture:** use PipeWire's `pw-link` or a virtual sink
  (section 3.4) and capture the monitor of that sink.

> If you hear the anchor but OBS records silence, this is almost always the
> cause. The 3D video comes from the window capture; the voice comes from the
> system output.

### 2.4 Start the YouTube stream

1. In YouTube Studio, enable live streaming (new channels may need up to 24
   hours).
2. Create a stream and copy the **stream key**.
3. In OBS **Settings → Stream**, choose `YouTube - RTMPS`, paste the key.
4. Click **Start Streaming**, then **Go Live** in YouTube Studio.

Keep the stream key secret. Never commit it to the repository or paste it into
the studio URL.

---

## 3. Oracle Cloud free tier (headless, 24/7)

The free **Ampere A1 Flex** shape (4 OCPU / 24 GB, Ubuntu 24.04) is a good fit
for a headless Chromium + `ffmpeg` stream. The small AMD micro instance can
work at 720p but will struggle with WebGL at 1080p.

The flow is:

```text
Xvfb (virtual display)
  └── Chromium kiosk → studio.html (WebGL + speechSynthesis)
        └── PulseAudio sink → ffmpeg captures picture + monitor audio
              └── RTMP → YouTube
```

### 3.1 Create the instance

1. Create an **Always Free** Ampere A1 instance with Ubuntu 24.04.
2. Add your SSH key and boot it.
3. No inbound ports are needed for streaming; allow SSH (22) only.
4. SSH in and update:

   ```bash
   sudo apt update && sudo apt upgrade -y
   sudo apt install -y git python3 python3-pip ffmpeg xvfb \
     pulseaudio pulseaudio-utils speech-dispatcher speech-dispatcher-espeak-ng \
     espeak-ng unclutter
   ```

5. Install Chromium. On Ubuntu 24.04 the snap is easiest, but snap Chromium can
   be awkward in a service. Google Chrome stable is usually more predictable:

   ```bash
   wget -q -O /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
   sudo apt install -y /tmp/chrome.deb
   ```

### 3.2 Put the site on the box

Clone the repository (or copy it with `rsync`):

```bash
git clone https://github.com/<user>/<repo>.git on
cd on
```

For a static deployment you do not need to run the RSS server; the scheduled
snapshots in `data/` are enough. If you want fresh live headlines, run the
included server and point the studio URL at it:

```bash
python3 server.py          # http://127.0.0.1:8080
```

### 3.3 Run the stream script

`tools/stream.sh` starts Xvfb, a PulseAudio null sink, Chromium in kiosk mode,
and `ffmpeg`:

```bash
export YT_STREAM_KEY="xxxx-xxxx-xxxx-xxxx-xxxx"
export STUDIO_URL="http://127.0.0.1:8080/studio.html?lang=ta&shot=wide&autoplay=1&controls=0"

./tools/stream.sh
```

Useful overrides:

| Variable | Default | Purpose |
| --- | --- | --- |
| `STUDIO_URL` | local studio URL | Page to capture |
| `RES` | `1920x1080` | Capture resolution |
| `FPS` | `30` | Frame rate |
| `BITRATE` | `4500k` | Video bitrate |
| `RTMP_URL` | `rtmp://a.rtmp.youtube.com/live2` | Ingest |
| `YT_STREAM_KEY` | — | YouTube stream key (required for RTMP) |
| `OUTPUT` | — | Write an MP4 instead of streaming (testing) |
| `DISPLAY_NUM` | `:99` | Xvfb display |
| `AUDIO_SINK` | default sink monitor | Pulse monitor to record |

Record a local test first:

```bash
OUTPUT=/tmp/on-test.mp4 ./tools/stream.sh
```

Then play it back and check both the picture and the voice.

### 3.4 Audio on a headless box

The script creates a null sink named `on_studio`, makes it the default, and
records its monitor. Chromium and `speech-dispatcher` both write to the default
sink, so the voice is captured.

To hear the stream on the VM itself while also streaming, create a combined
sink or use:

```bash
pactl load-module module-combine-sink sink_name=on_both slaves=on_studio,<your-real-sink>
```

For a dedicated streaming VM there is no reason to hear it; keep the null sink.

### 3.5 Keep it running with systemd

Create `/etc/systemd/system/on-stream.service`:

```ini
[Unit]
Description=ON Studio → YouTube
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/on
Environment=YT_STREAM_KEY=xxxx-xxxx-xxxx-xxxx-xxxx
Environment=STUDIO_URL=http://127.0.0.1:8080/studio.html?lang=ta&shot=wide&autoplay=1&controls=0
ExecStart=/home/ubuntu/on/tools/stream.sh
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

Then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now on-stream
journalctl -u on-stream -f
```

If the RSS server is also needed on the VM, give it its own service:

```ini
[Unit]
Description=ON RSS server
After=network-online.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/on
ExecStart=/usr/bin/python3 server.py
Restart=always

[Install]
WantedBy=multi-user.target
```

---

## 4. Audio quality: browser TTS vs cloud TTS

`studio.html` uses the browser's `speechSynthesis`, the same engine as the main
site. On a normal desktop this gives good results with Microsoft/Google/Apple
voices. The studio scores the installed voices and prefers neural/natural
engines, so on Windows or macOS Tamil should automatically select a natural
voice instead of a legacy SAPI voice.

On a bare Linux server the available engine is usually `espeak-ng` through
`speech-dispatcher`. It is reliable but robotic, and every `Tamil+Name` variant
is the same engine with a different pitch preset. The studio still slows the
pace and uses shorter chunks for Tamil, but it cannot turn espeak into a neural
voice. That is fine for testing, but most channels will want one of these:

1. **Run OBS on a desktop** where Chrome/Edge has neural voices installed.
   Windows has Microsoft neural voices; macOS has Siri/Enhanced voices.
2. **Use cloud TTS and play the audio in the page.** Render each story to an
   MP3/WAV with Google Cloud TTS, Azure Speech, ElevenLabs, or Sarvam AI (good
   Indic voices), then play it through an `<audio>` element or Web Audio. OBS
   captures page audio reliably, and the voice quality is much higher.
3. **Pre-render a bulletin** and play it as a normal audio/video source in OBS.

The first option is the least work; the second is the best long-term setup for
a 24/7 Tamil channel. The studio page already exposes a small anchor API
(`startChunk`, `syncChar`, `finishChunk`, `pause`, `resume`, `stop`), so an
audio-based player can drive the same lip sync.

---

## 5. Performance and quality tips

- **WebGL on a server:** add `--enable-unsafe-swiftshader` and
  `--use-angle=swiftshader` to Chromium. `tools/stream.sh` does this. Without
  software WebGL the 3D canvas will be blank.
- **CPU:** 1080p30 x264 `veryfast` needs roughly 3–4 cores. A 4-OCPU A1 instance
  is comfortable. On a 1-OCPU micro instance, stream 720p30 at ~2500 Kbps.
- **Frame drops:** lower `FPS` to 25 or `RES` to 1280x720 before lowering the
  bitrate too far; a clean 720p stream looks better than a stuttering 1080p.
- **Model size:** `assets/model.glb` is 11.5 MB. It loads once per browser
  session and is cached by the browser and CDN. For a faster first paint,
  compress it with Draco or meshopt and resize textures (see the README).
- **Green screen:** use `?green=1` and chroma-key the captured browser window
  in OBS if you want a custom studio background. Add `?bare=1` when you only
  want the presenter, with no lower-third, ticker or branding.
- **Language voices:** each language needs an installed voice. Check with
  `spd-say -L | grep -i tamil` (or the matching language). A missing voice makes
  the page fall back to a silent visual bulletin rather than stopping.
- **Tamil clarity:** open the panel before going live and confirm the **Voice**
  picker does not say `Tamil+…` or `No voice`. Prefer a neural/natural Google or
  Microsoft voice where available. Keep **Speech pace** at `Normal · 1.0×` to
  start; the Tamil baseline already produces 0.9×. Test with **Test voice**
  before the first story.

---

## 6. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Page runs, no voice | No voice for the language, or blocked autoplay | Install `speech-dispatcher-espeak-ng`; click **Go live** once; use `autoplay=1` with an audio-friendly browser |
| Tamil is hard to understand | The browser picked an espeak/`Tamil+Name` voice, or the pace is too fast | Open the panel, choose the best neural voice in **Voice**, set **Speech pace** to `Normal · 1.0×` or slower, and use **Test voice** |
| Voice sounds rushed at the end of words | Long chunks or a fast engine | Keep the language baseline, lower **Speech pace**, or use **Test voice** to compare voices |
| Voice works locally, not in OBS | OBS Browser source (CEF) has no Web Speech, or system TTS is not captured | Capture a real browser window and add Desktop Audio / Audio Output Capture (monitor sink) |
| Black 3D canvas | WebGL unavailable in headless Chromium | Add `--enable-unsafe-swiftshader --use-angle=swiftshader` |
| Stream connects then drops | Bitrate too high or CPU overloaded | Lower `BITRATE`, `FPS`, or `RES` |
| Anchor walks off-centre | A walk action is running | Wait for it to finish, or press an action button such as **Present** |
| Lower-third looks close to the presenter | Very narrow preview or a custom overlay in the lower-left safe area | Use a 16:9 window and `shot=wide`; keep custom graphics out of the lower-left |
| Story card grows too tall | A long headline is shown in full inside a compact card | Use `cardSize=wide` or raise the card with `cardLevel=high`; shorten the source headline if it still reaches the top third |
| Presenter head is cropped | `modelSize=large` in the `close` shot | Use `medium`, switch to `shot=wide`, or lower the model with `modelLevel=low` |
| Ticker looks empty | Old cached CSS, or reduced motion used to disable the animation | Hard-refresh the page. The current ticker starts visible and still runs slowly under reduced motion. |
| Stream key exposed | Key pasted into a public URL or repo | Rotate the key in YouTube Studio immediately |

---

## 7. What to check before going live

1. Open the studio URL in the exact browser you will stream from.
2. Confirm the clock, LIVE bug, lower-third, wall screen and ticker are visible; the ticker must show text and scroll, and the subtitle must appear while the anchor is speaking.
3. Confirm the lower-third and wall screen do not cover the presenter in the wide shot, the photo is on the screen rather than in the lower-third, and the full photo is visible without cropping.
4. Let it read several stories so you see the wall screen update, the subtitles change with each spoken chunk, and the transition poses move through the rotation. Move the mouse and confirm the operator panel does **not** appear; click the studio and confirm it does.
5. Record 30 seconds with `OUTPUT=/tmp/test.mp4 ./tools/stream.sh`.
6. Play the file: picture sharp, voice audible, no cursor or control panel.
7. Only then add the stream key and start the public stream.
