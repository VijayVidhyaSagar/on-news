/* ==========================================================================
   ON — optional offline voice
   --------------------------------------------------------------------------
   A neural text-to-speech fallback for devices with no usable system voice.
   It runs entirely inside the browser through Transformers.js and the MMS VITS
   models published on Hugging Face.

   Important trade-offs (documented in the README):
   - Each voice is roughly 38 MB and is downloaded on demand, then cached by
     the browser (Cache API + HTTP cache).
   - Inference is WASM, single-threaded unless the host sets COOP/COEP, so it
     is several times slower than real time on modest hardware.
   - The MMS checkpoints are CC-BY-NC 4.0: non-commercial use only.

   This module is loaded lazily by app.js; nothing here runs until the visitor
   asks for the offline voice.
   ========================================================================== */

const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';

// Only languages with a Transformers.js-compatible quantised MMS checkpoint.
// Telugu, Malayalam and Marathi have no usable build yet.
export const OFFLINE_VOICES = {
  en: { model: 'Xenova/mms-tts-eng', sizeMB: 38 },
  ta: { model: 'payam1394/traxlate-mms-tts-tam', sizeMB: 38 },
  hi: { model: 'Xenova/mms-tts-hin', sizeMB: 38 },
  bn: { model: 'payam1394/traxlate-mms-tts-ben', sizeMB: 38 },
  kn: { model: 'onnx-community/mms-tts-kan-ONNX', sizeMB: 38 },
};

const pipelines = new Map();
let transformersPromise = null;

export function isSupported() {
  return (
    typeof WebAssembly === 'object' &&
    typeof WebAssembly.instantiate === 'function' &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  );
}

export function hasVoice(language) {
  return Boolean(OFFLINE_VOICES[language]);
}

function loadTransformers() {
  if (!transformersPromise) {
    transformersPromise = import(TRANSFORMERS_URL).then((module) => {
      module.env.allowLocalModels = false;
      module.env.useBrowserCache = true;
      return module;
    });
    transformersPromise.catch(() => {
      transformersPromise = null;
    });
  }
  return transformersPromise;
}

/**
 * Download (or reuse) the MMS voice for a language.
 *
 * @param {string} language  One of the OFFLINE_VOICES keys.
 * @param {(progress: {percent: number, file?: string}) => void} [onProgress]
 * @returns {Promise<Function>} A Transformers.js text-to-speech pipeline.
 */
export async function loadVoice(language, onProgress) {
  const entry = OFFLINE_VOICES[language];
  if (!entry) throw new Error('offline-voice-unavailable');
  if (pipelines.has(language)) return pipelines.get(language);

  const { pipeline } = await loadTransformers();

  // Aggregate progress across every file (config, tokenizer, model) so the
  // percentage only moves forward instead of restarting per file.
  const files = new Map();
  const report = (event) => {
    if (!onProgress) return;
    if (event.status === 'progress' && event.file && event.total) {
      files.set(event.file, { loaded: event.loaded || 0, total: event.total });
    } else if (event.status === 'done' && event.file) {
      const known = files.get(event.file);
      if (known) files.set(event.file, { loaded: known.total, total: known.total });
    } else {
      return;
    }
    let loaded = 0;
    let total = 0;
    for (const file of files.values()) {
      loaded += file.loaded;
      total += file.total;
    }
    const percent = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
    onProgress({ percent, file: event.file });
  };

  const synth = await pipeline('text-to-speech', entry.model, {
    dtype: 'q8',
    progress_callback: report,
  });

  pipelines.set(language, synth);
  return synth;
}

/**
 * Synthesise one chunk of text and return a playable WAV blob URL.
 *
 * @param {string} language
 * @param {string} text
 * @returns {Promise<{url: string, durationMs: number, sampleRate: number}>}
 */
export async function synthesize(language, text) {
  const synth = await loadVoice(language);
  const result = await synth(text);
  const samples =
    result.audio instanceof Float32Array ? result.audio : new Float32Array(result.audio);
  const sampleRate = result.sampling_rate || 16000;
  return {
    url: encodeWavUrl(samples, sampleRate),
    durationMs: (samples.length / sampleRate) * 1000,
    sampleRate,
  };
}

export function release(url) {
  if (url) URL.revokeObjectURL(url);
}

function encodeWavUrl(samples, sampleRate) {
  const bytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + bytes);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // format: PCM
  view.setUint16(22, 1, true); // channels: mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(view, 36, 'data');
  view.setUint32(40, bytes, true);

  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function writeAscii(view, offset, text) {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}
