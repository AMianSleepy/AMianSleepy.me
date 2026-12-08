import * as THREE from './vendor/three-bundle.js';
import { OrbitControls } from './vendor/three-bundle.js';
import { ChristmasAudio } from './audio.js';
import {
  AirGestureController,
  GESTURE_MODEL_HINT_DELAY_MS,
  MOBILE_VIEWPORT_WIDTH,
  getGestureEnvironmentError
} from './gesture.js';
import { FireworkShowManager } from './fireworks.js';

const THEMES = {
  gold: {
    label: '暖金',
    bgMeta: '#040711',
    treeLow: new THREE.Color('#189b62'),
    treeMid: new THREE.Color('#ebb44d'),
    treeTip: new THREE.Color('#fff1d2'),
    ornamentA: new THREE.Color('#ff4d66'),
    ornamentB: new THREE.Color('#ffd166'),
    ornamentC: new THREE.Color('#fff4db'),
    ribbon: new THREE.Color('#ffe8ad'),
    star: new THREE.Color('#ffec9e'),
    ring: new THREE.Color('#f7c96e'),
    snow: new THREE.Color('#ffffff')
  },
  aurora: {
    label: '极光',
    bgMeta: '#020814',
    treeLow: new THREE.Color('#0b425e'),
    treeMid: new THREE.Color('#22b8cf'),
    treeTip: new THREE.Color('#e0f7ff'),
    ornamentA: new THREE.Color('#6ee7f9'),
    ornamentB: new THREE.Color('#a78bfa'),
    ornamentC: new THREE.Color('#f0fdfa'),
    ribbon: new THREE.Color('#e0f2fe'),
    star: new THREE.Color('#bae6fd'),
    ring: new THREE.Color('#38bdf8'),
    snow: new THREE.Color('#e0f2fe')
  },
  nebula: {
    label: '星云',
    bgMeta: '#090414',
    treeLow: new THREE.Color('#4c1d95'),
    treeMid: new THREE.Color('#e25597'),
    treeTip: new THREE.Color('#fff0f6'),
    ornamentA: new THREE.Color('#fb7185'),
    ornamentB: new THREE.Color('#c084fc'),
    ornamentC: new THREE.Color('#fef3c7'),
    ribbon: new THREE.Color('#fde68a'),
    star: new THREE.Color('#fbcfe8'),
    ring: new THREE.Color('#e879f9'),
    snow: new THREE.Color('#fdf2f8')
  }
};

const THEME_ORDER = ['gold', 'aurora', 'nebula'];

const DEFAULT_CARD = {
  to: '',
  from: 'AMian',
  theme: 'gold'
};

const TOAST_DURATION_MS = 5000;
const MODEL_LOADING_HINT_SUFFIX = '正在下载手势模型（约 22MB），请稍候';

// DOM References
const canvas = document.getElementById('scene-canvas');
const artDock = document.getElementById('art-dock');
const artGreeting = document.getElementById('art-greeting');
const btnArtToggle = document.getElementById('btn-art-toggle');
const artToggleText = document.getElementById('art-toggle-text');
const artToEl = document.getElementById('art-to');
const artFromEl = document.getElementById('art-from');

const topBar = document.getElementById('top-bar');
const btnMusic = document.getElementById('btn-music');
const musicIcon = document.getElementById('music-icon');
const musicLabel = document.getElementById('music-label');
const btnTheme = document.getElementById('btn-theme');
const themeLabel = document.getElementById('theme-label');
const btnGesture = document.getElementById('btn-gesture');
const gestureLabel = document.getElementById('gesture-label');
const gestureHud = document.getElementById('gesture-hud');
const gesturePill = document.getElementById('gesture-pill');
const btnGestureHelp = document.getElementById('btn-gesture-help');
const gestureLegend = document.getElementById('gesture-legend');
const gestureSkeleton = document.getElementById('gesture-skeleton');
const gestureStageEmpty = document.getElementById('gesture-stage-empty');
const gestureTipItems = document.querySelectorAll('.gesture-tip-item[data-gesture]');
const btnFullscreen = document.getElementById('btn-fullscreen');
const btnExitImmersive = document.getElementById('btn-exit-immersive');
const btnCustomize = document.getElementById('btn-customize');

const customModal = document.getElementById('custom-modal');
const btnModalClose = document.getElementById('btn-modal-close');
const customForm = document.getElementById('custom-form');
const inputTo = document.getElementById('input-to');
const inputFrom = document.getElementById('input-from');
const inputTheme = document.getElementById('input-theme');
const shareUrlOutput = document.getElementById('share-url-output');
const copyStatusEl = document.getElementById('copy-status');
const btnTestNewTab = document.getElementById('btn-test-new-tab');
const btnPreviewApply = document.getElementById('btn-preview-apply');
const toastEl = document.getElementById('toast');
const audioHintPill = document.getElementById('audio-hint-pill');
const bootLoader = document.getElementById('boot-loader');
const fallbackEl = document.getElementById('webgl-fallback');

const audio = new ChristmasAudio();

let currentCard = { ...DEFAULT_CARD };
let toastTimer = null;
let gestureModelHintTimer = null;
let isRevealed = false;
let growProgress = 0; // 0 = dark night before growth, 1 = full tree woven upward
let gatherProgress = 1; // 1 = assembled tree, 0.24 = open-palm gesture stardust scatter
let gatherTarget = 1;
let revealStartPerf = 0;
let starBurstFired = false;
let finaleRevealed = false;
let cameraChoreoActive = false;
let userTookCameraControl = false;
let userMutedAudio = false;
let wasPlayingBeforeHide = false;

const GATHER_DURATION_SEC = 6.8;
const STAR_IGNITE_SEC = 6.35;
const FINALE_REVEAL_SEC = 6.8;
const CAMERA_GLIDE_SEC = 7.0;

function showToast(text) {
  if (!toastEl) return;
  toastEl.textContent = text;
  toastEl.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, TOAST_DURATION_MS);
}

function clearGestureModelHintTimer() {
  if (gestureModelHintTimer) {
    clearTimeout(gestureModelHintTimer);
    gestureModelHintTimer = null;
  }
}

function showGestureError(text) {
  clearGestureModelHintTimer();
  document.body.classList.add('has-gesture');
  if (gestureHud) {
    gestureHud.hidden = false;
    gestureHud.classList.remove('is-loading');
    gestureHud.classList.remove('is-collapsed');
    gestureHud.classList.add('is-error');
  }
  if (gesturePill) gesturePill.textContent = text;
  if (gestureLabel) gestureLabel.textContent = '手势';
  if (btnGesture) {
    btnGesture.disabled = false;
    btnGesture.setAttribute('aria-pressed', 'false');
    btnGesture.setAttribute('aria-busy', 'false');
    btnGesture.classList.remove('is-active');
  }
}

function loadParamsFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const to = (params.get('to') || '').trim().slice(0, 40);
  const from = (params.get('from') || '').trim().slice(0, 30);
  const theme = params.get('theme') || 'gold';
  const hideParam = (params.get('hide') || '').toLowerCase();
  const hideCustomize = Boolean(to || from) || hideParam === '1' || hideParam === 'true' || params.get('clean') === '1';

  currentCard = {
    to,
    from: from || DEFAULT_CARD.from,
    theme: THEMES[theme] ? theme : 'gold'
  };

  setCustomizeButtonHidden(hideCustomize);
}

function setCustomizeButtonHidden(hidden) {
  if (btnCustomize) btnCustomize.hidden = hidden;
}

function renderCardContent() {
  if (currentCard.to) {
    artToEl.textContent = `Dear ${currentCard.to},`;
    artToEl.hidden = false;
  } else {
    artToEl.hidden = true;
  }

  artFromEl.textContent = `— ${currentCard.from || DEFAULT_CARD.from}`;
}

function updateMusicUi(playing) {
  btnMusic.setAttribute('aria-pressed', String(playing));
  btnMusic.classList.toggle('is-active', playing);
  musicIcon.classList.toggle('muted', !playing);
  if (playing) {
    musicLabel.textContent = '音乐开';
    if (audioHintPill) audioHintPill.hidden = true;
  } else if (userMutedAudio) {
    musicLabel.textContent = '静音';
    if (audioHintPill) audioHintPill.hidden = true;
  } else {
    musicLabel.textContent = '开音效';
    if (audioHintPill) audioHintPill.hidden = false;
  }
}

function getViewportSize() {
  const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || canvas.clientWidth || 390);
  const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || canvas.clientHeight || 844);
  return { w, h };
}

// ---------- Three.js Scene Setup ----------
function createRendererSafe() {
  const attempts = [
    { canvas, antialias: true, alpha: true, powerPreference: 'high-performance' },
    { canvas, antialias: false, alpha: true }
  ];
  for (const opts of attempts) {
    try {
      const r = new THREE.WebGLRenderer(opts);
      if (r && r.getContext()) return r;
    } catch {
      // Try next fallback configuration
    }
  }
  return null;
}

const renderer = createRendererSafe();
if (bootLoader) bootLoader.hidden = true;
if (!renderer) {
  if (fallbackEl) fallbackEl.hidden = false;
  if (topBar) topBar.classList.remove('is-cinematic-hidden');
  artDock.hidden = false;
  artDock.classList.add('is-revealed');
  throw new Error('WebGL not supported');
}
if (fallbackEl) fallbackEl.hidden = true;

canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
});

const initialView = getViewportSize();
let lastViewportW = initialView.w;
let lastViewportH = initialView.h;

