/* ==========================================================================
   ON — multilingual RSS news reader with speech synthesis
   ========================================================================== */

'use strict';

const API_ENDPOINT = '/api/news';
const PAGE_SIZE = 9;
const AUTO_REFRESH_MS = 2 * 60 * 1000;
const LANG_KEY = 'on.lang';
const THEME_KEY = 'on.theme';
const PREFS_KEY = 'on.player.preferences.v1';

// GitHub Pages (and any host without the Python proxy) serves pre-built
// snapshots from data/news-*.json. `?static=1` forces this mode locally.
const STATIC_MODE =
  new URLSearchParams(location.search).get('static') === '1' ||
  document.documentElement.dataset.mode === 'static' ||
  /(^|\.)github\.io$/i.test(location.hostname) ||
  /(^|\.)pages\.dev$/i.test(location.hostname) ||
  location.protocol === 'file:';

const LANGUAGE_CODES = ON_LANGUAGE_ORDER.filter((code) => ON_LANGUAGES[code]);

function languageConfig(language) {
  return ON_LANGUAGES[language] || ON_LANGUAGES.en;
}

function languageName(language) {
  const config = languageConfig(language);
  // English already appears inside "ON English"; only add the parenthetical
  // English label when the native script differs.
  return config.nativeLabel.includes(config.englishLabel)
    ? config.nativeLabel
    : `${config.nativeLabel} (${config.englishLabel})`;
}

/* --------------------------------------------------------------------------
   Language detection
   --------------------------------------------------------------------------
   The reader picks a channel in this order:

     1. ?lang=<code>          explicit link or test override
     2. saved manual choice   localStorage "on.lang"
     3. cached geo-IP result  "on.geo.lang" (24 hours)
     4. live geo-IP lookup    ipwho.is, region -> channel
     5. browser/OS language   navigator.languages
     6. English

   Geo-IP runs only when there is no saved choice, so a visitor who has picked
   a channel is never re-routed. Add ?geo=0 to skip the lookup entirely.
   The API sees the visitor's IP; no other data is sent.
   -------------------------------------------------------------------------- */

const GEO_LANG_KEY = 'on.geo.lang';
const GEO_LANG_AT_KEY = 'on.geo.lang.at';
const GEO_TTL_MS = 24 * 60 * 60 * 1000;
const GEO_TIMEOUT_MS = 1500;
const GEO_ENDPOINT = 'https://ipwho.is/';
const GEO_DISABLED = new URLSearchParams(location.search).get('geo') === '0';

// ISO 3166-2:IN region code -> nearest supported channel.
const GEO_REGION_LANGUAGES = {
  ap: 'te', // Andhra Pradesh
  br: 'hi', // Bihar
  cg: 'hi', // Chhattisgarh
  ch: 'hi', // Chandigarh
  dh: 'mr', // Dadra and Nagar Haveli and Daman and Diu
  dl: 'hi', // Delhi
  hp: 'hi', // Himachal Pradesh
  hr: 'hi', // Haryana
  jh: 'hi', // Jharkhand
  ka: 'kn', // Karnataka
  kl: 'ml', // Kerala
  ld: 'ml', // Lakshadweep
  mh: 'mr', // Maharashtra
  mp: 'hi', // Madhya Pradesh
  py: 'ta', // Puducherry
  rj: 'hi', // Rajasthan
  tn: 'ta', // Tamil Nadu
  tg: 'te', // Telangana
  ts: 'te', // Telangana (older code)
  tr: 'bn', // Tripura
  uk: 'hi', // Uttarakhand
  up: 'hi', // Uttar Pradesh
  wb: 'bn', // West Bengal
  an: 'bn', // Andaman and Nicobar Islands
};

// Country-level hints for visitors outside India.
const GEO_COUNTRY_LANGUAGES = {
  lk: 'ta', // Sri Lanka
  bd: 'bn', // Bangladesh
};

// Fallback for APIs that return a full region name instead of a code.
const GEO_REGION_NAMES = {
  'tamil nadu': 'ta',
  puducherry: 'ta',
  pondicherry: 'ta',
  telangana: 'te',
  'andhra pradesh': 'te',
  karnataka: 'kn',
  kerala: 'ml',
  lakshadweep: 'ml',
  'west bengal': 'bn',
  tripura: 'bn',
  'andaman and nicobar islands': 'bn',
  maharashtra: 'mr',
  'dadra and nagar haveli and daman and diu': 'mr',
  'uttar pradesh': 'hi',
  bihar: 'hi',
  'madhya pradesh': 'hi',
  rajasthan: 'hi',
  haryana: 'hi',
  delhi: 'hi',
  uttarakhand: 'hi',
  chhattisgarh: 'hi',
  jharkhand: 'hi',
  'himachal pradesh': 'hi',
  chandigarh: 'hi',
};

function normalizeGeoName(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z]+/g, ' ')
    .trim();
}

function geoLanguageFrom(payload) {
  if (!payload || payload.success === false) return '';
  const country = String(payload.country_code || '').toLowerCase();
  const regionCode = String(payload.region_code || '').toLowerCase();
  if (country === 'in' && regionCode && GEO_REGION_LANGUAGES[regionCode]) {
    return GEO_REGION_LANGUAGES[regionCode];
  }
  const regionName = normalizeGeoName(payload.region);
  if (regionName && GEO_REGION_NAMES[regionName]) return GEO_REGION_NAMES[regionName];
  if (country && GEO_COUNTRY_LANGUAGES[country]) return GEO_COUNTRY_LANGUAGES[country];
  return '';
}

function readGeoCache() {
  const language = readStorage(GEO_LANG_KEY, '');
  if (!ON_LANGUAGES[language]) return '';
  const at = Number(readStorage(GEO_LANG_AT_KEY, '0'));
  if (!Number.isFinite(at) || at <= 0 || Date.now() - at > GEO_TTL_MS) return '';
  return language;
}

function writeGeoCache(language) {
  if (!ON_LANGUAGES[language]) return;
  writeStorage(GEO_LANG_KEY, language);
  writeStorage(GEO_LANG_AT_KEY, String(Date.now()));
}

function urlLanguage() {
  const requested = String(new URLSearchParams(location.search).get('lang') || '').toLowerCase();
  return ON_LANGUAGES[requested] ? requested : '';
}

function browserLanguage() {
  const preferred = (navigator.languages || [navigator.language || ''])
    .map((value) => String(value || '').toLowerCase())
    .map((value) => value.split('-')[0])
    .find((code) => ON_LANGUAGES[code]);
  return preferred || 'en';
}

function detectLanguage() {
  const requested = urlLanguage();
  if (requested) return requested;
  const saved = readStorage(LANG_KEY, '');
  if (ON_LANGUAGES[saved]) return saved;
  const cached = readGeoCache();
  if (cached) return cached;
  return browserLanguage();
}

async function fetchGeoLanguage() {
  if (GEO_DISABLED || location.protocol === 'file:') return '';
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), GEO_TIMEOUT_MS);
  try {
    const response = await fetch(GEO_ENDPOINT, {
      signal: controller.signal,
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return '';
    return geoLanguageFrom(await response.json());
  } catch {
    return '';
  } finally {
    window.clearTimeout(timer);
  }
}

async function maybeApplyGeoLanguage() {
  if (GEO_DISABLED || urlLanguage()) return;
  const saved = readStorage(LANG_KEY, '');
  if (ON_LANGUAGES[saved]) return;
  if (readGeoCache()) return;
  const geoLanguage = await fetchGeoLanguage();
  // A manual pick while the lookup was in flight always wins.
  if (!geoLanguage || manualLanguageChoice) return;
  writeGeoCache(geoLanguage);
  if (geoLanguage === state.lang) return;
  await switchLanguage(geoLanguage, { initial: true, persist: false });
}


const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function readStorage(key, fallback = '') {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Storage can be disabled; the site still works for this visit. */
  }
}

function readPrefs() {
  try {
    const parsed = JSON.parse(readStorage(PREFS_KEY, '{}'));
    const rates = {};
    const voices = {};
    const engines = {};
    for (const code of LANGUAGE_CODES) {
      const rate = Number(parsed.rates?.[code]);
      rates[code] = clamp(Number.isFinite(rate) && rate > 0 ? rate : 1, 0.7, 1.5);
      voices[code] = typeof parsed.voices?.[code] === 'string' ? parsed.voices[code] : '';
      engines[code] = parsed.engines?.[code] === 'offline' ? 'offline' : 'system';
    }
    return { autoNext: parsed.autoNext !== false, rates, voices, engines };
  } catch {
    const rates = {};
    const voices = {};
    const engines = {};
    for (const code of LANGUAGE_CODES) {
      rates[code] = 1;
      voices[code] = '';
      engines[code] = 'system';
    }
    return { autoNext: true, rates, voices, engines };
  }
}

const prefs = readPrefs();

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function safeUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

function safeColor(value, fallback = '#d8492b') {
  return /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value || '')
    ? value
    : fallback;
}

function formatTemplate(template, values = {}) {
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key]) : `{${key}}`
  );
}

function t(key, values = {}) {
  const language = state?.lang || 'en';
  const template = I18N[language]?.[key] ?? I18N.en[key] ?? key;
  return formatTemplate(template, values);
}

function sourceGlyph(source) {
  const text = String(source || 'K').trim();
  return [...text][0] || 'K';
}

function fallbackMarkup(source, accent, large = false) {
  return `
    <div class="media-fallback" aria-hidden="true">
      <span class="fallback-glyph">${escapeHtml(sourceGlyph(source))}</span>
      <span class="fallback-source">${escapeHtml(source || 'ON')}</span>
    </div>`;
}

function normalizeVoiceLang(language) {
  return String(language || '').toLowerCase().replaceAll('_', '-');
}

