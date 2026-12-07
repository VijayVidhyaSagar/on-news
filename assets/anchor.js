/* ==========================================================================
   ON — 3D news anchor
   --------------------------------------------------------------------------
   Loads assets/model.glb (a rigged Ready Player Me-style avatar with ARKit
   blendshapes) and animates it procedurally:

   - lip sync from the spoken text, using jawOpen/mouthClose/mouthFunnel and
     friends, resynced by speech boundary events;
   - hand and arm gestures built from world-space bone aiming, because the
     model ships without baked animation clips;
   - blinking, breathing, eye saccades and subtle head movement.

   The module is loaded lazily by assets/app.js. If the CDN, WebGL or the model
   is unavailable, mountAnchor() rejects and the orb fallback stays visible.
   ========================================================================== */

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/+esm';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/loaders/GLTFLoader.js/+esm';

const MODEL_URL = new URL('model.glb', import.meta.url).href;
const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;

const ARM_BONES = [
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
];

const TORSO_BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Neck1', 'Neck2', 'Head'];

const EYE_BONES = ['LeftEye', 'RightEye'];

const LEG_BONES = [
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
];

const FINGER_BONES = [
  'LeftHandThumb1', 'LeftHandThumb2', 'LeftHandThumb3',
  'LeftHandIndex1', 'LeftHandIndex2', 'LeftHandIndex3', 'LeftHandIndex4',
  'LeftHandMiddle1', 'LeftHandMiddle2', 'LeftHandMiddle3', 'LeftHandMiddle4',
  'LeftHandRing1', 'LeftHandRing2', 'LeftHandRing3', 'LeftHandRing4',
  'LeftHandPinky1', 'LeftHandPinky2', 'LeftHandPinky3', 'LeftHandPinky4',
  'RightHandThumb1', 'RightHandThumb2', 'RightHandThumb3',
  'RightHandIndex1', 'RightHandIndex2', 'RightHandIndex3', 'RightHandIndex4',
  'RightHandMiddle1', 'RightHandMiddle2', 'RightHandMiddle3', 'RightHandMiddle4',
  'RightHandRing1', 'RightHandRing2', 'RightHandRing3', 'RightHandRing4',
  'RightHandPinky1', 'RightHandPinky2', 'RightHandPinky3', 'RightHandPinky4',
];

/* Resting anchor pose. Arms are lowered from the model's T-pose by aiming the
   upper arm, forearm and hand at these world-space directions. */
const BASE_DIRS = {
  LeftShoulder: new THREE.Vector3(0.96, -0.2, 0.05),
  RightShoulder: new THREE.Vector3(-0.96, -0.2, 0.05),
  LeftArm: new THREE.Vector3(0.3, -0.95, 0.08),
  RightArm: new THREE.Vector3(-0.3, -0.95, 0.08),
  LeftForeArm: new THREE.Vector3(0.1, -0.94, 0.32),
  RightForeArm: new THREE.Vector3(-0.1, -0.94, 0.32),
  LeftHand: new THREE.Vector3(0.04, -0.88, 0.47),
  RightHand: new THREE.Vector3(-0.04, -0.88, 0.47),
};

/* Camera framings. The start-page card uses `close`; the studio page can cut
   to `medium` or `wide` like a real news channel. Values are metres of the
   visible frame, not degrees, so the presenter stays the same size on screen
   regardless of the stage's pixel size. */
const SHOTS = {
  close: { height: 1.3, width: 1.2, cameraY: 1.5, lookY: 1.38 },
  medium: { height: 1.78, width: 1.6, cameraY: 1.4, lookY: 1.16 },
  wide: { height: 2.24, width: 2.05, cameraY: 1.2, lookY: 0.98 },
};

/* Gesture library. Each entry only overrides the arm chain; anything omitted
   falls back to BASE_DIRS. Directions are world-space, so they are easy to
   reason about: +X is the model's left, +Y is up, +Z is towards the camera. */
const GESTURES = [
  {
    name: 'openRight',
    LeftArm: [0.34, -0.92, 0.16],
    LeftForeArm: [0.14, -0.9, 0.4],
    LeftHand: [0.06, -0.84, 0.53],
    RightArm: [-0.62, -0.46, 0.56],
    RightForeArm: [0.08, 0.18, 0.98],
    RightHand: [0.02, 0.28, 0.96],
  },
  {
    name: 'openBoth',
    LeftArm: [0.62, -0.5, 0.52],
    RightArm: [-0.62, -0.5, 0.52],
    LeftForeArm: [0.26, 0.04, 0.96],
    RightForeArm: [-0.26, 0.04, 0.96],
    LeftHand: [0.14, 0.16, 0.98],
    RightHand: [-0.14, 0.16, 0.98],
  },
  {
    name: 'weigh',
    LeftArm: [0.5, -0.56, 0.55],
    RightArm: [-0.5, -0.56, 0.55],
    LeftForeArm: [0.32, 0.02, 0.95],
    RightForeArm: [-0.32, 0.02, 0.95],
    LeftHand: [0.2, 0.24, 0.95],
    RightHand: [-0.2, 0.24, 0.95],
  },
  {
    name: 'pointRight',
    RightArm: [-0.4, -0.2, 0.82],
    RightForeArm: [0.16, 0.48, 0.86],
    RightHand: [0.14, 0.64, 0.76],
  },
  {
    name: 'chopRight',
    RightArm: [-0.52, -0.34, 0.68],
    RightForeArm: [-0.04, -0.18, 0.98],
    RightHand: [0.02, -0.06, 1],
  },
  {
    name: 'explainLeft',
    LeftArm: [0.56, -0.44, 0.6],
    LeftForeArm: [-0.12, 0.24, 0.96],
    LeftHand: [-0.04, 0.38, 0.92],
  },
  {
    name: 'waveRight',
    RightArm: [-0.74, -0.08, 0.42],
    RightForeArm: [0.02, 0.82, 0.57],
    RightHand: [0.04, 0.94, 0.34],
  },
  {
    name: 'waveLeft',
    LeftArm: [0.74, -0.08, 0.42],
    LeftForeArm: [-0.02, 0.82, 0.57],
    LeftHand: [-0.04, 0.94, 0.34],
  },
  {
    name: 'sporty',
    LeftArm: [0.56, -0.3, 0.5],
    RightArm: [-0.56, -0.3, 0.5],
    LeftForeArm: [0.2, 0.86, 0.38],
    RightForeArm: [-0.2, 0.86, 0.38],
    LeftHand: [0.1, 0.96, 0.2],
    RightHand: [-0.1, 0.96, 0.2],
  },
  {
    name: 'stretch',
    LeftArm: [0.42, 0.72, 0.18],
    RightArm: [-0.42, 0.72, 0.18],
    LeftForeArm: [0.2, 0.96, 0.1],
    RightForeArm: [-0.2, 0.96, 0.1],
    LeftHand: [0.1, 0.99, 0.04],
    RightHand: [-0.1, 0.99, 0.04],
  },
  {
    name: 'pointLeft',
    LeftArm: [0.4, -0.2, 0.82],
    LeftForeArm: [-0.16, 0.48, 0.86],
    LeftHand: [-0.14, 0.64, 0.76],
  },
  {
    name: 'present',
    LeftArm: [0.55, -0.62, 0.56],
    RightArm: [-0.55, -0.62, 0.56],
    LeftForeArm: [0.16, -0.18, 0.97],
    RightForeArm: [-0.16, -0.18, 0.97],
    LeftHand: [0.08, -0.06, 0.99],
    RightHand: [-0.08, -0.06, 0.99],
  },
];

