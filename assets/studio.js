/* ==========================================================================
   ON Studio — full-screen broadcast controller
   --------------------------------------------------------------------------
   Reads the same news snapshots as the main site, presents each story in a
   lower-third, speaks it through the browser's speech engine, and keeps the
   3D anchor alive with studio actions.

   Everything is static-hostable. Query parameters:
     ?lang=ta        language channel (ta, en, hi, te, ml, kn, bn, mr)
     ?shot=wide      wide | medium | close
     ?scene=newsroom newsroom | amber | teal | midnight | crimson | graphite
     ?green=1        chroma-key green background for OBS
     ?autoplay=1     start without a click (use with an audio-friendly browser)
     ?controls=0     never auto-show the operator panel
     ?actions=0      disable automatic studio actions
     ?advance=0      stop after the last story instead of looping
     ?images=0       replace the wall-screen photo with the branded fallback
     ?rate=1.0       pace multiplier (0.6 – 1.6); language baseline applies
     ?music=0        disable the studio background music
     ?musicVolume=0.3 background-music level (0 – 1)
     ?speechVolume=1 spoken-news level (0 – 1)
   ========================================================================== */

const FALLBACK_LANGS = {
  ta: { nativeLabel: 'ON தமிழ்', speechLang: 'ta-IN', voicePrefix: 'ta', charsPerSecond: 10.5, locale: 'ta-IN' },
  en: { nativeLabel: 'ON English', speechLang: 'en-IN', voicePrefix: 'en', charsPerSecond: 14.7, locale: 'en-IN' },
  hi: { nativeLabel: 'ON हिन्दी', speechLang: 'hi-IN', voicePrefix: 'hi', charsPerSecond: 10.2, locale: 'hi-IN' },
  te: { nativeLabel: 'ON తెలుగు', speechLang: 'te-IN', voicePrefix: 'te', charsPerSecond: 9.8, locale: 'te-IN' },
  ml: { nativeLabel: 'ON മലയാളം', speechLang: 'ml-IN', voicePrefix: 'ml', charsPerSecond: 9.6, locale: 'ml-IN' },
  kn: { nativeLabel: 'ON ಕನ್ನಡ', speechLang: 'kn-IN', voicePrefix: 'kn', charsPerSecond: 9.8, locale: 'kn-IN' },
  bn: { nativeLabel: 'ON বাংলা', speechLang: 'bn-IN', voicePrefix: 'bn', charsPerSecond: 10.4, locale: 'bn-IN' },
  mr: { nativeLabel: 'ON मराठी', speechLang: 'mr-IN', voicePrefix: 'mr', charsPerSecond: 10.1, locale: 'mr-IN' },
};

const LANGS = window.ON_LANGUAGES || FALLBACK_LANGS;
const ORDER = (window.ON_LANGUAGE_ORDER || ['ta', 'en', 'hi', 'te', 'ml', 'kn', 'bn', 'mr'])
  .filter((code) => LANGS[code]);

// Studio backdrops. The names map to `body[data-scene]` rules in studio.css,
// so adding a scene only needs one option here and one CSS block.
const SCENES = ['newsroom', 'amber', 'teal', 'midnight', 'crimson', 'graphite'];
const SCENE_LABELS = {
  newsroom: 'Newsroom',
  amber: 'Amber desk',
  teal: 'Teal studio',
  midnight: 'Midnight',
  crimson: 'Crimson',
  graphite: 'Graphite',
};

const UI = {
  ta: {
    tag: 'முக்கிய செய்தி',
    next: 'அடுத்து',
    loading: 'செய்திகள் ஏற்றப்படுகின்றன…',
    empty: 'இப்போது செய்திகள் இல்லை.',
    silent: 'இந்த மொழிக்கு குரல் இல்லை — செய்திகள் அமைதியாக ஓடுகின்றன.',
    blocked: 'ஒலி தடைபட்டது — ஒலிக்கு ஒருமுறை கிளிக் செய்யுங்கள்.',
    nextIn: 'அடுத்த செய்தி விரைவில்…',
    complete: 'செய்தி முடிந்தது',
    refreshing: 'புதிய செய்திகள் ஏற்றப்படுகின்றன…',
  },
  en: {
    tag: 'Top story',
    next: 'Next',
    loading: 'Loading the newsroom…',
    empty: 'No stories available right now.',
    silent: 'No voice installed for this language — running silently.',
    blocked: 'Audio was blocked — click once to enable sound.',
    nextIn: 'Next story coming up…',
    complete: 'Story complete',
    refreshing: 'Refreshing the latest headlines…',
  },
  hi: {
    tag: 'मुख्य खबर',
    next: 'अगला',
    loading: 'समाचार लोड हो रहे हैं…',
    empty: 'अभी कोई खबर नहीं है।',
    silent: 'इस भाषा के लिए आवाज़ नहीं है — खबरें शांत रूप से चल रही हैं।',
    blocked: 'आवाज़ रुकी हुई है — आवाज़ के लिए एक बार क्लिक करें।',
    nextIn: 'अगली खबर जल्द…',
    complete: 'खबर पूरी हुई',
    refreshing: 'नई खबरें लोड हो रही हैं…',
  },
  te: {
    tag: 'ప్రధాన వార్త',
    next: 'తదుపరి',
    loading: 'వార్తలు లోడ్ అవుతున్నాయి…',
    empty: 'ఇప్పుడు వార్తలు లేవు.',
    silent: 'ఈ భాషకు వాయిస్ లేదు — వార్తలు నిశ్శబ్దంగా నడుస్తున్నాయి.',
    blocked: 'ఆడియో నిరోధించబడింది — ఒకసారి క్లిక్ చేయండి.',
    nextIn: 'తదుపరి వార్త…',
    complete: 'వార్త పూర్తయింది',
    refreshing: 'కొత్త వార్తలు లోడ్ అవుతున్నాయి…',
  },
  ml: {
    tag: 'പ്രധാന വാർത്ത',
    next: 'അടുത്തത്',
    loading: 'വാർത്തകൾ ലോഡ് ചെയ്യുന്നു…',
    empty: 'ഇപ്പോൾ വാർത്തകളില്ല.',
    silent: 'ഈ ഭാഷയ്ക്ക് ശബ്ദം ഇല്ല — വാർത്തകൾ നിശ്ശബ്ദമായി പോകുന്നു.',
    blocked: 'ഓഡിയോ തടഞ്ഞു — ഒരിക്കൽ ക്ലിക്ക് ചെയ്യുക.',
    nextIn: 'അടുത്ത വാർത്ത…',
    complete: 'വാർത്ത പൂർത്തിയായി',
    refreshing: 'പുതിയ വാർത്തകൾ ലോഡ് ചെയ്യുന്നു…',
  },
  kn: {
    tag: 'ಮುಖ್ಯ ಸುದ್ದಿ',
    next: 'ಮುಂದೆ',
    loading: 'ಸುದ್ದಿ ಲೋಡ್ ಆಗುತ್ತಿದೆ…',
    empty: 'ಸದ್ಯಕ್ಕೆ ಸುದ್ದಿ ಇಲ್ಲ.',
    silent: 'ಈ ಭಾಷೆಗೆ ಧ್ವನಿ ಇಲ್ಲ — ಸುದ್ದಿ ಮೌನವಾಗಿ ನಡೆಯುತ್ತಿದೆ.',
    blocked: 'ಆಡಿಯೋ ತಡೆಯಾಗಿದೆ — ಒಮ್ಮೆ ಕ್ಲಿಕ್ ಮಾಡಿ.',
    nextIn: 'ಮುಂದಿನ ಸುದ್ದಿ…',
    complete: 'ಸುದ್ದಿ ಮುಗಿಯಿತು',
    refreshing: 'ಹೊಸ ಸುದ್ದಿ ಲೋಡ್ ಆಗುತ್ತಿದೆ…',
  },
  bn: {
    tag: 'প্রধান খবর',
    next: 'পরবর্তী',
    loading: 'খবর লোড হচ্ছে…',
    empty: 'এখন কোনো খবর নেই।',
    silent: 'এই ভাষার জন্য ভয়েস নেই — খবর চুপচাপ চলছে।',
    blocked: 'অডিও ব্লক হয়েছে — একবার ক্লিক করুন।',
    nextIn: 'পরের খবর আসছে…',
    complete: 'খবর শেষ',
    refreshing: 'নতুন খবর লোড হচ্ছে…',
  },
  mr: {
    tag: 'मुख्य बातमी',
    next: 'पुढील',
    loading: 'बातम्या लोड होत आहेत…',
    empty: 'सध्या बातम्या नाहीत.',
    silent: 'या भाषेसाठी आवाज नाही — बातम्या शांतपणे सुरू आहेत.',
    blocked: 'ऑडिओ थांबला — एकदा क्लिक करा.',
    nextIn: 'पुढील बातमी…',
    complete: 'बातमी पूर्ण',
    refreshing: 'नवीन बातम्या लोड होत आहेत…',
  },
};

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