function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

function locale() {
  return languageConfig(state.lang).htmlLang;
}

function relativeTime(isoString) {
  if (!isoString) return '';
  const then = new Date(isoString).getTime();
  if (!Number.isFinite(then)) return '';
  const seconds = Math.round((then - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return t('justNow');

  let value;
  let unit;
  if (abs < 3600) {
    value = Math.round(seconds / 60);
    unit = 'minute';
  } else if (abs < 86400) {
    value = Math.round(seconds / 3600);
    unit = 'hour';
  } else if (abs < 604800) {
    value = Math.round(seconds / 86400);
    unit = 'day';
  } else {
    return new Intl.DateTimeFormat(locale(), {
      day: 'numeric',
      month: 'short',
    }).format(new Date(then));
  }

  try {
    return new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(value, unit);
  } catch {
    return `${Math.abs(value)} ${unit}${Math.abs(value) === 1 ? '' : 's'} ago`;
  }
}

function articleSpeechText(article) {
  if (!article) return '';
  const sourcePrefix = t('fromSource', { source: article.source });
  const title = String(article.title || '').trim();
  const spokenTitle = /[.!?…]["'”’)\]]*$/.test(title) ? title : `${title}.`;
  let body = `${spokenTitle} ${article.description || ''}`;
  body = body
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s*[|•·]\s*/g, ', ')
    .replace(/\.{3,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();

  let text = `${sourcePrefix} ${body}`;
  if (text.length > 980) {
    const cut = text.slice(0, 980);
    const boundary = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
    text = `${boundary > 420 ? cut.slice(0, boundary + 1) : cut.trim()}…`;
  }
  if (!/[.!?…]$/.test(text)) text += '.';
  return text;
}

function estimateDurationMs(article, rate = 1) {
  const text = articleSpeechText(article);
  const charsPerSecond = languageConfig(state.lang).charsPerSecond || 12;
  return clamp((text.length / charsPerSecond) * 1000 / rate, 7000, 150000);
}

// Chromium silently stops long utterances (roughly 15 seconds for network
// voices), and some engines choke on very long strings. Speaking the story in
// sentence-sized chunks keeps playback reliable and makes progress accurate.
const MAX_CHUNK_CHARS = 120;

function splitSpeechChunks(text) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  const sentences =
    normalized.match(/[^.!?…]+[.!?…]+["'”’)\]]*(?:[.!?…]+["'”’)\]]*)*|\S[^.!?…]*$/g) || [normalized];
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

    if (`${buffer} ${piece}`.trim().length <= MAX_CHUNK_CHARS) {
      buffer = `${buffer} ${piece}`.trim();
      continue;
    }

    flush();

    if (piece.length <= MAX_CHUNK_CHARS) {
      buffer = piece;
      continue;
    }

    let rest = piece;
    while (rest.length > MAX_CHUNK_CHARS) {
      const head = rest.slice(0, MAX_CHUNK_CHARS);
      let cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(' '));
      if (cut < 40) {
        // Do not split a word just to hit the limit. Prefer the next word
        // boundary; if the text has no spaces at all, keep it in one piece.
        const nextSpace = rest.indexOf(' ', MAX_CHUNK_CHARS);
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

function estimateMinutes(article) {
  return Math.max(1, Math.round(estimateDurationMs(article) / 60000));
}

/* --------------------------------------------------------------------------
   State
   -------------------------------------------------------------------------- */

const initialLanguage = detectLanguage();

// Set when the visitor picks a channel by hand so an in-flight geo lookup
// cannot override that decision.
let manualLanguageChoice = false;

const state = {
  lang: initialLanguage,
  theme: readStorage(THEME_KEY, '') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
  data: {},
  loadedAt: {},
  sourceByLang: {},
  filter: 'all',
  shown: PAGE_SIZE,
  current: null,
  queue: [],
  index: -1,
  isSpeaking: false,
  isPaused: false,
  isTtsLoading: false,
  ended: false,
  progress: 0,
  elapsedMs: 0,
  durationMs: 0,
  progressStartedAt: 0,
  progressTimer: null,
  utterance: null,
  utteranceStarted: false,
  startWatchdog: null,
  token: 0,
  autoNext: prefs.autoNext,
  rate: prefs.rates[initialLanguage] || 1,
  voiceByLang: { ...prefs.voices },
  engineByLang: { ...prefs.engines },
  voices: [],
  voiceCache: {},
  chunks: [],
  chunkIndex: 0,
  chunkCharsBefore: 0,
  speechTextLength: 0,
  speechAvailable: 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
  loading: false,
  activeLoads: 0,
  offline: false,
  snapshotNoticeShown: false,
  requestSeq: 0,
  lastError: '',
  offlineVoice: {
    supported: null,
    languages: null,
    sizes: {},
    status: 'idle',
    progress: 0,
    language: '',
    audio: null,
    url: '',
  },
};

const els = {
  header: $('.site-header'),
  feedStatus: $('#feedStatus'),
  feedStatusText: $('#feedStatusText'),
  themeBtn: $('#themeBtn'),
  anchorCta: $('#anchorCta'),
  langToggle: $('#langToggle'),
  langMenu: $('#langMenu'),
  langCurrentNative: $('#langCurrentNative'),
  langCurrentEnglish: $('#langCurrentEnglish'),
  pageDescription: $('#pageDescription'),
  metaSources: $('#metaSources'),
  metaStories: $('#metaStories'),
  metaUpdated: $('#metaUpdated'),
  tickerText: $('#tickerText'),
  refreshBtn: $('#refreshBtn'),
  heroListenBtn: $('#heroListenBtn'),
  heroListenLabel: $('#heroListenLabel'),
  onAirCard: $('#onAirCard'),
  onAirLang: $('#onAirLang'),
  onAirTitle: $('#onAirTitle'),
  onAirSource: $('#onAirSource'),
  onAirQueue: $('#onAirQueue'),
  leadCard: $('#leadCard'),
  leadSkeleton: $('#leadSkeleton'),
  leadContent: $('#leadContent'),
  queueList: $('#queueList'),
  queueBadge: $('#queueBadge'),
  newsGrid: $('#newsGrid'),
  sectionCount: $('#sectionCount'),
  sourceFilter: $('#sourceFilter'),
  filterScroll: $('#filterScroll'),
  emptyState: $('#emptyState'),
  emptyRefreshBtn: $('#emptyRefreshBtn'),
  loadMoreBtn: $('#loadMoreBtn'),
  sourcesGrid: $('#sourcesGrid'),
  playerDock: $('#playerDock'),
  playerProgress: $('#playerProgress'),
  playerStateLabel: $('#playerStateLabel'),
  playerSource: $('#playerSource'),
  playerTitle: $('#playerTitle'),
  playerTime: $('#playerTime'),
  playerDuration: $('#playerDuration'),
  prevBtn: $('#prevBtn'),
  playBtn: $('#playBtn'),
  nextBtn: $('#nextBtn'),
  stopBtn: $('#stopBtn'),
  speedBtn: $('#speedBtn'),
  settingsBtn: $('#settingsBtn'),
  playerSettings: $('#playerSettings'),
  closeSettingsBtn: $('#closeSettingsBtn'),
  voiceSelect: $('#voiceSelect'),
  speedRange: $('#speedRange'),
  speedValue: $('#speedValue'),
  autoNextToggle: $('#autoNextToggle'),
  testVoiceBtn: $('#testVoiceBtn'),
  voiceHint: $('#voiceHint'),
  offlineVoicePanel: $('#offlineVoicePanel'),
  offlineVoiceBtn: $('#offlineVoiceBtn'),
  offlineVoiceBtnLabel: $('#offlineVoiceBtnLabel'),
  offlineVoiceMeta: $('#offlineVoiceMeta'),
  toastRegion: $('#toastRegion'),
  closingListenBtn: $('#closingListenBtn'),
  scrollStoriesBtn: $('#scrollStoriesBtn'),
};

/* --------------------------------------------------------------------------
   3D anchor bridge
   -------------------------------------------------------------------------- */

const ANCHOR_AUTOSTART_KEY = 'on.anchor.autostart';

let anchorApi = null;
let anchorReady = false;
let anchorAutoTried = false;

function anchorCall(method, ...args) {
  if (!anchorApi) return;
  try {
    anchorApi[method]?.(...args);
  } catch {
    /* The 3D anchor is decorative; never break playback for it. */
  }
}

function clearStartWatchdog() {
  if (!state.startWatchdog) return;
  window.clearTimeout(state.startWatchdog);
  state.startWatchdog = null;
}

function armStartWatchdog(token) {
  clearStartWatchdog();
  state.startWatchdog = window.setTimeout(() => {
    if (token !== state.token || !state.isSpeaking || state.utteranceStarted) return;
    // speechSynthesis is often blocked until the page has a user gesture. Bail
    // out cleanly and offer the anchor's play chip instead of hanging on
    // "Preparing audio…".
    stopSpeech();
    anchorCall('stop');
    anchorCall('showCta', true);
    showToast(state.voices.length ? t('ttsBlocked') : t('ttsNoVoices'), 'warning', 7000);
  }, 6500);
}

async function initAnchor() {
  if (location.protocol === 'file:') return;
  try {
    const module = await import(new URL('assets/anchor.js', document.baseURI).href);
    anchorApi = await module.mountAnchor();
    anchorReady = Boolean(anchorApi?.isReady?.());
    if (anchorReady) maybeAutoStartAnchor();
  } catch {
    anchorApi = null;
    anchorReady = false;
    const loader = $('#anchorLoader');
    if (loader) loader.hidden = true;
  }
}

function maybeAutoStartAnchor() {
  if (anchorAutoTried || !anchorReady) return;
  try {
    if (sessionStorage.getItem(ANCHOR_AUTOSTART_KEY) === 'done') return;
  } catch {
    /* private mode */
  }
  if (document.visibilityState !== 'visible') return;
  if (state.isSpeaking || state.isPaused) return;
  if (!state.speechAvailable) return;
  // The offline engine downloads a large model and its audio needs a gesture.
  if (state.engineByLang[state.lang] === 'offline') return;
  if (!state.data[state.lang]?.articles?.length) return;

  anchorAutoTried = true;
  try {
    sessionStorage.setItem(ANCHOR_AUTOSTART_KEY, 'done');
  } catch {
    /* private mode */
  }

  window.setTimeout(() => {
    if (state.isSpeaking || state.isPaused) return;
    const articles = getArticles();
    if (!articles.length) return;
    startArticle(articles[0], 0, articles);
  }, 1100);
}

/* --------------------------------------------------------------------------
   Theme + language
   -------------------------------------------------------------------------- */

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  writeStorage(THEME_KEY, theme);
  const themeMeta = $('meta[name="theme-color"]');
  if (themeMeta) themeMeta.setAttribute('content', theme === 'dark' ? '#11110f' : '#f4efe4');
  els.themeBtn?.setAttribute('aria-label', theme === 'dark' ? t('switchToLight') : t('switchToDark'));
}

function buildLanguageMenu() {
  if (!els.langMenu) return;
  els.langMenu.innerHTML = LANGUAGE_CODES.map((code) => {
    const config = languageConfig(code);
    return `
      <button type="button" class="lang-option" role="option" data-set-lang="${code}" aria-selected="false" lang="${config.htmlLang}">
        <span class="lang-native">${escapeHtml(config.nativeLabel)}</span>
        <span class="lang-en">${escapeHtml(config.englishLabel)}</span>
      </button>`;
  }).join('');
}

function syncLanguageMenu() {
  const config = languageConfig(state.lang);
  if (els.langCurrentNative) els.langCurrentNative.textContent = config.nativeLabel;
  if (els.langCurrentEnglish) els.langCurrentEnglish.textContent = config.englishLabel;
  $$('.lang-option', els.langMenu || document).forEach((option) => {
    const active = option.dataset.setLang === state.lang;
    option.classList.toggle('is-active', active);
    option.setAttribute('aria-selected', String(active));
  });
}

function setLanguageMenuOpen(open) {
  if (!els.langMenu || !els.langToggle) return;
  const next = typeof open === 'boolean' ? open : els.langMenu.hidden;
  els.langMenu.hidden = !next;
  els.langToggle.setAttribute('aria-expanded', String(next));
  if (next) els.langMenu.querySelector('.lang-option.is-active')?.focus();
}

function applyLanguage(language, { persist = true } = {}) {
  state.lang = language;
  const config = languageConfig(language);
  document.documentElement.lang = config.htmlLang;
  document.documentElement.dataset.lang = language;
  document.title = t('pageTitle');
  if (els.pageDescription) els.pageDescription.setAttribute('content', t('heroSub'));
  if (persist) writeStorage(LANG_KEY, language);
  anchorCall('setLanguage', language);

  $$('[data-i18n]').forEach((element) => {
    const key = element.dataset.i18n;
    if (I18N[language]?.[key]) element.textContent = I18N[language][key];
  });

  $$('[data-i18n-html]').forEach((element) => {
    const key = element.dataset.i18nHtml;
    if (I18N[language]?.[key]) element.innerHTML = I18N[language][key];
  });

  $$('[data-i18n-aria]').forEach((element) => {
    element.setAttribute('aria-label', t(element.dataset.i18nAria));
  });

  syncLanguageMenu();
  els.themeBtn?.setAttribute('aria-label', state.theme === 'dark' ? t('switchToLight') : t('switchToDark'));
  syncRateUI();
  populateVoiceSelect();
  renderOfflineVoice();
  syncPlayerUI();
}

async function switchLanguage(language, { initial = false, persist = true } = {}) {
  if (!ON_LANGUAGES[language]) return;
  if (!initial) manualLanguageChoice = true;
  if (!initial && language === state.lang) return;
  if (!initial) stopSpeech(false);

  state.filter = 'all';
  state.shown = PAGE_SIZE;
  state.current = null;
  state.queue = [];
  state.index = -1;
  state.ended = false;
  state.progress = 0;
  state.elapsedMs = 0;
  state.durationMs = 0;
  state.rate = prefs.rates[language] || 1;
  state.offline = false;
  state.lastError = '';
  state.requestSeq += 1;
  // Invalidate any load that was already running so the new language is not
  // blocked by the `state.loading` guard or left on "Connecting…".
  state.loading = false;
  state.activeLoads = 0;

  applyLanguage(language, { persist });

  const cached = state.data[language];
  if (cached) {
    renderAll();
    setFeedStatus(state.sourceByLang[language] || 'live');
  } else {
    renderLoadingState();
  }

  const freshEnough = Date.now() - state.loadedAt[language] < 45_000;
  if (!freshEnough) await loadNews(language, { quiet: Boolean(cached) });
  else populateVoiceSelect();
}

/* --------------------------------------------------------------------------
   Data
   -------------------------------------------------------------------------- */

function getArticles() {
  const data = state.data[state.lang];
  if (!data?.articles) return [];
  if (state.filter === 'all') return data.articles;
  return data.articles.filter((article) => article.sourceId === state.filter);
}

function findArticle(id) {
  if (!id) return null;
  const data = state.data[state.lang];
  return data?.articles?.find((article) => article.id === id) || null;
}

function getSources() {
  return state.data[state.lang]?.sources || [];
}

async function fetchBriefing(language, force) {
  if (!STATIC_MODE) {
    try {
      const url = `${API_ENDPOINT}?lang=${encodeURIComponent(language)}${force ? '&refresh=1' : ''}`;
      const response = await fetch(url, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.articles)) throw new Error('Invalid news payload');
      return { payload, snapshot: false, fallback: false };
    } catch (error) {
      state.lastError = error?.message || String(error);
    }
  }

  // Static hosting: prefer the scheduled snapshot, then the bundled fallback.
  const candidates = [
    { path: `data/news-${language}.json`, fallback: false },
    { path: `data/fallback-${language}.json`, fallback: true },
  ];
  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate.path, { cache: 'no-store' });
      if (!response.ok) continue;
      const payload = await response.json();
      if (!payload || !Array.isArray(payload.articles)) continue;
      return { payload, snapshot: !candidate.fallback, fallback: candidate.fallback };
    } catch {
      // Try the next candidate.
    }
  }
  return null;
}

async function loadNews(language, { force = false, quiet = false } = {}) {
  if (state.loading && language === state.lang && !force) return;
  const requestSeq = ++state.requestSeq;
  state.loading = true;
  state.activeLoads += 1;
  state.lastError = '';
  if (!quiet) setFeedStatus('loading');
  els.refreshBtn?.classList.add('is-loading');

  let result = null;
  try {
    result = await fetchBriefing(language, force);
  } catch (error) {
    state.lastError = error?.message || String(error);
    result = null;
  }

  if (requestSeq !== state.requestSeq) {
    state.activeLoads = Math.max(0, state.activeLoads - 1);
    state.loading = state.activeLoads > 0;
    return;
  }

  state.activeLoads = Math.max(0, state.activeLoads - 1);
  state.loading = state.activeLoads > 0;
  els.refreshBtn?.classList.remove('is-loading');

  if (!result) {
    if (state.lang === language) {
      setFeedStatus('error');
      renderErrorState();
    }
    return;
  }

  const { payload, snapshot, fallback } = result;
  state.data[language] = payload;
  state.loadedAt[language] = Date.now();
  state.offline = fallback;
  state.sourceByLang[language] = fallback ? 'offline' : snapshot ? 'snapshot' : 'live';

  if (state.lang === language) {
    renderAll();
    setFeedStatus(fallback ? 'offline' : snapshot ? 'snapshot' : 'live');
    if (fallback) {
      showToast(t('offlineToast'), 'warning', 6000);
    } else if (snapshot && !state.snapshotNoticeShown) {
      state.snapshotNoticeShown = true;
      showToast(t('snapshotToast'), 'info', 5000);
    } else if (!snapshot && payload.okSourceCount < payload.sourceCount) {
      showToast(t('invalidFeed'), 'warning', 4500);
    }
    maybeAutoStartAnchor();
  }
}

function setFeedStatus(mode) {
  if (!els.feedStatus || !els.feedStatusText) return;
  els.feedStatus.classList.toggle('is-offline', mode === 'offline' || mode === 'loading');
  els.feedStatus.classList.toggle('is-error', mode === 'error');
  const data = state.data[state.lang];
  if (mode === 'loading') {
    els.feedStatusText.textContent = t('connecting');
    return;
  }
  if (mode === 'offline') {
    els.feedStatusText.textContent = t('offlinePreview');
    return;
  }
  if (mode === 'snapshot') {
    els.feedStatusText.textContent = t('snapshotPreview');
    return;
  }
  if (mode === 'error') {
    els.feedStatusText.textContent = t('feedsError');
    return;
  }
  if (data) {
    els.feedStatusText.textContent =
      data.okSourceCount === data.sourceCount
        ? t('feedsAll', { total: data.sourceCount })
        : t('feedsConnected', { ok: data.okSourceCount, total: data.sourceCount });
  }
}

/* --------------------------------------------------------------------------
   Rendering
   -------------------------------------------------------------------------- */

function renderAll() {
  renderLead();
  renderNews();
  renderFilters();
  renderQueue();
  renderSources();
  renderMeta();
  renderTicker();
  syncPlayingClasses();
  syncPlayerUI();
}

function renderLoadingState() {
  els.leadCard.hidden = false;
  els.leadSkeleton.hidden = false;
  els.leadContent.hidden = true;
  els.newsGrid.innerHTML = '';
  els.emptyState.hidden = true;
  els.loadMoreBtn.hidden = true;
  els.sectionCount.textContent = t('updating');
  els.queueList.innerHTML = '';
  if (els.queueBadge) els.queueBadge.textContent = '—';
  setFeedStatus('loading');
}

function renderLead() {
  const articles = getArticles();
  const article = articles[0];
  if (!article) {
    els.leadSkeleton.hidden = true;
    els.leadContent.hidden = true;
    els.leadContent.innerHTML = '';
    els.leadCard.hidden = true;
    delete els.leadCard.dataset.articleId;
    return;
  }

  els.leadCard.hidden = false;
  els.leadCard.dataset.articleId = article.id;
  const accent = safeColor(article.accent);
  const link = safeUrl(article.link) || '#';
  const image = safeUrl(article.image);
  const media = image
    ? `<img src="${escapeHtml(image)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer">`
    : '';
  const description = article.description
    ? escapeHtml(article.description)
    : escapeHtml(t('openSource'));

  els.leadCard.style.setProperty('--lead-accent', accent);
  els.leadContent.innerHTML = `
    <a class="lead-media" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(article.title)}">
      ${fallbackMarkup(article.source, accent, true)}
      ${media}
      <span class="lead-source"><span class="source-pip"></span>${escapeHtml(article.source)}</span>
    </a>
    <div class="lead-body">
      <span class="lead-kicker">${escapeHtml(t('topStory'))}</span>
      <h2 class="lead-title"><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title)}</a></h2>
      <p class="lead-desc">${description}</p>
      <div class="lead-footer">
        <button class="listen-pill" type="button" data-play-id="${escapeHtml(article.id)}" aria-label="${escapeHtml(t('playStory', { title: article.title }))}">
          <svg class="icon icon-play" aria-hidden="true"><use href="#i-play"></use></svg>
          <svg class="icon icon-pause" aria-hidden="true"><use href="#i-pause"></use></svg>
          <span>${escapeHtml(t('listen'))}</span>
          <span class="card-duration">${escapeHtml(t('minListen', { n: estimateMinutes(article) }))}</span>
        </button>
        <a class="read-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">
          ${escapeHtml(t('readStory'))}
          <svg class="icon" aria-hidden="true"><use href="#i-arrow-up-right"></use></svg>
        </a>
        <span class="lead-time" data-published="${escapeHtml(article.publishedAt || '')}">${escapeHtml(relativeTime(article.publishedAt))}</span>
      </div>
    </div>`;

  els.leadSkeleton.hidden = true;
  els.leadContent.hidden = false;
  attachImageFallbacks(els.leadContent);
}

function newsCardMarkup(article, index) {
  const accent = safeColor(article.accent);
  const link = safeUrl(article.link) || '#';
  const image = safeUrl(article.image);
  const desc = article.description
    ? `<p class="card-desc">${escapeHtml(article.description)}</p>`
    : '';
  const media = image
    ? `<img src="${escapeHtml(image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : '';

  return `
    <article class="news-card" data-article-id="${escapeHtml(article.id)}" style="--delay:${Math.min(index * 35, 280)}ms; --source-accent:${accent}">
      <a class="card-media" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(article.title)}">
        ${fallbackMarkup(article.source, accent)}
        ${media}
        <span class="card-time-pill" data-published="${escapeHtml(article.publishedAt || '')}">${escapeHtml(relativeTime(article.publishedAt))}</span>
        <span class="card-source"><span class="source-pip"></span>${escapeHtml(article.source)}</span>
      </a>
      <div class="card-body">
        <h3 class="card-title"><a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.title)}</a></h3>
        ${desc}
        <div class="card-footer">
          <button class="card-listen" type="button" data-play-id="${escapeHtml(article.id)}" aria-label="${escapeHtml(t('playStory', { title: article.title }))}">
            <svg class="icon icon-play" aria-hidden="true"><use href="#i-play"></use></svg>
            <svg class="icon icon-pause" aria-hidden="true"><use href="#i-pause"></use></svg>
            <span>${escapeHtml(t('listen'))}</span>
          </button>
          <span class="card-duration">${escapeHtml(t('minListen', { n: estimateMinutes(article) }))}</span>
          <a class="card-arrow" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" aria-label="${escapeHtml(t('readStory'))}">
            <svg class="icon" aria-hidden="true"><use href="#i-arrow-up-right"></use></svg>
          </a>
        </div>
      </div>
    </article>`;
}

function resetEmptyCopy() {
  const heading = els.emptyState.querySelector('h3');
  const copy = els.emptyState.querySelector('p');
  const button = els.emptyState.querySelector('button');
  if (heading) heading.textContent = t('emptyTitle');
  if (copy) copy.textContent = t('emptyText');
  if (button) button.textContent = t('refreshFeeds');
}

function renderNews() {
  const articles = getArticles();
  const rest = articles.slice(1);
  const visible = rest.slice(0, state.shown);
  const hasArticles = articles.length > 0;

  resetEmptyCopy();
  els.emptyState.hidden = hasArticles;
  els.loadMoreBtn.hidden = !hasArticles || state.shown >= rest.length;
  els.newsGrid.innerHTML = visible.map(newsCardMarkup).join('');

  const sources = getSources();
  if (hasArticles) {
    const activeSourceCount = state.filter === 'all' ? sources.length : 1;
    els.sectionCount.textContent = activeSourceCount === 1
      ? t('fromOneSource', { n: articles.length })
      : t('fromSources', { n: articles.length, m: activeSourceCount });
  } else {
    els.sectionCount.textContent = t('storiesCount', { n: 0 });
  }

  attachImageFallbacks(els.newsGrid);
  syncPlayingClasses();
}

function renderFilters() {
  const data = state.data[state.lang];
  const sources = data?.sources || [];
  const articles = data?.articles || [];
  const counts = new Map();
  articles.forEach((article) => {
    counts.set(article.sourceId, (counts.get(article.sourceId) || 0) + 1);
  });

  const allChip = `
    <button class="filter-chip ${state.filter === 'all' ? 'is-active' : ''}" type="button" data-filter="all">
      <span>${escapeHtml(t('allSources'))}</span>
      <span class="chip-count">${articles.length}</span>
    </button>`;

  const sourceChips = sources
    .map((source) => {
      const count = counts.get(source.id) || 0;
      return `
        <button
          class="filter-chip ${state.filter === source.id ? 'is-active' : ''} ${source.ok ? '' : 'is-offline'}"
          type="button"
          data-filter="${escapeHtml(source.id)}"
          style="--chip-accent:${safeColor(source.accent)}"
          aria-label="${escapeHtml(t('filterBy', { source: source.name }))}">
          <span class="chip-dot"></span>
          <span>${escapeHtml(source.name)}</span>
          <span class="chip-count">${count}</span>
        </button>`;
    })
    .join('');

  els.sourceFilter.innerHTML = allChip + sourceChips;
}

function renderQueue() {
  const articles = getArticles();
  const currentIndex = state.current ? articles.findIndex((article) => article.id === state.current.id) : -1;
  const start = currentIndex >= 0 ? currentIndex : 0;
  const upcoming = articles.slice(start, start + 7);

  els.queueBadge.textContent = String(articles.length);
  if (!upcoming.length) {
    els.queueList.innerHTML = `<li class="queue-item"><span></span><span class="queue-item-title">${escapeHtml(t('queueEmpty'))}</span><span></span></li>`;
    return;
  }

  els.queueList.innerHTML = upcoming
    .map((article, offset) => {
      const isCurrent = state.current?.id === article.id;
      return `
        <li>
          <button class="queue-item ${isCurrent ? 'is-current' : ''}" type="button" data-play-id="${escapeHtml(article.id)}">
            <span class="queue-num">${String(start + offset + 1).padStart(2, '0')}</span>
            <span class="queue-item-title">${escapeHtml(article.title)}</span>
            <span class="queue-item-time">${escapeHtml(t('shortMin', { n: estimateMinutes(article) }))}</span>
          </button>
        </li>`;
    })
    .join('');
}

function renderSources() {
  const sources = getSources();
  if (!sources.length) {
    els.sourcesGrid.innerHTML = '';
    return;
  }

  els.sourcesGrid.innerHTML = sources
    .map((source) => {
      const host = (() => {
        try {
          return new URL(source.homepage).hostname.replace(/^www\./, '');
        } catch {
          return source.homepage || '';
        }
      })();
      return `
        <a class="source-card ${source.ok ? '' : 'is-failed'}" href="${escapeHtml(safeUrl(source.homepage))}" target="_blank" rel="noopener noreferrer" style="--source-accent:${safeColor(source.accent)}">
          <span class="source-card-top">
            <span class="source-card-name"><span class="source-pip"></span>${escapeHtml(source.name)}</span>
            <span class="source-state">${escapeHtml(source.ok ? t('sourceLive') : t('sourceUnavailable'))}</span>
          </span>
          <span class="source-card-host">${escapeHtml(host)}</span>
          <span class="source-card-count">${source.count || 0}</span>
        </a>`;
    })
    .join('');
}

function renderMeta() {
  const data = state.data[state.lang];
  if (!data) {
    els.metaSources.textContent = '—';
    els.metaStories.textContent = '—';
    els.metaUpdated.textContent = t('updating');
    return;
  }
  els.metaSources.textContent = String(data.sourceCount ?? data.sources?.length ?? 0);
  els.metaStories.textContent = String(data.articleCount ?? data.articles?.length ?? 0);
  updateUpdatedLabel();

  const failed = (data.sources || []).filter((source) => !source.ok);
  els.feedStatus.title = failed.length
    ? failed.map((source) => `${source.name}: ${source.error || t('sourceUnavailable')}`).join('\n')
    : '';
}

function renderTicker() {
  const data = state.data[state.lang];
  if (!data?.articles?.length) {
    els.tickerText.textContent = t('tickerLoading');
    return;
  }
  const titles = data.articles.slice(0, 2).map((article) => article.title);
  els.tickerText.textContent = titles.join('  •  ');
}

function updateUpdatedLabel() {
  const loadedAt = state.loadedAt[state.lang];
  if (!loadedAt) {
    els.metaUpdated.textContent = t('updating');
    return;
  }
  const seconds = Math.round((Date.now() - loadedAt) / 1000);
  if (seconds < 45) {
    els.metaUpdated.textContent = t('updatedNow');
  } else {
    const iso = new Date(loadedAt).toISOString();
    els.metaUpdated.textContent = t('updatedAgo', { time: relativeTime(iso) });
  }
}

function updateTimeLabels() {
  $$('[data-published]').forEach((element) => {
    element.textContent = relativeTime(element.dataset.published);
  });
  updateUpdatedLabel();
}

function attachImageFallbacks(root) {
  $$('img', root).forEach((image) => {
    const fail = () => {
      image.style.display = 'none';
    };
    // A cached failure may already be complete before this listener is
    // attached, so handle that case explicitly instead of leaving a broken
    // image icon over the fallback.
    if (image.complete && image.naturalWidth === 0) {
      fail();
      return;
    }
    image.addEventListener('error', fail, { once: true });
  });
}

function renderErrorState() {
  els.leadCard.hidden = true;
  els.leadSkeleton.hidden = true;
  els.leadContent.hidden = true;
  els.newsGrid.innerHTML = '';
  els.emptyState.hidden = false;
  els.emptyState.querySelector('h3').textContent = t('loadError').split('.')[0];
  els.emptyState.querySelector('p').textContent = t('loadError');
  els.emptyState.querySelector('button').textContent = t('refreshFeeds');
  els.loadMoreBtn.hidden = true;
  els.sectionCount.textContent = t('feedsNone');
  els.queueList.innerHTML = '';
}

/* --------------------------------------------------------------------------
   Playback
   -------------------------------------------------------------------------- */

const MAX_VOICE_OPTIONS = 30;

function scoreVoice(voice, prefix) {
  const lang = normalizeVoiceLang(voice.lang);
  let score = 0;
  if (lang === `${prefix}-in`) score += 60;
  else if (lang.startsWith(`${prefix}-`)) score += 25;
  else if (lang === prefix) score += 18;
  if (!voice.name.includes('+')) score += 12;
  if (/google|natural|neural|premium|enhanced/i.test(voice.name)) score += 10;
  if (voice.localService) score += 2;
  return score;
}

function getVoicesForLanguage(language) {
  const prefix = languageConfig(language).voicePrefix;
  if (state.voiceCache[language]) return state.voiceCache[language];

  const matches = state.voices
    .filter((voice) => normalizeVoiceLang(voice.lang).startsWith(prefix))
    .map((voice) => ({
      voice,
      score: scoreVoice(voice, prefix),
      lang: normalizeVoiceLang(voice.lang),
    }))
    .sort((a, b) => b.score - a.score || a.voice.name.localeCompare(b.voice.name));

  // speech-dispatcher exposes thousands of espeak-ng variants (e.g.
  // "Tamil+Adam"). Keep one option per language + base voice so the picker
  // stays usable and rendering stays fast.
  const curated = [];
  const seen = new Set();
  for (const entry of matches) {
    const key = `${entry.lang}|${entry.voice.name.replace(/\+[^\s]+/g, '').trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    curated.push(entry.voice);
    if (curated.length >= MAX_VOICE_OPTIONS) break;
  }

  state.voiceCache[language] = curated;
  return curated;
}