/* Studio actions. `loco` actions drive the legs and root position; `pose`
   actions reuse the gesture library. `inPlace` keeps the presenter on the
   mark instead of walking across the frame. */
const ACTIONS = {
  walkIn: { type: 'loco', mode: 'walk', duration: 2.6, fromX: 1.15, toX: 0 },
  walkOut: { type: 'loco', mode: 'walk', duration: 2.4, fromX: 0, toX: 1.15 },
  runIn: { type: 'loco', mode: 'run', duration: 1.9, fromX: 1.35, toX: 0 },
  runOut: { type: 'loco', mode: 'run', duration: 1.7, fromX: 0, toX: 1.35 },
  walk: { type: 'loco', mode: 'walk', duration: 2.8, inPlace: true },
  run: { type: 'loco', mode: 'run', duration: 1.9, inPlace: true },
  wave: { type: 'pose', gesture: 'waveRight', duration: 2.8 },
  waveLeft: { type: 'pose', gesture: 'waveLeft', duration: 2.8 },
  point: { type: 'pose', gesture: 'pointRight', duration: 2.2 },
  pointLeft: { type: 'pose', gesture: 'pointLeft', duration: 2.2 },
  present: { type: 'pose', gesture: 'present', duration: 2.4 },
  weigh: { type: 'pose', gesture: 'weigh', duration: 2.6 },
  chop: { type: 'pose', gesture: 'chopRight', duration: 2 },
  explain: { type: 'pose', gesture: 'explainLeft', duration: 2.4 },
  sporty: { type: 'pose', gesture: 'sporty', duration: 2.3 },
  stretch: { type: 'pose', gesture: 'stretch', duration: 2.8 },
};

const SPEECH_GESTURES = GESTURES.filter(
  (gesture) => !['waveRight', 'waveLeft', 'sporty', 'stretch'].includes(gesture.name)
);

const VISEMES = {
  rest: { jawOpen: 0.02, mouthClose: 0.16 },
  closed: { jawOpen: 0.02, mouthClose: 0.72, mouthPressLeft: 0.12, mouthPressRight: 0.12 },
  consonant: {
    jawOpen: 0.14,
    mouthClose: 0.06,
    mouthLowerDownLeft: 0.08,
    mouthLowerDownRight: 0.08,
  },
  open: {
    jawOpen: 0.52,
    mouthLowerDownLeft: 0.42,
    mouthLowerDownRight: 0.42,
    mouthUpperUpLeft: 0.12,
    mouthUpperUpRight: 0.12,
    mouthStretchLeft: 0.08,
    mouthStretchRight: 0.08,
  },
  wide: {
    jawOpen: 0.26,
    mouthStretchLeft: 0.46,
    mouthStretchRight: 0.46,
    mouthUpperUpLeft: 0.08,
    mouthUpperUpRight: 0.08,
  },
  round: { jawOpen: 0.22, mouthFunnel: 0.52, mouthPucker: 0.42 },
  fricative: {
    jawOpen: 0.1,
    mouthUpperUpLeft: 0.26,
    mouthUpperUpRight: 0.26,
    mouthLowerDownLeft: 0.1,
    mouthLowerDownRight: 0.1,
    mouthStretchLeft: 0.12,
    mouthStretchRight: 0.12,
  },
};

const CLOSED_CHARS = new Set([
  'm', 'b', 'p',
  'ம', 'ப', 'म', 'ब', 'प', 'మ', 'బ', 'ప', 'മ', 'ബ', 'പ', 'ಮ', 'ಬ', 'ಪ', 'ম', 'ব', 'প',
]);
const ROUND_CHARS = new Set([
  'o', 'u', 'w',
  'ஒ', 'ஓ', 'உ', 'ஊ', 'ओ', 'उ', 'ऊ', 'ఒ', 'ఓ', 'ఉ', 'ఊ',
  'ഒ', 'ഓ', 'ഉ', 'ഊ', 'ಒ', 'ಓ', 'ಉ', 'ಊ', 'ও', 'উ', 'ঊ',
]);
const WIDE_CHARS = new Set([
  'e', 'i', 'y',
  'எ', 'ஏ', 'இ', 'ஈ', 'ए', 'इ', 'ई', 'ఎ', 'ఏ', 'ఇ', 'ఈ',
  'എ', 'ഏ', 'ഇ', 'ഈ', 'ಎ', 'ಏ', 'ಇ', 'ಈ', 'এ', 'ই', 'ঈ',
]);
const OPEN_CHARS = new Set([
  'a',
  'அ', 'ஆ', 'अ', 'आ', 'అ', 'ఆ', 'അ', 'ആ', 'ಅ', 'ಆ', 'অ', 'আ',
]);
const FRICATIVE_CHARS = new Set([
  'f', 'v', 's', 'z',
  'ஃ', 'ஸ', 'ஷ', 'ஜ', 'फ', 'व', 'स', 'श', 'ष', 'హ', 'ఫ', 'వ', 'స', 'శ',
  'ഫ', 'വ', 'സ', 'ശ', 'ಫ', 'ವ', 'ಸ', 'ಶ', 'ফ', 'ভ', 'স', 'শ',
]);

