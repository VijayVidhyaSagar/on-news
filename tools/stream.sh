#!/usr/bin/env bash
# ==========================================================================
# ON Studio → YouTube (headless)
# --------------------------------------------------------------------------
# Starts a virtual display, a private PulseAudio sink, Chromium in kiosk mode
# and ffmpeg, which captures the studio page and its speech audio.
#
#   export YT_STREAM_KEY="xxxx-xxxx-xxxx-xxxx"
#   ./tools/stream.sh
#
# Write a local test instead of streaming:
#   OUTPUT=/tmp/on-test.mp4 ./tools/stream.sh
#
# Environment:
#   STUDIO_URL   page to capture (default: local studio, Tamil, wide shot)
#   RES          1920x1080
#   FPS          30
#   BITRATE      4500k
#   RTMP_URL     rtmp://a.rtmp.youtube.com/live2
#   YT_STREAM_KEY  required for RTMP output
#   OUTPUT       optional local file (mp4/mkv) for testing
#   DISPLAY_NUM  :99
#   AUDIO_SINK   optional existing Pulse sink name (monitor is recorded)
#   WARMUP       seconds to wait for the page (default 9)
# ==========================================================================

set -euo pipefail

cd "$(dirname "$0")/.."

STUDIO_URL="${STUDIO_URL:-http://127.0.0.1:8080/studio.html?lang=ta&shot=wide&autoplay=1&controls=0}"
RES="${RES:-1920x1080}"
FPS="${FPS:-30}"
BITRATE="${BITRATE:-4500k}"
RTMP_URL="${RTMP_URL:-rtmp://a.rtmp.youtube.com/live2}"
YT_STREAM_KEY="${YT_STREAM_KEY:-}"
OUTPUT="${OUTPUT:-}"
DISPLAY_NUM="${DISPLAY_NUM:-:99}"
AUDIO_SINK="${AUDIO_SINK:-}"
WARMUP="${WARMUP:-9}"

WIDTH="${RES%x*}"
HEIGHT="${RES#*x}"

XVFB_PID=""
CHROME_PID=""
PULSE_MODULE=""
PROFILE_DIR=""
SINK_NAME="on_studio"

log() { printf '[on-stream] %s\n' "$*"; }
die() { printf '[on-stream] error: %s\n' "$*" >&2; exit 1; }

need() {
  command -v "$1" >/dev/null 2>&1 || die "missing '$1'. Install it first."
}

cleanup() {
  log "shutting down"
  [[ -n "$CHROME_PID" ]] && kill "$CHROME_PID" 2>/dev/null || true
  [[ -n "$XVFB_PID" ]] && kill "$XVFB_PID" 2>/dev/null || true
  if [[ -n "$PULSE_MODULE" ]]; then
    pactl unload-module "$PULSE_MODULE" 2>/dev/null || true
  fi
  [[ -n "$PROFILE_DIR" && -d "$PROFILE_DIR" ]] && rm -rf "$PROFILE_DIR"
}
trap cleanup EXIT INT TERM

# ---------------------------------------------------------------- checks ----

need ffmpeg
need Xvfb
need pactl
need xdpyinfo

if [[ -z "$OUTPUT" && -z "$YT_STREAM_KEY" ]]; then
  die "set YT_STREAM_KEY to stream, or OUTPUT=/tmp/test.mp4 to record a test."
fi

CHROME_BIN=""
for candidate in google-chrome google-chrome-stable chromium chromium-browser brave-browser; do
  if command -v "$candidate" >/dev/null 2>&1; then
    CHROME_BIN="$candidate"
    break
  fi
done
[[ -n "$CHROME_BIN" ]] || die "no Chromium/Chrome binary found."

if ! pgrep -x Xvfb >/dev/null 2>&1 || ! xdpyinfo -display "$DISPLAY_NUM" >/dev/null 2>&1; then
  log "starting Xvfb on $DISPLAY_NUM (${WIDTH}x${HEIGHT})"
  Xvfb "$DISPLAY_NUM" -screen 0 "${WIDTH}x${HEIGHT}x24" -ac -nolisten tcp >/tmp/on-xvfb.log 2>&1 &
  XVFB_PID=$!
  sleep 1