function getPreferredVoice() {
  const voices = getVoicesForLanguage(state.lang);
  const savedUri = state.voiceByLang[state.lang];
  return voices.find((voice) => voice.voiceURI === savedUri) || voices[0] || null;
}

function refreshVoices() {
  if (!state.speechAvailable) return;
  state.voices = window.speechSynthesis.getVoices() || [];
  state.voiceCache = {};
  populateVoiceSelect();
}

function voiceDiagnosticMessage() {
  const ua = navigator.userAgent;
  const isLinux = /linux/i.test(ua) && !/android/i.test(ua);
  const isFirefox = /firefox/i.test(ua);
  const isLocalHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  // The launch flag is useful while developing on Linux, but public visitors
  // should get a simple "try another browser / install a voice" message.
  if (isLinux && isLocalHost && !isFirefox) return t('voiceMissingChromium');
  if (isLinux && isFirefox) return t('voiceMissingLinux');
  return t('voiceMissingGeneric');
}

function populateVoiceSelect() {
  if (!els.voiceSelect) return;
  const voices = getVoicesForLanguage(state.lang);
  const savedUri = state.voiceByLang[state.lang];
  const selected = voices.find((voice) => voice.voiceURI === savedUri) || voices[0] || null;

  if (!voices.length) {
    els.voiceSelect.innerHTML = `<option value="">${escapeHtml(t('noMatchingVoice'))}</option>`;
    els.voiceSelect.disabled = true;
    els.voiceHint.textContent = state.voices.length
      ? t('voiceMissing', { language: languageName(state.lang) })
      : voiceDiagnosticMessage();
    els.voiceHint.classList.add('is-warning');
    return;
  }

  els.voiceSelect.disabled = false;
  els.voiceHint.classList.remove('is-warning');
  els.voiceHint.textContent = t('voiceHint');
  els.voiceSelect.innerHTML = voices
    .map(
      (voice) =>
        `<option value="${escapeHtml(voice.voiceURI)}" ${voice.voiceURI === selected?.voiceURI ? 'selected' : ''}>${escapeHtml(voice.name)} — ${escapeHtml(voice.lang)}</option>`
    )
    .join('');
}