const MORPH_SPEED = {
  jawOpen: 26,
  mouthClose: 26,
  mouthFunnel: 20,
  mouthPucker: 20,
  mouthStretchLeft: 18,
  mouthStretchRight: 18,
  mouthUpperUpLeft: 18,
  mouthUpperUpRight: 18,
  mouthLowerDownLeft: 18,
  mouthLowerDownRight: 18,
  mouthPressLeft: 22,
  mouthPressRight: 22,
  eyeBlinkLeft: 32,
  eyeBlinkRight: 32,
  browInnerUp: 6,
  browOuterUpLeft: 6,
  browOuterUpRight: 6,
  mouthSmileLeft: 4,
  mouthSmileRight: 4,
  cheekSquintLeft: 4,
  cheekSquintRight: 4,
};

const MOUTH_KEYS = [
  'jawOpen',
  'mouthClose',
  'mouthFunnel',
  'mouthPucker',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthUpperUpLeft',
  'mouthUpperUpRight',
  'mouthLowerDownLeft',
  'mouthLowerDownRight',
  'mouthPressLeft',
  'mouthPressRight',
];

let stage = null;
let canvas = null;
let loaderEl = null;
let loaderText = null;
let cta = null;
let badge = null;

let renderer = null;
let scene = null;
let camera = null;
let model = null;
let mounted = false;
let ready = false;
let disposed = false;

const bones = {};
const restLocal = {};
const restWorldDir = {};
const restWorldQ = {};
const currentDir = {};
const legDir = {};
const morphEntries = new Map();
const morphCurrent = new Map();
const morphTarget = new Map();

let speaking = false;
let paused = false;
let timeline = null;
let timelineStart = 0;
let pausedAt = 0;
let emphasis = 0;
let language = 'en';

let blinkAt = -1;
let nextBlink = 0;
let nextGlance = 0;
let glance = { x: 0, y: 0 };
let glanceTarget = { x: 0, y: 0 };

let activeGesture = null;
let nextGesture = 0;
let gestureUntil = 0;
let gestureMix = 0;
let gestureName = '';

let action = null;
let actionName = '';
let actionStart = 0;
let actionDuration = 0;
let actionFromX = 0;
let actionToX = 0;
let rootX = 0;
let nextAutoAction = 0;
let studioMode = false;
let autoActions = false;
let shot = 'close';
let shadow = null;

let lastTime = 0;
let entranceStart = 0;
let visible = true;
let reducedMotion = false;
let resizeObserver = null;

const tmpQuat = new THREE.Quaternion();
const tmpQuat2 = new THREE.Quaternion();
const tmpQuat3 = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpVec = new THREE.Vector3();
const tmpVec2 = new THREE.Vector3();
const tmpVec3 = new THREE.Vector3();

/* --------------------------------------------------------------------------
   Small math helpers
   -------------------------------------------------------------------------- */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function damp(current, target, speed, dt) {
  return current + (target - current) * (1 - Math.exp(-speed * dt));
}

function restQuat(name) {
  const bone = bones[name];
  if (!bone) return null;
  if (!restLocal[name]) restLocal[name] = bone.quaternion.clone();
  return restLocal[name];
}

function offsetBone(name, x = 0, y = 0, z = 0) {
  const bone = bones[name];
  const rest = restQuat(name);
  if (!bone || !rest) return;
  tmpEuler.set(x, y, z, 'XYZ');
  tmpQuat2.setFromEuler(tmpEuler);
  bone.quaternion.copy(rest).multiply(tmpQuat2);
}

function aimBone(name, targetWorld) {
  const bone = bones[name];
  const bindWorld = restWorldQ[name];
  const restDir = restWorldDir[name];
  if (!bone || !bindWorld || !restDir || !targetWorld) return;

  // Make sure the parent's world matrix reflects the pose we just applied.
  if (bone.parent) bone.parent.updateWorldMatrix(true, false);
  bone.parent.getWorldQuaternion(tmpQuat).invert();

  // Minimal world-space rotation from the bind direction to the target, applied
  // on top of the bind world orientation. Converting the result back into
  // parent space keeps the twist of the bind pose and reaches the target even
  // when the parent (spine, shoulder) is itself animated.
  tmpQuat2.setFromUnitVectors(restDir, tmpVec2.copy(targetWorld).normalize());
  tmpQuat3.copy(bindWorld).premultiply(tmpQuat2);
  bone.quaternion.copy(tmpQuat).multiply(tmpQuat3);
}

/* --------------------------------------------------------------------------
   Mounting
   -------------------------------------------------------------------------- */

export async function mountAnchor() {
  if (mounted) return api;
  mounted = true;

  stage = document.getElementById('anchorStage');
  canvas = document.getElementById('anchorCanvas');
  loaderEl = document.getElementById('anchorLoader');
  loaderText = document.getElementById('anchorLoaderText');
  cta = document.getElementById('anchorCta');
  badge = document.getElementById('anchorBadge');
  if (!stage || !canvas) throw new Error('anchor-stage-missing');

  reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  language = document.documentElement.dataset.lang || 'en';

  initRenderer();
  resize();

  if (loaderEl) loaderEl.hidden = false;
  if (loaderText) loaderText.hidden = false;

  try {
    await loadModel();
  } catch (error) {
    cleanup();
    throw error;
  }

  ready = true;
  entranceStart = performance.now();
  stage.classList.add('has-anchor');
  canvas.hidden = false;
  if (loaderEl) loaderEl.hidden = true;
  if (badge) badge.hidden = false;
  resize();

  renderer.setAnimationLoop(tick);

  if (new URLSearchParams(location.search).has('anchorDebug')) {
    // Small inspection hook for development and automated checks.
    window.__onAnchor = {
      api,
      snapshot: () => ({
        ready,
        speaking,
        paused,
        gesture: gestureName,
        action: actionName,
        shot,
        studioMode,
        autoActions,
        rootX: +model?.position.x.toFixed(3),
        morphs: Object.fromEntries([...morphCurrent].map(([k, v]) => [k, +v.toFixed(3)])),
        arms: Object.fromEntries(
          ARM_BONES.map((name) => [name, currentDir[name]?.toArray().map((v) => +v.toFixed(3))])
        ),
        legs: Object.fromEntries(
          LEG_BONES.map((name) => [name, legDir[name]?.toArray().map((v) => +v.toFixed(3))])
        ),
        world: Object.fromEntries(
          [...ARM_BONES, ...LEG_BONES].map((name) => {
            const bone = bones[name];
            if (!bone) return [name, null];
            bone.getWorldQuaternion(tmpQuat);
            return [name, new THREE.Vector3(0, 1, 0).applyQuaternion(tmpQuat).normalize().toArray().map((v) => +v.toFixed(3))];
          })
        ),
        head: bones.Head?.quaternion.toArray().map((v) => +v.toFixed(4)),
        screen: Object.fromEntries(
          ['Head', 'LeftHand', 'RightHand', 'LeftFoot', 'RightFoot'].map((name) => {
            const bone = bones[name];
            if (!bone) return [name, null];
            bone.getWorldPosition(tmpVec).project(camera);
            return [name, { x: +tmpVec.x.toFixed(2), y: +tmpVec.y.toFixed(2) }];
          })
        ),
      }),
      hold: (name) => {
        const next = GESTURES.find((item) => item.name === name) || GESTURES[0];
        speaking = true;
        paused = false;
        activeGesture = next;
        gestureName = next.name;
        gestureMix = 1;
        gestureUntil = Infinity;
        nextGesture = Infinity;
      },
      release: () => {
        speaking = false;
        activeGesture = null;
        gestureName = '';
        gestureMix = 0;
        gestureUntil = 0;
        nextGesture = 0;
      },
    };
  }

  document.dispatchEvent(new CustomEvent('on:anchor-ready'));
  return api;
}