else
  log "reusing existing X display $DISPLAY_NUM"
fi

# --------------------------------------------------------------- audio -----

if ! pactl info >/dev/null 2>&1; then
  log "starting PulseAudio"
  pulseaudio --start --exit-idle-time=-1 >/dev/null 2>&1 || true
  sleep 1
fi
pactl info >/dev/null 2>&1 || die "PulseAudio is not available."

if [[ -n "$AUDIO_SINK" ]]; then
  SINK_NAME="$AUDIO_SINK"
  log "recording monitor of existing sink: $SINK_NAME"
else
  log "creating null sink: $SINK_NAME"
  PULSE_MODULE="$(pactl load-module module-null-sink \
    sink_name="$SINK_NAME" \
    sink_properties=device.description=ONStudio)"
  pactl set-default-sink "$SINK_NAME" >/dev/null 2>&1 || true
fi
MONITOR="${SINK_NAME}.monitor"

# Make sure speech-dispatcher is awake so the first story is not silent.
systemctl --user start speech-dispatcher >/dev/null 2>&1 || true

# ------------------------------------------------------------ chromium -----

PROFILE_DIR="$(mktemp -d /tmp/on-chrome.XXXXXX)"
log "launching $CHROME_BIN → $STUDIO_URL"
DISPLAY="$DISPLAY_NUM" PULSE_SINK="$SINK_NAME" "$CHROME_BIN" \
  --user-data-dir="$PROFILE_DIR" \
  --no-first-run \
  --no-default-browser-check \
  --no-sandbox \
  --disable-dev-shm-usage \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --disable-features=Translate \
  --enable-speech-dispatcher \
  --autoplay-policy=no-user-gesture-required \
  --enable-unsafe-swiftshader \
  --use-angle=swiftshader \
  --kiosk \
  --window-position=0,0 \
  --window-size="${WIDTH},${HEIGHT}" \
  "$STUDIO_URL" \
  >/tmp/on-chrome.log 2>&1 &
CHROME_PID=$!

log "warming up for ${WARMUP}s"
sleep "$WARMUP"

if ! kill -0 "$CHROME_PID" 2>/dev/null; then
  die "Chromium exited early. See /tmp/on-chrome.log"
fi

# --------------------------------------------------------------- ffmpeg -----

RATE_NUM="${BITRATE%[kK]}"
if [[ "$RATE_NUM" =~ ^[0-9]+$ ]]; then
  BUFSIZE="$((RATE_NUM * 2))k"
else
  BUFSIZE="$BITRATE"
fi
ENCODE_SINK="/tmp/on-encode.log"

if [[ -n "$OUTPUT" ]]; then
  log "recording to $OUTPUT"
else
  log "streaming to $RTMP_URL"
fi

FFMPEG_ARGS=(
  -hide_banner -loglevel warning -stats
  -thread_queue_size 512
  -f x11grab -draw_mouse 0 -framerate "$FPS" -video_size "$RES" -i "$DISPLAY_NUM"
  -thread_queue_size 512
  -f pulse -i "$MONITOR"
  -c:v libx264 -preset veryfast -tune zerolatency
  -pix_fmt yuv420p
  -b:v "$BITRATE" -maxrate "$BITRATE" -bufsize "$BUFSIZE"
  -g "$((FPS * 2))" -keyint_min "$FPS"
  -c:a aac -b:a 160k -ar 48000 -ac 2
)

if [[ -n "$OUTPUT" ]]; then
  ffmpeg "${FFMPEG_ARGS[@]}" -y "$OUTPUT" 2> >(tee "$ENCODE_SINK" >&2)
else
  ffmpeg "${FFMPEG_ARGS[@]}" -f flv -flvflags no_duration_filesize \
    "$RTMP_URL/$YT_STREAM_KEY" 2> >(tee "$ENCODE_SINK" >&2)
fi

log "done"