function syncRateUI() {
  if (!els.speedRange || !els.speedValue || !els.speedBtn) return;
  els.speedRange.value = String(state.rate);
  els.speedValue.textContent = `${formatRate(state.rate)}×`;
  els.speedBtn.textContent = `${formatRate(state.rate)}×`;
}

function formatRate(rate) {
  return Number.isInteger(rate) ? String(rate) : rate.toFixed(1);
}

function savePrefs() {
  writeStorage(
    PREFS_KEY,
    JSON.stringify({
      autoNext: state.autoNext,
      rates: prefs.rates,
      voices: state.voiceByLang,
      engines: state.engineByLang,
    })
  );
}

function getPlaylistContext(id) {
  const articles = getArticles();
  const index = articles.findIndex((article) => article.id === id);
  if (index >= 0) return { article: articles[index], index, playlist: articles };
  const article = findArticle(id);
  if (!article) return null;
  return { article, index: 0, playlist: [article] };
}

function playById(id) {
  if (!state.speechAvailable) {
    showToast(t('noSpeech'), 'error', 6000);
    return;
  }
  if (!id) {
    togglePlayback();
    return;
  }

  const sameArticle = state.current?.id === id;
  if (sameArticle) {
    togglePlayback();
    return;
  }

  const context = getPlaylistContext(id);
  if (!context) return;
  startArticle(context.article, context.index, context.playlist);
}