function initRenderer() {
  renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  scene = new THREE.Scene();
  scene.background = null;

  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);

  const hemi = new THREE.HemisphereLight(0xfff3df, 0x2a1d14, 1.05);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffe9c8, 2.35);
  key.position.set(2.1, 3.5, 3.3);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.55);
  fill.position.set(-3.2, 2.1, 2.3);
  scene.add(fill);

  const rim = new THREE.DirectionalLight(0xff7a4d, 1.8);
  rim.position.set(-1.7, 3.1, -3.1);
  scene.add(rim);

  const face = new THREE.PointLight(0xffd9b0, 0.9, 4.2, 2);
  face.position.set(0.2, 1.68, 1.15);
  scene.add(face);

  resizeObserver = new ResizeObserver(() => resize());
  resizeObserver.observe(stage);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) lastTime = performance.now();
  });

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible) lastTime = performance.now();
      },
      { threshold: 0.04 }
    );
    observer.observe(stage);
  }
}

async function loadModel() {
  // Optional studio environment. If this import fails the directional lights
  // still give a usable result.
  try {
    const { RoomEnvironment } = await import(
      'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/environments/RoomEnvironment.js/+esm'
    );
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  } catch {
    /* environment is a nice-to-have */
  }

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(MODEL_URL, (event) => {
    if (!loaderText || !event) return;
    if (event.lengthComputable && event.total) {
      const percent = Math.round((event.loaded / event.total) * 100);
      const base = loaderText.dataset.base || loaderText.textContent.replace(/\s+\d+%$/, '');
      loaderText.dataset.base = base;
      loaderText.textContent = `${base} ${percent}%`;
    }
  });

  model = gltf.scene;
  model.traverse((object) => {
    if (object.isBone) {
      bones[object.name] = object;
    }
    if (object.isMesh) {
      object.frustumCulled = false;
      object.castShadow = false;
      object.receiveShadow = false;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material) continue;
        if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
        if (material.emissiveMap) material.emissiveMap.colorSpace = THREE.SRGBColorSpace;
        material.envMapIntensity = 0.7;
        material.needsUpdate = true;
      }
      if (object.morphTargetDictionary && object.morphTargetInfluences) {
        for (const [name, index] of Object.entries(object.morphTargetDictionary)) {
          if (!morphEntries.has(name)) morphEntries.set(name, []);
          morphEntries.get(name).push({ mesh: object, index });
          object.morphTargetInfluences[index] = 0;
        }
      }
    }
  });

  scene.add(model);
  model.updateMatrixWorld(true);
  addGroundShadow();

  // Record the bind pose for every bone we animate.
  for (const name of [...TORSO_BONES, ...ARM_BONES, ...EYE_BONES, ...LEG_BONES]) {
    const bone = bones[name];
    if (!bone) continue;
    restLocal[name] = bone.quaternion.clone();
    bone.getWorldQuaternion(tmpQuat);
    restWorldQ[name] = tmpQuat.clone();
    restWorldDir[name] = new THREE.Vector3(0, 1, 0).applyQuaternion(tmpQuat).normalize();
  }

  for (const name of ARM_BONES) {
    currentDir[name] = restWorldDir[name]?.clone() || new THREE.Vector3(0, -1, 0);
  }
  for (const name of LEG_BONES) {
    legDir[name] = restWorldDir[name]?.clone() || new THREE.Vector3(0, -1, 0);
  }

  // Relax the fingers from the T-pose. The curl is static; the gesture system
  // only moves the wrist and arm bones.
  for (const name of FINGER_BONES) {
    const bone = bones[name];
    const rest = restQuat(name);
    if (!bone || !rest) continue;
    const isThumb = name.includes('Thumb');
    const joint = Number(name.slice(-1)) || 1;
    const curl = isThumb ? 0.06 : 0.1 + (joint === 2 ? 0.12 : joint === 3 ? 0.08 : 0.03);
    offsetBone(name, curl, 0, 0);
  }

  // A warm, camera-ready expression.
  setBaseMorphs();
}

function setBaseMorphs() {
  setMorph('mouthSmileLeft', 0.16);
  setMorph('mouthSmileRight', 0.16);
  setMorph('cheekSquintLeft', 0.05);
  setMorph('cheekSquintRight', 0.05);
  setMorph('browInnerUp', 0.05);
}

function addGroundShadow() {
  const size = 128;
  const canvasEl = document.createElement('canvas');
  canvasEl.width = size;
  canvasEl.height = size;
  const context = canvasEl.getContext('2d');
  if (!context) return;
  const gradient = context.createRadialGradient(
    size / 2, size / 2, size * 0.04,
    size / 2, size / 2, size * 0.5
  );
  gradient.addColorStop(0, 'rgba(0,0,0,0.62)');
  gradient.addColorStop(0.55, 'rgba(0,0,0,0.26)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    opacity: 0.9,
  });
  shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 0.95), material);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.012, 0.02);
  shadow.renderOrder = -1;
  scene.add(shadow);
}