const isMobileViewport = () => getViewportSize().w < MOBILE_VIEWPORT_WIDTH;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(initialView.w, initialView.h, false);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(48, initialView.w / initialView.h, 0.1, 120);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.enablePan = false;
controls.minDistance = 2.8;
controls.maxDistance = 20.0;
controls.minPolarAngle = Math.PI * 0.18;
controls.maxPolarAngle = Math.PI * 0.58;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.32;

const cameraBaseTarget = new THREE.Vector3(0, 0.24, 0);
const cameraFinalPos = new THREE.Vector3(0, 0.65, 9.2);
const cameraStartPos = new THREE.Vector3(-1.8, 0.78, 11.4);
let cameraFinalRadius = 9.2;
let cameraStartRadius = 11.4;
const CAMERA_START_AZIMUTH = -0.16;

controls.addEventListener('start', () => {
  userTookCameraControl = true;
  cameraChoreoActive = false;
  controls.autoRotate = true;
});

function computeCameraStartFromFinal() {
  cameraFinalRadius = cameraFinalPos.z;
  cameraStartRadius = cameraFinalRadius * 1.24;
  cameraStartPos.set(
    Math.sin(CAMERA_START_AZIMUTH) * cameraStartRadius,
    cameraFinalPos.y + 0.12,
    Math.cos(CAMERA_START_AZIMUTH) * cameraStartRadius
  );
}

function applyResponsiveCamera(resetPosition = false) {
  const { w, h } = getViewportSize();
  const aspect = w / h;
  camera.aspect = aspect;

  // Keep orbit target strictly on the tree's central axis (x = 0) so rotation never wobbles!
  if (aspect < 0.78) {
    camera.clearViewOffset();
    // Leave generous top clearance below the toolbar on mobile & WeChat webviews
    cameraBaseTarget.set(0, 0.08, 0);
    cameraFinalPos.set(0, 0.72, 12.2);
  } else if (w >= 960) {
    // Shift rendered projection gently right so tree & left typography stay balanced without wide void
    camera.setViewOffset(w, h, -w * 0.082, 0, w, h);
    cameraBaseTarget.set(0, 0.24, 0);
    cameraFinalPos.set(0, 0.65, 9.2);
  } else {
    camera.clearViewOffset();
    cameraBaseTarget.set(0, 0.2, 0);
    cameraFinalPos.set(0, 0.68, 9.0);
  }

  computeCameraStartFromFinal();
  controls.target.copy(cameraBaseTarget);
  if (resetPosition) {
    camera.position.copy(isRevealed ? cameraFinalPos : cameraStartPos);
  }
  camera.updateProjectionMatrix();
  controls.update();
}

applyResponsiveCamera(true);

// Shared Shader Uniforms
const sharedUniforms = {
  uTime: { value: 0 },
  uGrow: { value: 0 },
  uGather: { value: 1 },
  uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
  uPulseTime: { value: -10 },
  uPulseOrigin: { value: new THREE.Vector3(0, 0.5, 0) },
  uTreeLow: { value: THEMES.gold.treeLow.clone() },
  uTreeMid: { value: THEMES.gold.treeMid.clone() },
  uTreeTip: { value: THEMES.gold.treeTip.clone() },
  uOrnA: { value: THEMES.gold.ornamentA.clone() },
  uOrnB: { value: THEMES.gold.ornamentB.clone() },
  uOrnC: { value: THEMES.gold.ornamentC.clone() },
  uRibbon: { value: THEMES.gold.ribbon.clone() },
  uStar: { value: THEMES.gold.star.clone() },
  uRing: { value: THEMES.gold.ring.clone() },
  uSnow: { value: THEMES.gold.snow.clone() }
};

function applyTheme(themeKey, animate = false) {
  const t = THEMES[themeKey] || THEMES.gold;
  currentCard.theme = THEMES[themeKey] ? themeKey : 'gold';
  document.body.setAttribute('data-theme', currentCard.theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', t.bgMeta);
  themeLabel.textContent = t.label;
  if (inputTheme) inputTheme.value = currentCard.theme;

  if (!animate) {
    sharedUniforms.uTreeLow.value.copy(t.treeLow);
    sharedUniforms.uTreeMid.value.copy(t.treeMid);
    sharedUniforms.uTreeTip.value.copy(t.treeTip);
    sharedUniforms.uOrnA.value.copy(t.ornamentA);
    sharedUniforms.uOrnB.value.copy(t.ornamentB);
    sharedUniforms.uOrnC.value.copy(t.ornamentC);
    sharedUniforms.uRibbon.value.copy(t.ribbon);
    sharedUniforms.uStar.value.copy(t.star);
    sharedUniforms.uRing.value.copy(t.ring);
    sharedUniforms.uSnow.value.copy(t.snow);
  }
}

// Smooth color lerp target
function lerpSceneColors(dt) {
  const t = THEMES[currentCard.theme] || THEMES.gold;
  const k = Math.min(1, dt * 4.5);
  sharedUniforms.uTreeLow.value.lerp(t.treeLow, k);
  sharedUniforms.uTreeMid.value.lerp(t.treeMid, k);
  sharedUniforms.uTreeTip.value.lerp(t.treeTip, k);
  sharedUniforms.uOrnA.value.lerp(t.ornamentA, k);
  sharedUniforms.uOrnB.value.lerp(t.ornamentB, k);
  sharedUniforms.uOrnC.value.lerp(t.ornamentC, k);
  sharedUniforms.uRibbon.value.lerp(t.ribbon, k);
  sharedUniforms.uStar.value.lerp(t.star, k);
  sharedUniforms.uRing.value.lerp(t.ring, k);
  sharedUniforms.uSnow.value.lerp(t.snow, k);
}

// ---------- 1. Build 3D Particle Christmas Tree ----------
const TREE_HEIGHT = 5.65;
const TREE_BASE_Y = -2.45;
const TREE_MAX_RADIUS = 2.38;

function createChaosPosition(radiusMin = 3.5, radiusMax = 9.5) {
  const u = Math.random();
  const v = Math.random();
  const theta = 2 * Math.PI * u;
  const phi = Math.acos(2 * v - 1);
  const r = radiusMin + Math.random() * (radiusMax - radiusMin);
  return [
    r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi) * 0.72 + 0.4,
    r * Math.sin(phi) * Math.sin(theta)
  ];
}