function startArticle(article, index, playlist = null) {
  if (!article) return;
  if (!playbackAvailable()) {
    showToast(t('noSpeech'), 'error', 6000);
    return;
  }

  const token = ++state.token;
  clearStartWatchdog();
  state.utteranceStarted = false;
  stopProgressTimer();
  if (state.speechAvailable) window.speechSynthesis.cancel();
  releaseOfflineAudio();
  anchorCall('stop');
  anchorCall('setLanguage', state.lang);
  anchorCall('showCta', false);

  state.current = article;
  state.queue = playlist || getArticles();
  state.index = index >= 0 ? index : state.queue.findIndex((entry) => entry.id === article.id);
  state.ended = false;
  state.isSpeaking = true;
  state.isPaused = false;
  state.isTtsLoading = true;
  state.progress = 0;
  state.elapsedMs = 0;
  state.progressStartedAt = 0;
  state.durationMs = estimateDurationMs(article, state.rate);
  state.chunks = splitSpeechChunks(articleSpeechText(article));
  state.chunkIndex = 0;
  state.chunkCharsBefore = 0;
  state.speechTextLength = state.chunks.reduce((sum, chunk) => sum + chunk.length, 0) || 1;
  state.utterance = null;

  syncPlayingClasses();
  syncPlayerUI();
  renderQueue();

  if (!state.chunks.length) {
    finishArticle(token);
    return;
  }

  speakChunk(token);
}