function cleanup() {
  disposed = true;
  if (renderer) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
  }
  if (resizeObserver) resizeObserver.disconnect();
  if (loaderEl) loaderEl.hidden = true;
  if (canvas) canvas.hidden = true;
}

function resize() {
  if (!renderer || !camera || !stage) return;
  const width = Math.max(1, stage.clientWidth);
  const height = Math.max(1, stage.clientHeight);
  renderer.setSize(width, height, false);

  const aspect = width / height;
  camera.aspect = aspect;

  // Frame the anchor from the waist up by default. The studio page switches to
  // `medium` or `wide` for full-body shots.
  const framing = SHOTS[shot] || SHOTS.close;
  const vFov = THREE.MathUtils.degToRad(30);
  const visibleHeight = framing.height;
  const visibleWidth = framing.width;
  const distHeight = (visibleHeight / 2) / Math.tan(vFov / 2);
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  const distWidth = (visibleWidth / 2) / Math.tan(hFov / 2);
  const distance = Math.max(distHeight, distWidth);

  camera.position.set(0, framing.cameraY, distance);
  camera.lookAt(0, framing.lookY, 0);
  camera.updateProjectionMatrix();
}

/* --------------------------------------------------------------------------
   Morph targets
   -------------------------------------------------------------------------- */

function setMorph(name, value) {
  morphTarget.set(name, clamp(value, 0, 1));
}

function updateMorphs(dt) {
  for (const [name, target] of morphTarget) {
    const speed = MORPH_SPEED[name] || 12;
    const current = morphCurrent.get(name) || 0;
    const next = current + (target - current) * (1 - Math.exp(-speed * dt));
    morphCurrent.set(name, next);
    const entries = morphEntries.get(name);
    if (!entries) continue;
    for (const { mesh, index } of entries) {
      mesh.morphTargetInfluences[index] = next;
    }
  }
}

function updateMouth(dt) {
  let viseme = VISEMES.rest;
  if (timeline && (speaking || paused)) {
    const elapsed = paused
      ? (pausedAt - timelineStart) / 1000
      : (performance.now() - timelineStart) / 1000;
    const frames = timeline.frames;
    if (elapsed <= timeline.duration + 0.18) {
      // Small pointer cache; the timeline is monotonic.
      let low = 0;
      let high = frames.length - 1;
      while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (frames[mid].start <= elapsed) low = mid;
        else high = mid - 1;
      }
      viseme = VISEMES[frames[low].viseme] || VISEMES.rest;
    }
  }

  const jitter = speaking && !paused ? Math.sin(performance.now() * 0.023) * 0.012 : 0;
  for (const key of MOUTH_KEYS) {
    const base = viseme[key] || 0;
    setMorph(key, key === 'jawOpen' ? base + jitter : base);
  }
}

/* --------------------------------------------------------------------------
   Lip-sync timeline
   -------------------------------------------------------------------------- */

/* Dependent vowel signs (matras) live in the same block as their script's
   independent vowels. Matching them by code point avoids hand-copying glyphs
   and keeps the visemes correct for every Indic script we ship. */
function dependentVowel(ch) {
  const cp = ch.codePointAt(0);

  if (cp >= 0x0bbe && cp <= 0x0bcc) {
    // Tamil
    if (cp === 0x0bbe) return 'open';
    if (cp <= 0x0bc0 || (cp >= 0x0bc6 && cp <= 0x0bc8)) return 'wide';
    return 'round';
  }
  if (cp >= 0x093e && cp <= 0x094c) {
    // Devanagari
    if (cp === 0x093e) return 'open';
    if (cp === 0x093f || cp === 0x0940 || cp === 0x0947 || cp === 0x0948) return 'wide';
    return 'round';
  }
  if (cp >= 0x0c3e && cp <= 0x0c4c) {
    // Telugu
    if (cp === 0x0c3e) return 'open';
    if (cp === 0x0c3f || cp === 0x0c40 || cp === 0x0c46 || cp === 0x0c47 || cp === 0x0c48) return 'wide';
    return 'round';
  }
  if (cp >= 0x0d3e && cp <= 0x0d4c) {
    // Malayalam
    if (cp === 0x0d3e) return 'open';
    if (cp === 0x0d3f || cp === 0x0d40 || cp === 0x0d46 || cp === 0x0d47 || cp === 0x0d48) return 'wide';
    return 'round';
  }
  if (cp >= 0x0cbe && cp <= 0x0ccc) {
    // Kannada
    if (cp === 0x0cbe) return 'open';
    if (cp === 0x0cbf || cp === 0x0cc0 || cp === 0x0cc6 || cp === 0x0cc7 || cp === 0x0cc8) return 'wide';
    return 'round';
  }
  if (cp >= 0x09be && cp <= 0x09cc) {
    // Bengali
    if (cp === 0x09be) return 'open';
    if (cp === 0x09bf || cp === 0x09c0 || cp === 0x09c7 || cp === 0x09c8) return 'wide';
    return 'round';
  }
  return null;
}

function visemeFor(ch) {
  if (!ch) return 'rest';
  if (/\s/.test(ch)) return 'rest';
  if (/[.,;:!?…—–-]/.test(ch)) return 'rest';
  const lower = ch.toLowerCase();
  if (CLOSED_CHARS.has(lower) || CLOSED_CHARS.has(ch)) return 'closed';
  if (ROUND_CHARS.has(lower) || ROUND_CHARS.has(ch)) return 'round';
  if (WIDE_CHARS.has(lower) || WIDE_CHARS.has(ch)) return 'wide';
  if (OPEN_CHARS.has(lower) || OPEN_CHARS.has(ch)) return 'open';
  if (FRICATIVE_CHARS.has(lower) || FRICATIVE_CHARS.has(ch)) return 'fricative';
  return dependentVowel(ch) || 'consonant';
}

function charsPerSecond(code) {
  const registry = globalThis.ON_LANGUAGES;
  const value = registry?.[code]?.charsPerSecond;
  return Number.isFinite(value) && value > 0 ? value : 11;
}