function buildTreeSystem() {
  const mobile = isMobileViewport();
  const needleCount = mobile ? 5800 : 12600;
  const ornamentCount = mobile ? 480 : 880;
  const trunkCount = mobile ? 360 : 620;
  const total = needleCount + ornamentCount + trunkCount;

  const positions = new Float32Array(total * 3);
  const chaosPos = new Float32Array(total * 3);
  const roles = new Float32Array(total); // 0 = needle, 1..3 = ornaments, 4 = trunk
  const phases = new Float32Array(total);
  const sizes = new Float32Array(total);
  const heightNorms = new Float32Array(total);
  const radialNorms = new Float32Array(total);

  let idx = 0;

  // Sculpted 8-tier conical conifer silhouette (wide flaring bough skirts, airy spacing, never cylindrical)
  const tiers = 8;
  for (let i = 0; i < needleCount; i++) {
    const h = Math.pow(Math.random(), 0.92);
    const y = TREE_BASE_Y + h * TREE_HEIGHT;

    const tierPos = (h * tiers) % 1;
    const tierFlare = 1.0 - 0.56 * Math.pow(tierPos, 0.78);
    const coneRadius = (1.0 - h) * TREE_MAX_RADIUS * (0.58 + 0.46 * tierFlare);

    // Primary branch spokes + lateral pine-needle fan clusters
    const branches = 6 + Math.floor((1 - h) * 6);
    const branchIdx = Math.floor(Math.random() * branches);
    const spokeAngle = branchIdx * ((Math.PI * 2) / branches) + h * 1.45;

    const radialBias = 0.22 + 0.78 * Math.pow(Math.random(), 0.50);
    const twigFan = (Math.random() - 0.5) * (0.20 + 0.36 * radialBias);
    const twigSubAngle = (Math.random() - 0.5) * 0.10;
    const angle = spokeAngle + twigFan + twigSubAngle;

    const r = coneRadius * radialBias + (Math.random() - 0.5) * 0.035;
    const droop = -0.22 * radialBias * (1 - h * 0.42) + (Math.random() - 0.5) * 0.025;

    positions[idx * 3] = Math.cos(angle) * r;
    positions[idx * 3 + 1] = y + droop;
    positions[idx * 3 + 2] = Math.sin(angle) * r;

    const c = createChaosPosition(3.0, 8.8);
    chaosPos[idx * 3] = c[0];
    chaosPos[idx * 3 + 1] = c[1];
    chaosPos[idx * 3 + 2] = c[2];

    roles[idx] = 0;
    phases[idx] = Math.random() * Math.PI * 2;
    sizes[idx] = (0.85 + Math.random() * 0.68) * (radialBias > 0.76 ? 1.18 : 0.94);
    heightNorms[idx] = h;
    radialNorms[idx] = radialBias;
    idx++;
  }

  // Glowing ornaments & micro-stars nested along outer conical bough rims
  for (let i = 0; i < ornamentCount; i++) {
    const tierIdx = Math.floor(Math.random() * tiers);
    const tierLocal = 0.04 + Math.random() * 0.52;
    const h = Math.min(0.94, Math.max(0.03, (tierIdx + tierLocal) / tiers));
    const y = TREE_BASE_Y + h * TREE_HEIGHT;
    const tierPos = (h * tiers) % 1;
    const tierFlare = 1.0 - 0.56 * Math.pow(tierPos, 0.78);
    const coneRadius = (1.0 - h) * TREE_MAX_RADIUS * (0.58 + 0.46 * tierFlare);

    const angle = Math.random() * Math.PI * 2;
    const r = coneRadius * (0.88 + Math.random() * 0.14);

    positions[idx * 3] = Math.cos(angle) * r;
    positions[idx * 3 + 1] = y - 0.11;
    positions[idx * 3 + 2] = Math.sin(angle) * r;

    const c = createChaosPosition(3.5, 9.5);
    chaosPos[idx * 3] = c[0];
    chaosPos[idx * 3 + 1] = c[1];
    chaosPos[idx * 3 + 2] = c[2];

    roles[idx] = 1 + (i % 3); // 1, 2, 3
    phases[idx] = Math.random() * Math.PI * 2;
    sizes[idx] = 1.65 + Math.random() * 1.15;
    heightNorms[idx] = h;
    radialNorms[idx] = 1.0;
    idx++;
  }

  // Textured warm glowing base trunk
  for (let i = 0; i < trunkCount; i++) {
    const h = Math.random();
    const y = TREE_BASE_Y - 0.36 + h * 0.68;
    const angle = Math.random() * Math.PI * 2;
    const r = (0.12 + Math.random() * 0.14) * (1.12 - h * 0.28);

    positions[idx * 3] = Math.cos(angle) * r;
    positions[idx * 3 + 1] = y;
    positions[idx * 3 + 2] = Math.sin(angle) * r;

    const c = createChaosPosition(2.5, 6.5);
    chaosPos[idx * 3] = c[0];
    chaosPos[idx * 3 + 1] = c[1];
    chaosPos[idx * 3 + 2] = c[2];

    roles[idx] = 4;
    phases[idx] = Math.random() * Math.PI * 2;
    sizes[idx] = 0.85 + Math.random() * 0.50;
    heightNorms[idx] = 0.02;
    radialNorms[idx] = 0.25;
    idx++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aChaosPos', new THREE.BufferAttribute(chaosPos, 3));
  geo.setAttribute('aRole', new THREE.BufferAttribute(roles, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aHeightNorm', new THREE.BufferAttribute(heightNorms, 1));
  geo.setAttribute('aRadialNorm', new THREE.BufferAttribute(radialNorms, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aChaosPos;
      attribute float aRole;
      attribute float aPhase;
      attribute float aSize;
      attribute float aHeightNorm;
      attribute float aRadialNorm;

      uniform float uTime;
      uniform float uGrow;
      uniform float uGather;
      uniform float uPixelRatio;
      uniform float uPulseTime;
      uniform vec3 uPulseOrigin;

      varying float vRole;
      varying float vPhase;
      varying float vHeight;
      varying float vRadial;
      varying float vGather;
      varying float vGrowVis;
      varying float vPulse;
      varying float vCamDist;

      float easeOutCubic(float t) {
        float inv = 1.0 - clamp(t, 0.0, 1.0);
        return 1.0 - inv * inv * inv;
      }

      void main() {
        vRole = aRole;
        vPhase = aPhase;
        vHeight = aHeightNorm;
        vRadial = aRadialNorm;

        // Strict bottom-to-top layer-by-layer upward growth from darkness
        float azim = mod(atan(position.z, position.x) + 6.2831853, 6.2831853) / 6.2831853;
        float waveSpan = 0.22;
        float startAt = aHeightNorm * (1.0 - waveSpan) + azim * 0.03;
        float localGrow = clamp((uGrow - startAt) / waveSpan, 0.0, 1.0);
        float growEase = easeOutCubic(localGrow);
        float growVis = smoothstep(0.0, 0.25, localGrow);
        vGrowVis = growVis;

        // Spiral unfurl from central trunk axis outward along conical tiers
        float growSpin = (1.0 - growEase) * 1.15;
        float gCs = cos(growSpin);
        float gSn = sin(growSpin);
        vec3 seedPos = vec3(position.x * 0.14, position.y - 0.24, position.z * 0.14);
        vec3 seedSpun = vec3(
          seedPos.x * gCs - seedPos.z * gSn,
          seedPos.y,
          seedPos.x * gSn + seedPos.z * gCs
        );
        vec3 grownPos = mix(seedSpun, position, growEase);

        // Air-gesture scatter/gather wave (1 = assembled, 0.24 = palm open stardust)
        float localProgress = clamp((uGather * 1.38) - aHeightNorm * 0.38, 0.0, 1.0);
        float ease = easeOutCubic(localProgress);
        vGather = ease;

        float swirlAngle = (1.0 - ease) * (3.1 + aPhase * 0.32) + uTime * 0.14 * (1.0 - ease);
        float cs = cos(swirlAngle);
        float sn = sin(swirlAngle);
        vec3 chaosSwirled = vec3(
          aChaosPos.x * cs - aChaosPos.z * sn,
          aChaosPos.y + sin(uTime * 0.8 + aPhase) * 0.25 * (1.0 - ease),
          aChaosPos.x * sn + aChaosPos.z * cs
        );

        vec3 targetPos = grownPos;
        // Gentle wind sway on outer tree branches
        float breeze = sin(uTime * 1.25 + aHeightNorm * 4.5 + aPhase) * 0.032 * aRadialNorm * ease * growEase;
        targetPos.x += breeze;
        targetPos.z += cos(uTime * 1.0 + aPhase) * 0.022 * aRadialNorm * ease * growEase;

        vec3 finalPos = mix(chaosSwirled, targetPos, ease);

        // Shockwave pulse on click/tap or crown ignition
        float age = uTime - uPulseTime;
        float pulse = 0.0;
        if (age >= 0.0 && age < 1.8) {
          float dist = distance(finalPos, uPulseOrigin);
          float waveRadius = age * 4.4;
          float waveDiff = (dist - waveRadius) * 1.7;
          float band = exp(-(waveDiff * waveDiff));
          pulse = band * (1.0 - age / 1.8);
          finalPos += normalize(finalPos - uPulseOrigin + vec3(0.0001)) * pulse * 0.14;
        }
        vPulse = pulse;

        vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vCamDist = -mvPosition.z;

        float breathe = 0.84 + 0.22 * sin(uTime * 1.65 + aPhase * 3.0);
        float sizeScale = aSize * breathe * (0.4 + 0.6 * growEase) * (1.0 + pulse * 0.7);
        float atten = 23.0 / max(-mvPosition.z, 1.5);
        float maxPt = (aRole > 0.5 && aRole < 3.5) ? 24.0 : 13.5;
        gl_PointSize = clamp(sizeScale * uPixelRatio * atten, 1.4, maxPt);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uTreeLow;
      uniform vec3 uTreeMid;
      uniform vec3 uTreeTip;
      uniform vec3 uOrnA;
      uniform vec3 uOrnB;
      uniform vec3 uOrnC;

      varying float vRole;
      varying float vPhase;
      varying float vHeight;
      varying float vRadial;
      varying float vGather;
      varying float vGrowVis;
      varying float vPulse;
      varying float vCamDist;

      void main() {
        if (vGrowVis <= 0.002) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        // Sharpen points progressively as camera zooms close, keep lush glow at normal view
        float zoomSharp = smoothstep(8.2, 3.2, vCamDist);
        float breathe = 0.76 + 0.28 * sin(uTime * 1.85 + vPhase * 4.2);
        vec3 col;
        float alpha;

        if (vRole < 0.5) {
          float coreK = mix(28.0, 68.0, zoomSharp);
          float rimK = mix(9.0, 19.0, zoomSharp);
          float core = exp(-d * d * coreK);
          float rim = exp(-d * d * rimK) * mix(0.40, 0.22, zoomSharp);
          float depthShade = 0.78 + 0.26 * vRadial;
          vec3 lowToMid = mix(uTreeLow, uTreeMid, smoothstep(0.14, 0.62, vHeight));
          vec3 gradCol = mix(lowToMid, uTreeTip, smoothstep(0.60, 0.96, vHeight));
          float tipLight = smoothstep(0.72, 1.0, vRadial) * 0.28 * smoothstep(0.18, 0.75, vHeight);
          col = mix(gradCol, uTreeTip, tipLight) * depthShade;
          col = mix(col, vec3(1.0), core * (0.14 + 0.22 * vHeight) + vPulse * 0.52);
          alpha = (core + rim) * (0.76 + 0.30 * vGather) * vGrowVis;
        } else if (vRole < 3.5) {
          vec3 gemCol = vRole < 1.5 ? uOrnA : (vRole < 2.5 ? uOrnB : uOrnC);
          float spec = exp(-d * d * mix(34.0, 78.0, zoomSharp));
          float gemBody = smoothstep(0.36, 0.08, d) * 0.60;
          float rimDiff = (d - 0.22) * 11.0;
          float gemRim = exp(-(rimDiff * rimDiff)) * 0.24;

          float flareWeight = step(0.88, mod(vPhase, 2.0));
          float rayH = exp(-abs(uv.y) * 24.0) * exp(-abs(uv.x) * 6.5);
          float rayV = exp(-abs(uv.x) * 24.0) * exp(-abs(uv.y) * 6.5);
          float starBreath = 0.58 + 0.42 * sin(uTime * 2.4 + vPhase * 2.0);
          float crossFlare = (rayH + rayV) * 0.54 * flareWeight * starBreath;

          col = mix(gemCol, vec3(1.0), spec * 0.68 + crossFlare * 0.7 + vPulse * 0.45);
          alpha = (spec + gemBody + gemRim + crossFlare) * (0.45 + 0.65 * vGather) * vGrowVis;
        } else {
          float core = exp(-d * d * 36.0);
          float rim = exp(-d * d * 12.0) * 0.34;
          col = mix(vec3(0.84, 0.54, 0.26), vec3(1.0, 0.85, 0.65), core * 0.35);
          alpha = (core + rim) * 0.82 * vGrowVis;
        }

        gl_FragColor = vec4(col * breathe * (1.0 + vPulse * 0.85), clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 2. Double Spiral Beaded String-Light Ribbon ----------
function buildRibbonSystem() {
  const mobile = isMobileViewport();
  const count = mobile ? 1050 : 2100;
  const positions = new Float32Array(count * 3);
  const chaosPos = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const heightNorms = new Float32Array(count);
  const isBulb = new Float32Array(count);

  const turns = 4.8;
  for (let i = 0; i < count; i++) {
    const strand = i % 2;
    const h = i / count;
    const y = TREE_BASE_Y + 0.1 + h * (TREE_HEIGHT - 0.15);
    const radius = (1.0 - h) * (TREE_MAX_RADIUS * 1.02) + 0.06;
    const angle = h * Math.PI * 2 * turns + strand * Math.PI;

    // Alternating crisp LED light beads (every 8th particle) + fine stardust wire
    const bulb = i % 8 === 0 ? 1.0 : 0.0;
    const jitterScale = bulb ? 0.015 : 0.048;
    const jitterR = (Math.random() - 0.5) * jitterScale;
    const jitterY = (Math.random() - 0.5) * jitterScale;

    positions[i * 3] = Math.cos(angle) * (radius + jitterR);
    positions[i * 3 + 1] = y + jitterY;
    positions[i * 3 + 2] = Math.sin(angle) * (radius + jitterR);

    const c = createChaosPosition(3.8, 9.2);
    chaosPos[i * 3] = c[0];
    chaosPos[i * 3 + 1] = c[1];
    chaosPos[i * 3 + 2] = c[2];

    phases[i] = h * 18.0 + Math.random() * 1.6;
    heightNorms[i] = h;
    isBulb[i] = bulb;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aChaosPos', new THREE.BufferAttribute(chaosPos, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aHeightNorm', new THREE.BufferAttribute(heightNorms, 1));
  geo.setAttribute('aIsBulb', new THREE.BufferAttribute(isBulb, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aChaosPos;
      attribute float aPhase;
      attribute float aHeightNorm;
      attribute float aIsBulb;

      uniform float uTime;
      uniform float uGrow;
      uniform float uGather;
      uniform float uPixelRatio;

      varying float vPhase;
      varying float vGather;
      varying float vGrowVis;
      varying float vIsBulb;
      varying float vCamDist;

      float easeOutCubic(float t) {
        float inv = 1.0 - clamp(t, 0.0, 1.0);
        return 1.0 - inv * inv * inv;
      }

      void main() {
        vPhase = aPhase;
        vIsBulb = aIsBulb;

        float waveSpan = 0.22;
        float startAt = aHeightNorm * (1.0 - waveSpan);
        float localGrow = clamp((uGrow - startAt) / waveSpan, 0.0, 1.0);
        float growEase = easeOutCubic(localGrow);
        vGrowVis = smoothstep(0.0, 0.26, localGrow);
        vec3 seedPos = vec3(position.x * 0.22, position.y - 0.18, position.z * 0.22);
        vec3 grownPos = mix(seedPos, position, growEase);

        float localP = clamp((uGather * 1.45) - aHeightNorm * 0.45, 0.0, 1.0);
        float ease = easeOutCubic(localP);
        vGather = ease;

        vec3 pos = mix(aChaosPos, grownPos, ease);
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vCamDist = -mvPosition.z;

        float wave = 0.80 + 0.28 * sin(uTime * 2.4 - aPhase);
        float atten = 23.0 / max(-mvPosition.z, 1.5);
        float baseSize = aIsBulb > 0.5 ? 1.85 : 1.02;
        float maxPt = aIsBulb > 0.5 ? 20.0 : 12.0;
        gl_PointSize = clamp(baseSize * wave * (0.4 + 0.6 * growEase) * uPixelRatio * atten, 1.4, maxPt);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uRibbon;
      varying float vPhase;
      varying float vGather;
      varying float vGrowVis;
      varying float vIsBulb;
      varying float vCamDist;

      void main() {
        if (vGrowVis <= 0.002) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        float zoomSharp = smoothstep(8.2, 3.2, vCamDist);
        float core = exp(-d * d * mix(30.0, 68.0, zoomSharp));
        float rim = exp(-d * d * mix(9.0, 18.0, zoomSharp)) * mix(0.45, 0.25, zoomSharp);
        float flare = 0.0;
        if (vIsBulb > 0.5) {
          float rx = exp(-abs(uv.y) * 24.0) * exp(-abs(uv.x) * 7.0);
          float ry = exp(-abs(uv.x) * 24.0) * exp(-abs(uv.y) * 7.0);
          flare = (rx + ry) * 0.42;
        }
        float flow = 0.78 + 0.26 * sin(uTime * 2.6 - vPhase);
        vec3 col = mix(uRibbon, vec3(1.0), core * 0.62 + flare * 0.65);
        float alpha = (core + rim + flare) * (0.35 + 0.72 * vGather) * flow * vGrowVis;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 3. Crown 3D Faceted Crystal Star ----------
function buildCrownStar() {
  const count = 680;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);

  const starY = TREE_BASE_Y + TREE_HEIGHT + 0.28;
  const outerR = 0.45;
  const innerR = 0.18;

  for (let i = 0; i < count; i++) {
    let x, y, z;
    if (i < 340) {
      // Crisp 5-pointed star wireframe edges (front & back faceted shell)
      const pointIdx = i % 10;
      const nextIdx = (pointIdx + 1) % 10;
      const a0 = (pointIdx * Math.PI) / 5 + Math.PI / 2;
      const a1 = (nextIdx * Math.PI) / 5 + Math.PI / 2;
      const r0 = pointIdx % 2 === 0 ? outerR : innerR;
      const r1 = nextIdx % 2 === 0 ? outerR : innerR;

      const t = Math.random();
      const layer = i % 2 === 0 ? 1.0 : 0.72;
      x = (Math.cos(a0) * r0 * (1 - t) + Math.cos(a1) * r1 * t) * layer + (Math.random() - 0.5) * 0.008;
      y = (Math.sin(a0) * r0 * (1 - t) + Math.sin(a1) * r1 * t) * layer + (Math.random() - 0.5) * 0.008;
      z = (Math.random() - 0.5) * 0.04;
    } else if (i < 520) {
      // Inner crystalline facet ridges from center apex (+/- z) to all 10 vertices
      const pointIdx = i % 10;
      const ang = (pointIdx * Math.PI) / 5 + Math.PI / 2;
      const rVertex = pointIdx % 2 === 0 ? outerR : innerR;
      const t = Math.random();
      const apexZ = i % 2 === 0 ? 0.095 : -0.095;
      x = Math.cos(ang) * rVertex * t;
      y = Math.sin(ang) * rVertex * t;
      z = apexZ * (1 - t);
    } else {
      // Fine diamond core flare & dust
      const angle = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 1.3) * 0.36;
      x = Math.cos(angle) * r;
      y = Math.sin(angle) * r;
      z = (Math.random() - 0.5) * 0.14;
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y + starY;
    positions[i * 3 + 2] = z;
    phases[i] = Math.random() * Math.PI * 2;
    sizes[i] = i < 520 ? 1.08 + Math.random() * 0.52 : 0.85 + Math.random() * 0.65;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      attribute float aSize;

      uniform float uTime;
      uniform float uGrow;
      uniform float uGather;
      uniform float uPixelRatio;

      varying float vShow;
      varying float vPhase;
      varying float vCamDist;

      void main() {
        vPhase = aPhase;
        float show = smoothstep(0.62, 1.0, uGather) * smoothstep(0.82, 1.0, uGrow);
        vShow = show;

        vec3 center = vec3(0.0, ${starY.toFixed(3)}, 0.0);
        vec3 local = position - center;

        // Gentle crown rotation
        float ang = uTime * 0.55;
        float c = cos(ang);
        float s = sin(ang);
        vec3 rot = vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);

        float scale = 0.15 + 0.85 * show + 0.04 * sin(uTime * 2.5);
        vec3 pos = center + rot * scale;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        vCamDist = -mvPosition.z;
        float atten = 23.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp(aSize * uPixelRatio * atten * (0.3 + 0.7 * show), 1.5, 16.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uStar;
      varying float vShow;
      varying float vPhase;
      varying float vCamDist;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        float zoomSharp = smoothstep(8.2, 3.2, vCamDist);
        float core = exp(-d * d * mix(30.0, 64.0, zoomSharp));
        float rim = exp(-d * d * mix(9.0, 17.0, zoomSharp)) * mix(0.48, 0.25, zoomSharp);
        float pulse = 0.86 + 0.22 * sin(uTime * 3.5 + vPhase);
        vec3 col = mix(uStar, vec3(1.0), core * 0.72);
        gl_FragColor = vec4(col * pulse, clamp((core + rim) * vShow, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 4. Magic Floor Stardust Rings ----------
function buildFloorRings() {
  const count = isMobileViewport() ? 480 : 950;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  const ringRadii = [1.45, 2.25, 3.05, 3.85];
  for (let i = 0; i < count; i++) {
    const rBase = ringRadii[i % ringRadii.length];
    const r = rBase + (Math.random() - 0.5) * 0.28;
    const angle = Math.random() * Math.PI * 2;
    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = TREE_BASE_Y - 0.35 + (Math.random() - 0.5) * 0.05;
    positions[i * 3 + 2] = Math.sin(angle) * r;
    phases[i] = angle + (i % ringRadii.length) * 1.5;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      uniform float uGrow;
      uniform float uGather;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        float ang = uTime * 0.14;
        float c = cos(ang);
        float s = sin(ang);
        vec3 pos = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c);
        pos.y += sin(uTime * 1.6 + aPhase) * 0.03;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp(0.95 * uPixelRatio * atten, 1.4, 12.0);
        vAlpha = smoothstep(0.02, 0.34, uGrow) * (0.22 + 0.58 * smoothstep(0.15, 0.9, uGather)) * (0.65 + 0.35 * sin(uTime * 1.8 + aPhase * 2.0));
      }
    `,
    fragmentShader: `
      uniform vec3 uRing;
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float alpha = exp(-d * d * 16.0) * vAlpha;
        gl_FragColor = vec4(uRing, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 5. Falling Snow & Distant Starfield ----------
function buildSnowSystem() {
  const count = isMobileViewport() ? 260 : 520;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 18;
    positions[i * 3 + 1] = Math.random() * 12 - 4;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 18;
    phases[i] = Math.random() * Math.PI * 2;
    speeds[i] = 0.24 + Math.random() * 0.42;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      attribute float aSpeed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vFade;

      void main() {
        vec3 pos = position;
        float fall = mod(pos.y - uTime * aSpeed + 4.0, 12.0) - 4.0;
        pos.y = fall;
        pos.x += sin(uTime * 0.7 + aPhase) * 0.45;
        pos.z += cos(uTime * 0.55 + aPhase) * 0.45;

        vFade = smoothstep(-4.0, -2.5, pos.y) * (1.0 - smoothstep(6.2, 8.0, pos.y));
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp((0.8 + aSpeed * 0.75) * uPixelRatio * atten, 1.2, 22.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSnow;
      varying float vFade;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float alpha = exp(-d * d * 9.5) * 0.65 * vFade;
        gl_FragColor = vec4(uSnow, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

function buildSkyStars() {
  const count = 420;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 24 + Math.random() * 18;
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vTwinkle;

      void main() {
        vTwinkle = 0.45 + 0.55 * sin(uTime * 1.4 + aPhase * 4.0);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(2.0 * uPixelRatio, 1.5, 4.5);
      }
    `,
    fragmentShader: `
      varying float vTwinkle;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float alpha = exp(-d * d * 14.0) * 0.55 * vTwinkle;
        gl_FragColor = vec4(0.85, 0.92, 1.0, alpha);
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// Soft floating bokeh fairy-lights bridging left typography and the tree
function buildAmbientBokeh() {
  const count = isMobileViewport() ? 28 : 54;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.62) * 11.5;
    positions[i * 3 + 1] = -2.2 + Math.random() * 5.6;
    positions[i * 3 + 2] = -2.5 - Math.random() * 6.5;
    phases[i] = Math.random() * Math.PI * 2;
    sizes[i] = 2.6 + Math.random() * 4.4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uGrow;
      uniform float uGather;
      uniform float uPixelRatio;
      varying float vFade;

      void main() {
        vec3 pos = position;
        pos.x += sin(uTime * 0.28 + aPhase) * 0.35;
        pos.y += cos(uTime * 0.34 + aPhase * 1.3) * 0.28;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 28.0 / max(-mvPosition.z, 2.0);
        gl_PointSize = clamp(aSize * uPixelRatio * atten, 4.0, 56.0);
        vFade = smoothstep(0.18, 0.85, uGrow) * (0.35 + 0.65 * smoothstep(0.1, 0.9, uGather)) * (0.55 + 0.45 * sin(uTime * 0.9 + aPhase * 2.0));
      }
    `,
    fragmentShader: `
      uniform vec3 uRibbon;
      uniform vec3 uRing;
      varying float vFade;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        // Soft bokeh disc with subtle luminous edge
        float soft = smoothstep(0.5, 0.1, d) * 0.22;
        float rimDiff = (d - 0.34) * 9.0;
        float ringRim = exp(-(rimDiff * rimDiff)) * 0.14;
        vec3 col = mix(uRing, uRibbon, 0.55);
        gl_FragColor = vec4(col, (soft + ringRim) * vFade);
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 6. Tap Firework Burst Pool ----------
const BURST_PARTICLES = 180;
const burstGeo = new THREE.BufferGeometry();
const burstPositions = new Float32Array(BURST_PARTICLES * 3);
const burstVelocities = new Float32Array(BURST_PARTICLES * 3);
const burstColors = new Float32Array(BURST_PARTICLES * 3);
let burstLife = 0;

burstGeo.setAttribute('position', new THREE.BufferAttribute(burstPositions, 3));
burstGeo.setAttribute('color', new THREE.BufferAttribute(burstColors, 3));

const burstMat = new THREE.PointsMaterial({
  size: 0.14,
  vertexColors: true,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  blending: THREE.AdditiveBlending
});

const burstPoints = new THREE.Points(burstGeo, burstMat);
burstPoints.frustumCulled = false;

function triggerBurst(origin) {
  const t = THEMES[currentCard.theme] || THEMES.gold;
  const palette = [t.star, t.ribbon, t.ornamentA, t.ornamentB, new THREE.Color('#ffffff')];

  for (let i = 0; i < BURST_PARTICLES; i++) {
    burstPositions[i * 3] = origin.x;
    burstPositions[i * 3 + 1] = origin.y;
    burstPositions[i * 3 + 2] = origin.z;

    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const speed = 1.4 + Math.random() * 2.8;

    burstVelocities[i * 3] = Math.sin(phi) * Math.cos(theta) * speed;
    burstVelocities[i * 3 + 1] = Math.cos(phi) * speed + 0.9;
    burstVelocities[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * speed;

    const c = palette[i % palette.length];
    burstColors[i * 3] = c.r;
    burstColors[i * 3 + 1] = c.g;
    burstColors[i * 3 + 2] = c.b;
  }

  burstGeo.attributes.position.needsUpdate = true;
  burstGeo.attributes.color.needsUpdate = true;
  burstLife = 1.0;

  sharedUniforms.uPulseTime.value = sharedUniforms.uTime.value;
  sharedUniforms.uPulseOrigin.value.copy(origin);
}

function updateBurst(dt) {
  if (burstLife <= 0) {
    burstMat.opacity = 0;
    return;
  }
  burstLife = Math.max(0, burstLife - dt * 0.85);
  const drag = Math.pow(0.18, dt);

  for (let i = 0; i < BURST_PARTICLES; i++) {
    burstVelocities[i * 3] *= drag;
    burstVelocities[i * 3 + 1] = burstVelocities[i * 3 + 1] * drag - dt * 1.45;
    burstVelocities[i * 3 + 2] *= drag;

    burstPositions[i * 3] += burstVelocities[i * 3] * dt;
    burstPositions[i * 3 + 1] += burstVelocities[i * 3 + 1] * dt;
    burstPositions[i * 3 + 2] += burstVelocities[i * 3 + 2] * dt;
  }

  burstGeo.attributes.position.needsUpdate = true;
  burstMat.opacity = Math.pow(burstLife, 1.4) * 0.95;
}

// Assemble Scene (track tree layers for serene vertical breathing levitation without needing THREE.Group export)
const treeSystem = buildTreeSystem();
const ribbonSystem = buildRibbonSystem();
const crownStar = buildCrownStar();
const floorRings = buildFloorRings();
const snowSystem = buildSnowSystem();
const skyStars = buildSkyStars();
const ambientBokeh = buildAmbientBokeh();
const treeLayers = [floorRings, treeSystem, ribbonSystem, crownStar, burstPoints];

scene.add(skyStars);
scene.add(ambientBokeh);
scene.add(snowSystem);
treeLayers.forEach((layer) => scene.add(layer));

const fireworkShow = new FireworkShowManager(scene, sharedUniforms, (origin, shellType) => {
  // Tree resonates with a luminous pulse wave as each aerial firework shell detonates
  sharedUniforms.uPulseTime.value = sharedUniforms.uTime.value;
  sharedUniforms.uPulseOrigin.value.copy(origin);
  if (!userMutedAudio) {
    audio.playFireworkBurst(shellType);
  }
});

// ---------- Interaction & Raycast Tap Detection ----------
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const treePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
let pointerDownInfo = null;

canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) {
    pointerDownInfo = null;
    return;
  }
  pointerDownInfo = { x: e.clientX, y: e.clientY, time: performance.now() };
});

canvas.addEventListener('pointerup', (e) => {
  if (!isRevealed || !pointerDownInfo || !e.isPrimary) return;
  const dx = e.clientX - pointerDownInfo.x;
  const dy = e.clientY - pointerDownInfo.y;
  const dist = Math.hypot(dx, dy);
  const elapsed = performance.now() - pointerDownInfo.time;
  pointerDownInfo = null;

  // Distinguish clean tap from drag/orbit
  if (dist < 10 && elapsed < 380) {
    pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

    // Intersect plane facing camera passing through tree center
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    treePlane.setFromNormalAndCoplanarPoint(camDir.negate(), new THREE.Vector3(0, 0.2, 0));

    raycaster.setFromCamera(pointerNDC, camera);
    const hitPoint = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(treePlane, hitPoint)) {
      // Clamp burst origin near tree silhouette so fireworks always look centered in the scene
      hitPoint.y -= treeSystem.position.y;
      hitPoint.x = THREE.MathUtils.clamp(hitPoint.x, -2.2, 2.2);
      hitPoint.y = THREE.MathUtils.clamp(hitPoint.y, -2.1, 3.4);
      hitPoint.z = THREE.MathUtils.clamp(hitPoint.z, -2.2, 2.2);
      triggerBurst(hitPoint);
      audio.playSparkleChime();
    }
  }
});

// ---------- Ceremonial Entrance (Auto-plays 7.5s Apple-style Choreography on Load) ----------
function setupAudioUnlockFallback() {
  const cleanup = () => {
    window.removeEventListener('pointerdown', unlockFromGesture);
    window.removeEventListener('touchstart', unlockFromGesture);
    window.removeEventListener('keydown', unlockFromGesture);
    document.removeEventListener('WeixinJSBridgeReady', unlockFromBridge);
  };

  const tryResumeAndPlay = async () => {
    if (userMutedAudio || audio.isPlaying || audio.isInPrologue) {
      cleanup();
      return;
    }

    const ctx = audio.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }
    if (ctx.state !== 'running') return;

    cleanup();
    const elapsedMs = performance.now() - revealStartPerf;
    const remainingPrologueMs = STAR_IGNITE_SEC * 1000 - elapsedMs;
    if (remainingPrologueMs > 1200) {
      updateMusicUi(audio.startPrologue(remainingPrologueMs));
    } else {
      updateMusicUi(audio.start());
    }
  };

  const unlockFromGesture = (e) => {
    // Do not intercept clicks on the toolbar/music button or modal to avoid double-toggling
    if (e.target instanceof Element && e.target.closest('.toolbar, .modal-backdrop')) {
      return;
    }
    tryResumeAndPlay();
  };

  const unlockFromBridge = () => {
    tryResumeAndPlay();
  };

  window.addEventListener('pointerdown', unlockFromGesture, { passive: true });
  window.addEventListener('touchstart', unlockFromGesture, { passive: true });
  window.addEventListener('keydown', unlockFromGesture);
  document.addEventListener('WeixinJSBridgeReady', unlockFromBridge, false);
}

function startEntrance() {
  if (isRevealed) return;
  isRevealed = true;
  gatherTarget = 1;
  revealStartPerf = performance.now();
  starBurstFired = false;
  finaleRevealed = false;
  cameraChoreoActive = !userTookCameraControl;
  if (cameraChoreoActive) {
    controls.autoRotate = false;
  }

  if (topBar) topBar.classList.add('is-cinematic-hidden');

  let started = false;
  try {
    started = audio.startPrologue(STAR_IGNITE_SEC * 1000);
  } catch {
    started = false;
  }
  updateMusicUi(started);
  if (!started) {
    setupAudioUnlockFallback();
  }

  // Failsafe: ensure toolbar and typography always emerge even if RAF was throttled in background tab
  window.setTimeout(() => {
    if (!finaleRevealed) {
      finaleRevealed = true;
      if (topBar) topBar.classList.remove('is-cinematic-hidden');
      artDock.hidden = false;
      artDock.classList.add('is-revealed');
    }
  }, (FINALE_REVEAL_SEC + 1.2) * 1000);
}

// ---------- UI Controls ----------
btnMusic.addEventListener('click', async () => {
  const playing = await audio.toggleAsync();
  userMutedAudio = !playing;
  updateMusicUi(playing);
});

function orbitBy(dTheta, dPhi) {
  const offset = camera.position.clone().sub(controls.target);
  const r = offset.length();
  const theta = Math.atan2(offset.x, offset.z) + dTheta;
  const rawPhi = Math.acos(THREE.MathUtils.clamp(offset.y / Math.max(r, 0.001), -1, 1)) + dPhi;
  const phi = THREE.MathUtils.clamp(rawPhi, controls.minPolarAngle, controls.maxPolarAngle);
  offset.x = r * Math.sin(phi) * Math.sin(theta);
  offset.y = r * Math.cos(phi);
  offset.z = r * Math.sin(phi) * Math.cos(theta);
  camera.position.copy(controls.target).add(offset);
}

function zoomBy(scaleFactor) {
  const offset = camera.position.clone().sub(controls.target);
  const nextLen = THREE.MathUtils.clamp(
    offset.length() * scaleFactor,
    controls.minDistance,
    controls.maxDistance
  );
  offset.setLength(nextLen);
  camera.position.copy(controls.target).add(offset);
}

let prologueCompleted = false;
let gesturePaneCollapsed = false;
let lastGestureLandmarks = null;
let lastGestureName = 'none';

const HAND_SKELETON_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];
const HAND_FINGERTIPS = new Set([4, 8, 12, 16, 20]);

function highlightActiveGestureTip(gestureName) {
  gestureTipItems.forEach((item) => {
    item.classList.toggle('is-active', item.dataset.gesture === gestureName);
  });
}

function drawGestureSkeleton(landmarks, gestureName = 'none') {
  lastGestureLandmarks = landmarks || null;
  lastGestureName = gestureName || 'none';
  if (!gestureSkeleton) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = gestureSkeleton.clientWidth || 220;
  const h = gestureSkeleton.clientHeight || 124;
  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);
  if (gestureSkeleton.width !== targetW || gestureSkeleton.height !== targetH) {
    gestureSkeleton.width = targetW;
    gestureSkeleton.height = targetH;
  }

  const ctx2d = gestureSkeleton.getContext('2d');
  if (!ctx2d) return;

  ctx2d.save();
  ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx2d.clearRect(0, 0, w, h);

  const theme = THEMES[currentCard.theme] || THEMES.gold;

  // Subtle dark HUD corner reticle marks
  ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx2d.lineWidth = 1;
  const m = 8;
  const arm = 8;
  [
    [m, m + arm, m, m, m + arm, m],
    [w - m - arm, m, w - m, m, w - m, m + arm],
    [m, h - m - arm, m, h - m, m + arm, h - m],
    [w - m - arm, h - m, w - m, h - m, w - m, h - m - arm]
  ].forEach(([x1, y1, x2, y2, x3, y3]) => {
    ctx2d.beginPath();
    ctx2d.moveTo(x1, y1);
    ctx2d.lineTo(x2, y2);
    ctx2d.lineTo(x3, y3);
    ctx2d.stroke();
  });

  if (!landmarks || landmarks.length < 21) {
    if (gestureStageEmpty) gestureStageEmpty.hidden = false;
    ctx2d.restore();
    return;
  }

  if (gestureStageEmpty) gestureStageEmpty.hidden = true;

  const padX = 14;
  const padY = 12;
  const mapPoint = (pt) => ({
    x: padX + (1 - pt.x) * (w - padX * 2),
    y: padY + pt.y * (h - padY * 2)
  });
  const pts = landmarks.map(mapPoint);

  const strokeColor = gestureName === 'victory' ? '#fde047' : theme.accent;

  ctx2d.lineCap = 'round';
  ctx2d.lineJoin = 'round';
  ctx2d.strokeStyle = strokeColor;
  ctx2d.shadowColor = strokeColor;
  ctx2d.shadowBlur = 8;
  ctx2d.lineWidth = 1.8;

  ctx2d.beginPath();
  HAND_SKELETON_CONNECTIONS.forEach(([a, b]) => {
    ctx2d.moveTo(pts[a].x, pts[a].y);
    ctx2d.lineTo(pts[b].x, pts[b].y);
  });
  ctx2d.stroke();

  ctx2d.shadowBlur = 10;
  pts.forEach((p, idx) => {
    const isTip = HAND_FINGERTIPS.has(idx);
    const isWrist = idx === 0;
    const radius = isTip ? 3.1 : (isWrist ? 2.8 : 2.0);
    ctx2d.beginPath();
    ctx2d.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx2d.fillStyle = isTip ? '#ffffff' : strokeColor;
    ctx2d.fill();
    if (isTip) {
      ctx2d.lineWidth = 1.2;
      ctx2d.strokeStyle = strokeColor;
      ctx2d.stroke();
    }
  });

  ctx2d.restore();
}

function syncGesturePaneCollapseUi() {
  if (!gestureHud || !btnGestureHelp) return;
  gestureHud.classList.toggle('is-collapsed', gesturePaneCollapsed);
  btnGestureHelp.setAttribute('aria-expanded', String(!gesturePaneCollapsed));
  if (!gesturePaneCollapsed) {
    window.requestAnimationFrame(() => {
      drawGestureSkeleton(lastGestureLandmarks, lastGestureName);
    });
  }
}

if (btnGestureHelp) {
  btnGestureHelp.addEventListener('click', (e) => {
    e.stopPropagation();
    gesturePaneCollapsed = !gesturePaneCollapsed;
    syncGesturePaneCollapseUi();
  });
}

let gatherAnim = {
  active: false,
  from: 0,
  to: 0,
  elapsed: 0,
  duration: 1.6,
  easing: 'ceremonial',
  pulsePending: false,
  pulseFired: false
};

function startGatherTransition(target, { duration = 1.6, easing = 'sine', withCrownBurst = false } = {}) {
  const clampedTarget = THREE.MathUtils.clamp(target, 0, 1);
  gatherTarget = clampedTarget;

  if (Math.abs(gatherProgress - clampedTarget) < 0.002) {
    gatherProgress = clampedTarget;
    sharedUniforms.uGather.value = gatherProgress;
    gatherAnim.active = false;
    gatherAnim.pulsePending = false;
    if (withCrownBurst) {
      triggerBurst(new THREE.Vector3(0, TREE_BASE_Y + TREE_HEIGHT + 0.28, 0));
      if (!userMutedAudio) audio.playSparkleChime();
    }
    return;
  }

  gatherAnim = {
    active: true,
    from: gatherProgress,
    to: clampedTarget,
    elapsed: 0,
    duration: Math.max(0.4, duration),
    easing,
    pulsePending: withCrownBurst,
    pulseFired: false
  };
}

let isImmersive = false;
let nativeFullscreenActive = false;

function getFullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function setImmersiveUi(active) {
  isImmersive = active;
  document.body.classList.toggle('is-immersive', active);
  if (btnExitImmersive) btnExitImmersive.hidden = !active;
  if (btnFullscreen) btnFullscreen.setAttribute('aria-pressed', String(active));
}

async function enterImmersive() {
  if (isImmersive) return;
  closeModal();
  setImmersiveUi(true);

  const root = document.documentElement;
  const reqFs = root.requestFullscreen || root.webkitRequestFullscreen;
  if (typeof reqFs === 'function') {
    try {
      const maybePromise = reqFs.call(root);
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // Graceful fallback to UI-only immersive mode (e.g. iOS Safari or blocked request)
        });
      }
    } catch {
      // Graceful fallback to UI-only immersive mode
    }
  }
  showToast('已进入沉浸全屏模式 · 按 ESC 或轻触右上角退出');
}

function exitImmersive() {
  if (!isImmersive && !getFullscreenElement()) return;
  setImmersiveUi(false);
  nativeFullscreenActive = false;

  if (getFullscreenElement()) {
    const exitFs = document.exitFullscreen || document.webkitExitFullscreen;
    if (typeof exitFs === 'function') {
      try {
        const maybePromise = exitFs.call(document);
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {});
        }
      } catch {
        // Ignore fullscreen exit errors
      }
    }
  }
}

if (btnFullscreen) {
  btnFullscreen.addEventListener('click', () => {
    enterImmersive();
  });
}

if (btnExitImmersive) {
  btnExitImmersive.addEventListener('click', () => {
    exitImmersive();
  });
}

function handleFullscreenChange() {
  const fsEl = getFullscreenElement();
  if (fsEl) {
    nativeFullscreenActive = true;
    return;
  }
  if (nativeFullscreenActive) {
    nativeFullscreenActive = false;
    setImmersiveUi(false);
  }
}

document.addEventListener('fullscreenchange', handleFullscreenChange);
document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isImmersive) {
    exitImmersive();
  }
});

const gesture = new AirGestureController({
  onStatus: (state, text) => {
    if (state === 'off') {
      clearGestureModelHintTimer();
      highlightActiveGestureTip('none');
      drawGestureSkeleton(null, 'off');
      document.body.classList.remove('has-gesture');
      if (gestureHud) {
        gestureHud.hidden = true;
        gestureHud.classList.remove('is-loading');
        gestureHud.classList.remove('is-error');
        gestureHud.classList.remove('is-collapsed');
      }
      if (btnGesture) {
        btnGesture.disabled = false;
        btnGesture.setAttribute('aria-pressed', 'false');
        btnGesture.setAttribute('aria-busy', 'false');
        btnGesture.classList.remove('is-active');
      }
      if (gestureLabel) gestureLabel.textContent = '手势';
      return;
    }

    if (state === 'error') {
      highlightActiveGestureTip('none');
      drawGestureSkeleton(null, 'error');
      showGestureError(text);
      return;
    }

    document.body.classList.add('has-gesture');
    if (gestureHud) {
      gestureHud.hidden = false;
      gestureHud.classList.remove('is-error');
      gestureHud.classList.toggle('is-loading', state === 'loading');
      if (state === 'ready') {
        gestureHud.classList.toggle('is-collapsed', gesturePaneCollapsed);
      }
    }
    if (gesturePill) gesturePill.textContent = text;
    clearGestureModelHintTimer();
    if (state === 'loading' && text.includes('模型')) {
      gestureModelHintTimer = window.setTimeout(() => {
        if (gesture.loading && gesturePill) {
          gesturePill.textContent = `${text} ${MODEL_LOADING_HINT_SUFFIX}`;
        }
      }, GESTURE_MODEL_HINT_DELAY_MS);
    }
    if (gestureLabel) {
      gestureLabel.textContent = state === 'loading' ? '加载中…' : '手势开';
    }
    if (btnGesture) {
      btnGesture.disabled = state === 'loading';
      btnGesture.setAttribute('aria-pressed', String(state !== 'loading'));
      btnGesture.setAttribute('aria-busy', String(state === 'loading'));
      btnGesture.classList.toggle('is-active', state !== 'loading');
    }

    if (state === 'ready') {
      highlightActiveGestureTip('none');
      syncGesturePaneCollapseUi();
    }
  },
  onLandmarks: (landmarks, gestureName) => {
    highlightActiveGestureTip(gestureName);
    if (!gesturePaneCollapsed) {
      drawGestureSkeleton(landmarks, gestureName);
    } else {
      lastGestureLandmarks = landmarks || null;
      lastGestureName = gestureName || 'none';
    }
  },
  onOrbit: (dTheta, dPhi) => {
    userTookCameraControl = true;
    cameraChoreoActive = false;
    orbitBy(dTheta, dPhi);
  },
  onZoom: (scaleFactor) => {
    userTookCameraControl = true;
    cameraChoreoActive = false;
    zoomBy(scaleFactor);
  },
  onGatherChange: (nextTarget, pulse) => {
    if (nextTarget >= 0.99) {
      const span = Math.max(0.35, 1 - gatherProgress);
      const duration = THREE.MathUtils.clamp(2.8 * (span / 0.76), 1.35, 3.1);
      startGatherTransition(1.0, {
        duration,
        easing: 'ceremonial',
        withCrownBurst: Boolean(pulse)
      });
      return;
    }

    const span = Math.max(0.25, Math.abs(gatherProgress - nextTarget));
    const duration = THREE.MathUtils.clamp(1.8 * (span / 0.76), 0.9, 1.9);
    startGatherTransition(nextTarget, {
      duration,
      easing: 'sine',
      withCrownBurst: false
    });
  },
  onFirework: () => {
    fireworkShow.launchVictoryShow(THEMES[currentCard.theme] || THEMES.gold);
  }
});

if (btnGesture) {
  btnGesture.addEventListener('click', async () => {
    if (gesture.active || gesture.loading) {
      gesture.disable();
      startGatherTransition(1, { duration: 1.8, easing: 'ceremonial', withCrownBurst: false });
      controls.autoRotate = true;
      showToast('已关闭隔空手势');
      return;
    }

    const environmentError = getGestureEnvironmentError();
    if (environmentError) {
      showGestureError(environmentError.message);
      showToast(environmentError.message);
      return;
    }

    clearGestureModelHintTimer();
    if (gestureHud) {
      gestureHud.classList.remove('is-error');
      gestureHud.hidden = true;
    }
    document.body.classList.remove('has-gesture');

    try {
      controls.autoRotate = false;
      await gesture.enable();
    } catch (err) {
      controls.autoRotate = true;
      const message = (err && err.message) || '摄像头手势启动失败，请重试';
      showGestureError(message);
      showToast(message);
    }
  });
}

btnTheme.addEventListener('click', () => {
  const idx = THEME_ORDER.indexOf(currentCard.theme);
  const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  applyTheme(next, true);
  showToast(`已切换「${THEMES[next].label}」主题`);
});

function clampDockToViewport() {
  if (!artDock.classList.contains('is-positioned') || artDock.hidden) return;
  const rect = artDock.getBoundingClientRect();
  const minX = 10;
  const minY = 58;
  const maxX = Math.max(minX, window.innerWidth - rect.width - 10);
  const maxY = Math.max(minY, window.innerHeight - rect.height - 10);

  const clampedX = THREE.MathUtils.clamp(rect.left, minX, maxX);
  const clampedY = THREE.MathUtils.clamp(rect.top, minY, maxY);
  artDock.style.left = `${clampedX}px`;
  artDock.style.top = `${clampedY}px`;
}

function initDraggableGreeting() {
  let dragState = null;

  artGreeting.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    if (e.target instanceof Element && e.target.closest('button, a, input, textarea, select')) {
      return;
    }

    const rect = artDock.getBoundingClientRect();
    artDock.classList.add('is-positioned');
    artDock.style.left = `${rect.left}px`;
    artDock.style.top = `${rect.top}px`;
    artDock.style.bottom = 'auto';

    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height
    };

    artGreeting.classList.add('is-dragging');
    try {
      artGreeting.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unavailable
    }
  });

  artGreeting.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;

    const minX = 10;
    const minY = 58;
    const maxX = Math.max(minX, window.innerWidth - dragState.width - 10);
    const maxY = Math.max(minY, window.innerHeight - dragState.height - 10);

    const nextLeft = THREE.MathUtils.clamp(dragState.originLeft + dx, minX, maxX);
    const nextTop = THREE.MathUtils.clamp(dragState.originTop + dy, minY, maxY);

    artDock.style.left = `${nextLeft}px`;
    artDock.style.top = `${nextTop}px`;
  });

  const endDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    artGreeting.classList.remove('is-dragging');
    try {
      artGreeting.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    dragState = null;
  };

  artGreeting.addEventListener('pointerup', endDrag);
  artGreeting.addEventListener('pointercancel', endDrag);
}

initDraggableGreeting();

btnArtToggle.addEventListener('click', () => {
  const collapsed = artGreeting.classList.toggle('is-collapsed');
  btnArtToggle.setAttribute('aria-expanded', String(!collapsed));
  artToggleText.textContent = collapsed ? '展开文字' : '收起';
  window.requestAnimationFrame(clampDockToViewport);
});

// Customizer Modal Logic
function getFormCardData() {
  return {
    to: inputTo.value.trim().slice(0, 40),
    from: inputFrom.value.trim().slice(0, 30) || DEFAULT_CARD.from,
    theme: THEMES[inputTheme.value] ? inputTheme.value : 'gold'
  };
}

function buildShareUrl(cardData) {
  const params = new URLSearchParams();
  if (cardData.to) params.set('to', cardData.to);
  if (cardData.from !== DEFAULT_CARD.from) params.set('from', cardData.from);
  if (cardData.theme !== 'gold') params.set('theme', cardData.theme);

  const query = params.toString();
  const baseHref = window.location.href.split('?')[0].split('#')[0];
  return `${baseHref}${query ? `?${query}` : ''}`;
}

function syncSharePreview() {
  const shareUrl = buildShareUrl(getFormCardData());
  if (shareUrlOutput) shareUrlOutput.value = shareUrl;
  if (btnTestNewTab) btnTestNewTab.href = shareUrl;
  if (copyStatusEl) copyStatusEl.textContent = '';
}

function openModal() {
  inputTo.value = currentCard.to;
  inputFrom.value = currentCard.from;
  inputTheme.value = currentCard.theme;
  syncSharePreview();
  customModal.hidden = false;
  customModal.setAttribute('aria-hidden', 'false');
}

function closeModal() {
  customModal.hidden = true;
  customModal.setAttribute('aria-hidden', 'true');
}

btnCustomize.addEventListener('click', openModal);
btnModalClose.addEventListener('click', closeModal);
customModal.addEventListener('click', (e) => {
  if (e.target === customModal) closeModal();
});

[inputTo, inputFrom, inputTheme].forEach((el) => {
  if (!el) return;
  el.addEventListener('input', syncSharePreview);
  el.addEventListener('change', syncSharePreview);
});

function readFormIntoCard() {
  const data = getFormCardData();
  currentCard = {
    to: data.to,
    from: data.from,
    theme: data.theme
  };
  renderCardContent();
  applyTheme(currentCard.theme, true);
  return data;
}

btnPreviewApply.addEventListener('click', () => {
  readFormIntoCard();
  const previewParams = new URLSearchParams();
  if (currentCard.to) previewParams.set('to', currentCard.to);
  if (currentCard.from !== DEFAULT_CARD.from) previewParams.set('from', currentCard.from);
  if (currentCard.theme !== 'gold') previewParams.set('theme', currentCard.theme);
  const query = previewParams.toString();
  try {
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
  } catch {
    // Ignore history restrictions if opened via file://
  }
  closeModal();
  showToast('已应用到当前页面（收件人打开此链接时将自动隐藏定制按钮）');
});

async function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (shareUrlOutput) {
    shareUrlOutput.focus();
    shareUrlOutput.select();
    shareUrlOutput.setSelectionRange(0, text.length);
  }
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  return ok;
}

customForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  readFormIntoCard();
  const shareUrl = buildShareUrl(getFormCardData());
  if (shareUrlOutput) shareUrlOutput.value = shareUrl;
  if (btnTestNewTab) btnTestNewTab.href = shareUrl;

  const copied = await copyText(shareUrl);
  if (copyStatusEl) {
    copyStatusEl.textContent = copied ? '已复制 ✓' : '请手动全选框内链接复制';
  }
  showToast(copied ? '专属链接已复制，可直接转发或点“新窗口打开测试”' : '链接已生成，请直接全选框内地址或点“新窗口打开测试”');
});

// Handle visibility changes cleanly on mobile / WeChat
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (gesture.active || gesture.loading) {
      gesture.disable();
      startGatherTransition(1, { duration: 1.8, easing: 'ceremonial', withCrownBurst: false });
      controls.autoRotate = true;
    }
    wasPlayingBeforeHide = audio.isPlaying || audio.isInPrologue;
    if (wasPlayingBeforeHide) {
      audio.stop();
      updateMusicUi(false);
    }
  } else if (wasPlayingBeforeHide && isRevealed) {
    const resumed = audio.start();
    updateMusicUi(resumed);
  }
});