function speakChunk(token, retryWithoutVoice = false) {
  if (token !== state.token) return;
  if (offlineEngineActive()) {
    speakOfflineChunk(token);
    return;
  }
  const chunk = state.chunks[state.chunkIndex];
  if (!chunk) {
    finishArticle(token);
    return;
  }

  const utterance = new SpeechSynthesisUtterance(chunk);
  utterance.lang = languageConfig(state.lang).speechLang;
  utterance.rate = state.rate;
  utterance.pitch = 1;
  utterance.volume = 1;

  const voice = retryWithoutVoice ? null : getPreferredVoice();
  if (voice) utterance.voice = voice;

  const charsBefore = state.chunkCharsBefore;
  const totalChars = state.speechTextLength || 1;

  utterance.onstart = () => {
    if (token !== state.token) return;
    state.utteranceStarted = true;
    clearStartWatchdog();
    state.isTtsLoading = false;
    state.isSpeaking = true;
    state.isPaused = false;
    state.progressStartedAt = performance.now() - state.elapsedMs;
    anchorCall('startChunk', { text: chunk, lang: state.lang, rate: state.rate });
    anchorCall('showCta', false);
    startProgressTimer(token);
    syncPlayingClasses();
    syncPlayerUI();
  };

  utterance.onboundary = (event) => {
    if (token !== state.token || !state.isSpeaking) return;
    if (typeof event.charIndex === 'number' && event.charIndex >= 0) {
      anchorCall('syncChar', event.charIndex);
      const ratio = clamp((charsBefore + event.charIndex) / totalChars, 0, 0.99);
      state.progress = ratio;
      state.elapsedMs = ratio * state.durationMs;
      state.progressStartedAt = performance.now() - state.elapsedMs;
      updateProgressUI();
    }
  };

  utterance.onend = () => {
    if (token !== state.token) return;
    clearStartWatchdog();
    anchorCall('finishChunk');
    state.chunkCharsBefore += chunk.length;
    state.chunkIndex += 1;
    if (state.chunkIndex < state.chunks.length) {
      // Speaking directly inside onend can be dropped by Chromium, so yield
      // one task before queueing the next chunk.
      window.setTimeout(() => {
        if (token === state.token) speakChunk(token);
      }, 30);
    } else {
      finishArticle(token);
    }
  };

  utterance.onerror = (event) => {
    if (token !== state.token) return;
    const reason = event?.error || '';
    if (reason === 'interrupted' || reason === 'canceled') return;

    const retryable =
      reason === 'synthesis-failed' ||
      reason === 'voice-unavailable' ||
      reason === 'language-unavailable';
    if (retryable && !retryWithoutVoice) {
      // Some engines reject a specific voice but can still read with the
      // browser default. Retry this chunk once before giving up.
      window.setTimeout(() => {
        if (token === state.token) speakChunk(token, true);
      }, 90);
      return;
    }

    handleSpeechFailure(token, reason);
  };

  state.utterance = utterance;
  state.utteranceStarted = false;
  armStartWatchdog(token);
  window.setTimeout(() => {
    if (token === state.token) window.speechSynthesis.speak(utterance);
  }, 45);
}

function finishArticle(token) {
  if (token !== state.token) return;
  clearStartWatchdog();
  anchorCall('stop');
  stopProgressTimer();
  state.isTtsLoading = false;
  state.isSpeaking = false;
  state.isPaused = false;
  state.progress = 1;
  state.elapsedMs = state.durationMs;
  updateProgressUI();

  const canAdvance = state.autoNext && state.index + 1 < state.queue.length;
  if (canAdvance) {
    const next = state.queue[state.index + 1];
    window.setTimeout(() => {
      if (token === state.token) startArticle(next, state.index + 1, state.queue);
    }, 520);
    return;
  }

  state.ended = true;
  syncPlayingClasses();
  syncPlayerUI();
  renderQueue();
  if (state.autoNext && state.index + 1 >= state.queue.length) {
    showToast(t('briefingComplete'), 'info', 5000);
  }
}

function handleSpeechFailure(token, reason) {
  if (token !== state.token) return;
  clearStartWatchdog();
  anchorCall('stop');
  stopProgressTimer();
  state.isTtsLoading = false;
  state.isSpeaking = false;
  state.isPaused = false;
  state.progress = 0;
  state.elapsedMs = 0;
  syncPlayingClasses();
  syncPlayerUI();
  // Offer the anchor's play chip so the visitor can retry with a gesture.
  anchorCall('showCta', true);
  const blocked = reason === 'not-allowed' || reason === 'audio-busy';
  const message = blocked ? t('ttsBlocked') : !state.voices.length ? t('ttsNoVoices') : t('ttsError');
  showToast(message, 'error', 8000);
}

function togglePlayback() {
  if (!playbackAvailable()) {
    showToast(t('noSpeech'), 'error', 6000);
    return;
  }
  if (state.isSpeaking) {
    pausePlayback();
    return;
  }
  if (state.isPaused) {
    resumePlayback();
    return;
  }

  if (state.current) {
    startArticle(state.current, state.index, state.queue);
    return;
  }

  const articles = getArticles();
  if (!articles.length) {
    showToast(t('noStories'), 'warning');
    return;
  }
  startArticle(articles[0], 0, articles);
}

function pausePlayback() {
  if (!state.isSpeaking) return;
  if (state.progressStartedAt) {
    state.elapsedMs = Math.min(
      state.durationMs,
      Math.max(0, performance.now() - state.progressStartedAt)
    );
  }
  if (offlineEngineActive()) {
    // Offline audio supports a reliable native pause.
    state.offlineVoice.audio?.pause();
  } else {
    // speechSynthesis.pause() is unreliable: some engines keep speaking or
    // never resume. Hard-cancel instead and re-speak the current chunk on
    // resume. Bumping the token makes every pending callback inert.
    state.token += 1;
    clearStartWatchdog();
    state.utteranceStarted = false;
    try {
      window.speechSynthesis.cancel();
    } catch {
      /* ignore */
    }
  }
  anchorCall('pause');
  state.isSpeaking = false;
  state.isPaused = true;
  state.isTtsLoading = false;
  stopProgressTimer();
  syncPlayingClasses();
  syncPlayerUI();
}

function resumePlayback() {
  if (!state.isPaused) return;
  state.isPaused = false;
  state.isSpeaking = true;
  anchorCall('resume');
  state.progressStartedAt = performance.now() - state.elapsedMs;

  if (offlineEngineActive()) {
    state.offlineVoice.audio?.play().catch(() => {});
    state.isTtsLoading = false;
    const chunk = state.chunks[state.chunkIndex];
    if (chunk) anchorCall('startChunk', { text: chunk, lang: state.lang, rate: state.rate });
    startProgressTimer(state.token);
  } else if (state.speechAvailable && state.chunks.length) {
    // Restart at the beginning of the chunk that was interrupted. Chunk
    // indexes are preserved by pausePlayback(), so no sentence is skipped.
    state.token += 1;
    speakChunk(state.token);
  } else {
    startProgressTimer(state.token);
  }

  syncPlayingClasses();
  syncPlayerUI();
}

function stopSpeech(showState = true) {
  state.token += 1;
  clearStartWatchdog();
  state.utteranceStarted = false;
  anchorCall('stop');
  if (state.speechAvailable) window.speechSynthesis.cancel();
  releaseOfflineAudio();
  stopProgressTimer();
  state.isSpeaking = false;
  state.isPaused = false;
  state.isTtsLoading = false;
  state.progress = 0;
  state.elapsedMs = 0;
  state.ended = false;
  if (showState) {
    syncPlayingClasses();
    syncPlayerUI();
    renderQueue();
  }
}

function previousStory() {
  if (!state.current) return;
  const queue = state.queue.length ? state.queue : getArticles();
  const index = queue.findIndex((article) => article.id === state.current.id);
  if (index > 0) startArticle(queue[index - 1], index - 1, queue);
  else startArticle(state.current, Math.max(index, 0), queue);
}

function nextStory() {
  if (!state.current) {
    togglePlayback();
    return;
  }
  const queue = state.queue.length ? state.queue : getArticles();
  const index = queue.findIndex((article) => article.id === state.current.id);
  if (index >= 0 && index + 1 < queue.length) {
    startArticle(queue[index + 1], index + 1, queue);
  } else {
    stopSpeech();
    showToast(t('briefingComplete'), 'info');
  }
}

function startProgressTimer(token) {
  stopProgressTimer();
  state.progressTimer = window.setInterval(() => {
    if (token !== state.token || !state.isSpeaking) return;
    const elapsed = performance.now() - state.progressStartedAt;
    state.elapsedMs = clamp(elapsed, 0, state.durationMs);
    state.progress = clamp(elapsed / state.durationMs, 0, 0.985);
    updateProgressUI();
  }, 220);
}

function stopProgressTimer() {
  if (state.progressTimer) {
    window.clearInterval(state.progressTimer);
    state.progressTimer = null;
  }
}

function updateProgressUI() {
  if (!els.playerProgress) return;
  els.playerProgress.style.width = `${Math.round(state.progress * 1000) / 10}%`;
  els.playerTime.textContent = formatClock(state.elapsedMs / 1000);
  els.playerDuration.textContent = state.durationMs
    ? formatClock(state.durationMs / 1000)
    : '—';
}

function syncPlayingClasses() {
  const playing = state.isSpeaking;
  document.body.classList.toggle('is-speaking', playing);
  els.playerDock?.classList.toggle('is-speaking', playing || state.isPaused);

  $$('.news-card').forEach((card) => {
    card.classList.toggle('is-playing', Boolean(state.current && card.dataset.articleId === state.current.id));
  });
  els.leadCard?.classList.toggle(
    'is-playing',
    Boolean(state.current && state.current.id === els.leadCard?.dataset.articleId)
  );
  els.onAirCard?.classList.toggle('is-playing', playing);

  $$('.queue-item').forEach((item) => {
    const button = item.matches('[data-play-id]') ? item : item.querySelector('[data-play-id]');
    if (!button) return;
    item.classList.toggle('is-current', Boolean(state.current && button.dataset.playId === state.current.id));
  });
}