function buildTimeline(text, code, rate) {
  const perChar = 1 / Math.max(4, charsPerSecond(code) * Math.max(0.5, rate || 1));
  const frames = [];
  let start = 0;
  for (const ch of Array.from(text || '')) {
    const viseme = visemeFor(ch);
    const hold = /\s/.test(ch) ? 0.55 : /[.,;:!?…—–-]/.test(ch) ? 2.4 : 1;
    frames.push({ start, viseme });
    start += perChar * hold;
  }
  return { frames, duration: start, perChar };
}

function currentTimelineIndex() {
  if (!timeline) return 0;
  const elapsed = paused
    ? (pausedAt - timelineStart) / 1000
    : (performance.now() - timelineStart) / 1000;
  const frames = timeline.frames;
  let low = 0;
  let high = frames.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (frames[mid].start <= elapsed) low = mid;
    else high = mid - 1;
  }
  return low;
}

/* --------------------------------------------------------------------------
   Animation
   -------------------------------------------------------------------------- */

function tick(now) {
  if (!renderer || disposed) return;
  const dt = lastTime ? Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000)) : 0.016;
  lastTime = now;

  if (!visible || document.hidden) return;

  const time = now / 1000;
  updateAction(time, dt);
  updateFace(time, dt);
  updateBody(time, dt);
  updateGestures(time, dt);
  updateLegs(time, dt);
  applyPose();

  let entranceY = 0;
  if (entranceStart) {
    const p = clamp((now - entranceStart) / 850, 0, 1);
    const ease = 1 - Math.pow(1 - p, 3);
    entranceY = -0.05 * (1 - ease);
    model.scale.setScalar(0.975 + 0.025 * ease);
    if (p >= 1) entranceStart = 0;
  }

  const loco = actionLoco();
  const bob = loco
    ? (loco.mode === 'run' ? 0.035 : 0.016) * Math.abs(Math.sin(time * (loco.mode === 'run' ? 8.2 : 4.4)))
    : 0;
  model.position.y = entranceY + bob;
  if (shadow) shadow.position.x = model.position.x;

  updateMorphs(dt);
  renderer.render(scene, camera);
}

/* --------------------------------------------------------------------------
   Actions and locomotion
   -------------------------------------------------------------------------- */

function actionLoco() {
  return action && action.type === 'loco' ? action : null;
}

function startAction(name, options = {}) {
  const definition = ACTIONS[name];
  if (!definition || !ready) return false;

  action = { ...definition, name };
  actionName = name;
  actionStart = performance.now() / 1000;
  actionDuration = Math.max(0.4, options.duration || definition.duration || 2);

  if (definition.type === 'loco') {
    // `walkIn`/`runIn` have a non-zero `fromX` so the presenter enters from
    // off-screen. `walkOut`/`runOut` start from wherever the presenter stands.
    const enterFrom = !definition.inPlace
      && Number.isFinite(definition.fromX)
      && definition.fromX !== 0;
    if (enterFrom) model.position.x = definition.fromX;
    actionFromX = model.position.x;
    actionToX = definition.inPlace ? model.position.x : definition.toX;
    rootX = actionToX;
    activeGesture = null;
    gestureMix = 0;
    gestureUntil = 0;
    nextGesture = 0;
  } else {
    // Pose actions always return to the presenter's mark (x = 0), so an
    // interrupted walk cannot leave the anchor stranded off-centre.
    rootX = 0;
    const gesture = GESTURES.find((item) => item.name === definition.gesture) || null;
    action.gestureObj = gesture;
    activeGesture = gesture;
    gestureName = gesture?.name || name;
    gestureMix = 1;
    gestureUntil = Infinity;
    nextGesture = Infinity;
  }
  return true;
}

function endAction() {
  if (!action) return;
  const wasPose = action.type === 'pose';
  action = null;
  actionName = '';
  if (wasPose) {
    activeGesture = null;
    gestureMix = 0;
    gestureUntil = 0;
    nextGesture = 0;
  }
}

function scheduleAutoAction(time) {
  const poses = [
    'present', 'point', 'pointLeft', 'weigh', 'explain', 'chop',
    'wave', 'waveLeft', 'sporty', 'stretch',
  ];
  const moves = ['walk', 'run'];
  // While the anchor is reading, keep the lower body planted; between stories,
  // let the presenter walk or jog on the spot. (walkIn/runIn are reserved for
  // the broadcast open and manual controls so the presenter never teleports.)
  const pool = speaking && !paused ? poses : [...poses, ...moves, ...moves];
  const name = pool[Math.floor(Math.random() * pool.length)];
  startAction(name);
  nextAutoAction = time + 20 + Math.random() * 24;
}

function updateAction(time, dt) {
  if (action) {
    const progress = clamp((time - actionStart) / actionDuration, 0, 1);
    if (action.type === 'loco') {
      const eased = progress * progress * (3 - 2 * progress);
      model.position.x = actionFromX + (actionToX - actionFromX) * eased;
    } else {
      // Glide back to the mark while a pose plays.
      model.position.x = damp(model.position.x, rootX, 3.2, dt);
    }
    if (progress >= 1) endAction();
    return;
  }

  model.position.x = damp(model.position.x, rootX, 6, dt);
  // Never cut a manual or story-transition action short; wait until the
  // presenter is back in an idle pose before scheduling the next random one.
  if (studioMode && autoActions && ready && !entranceStart && !action && time > nextAutoAction) {
    scheduleAutoAction(time);
  }
}

function updateLegs(time, dt) {
  const loco = actionLoco();
  const run = loco?.mode === 'run';
  const speed = run ? 8.2 : 4.4;
  const swingAmp = run ? 0.62 : 0.36;
  const kneeAmp = run ? 1.05 : 0.5;
  const lerpSpeed = loco ? 18 : 6;
  const blend = 1 - Math.exp(-lerpSpeed * dt);
  const setLeg = (name, target) => {
    const current = legDir[name];
    if (current && target) current.lerp(target, blend).normalize();
  };

  for (const side of ['Left', 'Right']) {
    const sign = side === 'Left' ? 1 : -1;
    const phase = time * speed + (side === 'Right' ? Math.PI : 0);

    if (loco) {
      const swing = Math.sin(phase) * swingAmp;
      const knee = (0.5 - 0.5 * Math.cos(phase + 0.7)) * kneeAmp + 0.06;
      const shinAngle = swing - knee;
      const footPitch = Math.sin(phase + 0.9) * 0.22;

      setLeg(`${side}UpLeg`, tmpVec3.set(sign * 0.05, -Math.cos(swing), Math.sin(swing)).normalize());
      setLeg(`${side}Leg`, tmpVec3.set(sign * 0.05, -Math.cos(shinAngle), Math.sin(shinAngle)).normalize());
      setLeg(`${side}Foot`, tmpVec3.set(sign * 0.03, -0.22 - footPitch, 1).normalize());
    } else {
      setLeg(`${side}UpLeg`, restWorldDir[`${side}UpLeg`]);
      setLeg(`${side}Leg`, restWorldDir[`${side}Leg`]);
      setLeg(`${side}Foot`, restWorldDir[`${side}Foot`]);
    }
  }
}