function syncViewportSize() {
  const { w, h } = getViewportSize();
  lastViewportW = w;
  lastViewportH = h;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h, false);
  sharedUniforms.uPixelRatio.value = dpr;
  applyResponsiveCamera(false);
  clampDockToViewport();
}

// Resize listener
let resizeTimer = null;
window.addEventListener('resize', () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(syncViewportSize, 80);
});

function easeInOutSine(t) {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function easeOutQuart(t) {
  return 1 - Math.pow(1 - t, 4);
}

// ---------- Render Loop ----------
let lastTime = performance.now();

function animate(now) {
  requestAnimationFrame(animate);

  // Catch late layout sizing when opened in a new mobile tab
  const { w, h } = getViewportSize();
  if (w !== lastViewportW || h !== lastViewportH) {
    syncViewportSize();
  }

  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  sharedUniforms.uTime.value += dt;
  // Gentle serene levitation of the entire Christmas tree
  const floatY = Math.sin(sharedUniforms.uTime.value * 0.65) * 0.075;
  for (let i = 0; i < treeLayers.length; i++) {
    treeLayers[i].position.y = floatY;
  }

  if (isRevealed && revealStartPerf > 0) {
    const elapsedSec = (now - revealStartPerf) / 1000;

    // 1. Slow dreamy upward layer-by-layer tree weaving over 6.8s, plus independent gesture scatter/gather
    if (!prologueCompleted) {
      const rawT = Math.min(1, elapsedSec / GATHER_DURATION_SEC);
      growProgress = 0.45 * easeOutQuart(rawT) + 0.55 * easeInOutSine(rawT);
      sharedUniforms.uGrow.value = growProgress;
      if (rawT >= 1) {
        prologueCompleted = true;
      }
    }
    if (gatherAnim.active) {
      gatherAnim.elapsed += dt;
      const rawT = Math.min(1, gatherAnim.elapsed / gatherAnim.duration);
      const easedT = gatherAnim.easing === 'ceremonial'
        ? (0.45 * easeOutQuart(rawT) + 0.55 * easeInOutSine(rawT))
        : easeInOutSine(rawT);
      gatherProgress = THREE.MathUtils.lerp(gatherAnim.from, gatherAnim.to, easedT);
      sharedUniforms.uGather.value = gatherProgress;

      if (gatherAnim.pulsePending && !gatherAnim.pulseFired && rawT >= 0.9) {
        gatherAnim.pulseFired = true;
        triggerBurst(new THREE.Vector3(0, TREE_BASE_Y + TREE_HEIGHT + 0.28, 0));
        if (!userMutedAudio) audio.playSparkleChime();
      }

      if (rawT >= 1) {
        gatherProgress = gatherAnim.to;
        sharedUniforms.uGather.value = gatherProgress;
        gatherAnim.active = false;
        gatherAnim.pulsePending = false;
      }
    }

    // 2. Smooth cinematic spherical camera dolly-in & settle over 5.9s (yields immediately on user drag)
    if (cameraChoreoActive && !userTookCameraControl) {
      const camT = Math.min(1, elapsedSec / CAMERA_GLIDE_SEC);
      const camEase = 0.5 * easeOutQuart(camT) + 0.5 * easeInOutSine(camT);
      const r = THREE.MathUtils.lerp(cameraStartRadius, cameraFinalRadius, camEase);
      const y = THREE.MathUtils.lerp(cameraStartPos.y, cameraFinalPos.y, camEase);
      const theta = THREE.MathUtils.lerp(CAMERA_START_AZIMUTH, 0, camEase);
      camera.position.set(Math.sin(theta) * r, y, Math.cos(theta) * r);
      controls.target.copy(cameraBaseTarget);
      if (camT >= 1) {
        cameraChoreoActive = false;
        controls.autoRotate = true;
      }
    }

    // 3. Crown star ignition shockwave at ~5.4s
    if (!starBurstFired && elapsedSec >= STAR_IGNITE_SEC) {
      starBurstFired = true;
      triggerBurst(new THREE.Vector3(0, TREE_BASE_Y + TREE_HEIGHT + 0.28, 0));
    }

    // 4. Finale: reveal borderless artistic typography & toolbar smoothly at ~6.0s
    if (!finaleRevealed && elapsedSec >= FINALE_REVEAL_SEC) {
      finaleRevealed = true;
      if (topBar) topBar.classList.remove('is-cinematic-hidden');
      artDock.hidden = false;
      artDock.classList.add('is-revealed');
    }
  }

  lerpSceneColors(dt);
  updateBurst(dt);
  fireworkShow.update(dt, () => {
    if (!userMutedAudio) audio.playFireworkLaunch();
  });
  controls.update();
  renderer.render(scene, camera);
}

// Initialize Card & Immediately Start 7.5s Entrance Choreography
loadParamsFromUrl();
renderCardContent();
applyTheme(currentCard.theme, false);
startEntrance();
requestAnimationFrame(animate);