/* --------------------------------------------------------------------------
   Speech profiles
   --------------------------------------------------------------------------
   Indic system voices often sound rushed at 1.0x. A slightly slower baseline,
   shorter chunks, and a short gap between chunks make Tamil (and the other
   Indic channels) noticeably clearer without changing the English pace. The
   `rate` parameter and the operator pace control multiply this baseline.
   -------------------------------------------------------------------------- */

const SPEECH_PROFILES = {
  ta: {
    baseline: 0.9,
    pitch: 1,
    pause: 180,
    maxChunk: 110,
    test: 'வணக்கம். இது ON ஸ்டுடியோ குரல் சோதனை. தமிழ் குரல் தெளிவாகக் கேட்கிறதா?',
  },
  en: {
    baseline: 1,
    pitch: 1,
    pause: 90,
    maxChunk: 150,
    test: 'This is a voice check for ON Studio.',
  },
  hi: {
    baseline: 0.92,
    pitch: 1,
    pause: 160,
    maxChunk: 120,
    test: 'नमस्ते। यह ON स्टूडियो की आवाज़ जाँच है।',
  },
  te: {
    baseline: 0.9,
    pitch: 1,
    pause: 170,
    maxChunk: 115,
    test: 'నమస్తే. ఇది ON స్టూడియో వాయిస్ పరీక్ష.',
  },
  ml: {
    baseline: 0.88,
    pitch: 1,
    pause: 180,
    maxChunk: 105,
    test: 'നമസ്കാരം. ഇത് ON സ്റ്റുഡിയോ വോയിസ് പരിശോധനയാണ്.',
  },
  kn: {
    baseline: 0.9,
    pitch: 1,
    pause: 170,
    maxChunk: 115,
    test: 'ನಮಸ್ಕಾರ. ಇದು ON ಸ್ಟುಡಿಯೋ ಧ್ವನಿ ಪರೀಕ್ಷೆ.',
  },
  bn: {
    baseline: 0.9,
    pitch: 1,
    pause: 170,
    maxChunk: 115,
    test: 'নমস্কার। এটি ON স্টুডিওর ভয়েস পরীক্ষা।',
  },
  mr: {
    baseline: 0.9,
    pitch: 1,
    pause: 170,
    maxChunk: 115,
    test: 'नमस्कार. ही ON स्टुडिओची आवाज चाचणी आहे.',
  },
};

const SPEECH_PROFILE_FALLBACK = {
  baseline: 1,
  pitch: 1,
  pause: 120,
  maxChunk: 130,
  test: 'This is a voice check for ON Studio.',
};

const PACE_OPTIONS = [0.8, 0.9, 1, 1.1, 1.2, 1.3];
const VOICE_STORAGE_KEY = 'on-studio-voices';
const MAX_VOICE_OPTIONS = 16;
const DEFAULT_MUSIC_VOLUME = 0.3;

// Read a 0–1 URL volume, keeping an explicit 0 instead of falling back to the
// default the way `parseFloat(x) || fallback` would.
function volumeParam(name, fallback) {
  const raw = params.get(name);
  if (raw === null || raw === '') return fallback;
  const value = parseFloat(raw);
  return Number.isFinite(value) ? clamp(value, 0, 1) : fallback;
}

function speechProfile(lang = state.lang) {
  return SPEECH_PROFILES[lang] || SPEECH_PROFILE_FALLBACK;
}

function speechRate(lang = state.lang) {
  return clamp(state.rate * speechProfile(lang).baseline, 0.6, 1.6);
}

function readVoicePrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(VOICE_STORAGE_KEY) || 'null');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveVoicePrefs() {
  try {
    localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify(state.voiceByLang));
  } catch {
    /* storage can be unavailable in private or file modes */
  }
}
const STATIC_MODE =
  params.get('static') === '1' ||
  document.documentElement.dataset.mode === 'static' ||
  /(^|\.)github\.io$/i.test(location.hostname) ||
  /(^|\.)pages\.dev$/i.test(location.hostname) ||
  location.protocol === 'file:';

const pick = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

const state = {
  lang: ORDER.includes(params.get('lang')) ? params.get('lang') : 'en',
  shot: pick(params.get('shot'), ['wide', 'medium', 'close'], 'wide'),
  scene: pick(params.get('scene'), SCENES, 'newsroom'),
  // Presenter and story-card layout. These are CSS-only customisations, so
  // they never fight the anchor's own root-motion or shot transforms.
  modelSize: pick(params.get('modelSize'), ['small', 'medium', 'large'], 'medium'),
  modelAlign: pick(params.get('modelAlign'), ['left', 'center', 'right'], 'center'),
  modelLevel: pick(params.get('modelLevel'), ['low', 'normal', 'high'], 'normal'),
  cardSize: pick(params.get('cardSize'), ['compact', 'standard', 'wide'], 'standard'),
  cardAlign: pick(params.get('cardAlign'), ['left', 'center', 'right'], 'left'),
  cardLevel: pick(params.get('cardLevel'), ['low', 'normal', 'high'], 'normal'),
  green: params.get('green') === '1',
  bare: params.get('bare') === '1',
  images: params.get('images') !== '0',
  autoActions: params.get('actions') !== '0',
  autoAdvance: params.get('advance') !== '0',
  allowControls: params.get('controls') !== '0',
  rate: clamp(parseFloat(params.get('rate')) || 1, 0.6, 1.6),
  // Background music + independent speech/music levels. Music starts with the
  // broadcast; the start click is also the gesture browsers need for audio.
  music: params.get('music') !== '0',
  musicVolume: volumeParam('musicVolume', DEFAULT_MUSIC_VOLUME),
  speechVolume: volumeParam('speechVolume', 1),
  started: false,
  paused: false,
  // The initial news request. The start button may be clicked before it
  // finishes, so beginBroadcast waits on this instead of starting a second
  // fetch. init() clears it once settled.
  bootLoad: null,
  stories: [],
  index: -1,
  liveActionIndex: 0,
  source: '',
  token: 0,
  chunks: [],
  chunkIndex: 0,
  chunkChars: 0,
  storyChars: 0,
  storyDuration: 12,
  playElapsed: 0,
  storyActive: false,
  silent: false,
  testToken: 0,
  speechAvailable: 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
  voices: [],
  voice: null,
  voiceByLang: readVoicePrefs(),
  anchor: null,
  anchorPromise: null,
  advanceTimer: null,
  chunkTimer: null,
  resumeAdvance: false,
  // True while the end-of-cycle refresh is fetching a newer list. Guards
  // against a second refresh starting while the first one is still running.
  refreshing: false,
  statusTimer: null,
  progressTimer: null,
  watchdog: null,
  tickerText: '',
};