function syncPlayerUI() {
  const ready = playbackAvailable() && getArticles().length > 0;
  if (els.playBtn) {
    els.playBtn.disabled = !ready;
    els.playBtn.classList.toggle('is-loading', state.isTtsLoading);
    els.playBtn.setAttribute(
      'aria-label',
      state.isSpeaking ? t('pause') : t('playStory', { title: state.current?.title || t('playerIdleTitle') })
    );
  }
  if (els.prevBtn) els.prevBtn.disabled = !state.current;
  if (els.nextBtn) els.nextBtn.disabled = !state.current;
  if (els.stopBtn) els.stopBtn.disabled = !state.current || (!state.isSpeaking && !state.isPaused);
  if (els.speedBtn) els.speedBtn.textContent = `${formatRate(state.rate)}×`;

  const statusKey = offlineEngineActive() && state.isTtsLoading
    ? 'offlineVoicePreparing'
    : state.isSpeaking
      ? 'reading'
      : state.isPaused
        ? 'paused'
        : state.ended
          ? 'finished'
          : state.current
            ? 'stopped'
            : 'ready';
  els.playerStateLabel.textContent = t(statusKey);
  els.playerSource.textContent = state.current?.source || t('newsroom');
  els.playerTitle.textContent = state.current?.title || t('playerIdleTitle');

  if (state.current) {
    els.onAirTitle.textContent = state.current.title;
    els.onAirSource.textContent = state.current.source;
    const total = state.queue.length || getArticles().length;
    const currentPosition = state.queue.findIndex((article) => article.id === state.current.id) + 1;
    els.onAirQueue.textContent = t('storyOf', {
      n: currentPosition || 1,
      total,
    });
  } else {
    els.onAirTitle.textContent = t('playerReady');
    els.onAirSource.textContent = t('newsroom');
    els.onAirQueue.textContent = t('storiesReady', { n: getArticles().length });
  }

  const onAirLang = state.data[state.lang]?.label;
  if (onAirLang) els.onAirLang.textContent = onAirLang;

  const heroLabel = state.isSpeaking
    ? t('pauseBriefing')
    : state.isPaused
      ? t('resumeBriefing')
      : t('listenBriefing');
  els.heroListenLabel.textContent = heroLabel;

  els.autoNextToggle.checked = state.autoNext;
  updateProgressUI();
}

/* --------------------------------------------------------------------------
   Voice settings
   -------------------------------------------------------------------------- */

function applyRate(value, announce = true) {
  state.rate = clamp(Number(value) || 1, 0.7, 1.5);
  prefs.rates[state.lang] = state.rate;
  savePrefs();
  syncRateUI();
  if (announce && (state.isSpeaking || state.isPaused)) showToast(t('speedNext'));
}

function cycleRate() {
  const steps = [1, 1.2, 1.5, 0.8];
  const current = steps.findIndex((value) => Math.abs(value - state.rate) < 0.05);
  applyRate(steps[(current + 1) % steps.length]);
}

function applyVoice(uri) {
  state.voiceByLang[state.lang] = uri;
  prefs.voices[state.lang] = uri;
  // Choosing a system voice is also a request to leave the offline engine.
  state.engineByLang[state.lang] = 'system';
  savePrefs();
  renderOfflineVoice();
  if (state.isSpeaking || state.isPaused) showToast(t('voiceNext'));
}

function testVoice() {
  if (!state.speechAvailable) {
    showToast(t('noSpeech'), 'error');
    return;
  }
  if (offlineEngineActive()) {
    showToast(t('offlineVoiceActive'), 'info');
    return;
  }
  if (state.isSpeaking || state.isPaused) {
    showToast(t('testBlocked'), 'warning');
    return;
  }
  window.speechSynthesis.cancel();
  const phrase = t('testPhrase');
  const utterance = new SpeechSynthesisUtterance(phrase);
  utterance.lang = languageConfig(state.lang).speechLang;
  utterance.rate = state.rate;
  utterance.volume = 1;
  const voice = getPreferredVoice();
  if (voice) utterance.voice = voice;
  utterance.onstart = () => {
    anchorCall('startChunk', { text: phrase, lang: state.lang, rate: state.rate });
  };
  utterance.onboundary = (event) => {
    if (typeof event.charIndex === 'number') anchorCall('syncChar', event.charIndex);
  };
  utterance.onend = () => anchorCall('finishChunk');
  utterance.onerror = (event) => {
    const reason = event?.error || '';
    if (reason === 'interrupted' || reason === 'canceled') return;
    showToast(!state.voices.length ? t('ttsNoVoices') : t('ttsError'), 'error', 7000);
  };
  window.speechSynthesis.speak(utterance);
}

function openSettings(open) {
  const next = typeof open === 'boolean' ? open : els.playerSettings.hidden;
  els.playerSettings.hidden = !next;
  els.settingsBtn.setAttribute('aria-expanded', String(next));
  if (next) populateVoiceSelect();
}

/* --------------------------------------------------------------------------
   Optional offline voice (MMS VITS via Transformers.js)
   --------------------------------------------------------------------------
   This is an opt-in fallback for devices with no usable system voice. The
   model is ~38 MB, runs on WASM (single-threaded on GitHub Pages) and is much
   slower than real time, so it is never the default engine.
   -------------------------------------------------------------------------- */

const OFFLINE_MODULE_PATH = 'assets/offline-tts.js';
let offlineModulePromise = null;

function offlineModule() {
  if (location.protocol === 'file:') {
    return Promise.reject(new Error('offline-voice-unsupported'));
  }
  if (!offlineModulePromise) {
    const url = new URL(OFFLINE_MODULE_PATH, document.baseURI).href;
    offlineModulePromise = import(url).catch((error) => {
      offlineModulePromise = null;
      throw error;
    });
  }
  return offlineModulePromise;
}

function offlineEngineActive() {
  return Boolean(
    state.offlineVoice.supported &&
      state.engineByLang[state.lang] === 'offline' &&
      state.offlineVoice.languages?.includes(state.lang)
  );
}

function playbackAvailable() {
  return state.speechAvailable || offlineEngineActive();
}

function offlineVoiceSize(language) {
  const size = state.offlineVoice.sizes?.[language];
  return size ? Math.round(size) : 38;
}

async function initOfflineVoice() {
  try {
    const mod = await offlineModule();
    state.offlineVoice.supported = Boolean(mod.isSupported?.());
    state.offlineVoice.languages = Object.keys(mod.OFFLINE_VOICES || {});
    state.offlineVoice.sizes = Object.fromEntries(
      Object.entries(mod.OFFLINE_VOICES || {}).map(([code, voice]) => [code, voice.sizeMB])
    );
  } catch {
    state.offlineVoice.supported = false;
    state.offlineVoice.languages = [];
    state.offlineVoice.sizes = {};
  }
  renderOfflineVoice();
  syncPlayerUI();
}

function renderOfflineVoice() {
  if (!els.offlineVoicePanel || !els.offlineVoiceBtn) return;
  const language = state.lang;
  const active = state.engineByLang[language] === 'offline';
  const busy =
    state.offlineVoice.status === 'loading' && state.offlineVoice.language === language;
  const percent = busy ? Math.round(state.offlineVoice.progress) : 0;

  els.offlineVoicePanel.classList.toggle('is-active', active);
  if (els.testVoiceBtn) els.testVoiceBtn.disabled = active;

  if (state.offlineVoice.supported === false) {
    els.offlineVoiceBtn.disabled = true;
    els.offlineVoiceBtnLabel.textContent = t('offlineVoiceUnsupported');
    els.offlineVoiceMeta.textContent = '';
    return;
  }

  if (state.offlineVoice.supported === null) {
    els.offlineVoiceBtn.disabled = true;
    els.offlineVoiceBtnLabel.textContent = t('offlineVoiceDownload');
    els.offlineVoiceMeta.textContent = '';
    return;
  }

  if (!state.offlineVoice.languages.includes(language)) {
    els.offlineVoiceBtn.disabled = true;
    els.offlineVoiceBtnLabel.textContent = t('offlineVoiceMissing');
    els.offlineVoiceMeta.textContent = '';
    return;
  }

  els.offlineVoiceBtn.disabled = busy;
  if (busy) {
    els.offlineVoiceBtnLabel.textContent = t('offlineVoiceDownloading', { percent });
    els.offlineVoiceMeta.textContent = t('offlineVoiceSize', {
      size: offlineVoiceSize(language),
    });
    return;
  }

  els.offlineVoiceBtnLabel.textContent = active ? t('useSystemVoice') : t('offlineVoiceDownload');
  els.offlineVoiceMeta.textContent = active
    ? t('offlineVoiceActive')
    : t('offlineVoiceSize', { size: offlineVoiceSize(language) });
}

function setEngine(engine) {
  state.engineByLang[state.lang] = engine;
  savePrefs();
  renderOfflineVoice();
  syncPlayerUI();
}

async function toggleOfflineVoice() {
  const language = state.lang;
  if (state.engineByLang[language] === 'offline') {
    if (state.isSpeaking || state.isPaused) stopSpeech();
    setEngine('system');
    showToast(t('voiceNext'));
    return;
  }
  if (state.offlineVoice.status === 'loading') return;

  if (state.isSpeaking || state.isPaused) stopSpeech();

  state.offlineVoice.status = 'loading';
  state.offlineVoice.language = language;
  state.offlineVoice.progress = 0;
  renderOfflineVoice();

  try {
    const mod = await offlineModule();
    await mod.loadVoice(language, ({ percent }) => {
      if (state.offlineVoice.language !== language) return;
      state.offlineVoice.progress = percent || 0;
      renderOfflineVoice();
    });
    if (!state.offlineVoice.languages.includes(language)) {
      state.offlineVoice.languages.push(language);
    }
    state.offlineVoice.status = 'ready';
    state.engineByLang[language] = 'offline';
    savePrefs();
    showToast(t('offlineVoiceReady'), 'info', 5000);
  } catch {
    state.offlineVoice.status = 'error';
    showToast(t('offlineVoiceFailed'), 'error', 8000);
  } finally {
    state.offlineVoice.language = '';
    renderOfflineVoice();
    syncPlayerUI();
  }
}

function offlineAudio() {
  if (!state.offlineVoice.audio) {
    const audio = new Audio();
    audio.preload = 'auto';
    state.offlineVoice.audio = audio;
  }
  return state.offlineVoice.audio;
}