function updateFace(time, dt) {
  // Blink every few seconds.
  if (blinkAt < 0 && time > nextBlink) {
    blinkAt = time;
    nextBlink = time + 2.6 + Math.random() * 3.8;
  }
  let blink = 0;
  if (blinkAt >= 0) {
    const p = (time - blinkAt) / 0.17;
    if (p >= 1) blinkAt = -1;
    else blink = p < 0.5 ? p * 2 : (1 - p) * 2;
  }
  setMorph('eyeBlinkLeft', blink);
  setMorph('eyeBlinkRight', blink);

  // Eye saccades. While speaking the anchor keeps returning to the camera.
  if (time > nextGlance) {
    nextGlance = time + 1.8 + Math.random() * 3.2;
    const range = speaking ? 0.035 : 0.075;
    glanceTarget = {
      x: (Math.random() - 0.5) * range,
      y: (Math.random() - 0.5) * (speaking ? 0.07 : 0.16),
    };
  }
  glance.x = damp(glance.x, glanceTarget.x, 3.4, dt);
  glance.y = damp(glance.y, glanceTarget.y, 3.4, dt);

  const brow = speaking ? 0.12 : 0.06;
  setMorph('browInnerUp', brow + emphasis * 0.12);
  setMorph('browOuterUpLeft', emphasis * 0.08);
  setMorph('browOuterUpRight', emphasis * 0.08);

  const smile = 0.15 + (speaking ? 0.02 : 0.03);
  setMorph('mouthSmileLeft', smile);
  setMorph('mouthSmileRight', smile);
  setMorph('cheekSquintLeft', smile * 0.32);
  setMorph('cheekSquintRight', smile * 0.32);

  updateMouth(dt);

  if (emphasis > 0) emphasis = Math.max(0, emphasis - dt * 2.4);
}

function updateBody(time, dt) {
  const breath = Math.sin(time * 1.15) * (reducedMotion ? 0.003 : 0.008);
  const sway = Math.sin(time * 0.47) * (reducedMotion ? 0.002 : 0.008);
  const loco = actionLoco();
  const runLean = loco ? (loco.mode === 'run' ? 0.15 : 0.05) : 0;
  const stride = loco
    ? Math.sin(time * (loco.mode === 'run' ? 8.2 : 4.4)) * (loco.mode === 'run' ? 0.05 : 0.03)
    : 0;

  const speakLean = speaking && !paused ? 0.018 : 0;
  const nod = speaking && !paused
    ? Math.sin(time * 2.3) * 0.012 + emphasis * 0.035
    : Math.sin(time * 0.8) * 0.008;

  offsetBone('Hips', 0, stride, sway * 0.35);
  offsetBone('Spine', 0.006 + speakLean + runLean + breath * 0.4, sway * 0.5 - stride * 0.6, -sway * 0.25);
  offsetBone('Spine1', 0.004 + runLean * 0.5 + breath, sway * 0.25 - stride * 0.4, 0);
  offsetBone('Spine2', 0.003 + runLean * 0.35 + breath * 0.5, sway * 0.2 - stride * 0.3, 0);

  // Distribute the head look across the neck so the motion stays soft.
  const yaw = glance.y * 0.35 + (speaking ? Math.sin(time * 0.63) * 0.012 : 0);
  const pitch = glance.x * 0.4 + nod;
  const roll = Math.sin(time * 0.55) * 0.012;

  offsetBone('Neck', pitch * 0.3, yaw * 0.3, roll * 0.3);
  offsetBone('Neck1', pitch * 0.25, yaw * 0.25, roll * 0.3);
  offsetBone('Neck2', pitch * 0.15, yaw * 0.15, roll * 0.2);
  offsetBone('Head', pitch * 0.3, yaw * 0.3, roll * 0.2);

  // Eyes track slightly further than the head, then settle back.
  const eyeYaw = glance.y * 1.6;
  const eyePitch = -glance.x * 1.4;
  offsetBone('LeftEye', eyePitch, eyeYaw, 0);
  offsetBone('RightEye', eyePitch, eyeYaw, 0);
}