const els = {
  screen: $('studioScreen'),
  clock: $('studioClock'),
  date: $('studioDate'),
  live: $('studioLive'),
  langPill: $('studioLangPill'),
  lowerThird: $('studioLowerThird'),
  source: $('ltSource'),
  tag: $('ltTag'),
  headline: $('ltHeadline'),
  summary: $('ltSummary'),
  progress: $('ltProgress'),
  index: $('ltIndex'),
  wallScreen: $('studioWallScreen'),
  screenImage: $('screenImage'),
  screenSource: $('screenSource'),
  screenIndex: $('screenIndex'),
  screenGlyph: $('screenGlyph'),
  next: $('studioNext'),
  nextTitle: $('nextTitle'),
  ticker: $('tickerRun'),
  subtitle: $('studioSubtitle'),
  start: $('studioStart'),
  startBtn: $('startBtn'),
  startHint: $('startHint'),
  bgm: $('studioBgm'),
  controls: $('studioControls'),
  ctrlLang: $('ctrlLang'),
  ctrlShot: $('ctrlShot'),
  ctrlScene: $('ctrlScene'),
  ctrlVoice: $('ctrlVoice'),
  ctrlPace: $('ctrlPace'),
  ctrlSpeechVolume: $('ctrlSpeechVolume'),
  ctrlSpeechVolumeValue: $('ctrlSpeechVolumeValue'),
  ctrlMusicVolume: $('ctrlMusicVolume'),
  ctrlMusicVolumeValue: $('ctrlMusicVolumeValue'),
  ctrlTestVoice: $('ctrlTestVoice'),
  ctrlModelSize: $('ctrlModelSize'),
  ctrlModelAlign: $('ctrlModelAlign'),
  ctrlModelLevel: $('ctrlModelLevel'),
  ctrlCardSize: $('ctrlCardSize'),
  ctrlCardAlign: $('ctrlCardAlign'),
  ctrlCardLevel: $('ctrlCardLevel'),
  ctrlActions: $('ctrlActions'),
  ctrlAuto: $('ctrlAuto'),
  ctrlGreen: $('ctrlGreen'),
  ctrlAutoAdvance: $('ctrlAutoAdvance'),
  ctrlImages: $('ctrlImages'),
  ctrlMusic: $('ctrlMusic'),
  ctrlPlay: $('ctrlPlay'),
  ctrlSkip: $('ctrlSkip'),
  ctrlHide: $('ctrlHide'),
  status: $('studioStatus'),
};

// Keep the original prompt so switching from a silent channel to a channel
// with a voice restores the normal start message instead of leaving the
// no-voice warning on the curtain.
const DEFAULT_START_HINT = els.startHint?.textContent || '';

/* --------------------------------------------------------------------------
   Background music + levels
   --------------------------------------------------------------------------
   The BGM is a looping <audio> element. It follows the broadcast: it plays
   while the studio is live and unpaused, and pauses with Play/Pause. Speech
   keeps its own level on every utterance, so the two sliders stay independent.
   -------------------------------------------------------------------------- */

function applyAudioLevels() {
  if (els.bgm) els.bgm.volume = state.musicVolume;
  if (els.ctrlSpeechVolumeValue) {
    els.ctrlSpeechVolumeValue.textContent = `${Math.round(state.speechVolume * 100)}%`;
  }
  if (els.ctrlMusicVolumeValue) {
    els.ctrlMusicVolumeValue.textContent = `${Math.round(state.musicVolume * 100)}%`;
  }
}

function syncMusicControls() {
  if (els.ctrlMusic) els.ctrlMusic.checked = state.music;
  if (els.ctrlSpeechVolume) els.ctrlSpeechVolume.value = String(state.speechVolume);
  if (els.ctrlMusicVolume) els.ctrlMusicVolume.value = String(state.musicVolume);
}

function syncBgm() {
  if (!els.bgm) return;
  els.bgm.volume = state.musicVolume;
  const shouldPlay = state.music && state.started && !state.paused;
  if (!shouldPlay) {
    if (!els.bgm.paused) els.bgm.pause();
    return;
  }
  if (els.bgm.paused) {
    const attempt = els.bgm.play();
    // Autoplay can be blocked until a gesture or when the tab is hidden; a
    // later click, start, or pause toggle retries.
    if (attempt && typeof attempt.catch === 'function') attempt.catch(() => {});
  }
}