function releaseOfflineAudio() {
  const audio = state.offlineVoice.audio;
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.ontimeupdate = null;
    audio.onloadedmetadata = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  if (state.offlineVoice.url) {
    URL.revokeObjectURL(state.offlineVoice.url);
    state.offlineVoice.url = '';
  }
}

async function speakOfflineChunk(token) {
  if (token !== state.token) return;
  const chunk = state.chunks[state.chunkIndex];
  if (!chunk) {
    finishArticle(token);
    return;
  }

  const charsBefore = state.chunkCharsBefore;
  const totalChars = state.speechTextLength || 1;

  state.isTtsLoading = true;
  syncPlayingClasses();
  syncPlayerUI();

  let result;
  try {
    const mod = await offlineModule();
    result = await mod.synthesize(state.lang, chunk);
  } catch {
    if (token !== state.token) return;
    handleSpeechFailure(token, 'offline-failed');
    return;
  }

  if (token !== state.token) {
    URL.revokeObjectURL(result.url);
    return;
  }

  const audio = offlineAudio();
  releaseOfflineAudio();
  state.offlineVoice.url = result.url;
  audio.src = result.url;
  audio.playbackRate = clamp(state.rate, 0.7, 1.5);

  audio.onloadedmetadata = () => {
    if (token !== state.token) return;
    state.isTtsLoading = false;
    syncPlayerUI();
  };

  audio.ontimeupdate = () => {
    if (token !== state.token || !audio.duration) return;
    const ratio = clamp(
      (charsBefore + chunk.length * (audio.currentTime / audio.duration)) / totalChars,
      0,
      0.99
    );
    anchorCall('syncProgress', audio.duration ? audio.currentTime / audio.duration : 0);
    state.progress = ratio;
    state.elapsedMs = ratio * state.durationMs;
    updateProgressUI();
  };

  audio.onended = () => {
    if (token !== state.token) return;
    anchorCall('finishChunk');
    state.chunkCharsBefore += chunk.length;
    state.chunkIndex += 1;
    if (state.chunkIndex < state.chunks.length) speakOfflineChunk(token);
    else finishArticle(token);
  };

  audio.onerror = () => {
    if (token !== state.token) return;
    anchorCall('stop');
    handleSpeechFailure(token, 'offline-failed');
  };

  // The operator may pause while the offline voice is still synthesizing.
  // Keep the prepared audio queued; resumePlayback() starts it.
  if (state.isPaused) return;

  try {
    await audio.play();
  } catch {
    if (token !== state.token) return;
    handleSpeechFailure(token, 'not-allowed');
    return;
  }

  if (token !== state.token) return;
  state.isTtsLoading = false;
  state.isSpeaking = true;
  state.isPaused = false;
  state.progressStartedAt = performance.now() - state.elapsedMs;
  anchorCall('startChunk', { text: chunk, lang: state.lang, rate: state.rate });
  anchorCall('showCta', false);
  syncPlayingClasses();
  syncPlayerUI();
}

/* --------------------------------------------------------------------------
   Toast
   -------------------------------------------------------------------------- */

function showToast(message, type = 'info', duration = 4200) {
  if (!els.toastRegion || !message) return;
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'warning' ? 'is-warning' : type === 'error' ? 'is-error' : ''}`;
  toast.textContent = message;
  els.toastRegion.append(toast);
  window.setTimeout(() => {
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 220);
  }, duration);
}

/* --------------------------------------------------------------------------
   Events
   -------------------------------------------------------------------------- */

function bindEvents() {
  els.langToggle?.addEventListener('click', (event) => {
    event.stopPropagation();
    setLanguageMenuOpen();
  });

  els.langMenu?.addEventListener('click', (event) => {
    const option = event.target.closest('[data-set-lang]');
    if (!option) return;
    setLanguageMenuOpen(false);
    switchLanguage(option.dataset.setLang);
  });

  els.langMenu?.addEventListener('keydown', (event) => {
    const options = $$('.lang-option', els.langMenu);
    if (!options.length) return;
    const index = options.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      const next = options[(index + step + options.length) % options.length];
      next?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      options[event.key === 'Home' ? 0 : options.length - 1]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setLanguageMenuOpen(false);
      els.langToggle?.focus();
    } else if (event.key === 'Tab') {
      setLanguageMenuOpen(false);
    }
  });

  els.themeBtn?.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'light' : 'dark');
  });

  els.heroListenBtn?.addEventListener('click', togglePlayback);
  els.closingListenBtn?.addEventListener('click', togglePlayback);
  els.anchorCta?.addEventListener('click', () => {
    if (!playbackAvailable()) {
      togglePlayback();
      return;
    }
    els.anchorCta.hidden = true;
    togglePlayback();
  });
  els.playBtn?.addEventListener('click', togglePlayback);
  els.prevBtn?.addEventListener('click', previousStory);
  els.nextBtn?.addEventListener('click', nextStory);
  els.stopBtn?.addEventListener('click', () => stopSpeech());
  els.speedBtn?.addEventListener('click', cycleRate);

  els.settingsBtn?.addEventListener('click', () => openSettings());
  els.closeSettingsBtn?.addEventListener('click', () => openSettings(false));
  els.voiceSelect?.addEventListener('change', () => applyVoice(els.voiceSelect.value));
  els.speedRange?.addEventListener('input', () => {
    if (els.speedValue) els.speedValue.textContent = `${formatRate(Number(els.speedRange.value))}×`;
  });
  els.speedRange?.addEventListener('change', () => applyRate(els.speedRange.value));
  els.autoNextToggle?.addEventListener('change', () => {
    state.autoNext = els.autoNextToggle.checked;
    savePrefs();
  });
  els.testVoiceBtn?.addEventListener('click', testVoice);
  els.offlineVoiceBtn?.addEventListener('click', toggleOfflineVoice);

  document.addEventListener('click', (event) => {
    if (!els.langMenu || els.langMenu.hidden) return;
    if (els.langMenu.contains(event.target) || els.langToggle?.contains(event.target)) return;
    setLanguageMenuOpen(false);
  });

  document.addEventListener('click', (event) => {
    const playButton = event.target.closest('[data-play-id]');
    if (playButton) {
      event.preventDefault();
      playById(playButton.dataset.playId);
    }
  });

  els.sourceFilter?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    const nextFilter = button.dataset.filter;
    if (nextFilter === state.filter) return;
    if (state.isSpeaking || state.isPaused) stopSpeech();
    state.filter = nextFilter;
    state.shown = PAGE_SIZE;
    state.current = null;
    state.queue = [];
    state.index = -1;
    state.ended = false;
    renderLead();
    renderNews();
    renderFilters();
    renderQueue();
    syncPlayingClasses();
    syncPlayerUI();
    els.sourceFilter.querySelector('.filter-chip.is-active')?.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'nearest',
    });
  });

  els.filterScroll?.addEventListener('click', () => {
    els.sourceFilter.scrollBy({
      left: Math.max(220, els.sourceFilter.clientWidth * 0.65),
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  });

  els.refreshBtn?.addEventListener('click', () => loadNews(state.lang, { force: true }));
  els.emptyRefreshBtn?.addEventListener('click', () => {
    loadNews(state.lang, { force: true });
  });

  els.loadMoreBtn?.addEventListener('click', () => {
    state.shown += PAGE_SIZE;
    renderNews();
  });

  els.scrollStoriesBtn?.addEventListener('click', () => {
    $('#stories')?.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  });

  window.addEventListener(
    'scroll',
    () => {
      els.header?.classList.toggle('is-scrolled', window.scrollY > 8);
    },
    { passive: true }
  );

  document.addEventListener('click', (event) => {
    if (!els.playerSettings || els.playerSettings.hidden) return;
    if (els.playerSettings.contains(event.target) || els.settingsBtn?.contains(event.target)) return;
    openSettings(false);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && els.langMenu && !els.langMenu.hidden) {
      setLanguageMenuOpen(false);
      els.langToggle?.focus();
    }
    const tag = event.target.tagName;
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'A'].includes(tag)) return;
    if (event.code === 'Space') {
      event.preventDefault();
      togglePlayback();
    } else if (event.code === 'ArrowRight' && event.shiftKey) {
      event.preventDefault();
      nextStory();
    } else if (event.code === 'ArrowLeft' && event.shiftKey) {
      event.preventDefault();
      previousStory();
    }
  });

  window.setInterval(() => {
    if (state.loading) return;
    if (state.isSpeaking || state.isPaused) return;
    if (document.visibilityState !== 'visible') return;
    loadNews(state.lang, { quiet: true });
  }, AUTO_REFRESH_MS);

  window.setInterval(updateTimeLabels, 30_000);
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */

async function init() {
  buildLanguageMenu();
  applyTheme(state.theme);
  applyLanguage(state.lang, { persist: false });
  bindEvents();
  initOfflineVoice();
  initAnchor();

  if (state.speechAvailable) {
    refreshVoices();
    window.speechSynthesis.addEventListener('voiceschanged', refreshVoices);
    // Chromium can report an empty voice list until voiceschanged fires. If it
    // never does, surface actionable guidance instead of an empty picker.
    window.setTimeout(() => {
      if (state.voices.length) return;
      refreshVoices();
      if (!state.voices.length) populateVoiceSelect();
    }, 3000);
  } else {
    showToast(t('noSpeech'), 'error', 8000);
  }

  renderLoadingState();
  // Resolve the visitor's region before the first fetch so the first painted
  // channel is the right one. The lookup caps itself at GEO_TIMEOUT_MS and
  // falls back to the browser language when it fails.
  await maybeApplyGeoLanguage();
  loadNews(state.lang);
}

init().catch((error) => {
  console.error('ON boot failed:', error);
  try {
    renderLoadingState();
    loadNews(state.lang);
  } catch (fallbackError) {
    console.error('ON fallback failed:', fallbackError);
  }
});