function updateGestures(time, dt) {
  const loco = actionLoco();
  const poseGesture = action && action.type === 'pose' ? action.gestureObj : null;
  // Visitors who ask for reduced motion still get a presenter, just a calmer
  // one: smaller gestures and no idle sway.
  const amplitude = reducedMotion ? 0.5 : 1;

  if (loco) {
    activeGesture = null;
    gestureMix = 0;
    const run = loco.mode === 'run';
    const speed = run ? 8.2 : 4.4;
    const swingAmp = run ? 0.9 : 0.45;
    for (const name of ARM_BONES) {
      const left = name.startsWith('Left');
      const side = left ? 1 : -1;
      const phase = time * speed + (left ? 0 : Math.PI);
      const swing = Math.sin(phase) * swingAmp;
      if (name.endsWith('Shoulder')) {
        tmpVec.set(side * 0.96, -0.2, 0.05);
      } else if (name.endsWith('Arm')) {
        tmpVec.set(side * (run ? 0.34 : 0.3), run ? -0.74 : -0.92, -swing);
      } else if (name.endsWith('ForeArm')) {
        tmpVec.set(
          side * 0.12,
          run ? -0.16 : -0.82,
          run ? 0.72 - swing * 0.3 : 0.28 - swing * 0.4
        );
      } else {
        tmpVec.set(
          side * 0.05,
          run ? -0.06 : -0.72,
          run ? 0.94 - swing * 0.25 : 0.4 - swing * 0.3
        );
      }
      tmpVec.normalize();
      const current = currentDir[name];
      current.lerp(tmpVec, 1 - Math.exp(-(name.endsWith('Hand') ? 10 : 7) * dt)).normalize();
    }
    return;
  }

  const canGesture = speaking && !paused;
  if (poseGesture) {
    activeGesture = poseGesture;
    gestureMix = 1;
  } else if (canGesture) {
    if (time > nextGesture) {
      activeGesture = SPEECH_GESTURES[Math.floor(Math.random() * SPEECH_GESTURES.length)];
      gestureName = activeGesture.name;
      gestureMix = 1;
      gestureUntil = time + 1.35 + Math.random() * 1.1;
      nextGesture = gestureUntil + 1.1 + Math.random() * 2.2;
    }
    if (time > gestureUntil && activeGesture) {
      activeGesture = null;
      gestureMix = 0;
    }
  } else {
    activeGesture = null;
    gestureMix = 0;
  }

  const mix = damp(gestureMix, activeGesture ? amplitude : 0, 6, dt);
  gestureMix = mix;

  for (const name of ARM_BONES) {
    const base = BASE_DIRS[name];
    if (!base) continue;

    let target = tmpVec.copy(base);
    if (activeGesture && activeGesture[name]) {
      target.lerp(tmpVec2.set(...activeGesture[name]).normalize(), mix);
    }

    // A little hand travel makes the greeting and celebration read as motion.
    const waveSide =
      activeGesture?.name === 'waveRight' ? 'Right'
        : activeGesture?.name === 'waveLeft' ? 'Left'
          : '';
    if (waveSide && (name === `${waveSide}Hand` || name === `${waveSide}ForeArm`)) {
      const amount = name.endsWith('Hand') ? 0.22 : 0.07;
      target.x += Math.sin(time * 10.5) * amount * mix;
      target.normalize();
    }
    if (activeGesture?.name === 'sporty' && (name === 'LeftHand' || name === 'RightHand')) {
      target.y += Math.sin(time * 8.5) * 0.05 * mix;
      target.normalize();
    }

    // A small emphasis lift keeps the hands alive between gestures.
    if ((name === 'LeftForeArm' || name === 'RightForeArm' || name === 'LeftHand' || name === 'RightHand') && emphasis > 0) {
      target.y += emphasis * 0.05;
      target.z += emphasis * 0.02;
      target.normalize();
    }

    if (!reducedMotion) {
      const wobble = Math.sin(time * 1.6 + name.length) * 0.008;
      target.x += wobble;
      target.normalize();
    }

    const current = currentDir[name];
    current.lerp(target, 1 - Math.exp(-(name.endsWith('Hand') ? 8 : 5.5) * dt));
    current.normalize();
  }
}

function applyPose() {
  for (const name of ARM_BONES) {
    aimBone(name, currentDir[name]);
  }
  for (const name of LEG_BONES) {
    aimBone(name, legDir[name]);
  }
}

/* --------------------------------------------------------------------------
   Public playback API
   -------------------------------------------------------------------------- */

export function startChunk({ text, lang, rate } = {}) {
  if (!ready) return;
  language = lang || language;
  speaking = true;
  paused = false;
  timeline = buildTimeline(text, language, rate);
  timelineStart = performance.now();
  pausedAt = 0;
  emphasis = 1;
  if (stage) stage.classList.add('is-speaking');
  if (cta) cta.hidden = true;
  if (!nextGesture) nextGesture = performance.now() / 1000 + 0.8;
}

export function syncChar(charIndex) {
  if (!timeline || !Number.isFinite(charIndex) || charIndex < 0) return;
  const frames = timeline.frames;
  if (!frames.length) return;
  const index = Math.min(Math.floor(charIndex), frames.length - 1);
  const targetStart = performance.now() - frames[index].start * 1000;
  if (Math.abs(targetStart - timelineStart) > 220) timelineStart = targetStart;
  emphasis = Math.max(emphasis, 0.7);
}

export function syncProgress(ratio) {
  if (!timeline || !Number.isFinite(ratio)) return;
  const frames = timeline.frames;
  if (!frames.length) return;
  const index = clamp(Math.floor(ratio * frames.length), 0, frames.length - 1);
  const targetStart = performance.now() - frames[index].start * 1000;
  if (Math.abs(targetStart - timelineStart) > 400) timelineStart = targetStart;
}

export function finishChunk() {
  if (!ready) return;
  speaking = false;
  paused = false;
  timeline = null;
  if (stage) stage.classList.remove('is-speaking');
}

export function pause() {
  if (!ready || !speaking) return;
  paused = true;
  pausedAt = performance.now();
  if (stage) stage.classList.remove('is-speaking');
}

export function resume() {
  if (!ready || !paused) return;
  const delta = performance.now() - pausedAt;
  timelineStart += delta;
  paused = false;
  pausedAt = 0;
  if (stage) stage.classList.add('is-speaking');
}

export function stop() {
  if (!ready) return;
  speaking = false;
  paused = false;
  timeline = null;
  pausedAt = 0;
  activeGesture = null;
  gestureMix = 0;
  gestureUntil = 0;
  nextGesture = 0;
  endAction();
  rootX = model.position.x;
  if (stage) stage.classList.remove('is-speaking');
}

export function playAction(name, options = {}) {
  return startAction(name, options);
}

export function setShot(name) {
  if (!SHOTS[name]) return;
  shot = name;
  resize();
}

export function setStudioMode(enabled) {
  studioMode = Boolean(enabled);
}

export function setAutoActions(enabled) {
  autoActions = Boolean(enabled);
  if (autoActions) nextAutoAction = performance.now() / 1000 + 6;
}

export function setGreenScreen(enabled) {
  // The soft floor shadow reads as a dark smudge on a chroma-key background.
  if (shadow) shadow.visible = !enabled;
}

export function resetPosition() {
  if (!ready) return;
  model.position.x = 0;
  rootX = 0;
}

export function getShot() {
  return shot;
}

export function getAction() {
  return actionName;
}

export function setLanguage(code) {
  if (code) language = code;
}

export function showCta(show = true) {
  if (cta) cta.hidden = !show;
}

export function isReady() {
  return ready;
}

const api = {
  mount: mountAnchor,
  startChunk,
  syncChar,
  syncProgress,
  finishChunk,
  pause,
  resume,
  stop,
  playAction,
  setShot,
  setStudioMode,
  setAutoActions,
  setGreenScreen,
  resetPosition,
  getShot,
  getAction,
  setLanguage,
  showCta,
  isReady,
  get ready() {
    return ready;
  },
};

export default api;