/* --------------------------------------------------------------------------
   Small helpers
   -------------------------------------------------------------------------- */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Only allow absolute http(s) image URLs. Anything else (javascript:, data:,
// file:, malformed text) is treated as no image and shows the monogram.
function safeUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function locale() {
  return LANGS[state.lang]?.locale || 'en-IN';
}

function strings() {
  return UI[state.lang] || UI.en;
}

function cleanText(value) {
  return String(value || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\s*[|•·]\s*/g, ', ')
    .replace(/\.{3,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function storyText(story) {
  const title = String(story.title || '').trim();
  const spokenTitle = /[.!?…]["'”’)\]]*$/.test(title) ? title : `${title}.`;
  let text = `${spokenTitle} ${story.description || ''}`;
  text = cleanText(text);
  if (text.length > 820) {
    const cut = text.slice(0, 820);
    const boundary = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    text = boundary > 320 ? cut.slice(0, boundary + 1) : `${cut.trim()}…`;
  }
  if (!/[.!?…]$/.test(text)) text += '.';
  return text;
}

function estimateDuration(text) {
  const cps = LANGS[state.lang]?.charsPerSecond || 11;
  return clamp((text.length / cps) * 1000 / speechRate() + 1200, 8000, 180000);
}

function splitChunks(text, max = 140) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const sentences = normalized.match(/[^.!?…]+[.!?…]+["'”’)\]]*(?:[.!?…]+["'”’)\]]*)*|\S[^.!?…]*$/g) || [normalized];
  const chunks = [];
  let buffer = '';
  const flush = () => {
    const value = buffer.trim();
    if (value) chunks.push(value);
    buffer = '';
  };
  for (const sentence of sentences) {
    const piece = sentence.trim();
    if (!piece) continue;
    if (`${buffer} ${piece}`.trim().length <= max) {
      buffer = `${buffer} ${piece}`.trim();
      continue;
    }
    flush();
    if (piece.length <= max) {
      buffer = piece;
      continue;
    }
    let rest = piece;
    while (rest.length > max) {
      const head = rest.slice(0, max);
      let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(' '));
      if (cut < 40) {
        // Do not split a word just to hit the limit. Prefer the next word
        // boundary; if the text has no spaces at all, keep it in one piece.
        const nextSpace = rest.indexOf(' ', max);
        cut = nextSpace === -1 ? rest.length : nextSpace;
      }
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) buffer = rest;
  }
  flush();
  return chunks;
}

function setStatus(message, sticky = false) {
  if (!els.status) return;
  els.status.textContent = message;
  els.status.classList.add('is-visible');
  clearTimeout(state.statusTimer);
  // Even important notices fade, so an unattended capture never keeps an
  // operator message on screen forever.
  state.statusTimer = setTimeout(
    () => els.status.classList.remove('is-visible'),
    sticky ? 9000 : 4200
  );
}

/* Subtitles follow the speech chunks, not a timer: each chunk is shown when
   it is queued for speech and stays up through the short inter-chunk gap. */
function showSubtitle(text) {
  if (!els.subtitle) return;
  const value = String(text || '').trim();
  if (!value) {
    hideSubtitle();
    return;
  }
  els.subtitle.textContent = value;
  els.subtitle.classList.add('is-visible');
}

function hideSubtitle() {
  if (!els.subtitle) return;
  els.subtitle.classList.remove('is-visible');
}

function setTicker(text) {
  if (!els.ticker) return;
  state.tickerText = text;

  // Two identical segments make the -50% marquee loop seamless. The old
  // single padded span started off-screen, which looked like an empty ticker
  // until the first headline eventually scrolled in.
  els.ticker.textContent = '';
  const first = document.createElement('span');
  first.className = 'ticker-segment';
  first.textContent = text;
  const second = first.cloneNode(true);
  second.setAttribute('aria-hidden', 'true');
  els.ticker.append(first, second);

  // Keep a readable speed no matter how many headlines are in the playlist.
  // 90 px/s is comfortable at the studio's 16:9 size; very short playlists
  // still get a relaxed minimum and very long ones are capped.
  const segmentWidth = first.getBoundingClientRect().width || 1;
  const duration = Math.min(180, Math.max(28, segmentWidth / 90));
  els.ticker.style.setProperty('--ticker-duration', `${duration.toFixed(1)}s`);
  els.ticker.style.setProperty('--ticker-duration-reduced', `${(duration * 2).toFixed(1)}s`);

  // Restart the marquee so a new playlist begins immediately.
  els.ticker.style.animation = 'none';
  void els.ticker.offsetWidth;
  els.ticker.style.animation = '';
}

/* --------------------------------------------------------------------------
   Clock + chrome
   -------------------------------------------------------------------------- */

function updateClock() {
  const now = new Date();
  if (els.clock) {
    els.clock.textContent = now.toLocaleTimeString(locale(), {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  }
  if (els.date) {
    els.date.textContent = now.toLocaleDateString(locale(), {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    });
  }
}

function applyLayout() {
  // Layout lives on the body as data attributes. CSS reads them, so the
  // anchor's WebGL canvas and root-motion maths stay untouched.
  document.body.dataset.modelSize = state.modelSize;
  document.body.dataset.modelAlign = state.modelAlign;
  document.body.dataset.modelLevel = state.modelLevel;
  document.body.dataset.cardSize = state.cardSize;
  document.body.dataset.cardAlign = state.cardAlign;
  document.body.dataset.cardLevel = state.cardLevel;

  if (els.ctrlModelSize) els.ctrlModelSize.value = state.modelSize;
  if (els.ctrlModelAlign) els.ctrlModelAlign.value = state.modelAlign;
  if (els.ctrlModelLevel) els.ctrlModelLevel.value = state.modelLevel;
  if (els.ctrlCardSize) els.ctrlCardSize.value = state.cardSize;
  if (els.ctrlCardAlign) els.ctrlCardAlign.value = state.cardAlign;
  if (els.ctrlCardLevel) els.ctrlCardLevel.value = state.cardLevel;
}

function applyChrome() {
  const config = LANGS[state.lang];
  document.documentElement.lang = config?.htmlLang || state.lang;
  document.documentElement.dataset.lang = state.lang;
  const channel = String(config?.nativeLabel || state.lang).replace(/^ON\s+/, '');
  document.title = `ON Studio — ${channel}`;
  if (els.langPill) els.langPill.textContent = config?.nativeLabel || state.lang;
  if (els.tag) els.tag.textContent = strings().tag;
  if (els.next) els.next.querySelector('.next-label').textContent = strings().next.toUpperCase();
  if (els.ctrlLang) els.ctrlLang.value = state.lang;
  document.body.classList.toggle('is-green-screen', state.green);
  document.body.classList.toggle('is-bare', state.bare);
  document.body.dataset.shot = state.shot;
  document.body.dataset.scene = state.scene;
  if (els.ctrlScene) els.ctrlScene.value = state.scene;
  if (els.ctrlGreen) els.ctrlGreen.checked = state.green;
  if (els.ctrlAuto) els.ctrlAuto.checked = state.autoActions;
  if (els.ctrlAutoAdvance) els.ctrlAutoAdvance.checked = state.autoAdvance;
  if (els.ctrlImages) els.ctrlImages.checked = state.images;
  if (els.ctrlShot) els.ctrlShot.value = state.shot;
  if (els.startHint) {
    els.startHint.textContent = state.silent ? strings().silent : DEFAULT_START_HINT;
  }
  syncMusicControls();
  applyAudioLevels();
  applyLayout();
}

function syncUrl() {
  const next = new URLSearchParams(location.search);
  next.set('lang', state.lang);
  next.set('shot', state.shot);
  if (state.scene === 'newsroom') next.delete('scene');
  else next.set('scene', state.scene);
  // Keep defaults out of the URL, so a plain studio URL stays short. Any
  // non-default choice is persisted and restored on reload.
  const layoutKeys = {
    modelSize: ['medium', state.modelSize],
    modelAlign: ['center', state.modelAlign],
    modelLevel: ['normal', state.modelLevel],
    cardSize: ['standard', state.cardSize],
    cardAlign: ['left', state.cardAlign],
    cardLevel: ['normal', state.cardLevel],
  };
  for (const [key, [fallback, value]] of Object.entries(layoutKeys)) {
    if (value === fallback) next.delete(key);
    else next.set(key, value);
  }
  if (Math.abs(state.rate - 1) < 0.001) next.delete('rate');
  else next.set('rate', state.rate.toFixed(2));
  if (state.green) next.set('green', '1'); else next.delete('green');
  if (state.images) next.delete('images'); else next.set('images', '0');
  // Audio defaults stay out of the URL; any change is written back so a
  // reload or a copied link keeps the same mix.
  if (state.music) next.delete('music'); else next.set('music', '0');
  if (Math.abs(state.speechVolume - 1) < 0.001) next.delete('speechVolume');
  else next.set('speechVolume', state.speechVolume.toFixed(2));
  if (Math.abs(state.musicVolume - DEFAULT_MUSIC_VOLUME) < 0.001) next.delete('musicVolume');
  else next.set('musicVolume', state.musicVolume.toFixed(2));
  history.replaceState(null, '', `${location.pathname}?${next.toString()}`);
}

/* --------------------------------------------------------------------------
   News
   -------------------------------------------------------------------------- */

async function fetchNews(language = state.lang) {
  if (!STATIC_MODE) {
    try {
      const response = await fetch(`/api/news?lang=${encodeURIComponent(language)}`, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (response.ok) {
        const payload = await response.json();
        if (payload && Array.isArray(payload.articles)) return { payload, source: 'live' };
      }
    } catch {
      /* fall through to snapshots */
    }
  }

  for (const candidate of [
    { path: `data/news-${language}.json`, source: 'snapshot' },
    { path: `data/fallback-${language}.json`, source: 'offline' },
  ]) {
    try {
      const response = await fetch(candidate.path, { cache: 'no-store' });
      if (!response.ok) continue;
      const payload = await response.json();
      if (payload && Array.isArray(payload.articles)) return { payload, source: candidate.source };
    } catch {
      /* try the next file */
    }
  }
  return null;
}

// Replace the running list with a fetched payload. Returns false when the
// payload has no usable stories, so callers can keep what they already have.
function applyStoryPayload(result) {
  const stories = (result?.payload?.articles || [])
    .filter((article) => article && article.title)
    .slice(0, 60);
  if (!stories.length) return false;
  state.source = result.source;
  state.stories = stories;
  state.index = -1;
  buildTicker();
  return true;
}

async function loadNews() {
  setStatus(strings().loading);
  setTicker(strings().loading);
  if (els.headline) els.headline.textContent = strings().loading;
  if (els.summary) els.summary.textContent = '';
  const result = await fetchNews(state.lang);
  if (!result || !applyStoryPayload(result)) {
    state.stories = [];
    if (els.headline) els.headline.textContent = strings().empty;
    setTicker(strings().empty);
    setStatus(strings().empty, true);
    return false;
  }
  return true;
}

// Fetch a newer list once the current cycle has finished. In static hosting
// this re-reads data/news-<lang>.json; in live mode it re-reads /api/news.
// Returns:
//   'applied'    — new stories loaded (playback started, or waiting for Play)
//   'superseded' — the language changed mid-fetch; the switch handles playback
//   'busy'       — another refresh is already running
//   'failed'     — nothing usable came back; caller keeps the current list
async function refreshCycle() {
  if (state.refreshing) return 'busy';
  const language = state.lang;
  state.refreshing = true;
  setStatus(strings().refreshing);
  try {
    const result = await fetchNews(language);
    // A language switch during the fetch owns its own load and playback.
    if (language !== state.lang) return 'superseded';
    // Never replace a working live/snapshot list with the offline fallback
    // just because the refresh request failed.
    if (!result || (result.source === 'offline' && state.source !== 'offline')) return 'failed';
    if (!applyStoryPayload(result)) return 'failed';

    // If the operator paused or turned auto-advance off while we fetched,
    // load the new list but let Play start the fresh cycle.
    if (state.paused || !state.autoAdvance) {
      state.paused = true;
      state.resumeAdvance = true;
      updatePlayButton();
      syncBgm();
      setStatus(strings().complete, true);
      return 'applied';
    }

    showStory(0);
    return 'applied';
  } finally {
    state.refreshing = false;
  }
}

function buildTicker() {
  const titles = state.stories.slice(0, 14).map((story) => cleanText(story.title));
  const label = state.source === 'live' ? 'ON' : state.source === 'offline' ? 'ON · OFFLINE' : 'ON';
  setTicker(`${label}   •   ${titles.join('     •     ')}   •   `);
}

/* --------------------------------------------------------------------------
   3D anchor
   -------------------------------------------------------------------------- */

async function mountAnchor() {
  try {
    const module = await import('./anchor.js');
    const api = await module.mountAnchor();
    state.anchor = api;
    api.setStudioMode(true);
    api.setLanguage(state.lang);
    api.setShot(state.shot);
    api.setAutoActions(state.autoActions);
    api.setGreenScreen(state.green);
    api.showCta(false);
    return api;
  } catch {
    state.anchor = null;
    setStatus('3D anchor unavailable — audio-only broadcast.', true);
    return null;
  }
}

function anchorCall(method, ...args) {
  if (!state.anchor) return;
  try {
    state.anchor[method]?.(...args);
  } catch {
    /* The anchor is decoration; never break the broadcast for it. */
  }
}

function playAction(name) {
  anchorCall('playAction', name);
}

// Every broadcast-safe action appears in the live rotation. Entrances and exits
// stay on the manual buttons and the opening walk-in; a close shot skips
// locomotion so the presenter does not bob out of frame between stories.
const LIVE_ACTIONS = [
  'present', 'point', 'pointLeft', 'weigh', 'explain', 'chop',
  'wave', 'waveLeft', 'walk', 'sporty', 'stretch', 'run',
];

function nextLiveAction() {
  const pool = state.shot === 'close'
    ? LIVE_ACTIONS.filter((name) => name !== 'walk' && name !== 'run')
    : LIVE_ACTIONS;
  const name = pool[state.liveActionIndex % pool.length];
  state.liveActionIndex += 1;
  return name;
}

/* --------------------------------------------------------------------------
   Speech
   -------------------------------------------------------------------------- */

function waitForVoices() {
  return new Promise((resolve) => {
    if (!state.speechAvailable) return resolve([]);
    const synth = window.speechSynthesis;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(synth.getVoices() || []);
    };
    const existing = synth.getVoices() || [];
    if (existing.length) return finish();
    synth.addEventListener('voiceschanged', finish, { once: true });
    setTimeout(finish, 2200);
  });
}

function normalizeVoiceLang(value) {
  return String(value || '').toLowerCase().replace(/_/g, '-');
}

function scoreVoice(voice, lang) {
  const config = LANGS[lang] || LANGS.en;
  const target = normalizeVoiceLang(config.speechLang || '');
  const prefix = String(config.voicePrefix || lang).toLowerCase();
  const code = normalizeVoiceLang(voice.lang);

  let score;
  if (code === target) score = 14;
  else if (code.startsWith(`${prefix}-`)) score = 9;
  else if (code === prefix || code.startsWith(prefix)) score = 7;
  else return -1;

  const name = String(voice.name || '');
  // Prefer the modern neural voices that browsers expose. They pronounce
  // Tamil far more clearly than the basic SAPI/espeak voices.
  if (/neural|natural|premium|enhanced|wavenet|siri/i.test(name)) score += 12;
  if (/google/i.test(name)) score += 7;
  if (/microsoft|azure/i.test(name)) score += 6;
  if (/valluvar|vani|heera|kalpana|swara|madhur|pallavi|nabanita|maitreyi/i.test(name)) score += 4;
  if (/espeak|robot|compact|festival|pico/i.test(name)) score -= 14;
  // speech-dispatcher exposes variant names such as "Tamil+Adam"; these are
  // usually the mechanical espeak voices, so keep them behind neural ones.
  if (name.includes('+')) score -= 5;
  score += voice.localService ? 1 : 2;
  if (voice.default) score += 1;
  return score;
}

function voicesForLanguage(lang, voices = state.voices) {
  const scored = voices
    .map((voice) => ({
      voice,
      score: scoreVoice(voice, lang),
      code: normalizeVoiceLang(voice.lang),
    }))
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => b.score - a.score || String(a.voice.name).localeCompare(String(b.voice.name)));

  // Keep the picker short and avoid dozens of near-identical espeak variants.
  const curated = [];
  const seen = new Set();
  for (const entry of scored) {
    const base = String(entry.voice.name || '').replace(/\+[^\s]+/g, '').trim().toLowerCase();
    const key = `${entry.code}|${base}`;
    if (seen.has(key)) continue;
    seen.add(key);
    curated.push(entry.voice);
    if (curated.length >= MAX_VOICE_OPTIONS) break;
  }
  return curated;
}

function pickVoice(voices, lang) {
  return voicesForLanguage(lang, voices)[0] || null;
}

function resolveVoice(lang) {
  const voices = voicesForLanguage(lang);
  const saved = state.voiceByLang[lang];
  return voices.find((voice) => voice.voiceURI === saved) || voices[0] || null;
}

async function refreshVoices() {
  state.voices = await waitForVoices();
  state.voice = resolveVoice(state.lang);
  state.silent = !state.speechAvailable || !state.voice;
  populateVoiceControl();
  syncPaceControl();
  if (state.silent) {
    setStatus(strings().silent, true);
  }
}

function clearTimers() {
  clearTimeout(state.watchdog);
  clearTimeout(state.advanceTimer);
  clearTimeout(state.chunkTimer);
}

function cancelSpeech() {
  state.token += 1;
  state.testToken += 1;
  clearTimers();
  hideSubtitle();
  if (state.speechAvailable) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
}

function startSpeech(story) {
  cancelSpeech();
  const token = state.token;
  const text = storyText(story);
  const profile = speechProfile();
  const chunks = splitChunks(text, profile.maxChunk);
  state.chunks = chunks.length ? chunks : [text];
  state.chunkIndex = 0;
  state.chunkChars = 0;
  state.storyChars = Math.max(1, text.length);
  state.storyDuration = estimateDuration(text);
  state.playElapsed = 0;
  state.storyActive = true;

  if (state.silent) {
    showSubtitle(state.chunks[0]);
    anchorCall('startChunk', { text, lang: state.lang, rate: speechRate() });
    return;
  }

  speakChunk(token);
}

function speakChunk(token, retryWithoutVoice = false) {
  if (token !== state.token || !state.storyActive) return;
  if (state.chunkIndex >= state.chunks.length) {
    finishStory(token);
    return;
  }

  const chunk = state.chunks[state.chunkIndex];
  const profile = speechProfile();
  // Show the caption as soon as the chunk is queued. Some engines start
  // speaking without firing `onstart`; the `onstart` handler below updates the
  // same text if it does fire.
  showSubtitle(chunk);
  const utterance = new SpeechSynthesisUtterance(chunk);
  utterance.lang = LANGS[state.lang]?.speechLang || state.lang;
  utterance.rate = speechRate();
  utterance.pitch = profile.pitch;
  utterance.volume = state.speechVolume;
  if (!retryWithoutVoice && state.voice) utterance.voice = state.voice;

  let started = false;
  clearTimeout(state.watchdog);
  state.watchdog = setTimeout(() => {
    if (token !== state.token || started || state.paused || !state.storyActive) return;
    // The engine never started: it is probably blocked by autoplay policy.
    state.silent = true;
    setStatus(strings().blocked, true);
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
    showSubtitle(chunk);
    anchorCall('startChunk', { text: chunk, lang: state.lang, rate: speechRate() });
  }, 6500);

  utterance.onstart = () => {
    if (token !== state.token) return;
    started = true;
    clearTimeout(state.watchdog);
    showSubtitle(chunk);
    anchorCall('startChunk', { text: chunk, lang: state.lang, rate: speechRate() });
  };

  utterance.onboundary = (event) => {
    if (token !== state.token) return;
    if (typeof event.charIndex === 'number') {
      state.chunkChars = state.chunkIndex > 0
        ? state.chunks.slice(0, state.chunkIndex).join(' ').length
        : 0;
      anchorCall('syncChar', event.charIndex);
    }
  };

  utterance.onend = () => {
    if (token !== state.token) return;
    anchorCall('finishChunk');
    state.chunkIndex += 1;
    state.chunkChars = state.chunks.slice(0, state.chunkIndex).join(' ').length;
    // A full beat between sentences stops engines from clipping the final
    // syllable. When a long sentence was split for reliability, use only a
    // tiny gap so the sentence still sounds continuous.
    const sentenceEnd = /[.!?…]["'”’)\]]*$/.test(chunk);
    const gap = sentenceEnd ? profile.pause : Math.min(45, profile.pause);
    clearTimeout(state.chunkTimer);
    state.chunkTimer = setTimeout(() => {
      if (token === state.token) speakChunk(token);
    }, gap);
  };

  utterance.onerror = (event) => {
    if (token !== state.token) return;
    if (event.error === 'interrupted' || event.error === 'canceled') return;

    const retryable = ['synthesis-failed', 'voice-unavailable', 'network', 'audio-busy'].includes(event.error);
    if (retryable && !retryWithoutVoice && state.voice) {
      // A named voice can fail while the browser default still works.
      anchorCall('finishChunk');
      clearTimeout(state.chunkTimer);
      state.chunkTimer = setTimeout(() => {
        if (token === state.token) speakChunk(token, true);
      }, 140);
      return;
    }

    // A broken voice should not stop the channel; continue silently.
    state.silent = true;
    setStatus(`${strings().blocked} (${event.error})`, true);
    showSubtitle(chunk);
    anchorCall('finishChunk');
    anchorCall('startChunk', { text: chunk, lang: state.lang, rate: speechRate() });
  };

  try {
    window.speechSynthesis.speak(utterance);
  } catch {
    state.silent = true;
    showSubtitle(chunk);
    anchorCall('startChunk', { text: chunk, lang: state.lang, rate: speechRate() });
  }
}

function finishStory(token) {
  if (token !== state.token) return;
  state.storyActive = false;
  clearTimeout(state.watchdog);
  clearTimeout(state.chunkTimer);
  hideSubtitle();
  anchorCall('finishChunk');
  if (els.progress) els.progress.style.width = '100%';

  if (!state.autoAdvance) {
    state.paused = true;
    updatePlayButton();
    syncBgm();
    setStatus(strings().complete, true);
    return;
  }

  if (state.autoActions) playAction(nextLiveAction());
  setStatus(strings().nextIn);
  clearTimeout(state.advanceTimer);
  state.advanceTimer = setTimeout(() => {
    if (token === state.token) nextStory();
  }, 2400);
}

function testVoice() {
  if (!state.speechAvailable || !state.voice) {
    setStatus(strings().silent, true);
    return;
  }
  if (state.storyActive) {
    setStatus('Wait for the story to finish to test a voice.', true);
    return;
  }

  const profile = speechProfile();
  const phrase = profile.test || SPEECH_PROFILE_FALLBACK.test;
  const testId = ++state.testToken;
  // If the test runs in the gap before the next story, hold the advance until
  // the sample finishes instead of cutting it off halfway through.
  const advanceWasPending = Boolean(state.advanceTimer);
  if (advanceWasPending) {
    clearTimeout(state.advanceTimer);
    state.advanceTimer = null;
  }
  const finishTest = () => {
    if (testId !== state.testToken) return;
    hideSubtitle();
    anchorCall('finishChunk');
    if (advanceWasPending && state.started) {
      state.advanceTimer = setTimeout(() => nextStory(), 500);
    }
  };

  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }

  const utterance = new SpeechSynthesisUtterance(phrase);
  utterance.lang = LANGS[state.lang]?.speechLang || state.lang;
  utterance.voice = state.voice;
  utterance.rate = speechRate();
  utterance.pitch = profile.pitch;
  utterance.volume = state.speechVolume;
  utterance.onstart = () => {
    showSubtitle(phrase);
    anchorCall('startChunk', { text: phrase, lang: state.lang, rate: speechRate() });
  };
  utterance.onboundary = (event) => {
    if (typeof event.charIndex === 'number') anchorCall('syncChar', event.charIndex);
  };
  utterance.onend = finishTest;
  utterance.onerror = () => {
    finishTest();
    setStatus(strings().blocked, true);
  };

  try {
    window.speechSynthesis.speak(utterance);
    setStatus(`Voice check: ${state.voice.name}`);
  } catch {
    setStatus(strings().blocked, true);
  }
}

/* --------------------------------------------------------------------------
   Broadcasting
   -------------------------------------------------------------------------- */

function renderStoryScreen(story, index) {
  if (!els.wallScreen) return;
  els.wallScreen.classList.add('is-visible');

  const source = cleanText(story?.source) || 'ON Newsroom';
  if (els.screenSource) els.screenSource.textContent = source;
  if (els.screenIndex) {
    els.screenIndex.textContent = String((index + 1) % 100).padStart(2, '0');
  }
  if (els.screenGlyph) {
    els.screenGlyph.textContent = [...source][0] || 'O';
  }

  if (!els.screenImage) return;
  const image = state.images ? safeUrl(story?.image) : '';
  if (!image) {
    // Images off, missing, or unsafe: the branded fallback stays on screen.
    els.wallScreen.classList.remove('has-photo');
    els.screenImage.hidden = true;
    els.screenImage.removeAttribute('src');
    return;
  }

  if (els.screenImage.getAttribute('src') !== image) {
    // Keep the branded fallback visible while the new photo loads. A failed
    // load simply leaves the fallback in place instead of showing a broken
    // image icon.
    els.screenImage.hidden = true;
    els.wallScreen.classList.remove('has-photo');
    els.screenImage.onload = () => {
      els.screenImage.hidden = false;
      els.wallScreen.classList.add('has-photo');
    };
    els.screenImage.onerror = () => {
      els.screenImage.hidden = true;
      els.wallScreen.classList.remove('has-photo');
    };
    els.screenImage.src = image;
    if (els.screenImage.complete && els.screenImage.naturalWidth > 0) {
      els.screenImage.hidden = false;
      els.wallScreen.classList.add('has-photo');
    }
  } else if (els.screenImage.complete && els.screenImage.naturalWidth > 0) {
    els.screenImage.hidden = false;
    els.wallScreen.classList.add('has-photo');
  }
}

function renderStory(story, index) {
  const total = state.stories.length;
  if (els.source) els.source.textContent = cleanText(story.source) || 'ON Newsroom';
  if (els.headline) els.headline.textContent = cleanText(story.title);
  if (els.summary) els.summary.textContent = cleanText(story.description).slice(0, 260);
  if (els.tag) els.tag.textContent = strings().tag;
  if (els.index) els.index.textContent = String((index + 1) % 100).padStart(2, '0');
  if (els.progress) els.progress.style.width = '0%';
  if (els.lowerThird) els.lowerThird.classList.add('is-visible');
  renderStoryScreen(story, index);

  const nextStory = state.stories[(index + 1) % total];
  if (els.next && els.nextTitle) {
    if (total > 1 && nextStory) {
      els.nextTitle.textContent = cleanText(nextStory.title);
      els.next.classList.add('is-visible');
    } else {
      els.next.classList.remove('is-visible');
    }
  }
  if (els.live) els.live.classList.add('is-live');
}

function showStory(index) {
  if (!state.stories.length) return;
  state.resumeAdvance = false;
  syncBgm();
  state.index = ((index % state.stories.length) + state.stories.length) % state.stories.length;
  const story = state.stories[state.index];
  renderStory(story, state.index);
  // The transition action fires when the previous story finishes, so do not
  // fire a second pose here; the anchor's own speech gestures take over once
  // this story starts reading.
  startSpeech(story);
}

async function nextStory() {
  clearTimeout(state.advanceTimer);
  if (!state.stories.length) return;
  const next = state.index + 1;
  if (next < state.stories.length) {
    showStory(next);
    return;
  }
  if (!state.autoAdvance) {
    state.paused = true;
    updatePlayButton();
    return;
  }
  // The loaded cycle is finished. Pick up the newest list before wrapping.
  const outcome = await refreshCycle();
  if (outcome !== 'failed') return;
  // No usable update: keep the current stories and start the loop again.
  if (!state.stories.length) return;
  showStory(0);
}

function skipStory() {
  if (!state.started) return;
  state.paused = false;
  updatePlayButton();
  cancelSpeech();
  nextStory();
}

async function beginBroadcast() {
  if (state.started) {
    // A start click can land while the page is still loading. Never leave the
    // curtain blocking an already-running broadcast.
    els.start?.classList.add('is-hidden');
    return;
  }
  state.started = true;
  state.paused = false;
  state.liveActionIndex = 0;
  syncBgm();
  els.start?.classList.add('is-hidden');
  // Keep the pointer out of the capture until the operator explicitly clicks
  // the studio to open the panel.
  document.body.classList.add('is-idle');
  updatePlayButton();

  await Promise.race([
    state.anchorPromise || Promise.resolve(null),
    new Promise((resolve) => setTimeout(resolve, 1800)),
  ]);

  if (!state.stories.length) {
    // If the first load is still running, join it instead of racing a second
    // fetch that could fail and send the curtain back up.
    const pending = state.bootLoad;
    const ok = pending ? await pending : await loadNews();
    if (!ok) {
      state.started = false;
      els.start?.classList.remove('is-hidden');
      return;
    }
  }

  await refreshVoices();
  applyChrome();

  if (!state.voices.length && state.speechAvailable) {
    // Some browsers fill the voice list late; try once more after the first tap.
    setTimeout(async () => {
      if (state.silent) await refreshVoices();
    }, 1800);
  }

  if (state.autoActions) playAction('walkIn');
  setStatus(state.silent ? strings().silent : strings().loading);
  setTimeout(() => {
    if (state.started) showStory(0);
  }, 1100);
}

function togglePause() {
  if (!state.started) {
    beginBroadcast();
    return;
  }
  state.paused = !state.paused;
  if (state.paused) {
    if (state.advanceTimer) {
      clearTimeout(state.advanceTimer);
      state.advanceTimer = null;
      state.resumeAdvance = true;
    }
    if (state.speechAvailable) {
      // speechSynthesis.pause() is unreliable: on several engines it keeps
      // speaking or refuses to resume. Hard-cancel instead and re-speak the
      // current chunk when the operator presses Play. Bumping the token makes
      // any in-flight onstart/onend callbacks inert.
      if (state.storyActive) state.token += 1;
      // Also invalidate a voice-check utterance, which is not part of a story.
      state.testToken += 1;
      clearTimeout(state.watchdog);
      clearTimeout(state.chunkTimer);
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* ignore */
      }
    }
    hideSubtitle();
    anchorCall('pause');
    setStatus('Paused');
  } else {
    if (state.resumeAdvance) {
      state.resumeAdvance = false;
      state.advanceTimer = setTimeout(() => nextStory(), 500);
    }
    if (!state.silent && state.storyActive) {
      // Resume at the start of the interrupted chunk. The chunk index is
      // preserved while paused, so no sentence is skipped or repeated. If the
      // last chunk had already ended, speakChunk() finishes the story.
      speakChunk(++state.token);
    }
    anchorCall('resume');
    setStatus('Playing');
  }
  updatePlayButton();
  syncBgm();
}

function updatePlayButton() {
  if (!els.ctrlPlay) return;
  els.ctrlPlay.textContent = state.paused ? 'Play' : 'Pause';
}

function updateProgress() {
  if (!state.started || state.paused || !state.storyActive) return;
  state.playElapsed += 200;
  const ratio = clamp(state.playElapsed / state.storyDuration, 0, 1);
  if (els.progress) els.progress.style.width = `${(ratio * 100).toFixed(1)}%`;

  // Silent channels have no `onend`, so the estimate ends the story.
  if (state.silent && ratio >= 1) {
    finishStory(state.token);
    return;
  }
  // Hard stop if the speech engine never reports the end.
  if (!state.silent && state.playElapsed > state.storyDuration * 1.8 + 8000) {
    finishStory(state.token);
  }
}

/* --------------------------------------------------------------------------
   Language switching
   -------------------------------------------------------------------------- */

async function switchLanguage(lang) {
  if (!LANGS[lang] || lang === state.lang) return;
  state.lang = lang;
  state.index = -1;
  state.stories = [];
  state.storyActive = false;
  state.paused = false;
  state.resumeAdvance = false;
  cancelSpeech();
  anchorCall('stop');
  anchorCall('setLanguage', lang);
  state.voice = null;
  state.silent = false;
  applyChrome();
  syncUrl();
  updatePlayButton();

  // Resolve the new channel's voice immediately. News fetching can be slow or
  // fail, and the operator should still be able to check the voice meanwhile.
  await refreshVoices();
  applyChrome();

  const ok = await loadNews();
  if (!ok) {
    if (state.started) setStatus(strings().empty, true);
    return;
  }
  if (state.started) {
    if (state.autoActions) playAction('walkIn');
    setTimeout(() => {
      if (state.started && state.lang === lang) showStory(0);
    }, 900);
  } else if (els.headline && state.stories[0]) {
    els.headline.textContent = cleanText(state.stories[0].title);
    els.summary.textContent = cleanText(state.stories[0].description).slice(0, 260);
    els.lowerThird.classList.add('is-visible');
  }
}

/* --------------------------------------------------------------------------
   Operator controls
   -------------------------------------------------------------------------- */

function populateVoiceControl() {
  if (!els.ctrlVoice) return;
  const voices = voicesForLanguage(state.lang);
  els.ctrlVoice.textContent = '';

  if (!voices.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = state.speechAvailable ? 'No voice for this language' : 'Speech unavailable';
    els.ctrlVoice.append(option);
    els.ctrlVoice.disabled = true;
    els.ctrlVoice.title = '';
    return;
  }

  els.ctrlVoice.disabled = false;
  for (const voice of voices) {
    const option = document.createElement('option');
    option.value = voice.voiceURI;
    option.textContent = `${voice.name} — ${voice.lang}`;
    els.ctrlVoice.append(option);
  }
  const selected = voices.find((voice) => voice.voiceURI === state.voice?.voiceURI) || voices[0];
  els.ctrlVoice.value = selected.voiceURI;
  els.ctrlVoice.title = `${selected.name} (${selected.lang})`;
}

function syncPaceControl() {
  if (!els.ctrlPace) return;
  const values = [...PACE_OPTIONS];
  if (!values.some((value) => Math.abs(value - state.rate) < 0.001)) values.push(state.rate);
  values.sort((a, b) => a - b);

  const labels = { 0.8: 'Calm', 0.9: 'Clear', 1: 'Normal', 1.1: 'Brisk', 1.2: 'Fast', 1.3: 'Very fast' };
  els.ctrlPace.textContent = '';
  for (const value of values) {
    const option = document.createElement('option');
    option.value = String(value);
    const name = labels[value] || 'Custom';
    option.textContent = `${name} · ${value.toFixed(2).replace(/0$/, '')}×`;
    els.ctrlPace.append(option);
  }
  els.ctrlPace.value = String(state.rate);
}

const ACTION_LABELS = [
  ['walk', 'Walk'],
  ['run', 'Run'],
  ['wave', 'Wave'],
  ['waveLeft', 'Wave left'],
  ['point', 'Point'],
  ['pointLeft', 'Point left'],
  ['present', 'Present'],
  ['weigh', 'Weigh'],
  ['explain', 'Explain'],
  ['chop', 'Chop'],
  ['sporty', 'Sporty'],
  ['stretch', 'Stretch'],
  ['walkIn', 'Walk in'],
  ['walkOut', 'Walk out'],
  ['runIn', 'Run in'],
  ['runOut', 'Run out'],
];

function buildControls() {
  if (els.ctrlLang) {
    els.ctrlLang.innerHTML = '';
    for (const code of ORDER) {
      const option = document.createElement('option');
      option.value = code;
      option.textContent = LANGS[code].nativeLabel;
      els.ctrlLang.append(option);
    }
    els.ctrlLang.value = state.lang;
  }

  if (els.ctrlActions) {
    els.ctrlActions.innerHTML = '';
    for (const [name, label] of ACTION_LABELS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'ctrl-btn';
      button.dataset.action = name;
      button.textContent = label;
      button.addEventListener('click', () => {
        playAction(name);
        setStatus(`Action: ${label}`);
      });
      els.ctrlActions.append(button);
    }
  }

  els.ctrlLang?.addEventListener('change', (event) => switchLanguage(event.target.value));
  els.ctrlShot?.addEventListener('change', (event) => {
    state.shot = event.target.value;
    document.body.dataset.shot = state.shot;
    anchorCall('setShot', state.shot);
    syncUrl();
  });
  els.ctrlScene?.addEventListener('change', (event) => {
    state.scene = pick(event.target.value, SCENES, 'newsroom');
    applyChrome();
    syncUrl();
    setStatus(`Scene: ${SCENE_LABELS[state.scene] || state.scene}`);
  });

  populateVoiceControl();
  syncPaceControl();

  els.ctrlVoice?.addEventListener('change', (event) => {
    const voice = state.voices.find((item) => item.voiceURI === event.target.value);
    if (!voice) return;
    state.voice = voice;
    state.silent = false;
    state.voiceByLang[state.lang] = voice.voiceURI;
    saveVoicePrefs();
    setStatus(`Voice: ${voice.name}`);
    // Restart the current story so the operator hears the chosen voice now
    // instead of waiting for the whole story to finish.
    if (state.storyActive && state.started && !state.paused) {
      showStory(state.index);
    }
  });

  els.ctrlPace?.addEventListener('change', (event) => {
    state.rate = clamp(Number(event.target.value) || 1, 0.6, 1.6);
    syncUrl();
    setStatus(`Pace: ${event.target.value}×`);
  });

  els.ctrlSpeechVolume?.addEventListener('input', (event) => {
    state.speechVolume = clamp(Number(event.target.value), 0, 1);
    applyAudioLevels();
    syncUrl();
  });
  els.ctrlSpeechVolume?.addEventListener('change', () => {
    setStatus(`Speech volume: ${Math.round(state.speechVolume * 100)}%`);
  });
  els.ctrlMusicVolume?.addEventListener('input', (event) => {
    state.musicVolume = clamp(Number(event.target.value), 0, 1);
    applyAudioLevels();
    syncUrl();
  });
  els.ctrlMusicVolume?.addEventListener('change', () => {
    setStatus(`Music volume: ${Math.round(state.musicVolume * 100)}%`);
  });
  els.ctrlMusic?.addEventListener('change', (event) => {
    state.music = event.target.checked;
    syncBgm();
    syncUrl();
    setStatus(state.music ? 'Background music on' : 'Background music off');
  });

  els.ctrlTestVoice?.addEventListener('click', testVoice);

  for (const [element, key] of [
    [els.ctrlModelSize, 'modelSize'],
    [els.ctrlModelAlign, 'modelAlign'],
    [els.ctrlModelLevel, 'modelLevel'],
    [els.ctrlCardSize, 'cardSize'],
    [els.ctrlCardAlign, 'cardAlign'],
    [els.ctrlCardLevel, 'cardLevel'],
  ]) {
    element?.addEventListener('change', (event) => {
      state[key] = event.target.value;
      applyLayout();
      syncUrl();
    });
  }
  els.ctrlAuto?.addEventListener('change', (event) => {
    state.autoActions = event.target.checked;
    anchorCall('setAutoActions', state.autoActions);
  });
  els.ctrlGreen?.addEventListener('change', (event) => {
    state.green = event.target.checked;
    document.body.classList.toggle('is-green-screen', state.green);
    anchorCall('setGreenScreen', state.green);
    syncUrl();
  });
  els.ctrlAutoAdvance?.addEventListener('change', (event) => {
    state.autoAdvance = event.target.checked;
  });
  els.ctrlImages?.addEventListener('change', (event) => {
    state.images = event.target.checked;
    syncUrl();
    const story = state.stories[state.index] || state.stories[0];
    if (story) renderStoryScreen(story, Math.max(state.index, 0));
    setStatus(state.images ? 'Wall screen photos on' : 'Wall screen photos off');
  });
  els.ctrlPlay?.addEventListener('click', togglePause);
  els.ctrlSkip?.addEventListener('click', skipStory);
  els.ctrlHide?.addEventListener('click', hideControls);
  els.startBtn?.addEventListener('click', beginBroadcast);
}

function showControls() {
  if (state.bare || !state.allowControls || !els.controls) return;
  els.controls.hidden = false;
  // Force a reflow so the open transition still runs after `hidden` changes.
  void els.controls.offsetWidth;
  els.controls.classList.add('is-open');
  document.body.classList.remove('is-idle');
}

function hideControls() {
  if (!els.controls) return;
  els.controls.classList.remove('is-open');
  setTimeout(() => {
    if (!els.controls.classList.contains('is-open')) els.controls.hidden = true;
  }, 240);
  if (state.started) document.body.classList.add('is-idle');
}

/* --------------------------------------------------------------------------
   Startup
   -------------------------------------------------------------------------- */

function bindEvents() {
  // The operator panel is deliberately click-only. Mouse movement over the
  // studio is part of the broadcast and must never reveal chrome on stream.
  document.addEventListener('click', (event) => {
    // An autoplay-started broadcast may have had its music blocked; use the
    // first operator click as the gesture that lets it play.
    if (state.started && state.music && !state.paused && els.bgm?.paused) syncBgm();
    if (!state.started || state.bare || !state.allowControls || !els.controls) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    // Clicks inside the panel, on the start curtain, or on any interactive
    // element keep their own behaviour and must not toggle the panel.
    if (target.closest('#studioControls, #studioStart, a, button, select, input, textarea, label')) {
      return;
    }
    if (els.controls.classList.contains('is-open')) hideControls();
    else showControls();
  });
  document.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    const key = event.key.toLowerCase();
    if (key === ' ') {
      event.preventDefault();
      togglePause();
    } else if (key === 'g') {
      state.green = !state.green;
      document.body.classList.toggle('is-green-screen', state.green);
      anchorCall('setGreenScreen', state.green);
      if (els.ctrlGreen) els.ctrlGreen.checked = state.green;
      syncUrl();
    } else if (key === 'm') {
      state.music = !state.music;
      if (els.ctrlMusic) els.ctrlMusic.checked = state.music;
      syncBgm();
      syncUrl();
      setStatus(state.music ? 'Background music on' : 'Background music off');
    } else if (key === 'h') {
      hideControls();
    } else if (key === 'c') {
      showControls();
    } else if (key === 'n' || key === 'arrowright') {
      skipStory();
    } else if (/^[1-8]$/.test(key)) {
      const code = ORDER[Number(key) - 1];
      if (code) switchLanguage(code);
    }
  });
  window.addEventListener('resize', () => {
    if (state.index >= 0) updateProgress();
  });
}

async function init() {
  applyChrome();
  updateClock();
  setInterval(updateClock, 1000);
  buildControls();
  bindEvents();
  syncUrl();

  if (els.headline) els.headline.textContent = strings().loading;

  state.anchorPromise = mountAnchor();
  // Resolve the voice list alongside the news request. The picker should be
  // ready even when the feed is slow or offline, and waiting for a missing
  // voice must not delay the first headline.
  const voicesReady = refreshVoices();
  state.bootLoad = loadNews();
  const loaded = await state.bootLoad;
  state.bootLoad = null;
  await voicesReady;
  applyChrome();

  if (loaded && state.stories[0] && !state.started) {
    // Preview the first headline behind the start curtain.
    renderStory(state.stories[0], 0);
  }

  state.progressTimer = setInterval(updateProgress, 200);

  if (params.get('autoplay') === '1') {
    beginBroadcast();
  } else if (!state.started) {
    // If the operator already pressed Go live while the first load was in
    // flight, do not bring the curtain back.
    els.start?.classList.remove('is-hidden');
  }
}

init();
