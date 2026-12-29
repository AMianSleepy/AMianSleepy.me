import * as THREE from './vendor/three-bundle.js';
import { OrbitControls } from './vendor/three-bundle.js';
import { ChristmasAudio } from './audio.js';
import {
  AirGestureController,
  GESTURE_MODEL_HINT_DELAY_MS,
  MOBILE_VIEWPORT_WIDTH,
  getGestureEnvironmentError,
  type GestureLandmarkState,
  type NormalizedLandmark
} from './gesture.js';
import { FireworkShowManager, type FireworkShellType } from './fireworks.js';
import {
  buildSkyAndAurora,
  buildDistantForest,
  buildIceReflection,
  buildLeadOrbAndTrail,
  buildGalaxySwirlAndRing,
  buildCrownFlareAndHalo,
  buildAtmosphereExtras,
  type PerfTier,
  type SharedUniforms
} from './scene-builders.js';

// Centralized 6-Stage Opening Timeline Configuration (seconds)
interface TimelineConfig {
  readonly stage1Start: number;
  readonly stage1End: number;
  readonly stage2Start: number;
  readonly stage2End: number;
  readonly stage3Start: number;
  readonly stage3End: number;
  readonly stage4Start: number;
  readonly stage4End: number;
  readonly stage5Start: number;
  readonly stage5End: number;
  readonly stage6Start: number;
  readonly finaleRevealSec: number;
  readonly totalIntroDuration: number;
  readonly cameraGlideSec: number;
}

const TIMELINE_CONFIG: TimelineConfig = {
  stage1Start: 0.0,
  stage1End: 2.2,
  stage2Start: 2.2,
  stage2End: 3.5,
  stage3Start: 3.5,
  stage3End: 4.8,
  stage4Start: 4.8,
  stage4End: 7.0,
  stage5Start: 7.0,
  stage5End: 8.0,
  stage6Start: 8.0,
  finaleRevealSec: 8.15,
  totalIntroDuration: 8.5,
  cameraGlideSec: 8.2
};

type ThemeKey = 'gold' | 'frost' | 'aurora' | 'nebula';

interface ThemePalette {
  readonly label: string;
  readonly bgMeta: string;
  readonly skyTop: THREE.Color;
  readonly skyBottom: THREE.Color;
  readonly auroraA: THREE.Color;
  readonly auroraB: THREE.Color;
  readonly treeLow: THREE.Color;
  readonly treeMid: THREE.Color;
  readonly treeTip: THREE.Color;
  readonly ornamentA: THREE.Color;
  readonly ornamentB: THREE.Color;
  readonly ornamentC: THREE.Color;
  readonly jewelAccent: THREE.Color;
  readonly ribbon: THREE.Color;
  readonly star: THREE.Color;
  readonly ring: THREE.Color;
  readonly snow: THREE.Color;
}

const THEMES: Record<ThemeKey, ThemePalette> = {
  gold: {
    label: '暖金',
    bgMeta: '#040711',
    skyTop: new THREE.Color('#02050f'),
    skyBottom: new THREE.Color('#071326'),
    auroraA: new THREE.Color('#14d8b4'),
    auroraB: new THREE.Color('#2d7cf6'),
    treeLow: new THREE.Color('#189b62'),
    treeMid: new THREE.Color('#ebb44d'),
    treeTip: new THREE.Color('#fff1d2'),
    ornamentA: new THREE.Color('#ff4d66'),
    ornamentB: new THREE.Color('#ffd166'),
    ornamentC: new THREE.Color('#fff4db'),
    jewelAccent: new THREE.Color('#ff4d6d'),
    ribbon: new THREE.Color('#ffe8ad'),
    star: new THREE.Color('#ffec9e'),
    ring: new THREE.Color('#f7c96e'),
    snow: new THREE.Color('#eef6ff')
  },
  frost: {
    label: '冰晶',
    bgMeta: '#020612',
    skyTop: new THREE.Color('#020510'),
    skyBottom: new THREE.Color('#081b36'),
    auroraA: new THREE.Color('#2be8ba'),
    auroraB: new THREE.Color('#1ea8f5'),
    treeLow: new THREE.Color('#7bb4ff'),
    treeMid: new THREE.Color('#d4e8ff'),
    treeTip: new THREE.Color('#ffffff'),
    ornamentA: new THREE.Color('#ffbd62'),
    ornamentB: new THREE.Color('#8ce4ff'),
    ornamentC: new THREE.Color('#ffffff'),
    jewelAccent: new THREE.Color('#ff5c72'),
    ribbon: new THREE.Color('#eef7ff'),
    star: new THREE.Color('#fff8e6'),
    ring: new THREE.Color('#9cd6ff'),
    snow: new THREE.Color('#f4f9ff')
  },
  aurora: {
    label: '极光',
    bgMeta: '#020814',
    skyTop: new THREE.Color('#010612'),
    skyBottom: new THREE.Color('#061d34'),
    auroraA: new THREE.Color('#22f5c8'),
    auroraB: new THREE.Color('#38bdf8'),
    treeLow: new THREE.Color('#0b4f6c'),
    treeMid: new THREE.Color('#22c6d4'),
    treeTip: new THREE.Color('#e2f9ff'),
    ornamentA: new THREE.Color('#6ee7f9'),
    ornamentB: new THREE.Color('#a78bfa'),
    ornamentC: new THREE.Color('#f0fdfa'),
    jewelAccent: new THREE.Color('#ffd166'),
    ribbon: new THREE.Color('#e0f2fe'),
    star: new THREE.Color('#bae6fd'),
    ring: new THREE.Color('#38bdf8'),
    snow: new THREE.Color('#e0f2fe')
  },
  nebula: {
    label: '星云',
    bgMeta: '#090414',
    skyTop: new THREE.Color('#070312'),
    skyBottom: new THREE.Color('#1b0b2e'),
    auroraA: new THREE.Color('#c084fc'),
    auroraB: new THREE.Color('#f472b6'),
    treeLow: new THREE.Color('#4c1d95'),
    treeMid: new THREE.Color('#e25597'),
    treeTip: new THREE.Color('#fff0f6'),
    ornamentA: new THREE.Color('#fb7185'),
    ornamentB: new THREE.Color('#c084fc'),
    ornamentC: new THREE.Color('#fef3c7'),
    jewelAccent: new THREE.Color('#ffd166'),
    ribbon: new THREE.Color('#fde68a'),
    star: new THREE.Color('#fbcfe8'),
    ring: new THREE.Color('#e879f9'),
    snow: new THREE.Color('#fdf2f8')
  }
};

function isThemeKey(value: string): value is ThemeKey {
  return Object.prototype.hasOwnProperty.call(THEMES, value);
}

const THEME_ORDER: readonly ThemeKey[] = ['frost', 'gold', 'aurora', 'nebula'];

interface CardState {
  to: string;
  from: string;
  theme: ThemeKey;
}

const DEFAULT_CARD: CardState = {
  to: '',
  from: 'AMian',
  theme: 'frost'
};

const TOAST_DURATION_MS = 5000;
const MODEL_LOADING_HINT_SUFFIX = '正在下载手势模型（约 22MB），请稍候';

type ElementCtor<T extends HTMLElement> = new () => T;

function getEl<T extends HTMLElement>(id: string, ctor: ElementCtor<T>): T | null {
  const el = document.getElementById(id);
  return el instanceof ctor ? el : null;
}

function getRequiredEl<T extends HTMLElement>(id: string, ctor: ElementCtor<T>): T {
  const el = getEl(id, ctor);
  if (!el) {
    throw new Error(`Missing required element #${id}`);
  }
  return el;
}

interface VendorFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface VendorFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface PointerDownInfo {
  x: number;
  y: number;
  time: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originLeft: number;
  originTop: number;
  width: number;
  height: number;
}

type GatherEasing = 'sine' | 'ceremonial';

interface GatherAnimState {
  active: boolean;
  from: number;
  to: number;
  elapsed: number;
  duration: number;
  easing: GatherEasing;
  pulsePending: boolean;
  pulseFired: boolean;
}

interface GatherTransitionOptions {
  duration?: number;
  easing?: GatherEasing;
  withCrownBurst?: boolean;
}

interface SpiralFilamentConfig {
  readonly turns: number;
  readonly phase: number;
  readonly radiusScale: number;
  readonly amp: number;
  readonly opacity: number;
  readonly useRibbonCol: number;
}

type TreeLayer = THREE.Points | THREE.Line | THREE.Mesh;

type GestureSkeletonState = GestureLandmarkState | 'error';

// DOM References
const canvas = getRequiredEl('scene-canvas', HTMLCanvasElement);
const artDock = getRequiredEl('art-dock', HTMLElement);
const artGreeting = getRequiredEl('art-greeting', HTMLElement);
const btnArtToggle = getRequiredEl('btn-art-toggle', HTMLButtonElement);
const artToggleText = getRequiredEl('art-toggle-text', HTMLElement);
const artToEl = getRequiredEl('art-to', HTMLElement);
const artFromEl = getRequiredEl('art-from', HTMLElement);

const topBar = getEl('top-bar', HTMLElement);
const btnMusic = getRequiredEl('btn-music', HTMLButtonElement);
const musicIcon = getRequiredEl('music-icon', HTMLElement);
const musicLabel = getRequiredEl('music-label', HTMLElement);
const btnTheme = getRequiredEl('btn-theme', HTMLButtonElement);
const themeLabel = getRequiredEl('theme-label', HTMLElement);
const btnGesture = getEl('btn-gesture', HTMLButtonElement);
const gestureLabel = getEl('gesture-label', HTMLElement);
const gestureHud = getEl('gesture-hud', HTMLElement);
const gesturePill = getEl('gesture-pill', HTMLElement);
const btnGestureHelp = getEl('btn-gesture-help', HTMLButtonElement);
const gestureSkeleton = getEl('gesture-skeleton', HTMLCanvasElement);
const gestureStageEmpty = getEl('gesture-stage-empty', HTMLElement);
const gestureTipItems = document.querySelectorAll<HTMLElement>('.gesture-tip-item[data-gesture]');
const btnFullscreen = getEl('btn-fullscreen', HTMLButtonElement);
const btnExitImmersive = getEl('btn-exit-immersive', HTMLButtonElement);
const btnCustomize = getEl('btn-customize', HTMLButtonElement);

const customModal = getRequiredEl('custom-modal', HTMLElement);
const btnModalClose = getRequiredEl('btn-modal-close', HTMLButtonElement);
const customForm = getRequiredEl('custom-form', HTMLFormElement);
const inputTo = getRequiredEl('input-to', HTMLInputElement);
const inputFrom = getRequiredEl('input-from', HTMLInputElement);
const inputTheme = getRequiredEl('input-theme', HTMLSelectElement);
const shareUrlOutput = getEl('share-url-output', HTMLInputElement);
const copyStatusEl = getEl('copy-status', HTMLElement);
const btnTestNewTab = getEl('btn-test-new-tab', HTMLAnchorElement);
const btnPreviewApply = getRequiredEl('btn-preview-apply', HTMLButtonElement);
const toastEl = getEl('toast', HTMLElement);
const audioHintPill = getEl('audio-hint-pill', HTMLElement);
const bootLoader = getEl('boot-loader', HTMLElement);
const fallbackEl = getEl('webgl-fallback', HTMLElement);

const audio = new ChristmasAudio();

let currentCard: CardState = { ...DEFAULT_CARD };
let toastTimer: number | null = null;
let gestureModelHintTimer: number | null = null;
let isRevealed = false;
let growProgress = 0; // 0 -> 1 during Stage 4
let gatherProgress = 1; // 1 = assembled tree, 0.24 = palm-open stardust scatter
let gatherTarget = 1;
let revealStartPerf = 0;
let starBurstFired = false;
let openingSalvoFired = false;
let nextAmbientFireworkSec = 0;
let ambientSideIdx = 0;
let finaleRevealed = false;
let cameraChoreoActive = false;
let userTookCameraControl = false;
let userMutedAudio = false;
let wasPlayingBeforeHide = false;

function showToast(text: string): void {
  if (!toastEl) return;
  toastEl.textContent = text;
  toastEl.classList.add('is-visible');
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('is-visible');
  }, TOAST_DURATION_MS);
}

function clearGestureModelHintTimer(): void {
  if (gestureModelHintTimer !== null) {
    clearTimeout(gestureModelHintTimer);
    gestureModelHintTimer = null;
  }
}

function showGestureError(text: string): void {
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

function loadParamsFromUrl(): void {
  const params = new URLSearchParams(window.location.search);
  const to = (params.get('to') || '').trim().slice(0, 40);
  const from = (params.get('from') || '').trim().slice(0, 30);
  const theme = params.get('theme') || DEFAULT_CARD.theme;
  const hideParam = (params.get('hide') || '').toLowerCase();
  const hideCustomize = Boolean(to || from) || hideParam === '1' || hideParam === 'true' || params.get('clean') === '1';

  currentCard = {
    to,
    from: from || DEFAULT_CARD.from,
    theme: isThemeKey(theme) ? theme : DEFAULT_CARD.theme
  };

  setCustomizeButtonHidden(hideCustomize);
}

function setCustomizeButtonHidden(hidden: boolean): void {
  if (btnCustomize) btnCustomize.hidden = hidden;
}

function renderCardContent(): void {
  if (currentCard.to) {
    artToEl.textContent = `Dear ${currentCard.to},`;
    artToEl.hidden = false;
  } else {
    artToEl.hidden = true;
  }
  artFromEl.textContent = `— ${currentCard.from || DEFAULT_CARD.from}`;
}

function updateMusicUi(playing: boolean): void {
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

function getViewportSize(): { w: number; h: number } {
  const w = Math.max(1, window.innerWidth || document.documentElement.clientWidth || canvas.clientWidth || 390);
  const h = Math.max(1, window.innerHeight || document.documentElement.clientHeight || canvas.clientHeight || 844);
  return { w, h };
}

const isMobileViewport = (): boolean => getViewportSize().w < MOBILE_VIEWPORT_WIDTH;

function getPerformanceTier(): PerfTier {
  const mobile = isMobileViewport() || /Android|Mobile|iPhone|iPad|MicroMessenger/i.test(navigator.userAgent || '');
  const cores = navigator.hardwareConcurrency || 4;
  if (mobile) return 'mobile';
  if (cores <= 4) return 'mid';
  return 'high';
}

// ---------- Three.js Scene Setup ----------
function createRendererSafe(): THREE.WebGLRenderer | null {
  const attempts: NonNullable<ConstructorParameters<typeof THREE.WebGLRenderer>[0]>[] = [
    { canvas, antialias: true, alpha: false, powerPreference: 'high-performance' },
    { canvas, antialias: false, alpha: false }
  ];
  for (const opts of attempts) {
    try {
      const r = new THREE.WebGLRenderer(opts);
      if (r && r.getContext()) return r;
    } catch {
      // Try fallback renderer config
    }
  }
  return null;
}

const rendererInstance = createRendererSafe();
if (bootLoader) bootLoader.hidden = true;
if (!rendererInstance) {
  if (fallbackEl) fallbackEl.hidden = false;
  if (topBar) topBar.classList.remove('is-cinematic-hidden');
  artDock.hidden = false;
  artDock.classList.add('is-revealed');
  throw new Error('WebGL not supported');
}
const renderer: THREE.WebGLRenderer = rendererInstance;
if (fallbackEl) fallbackEl.hidden = true;

canvas.addEventListener('webglcontextlost', (e: Event) => {
  e.preventDefault();
});

const initialView = getViewportSize();
let lastViewportW = initialView.w;
let lastViewportH = initialView.h;
const perfTier: PerfTier = getPerformanceTier();

renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(initialView.w, initialView.h, false);

const scene = new THREE.Scene();
const sceneFog = new THREE.FogExp2(0x030816, 0.032);
scene.fog = sceneFog;

const camera = new THREE.PerspectiveCamera(48, initialView.w / initialView.h, 0.1, 140);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.enablePan = false;
controls.minDistance = 2.8;
controls.maxDistance = 20.0;
controls.minPolarAngle = Math.PI * 0.18;
controls.maxPolarAngle = Math.PI * 0.58;
controls.autoRotate = false;
controls.autoRotateSpeed = 0.28;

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

function computeCameraStartFromFinal(): void {
  cameraFinalRadius = cameraFinalPos.z;
  cameraStartRadius = cameraFinalRadius * 1.24;
  cameraStartPos.set(
    Math.sin(CAMERA_START_AZIMUTH) * cameraStartRadius,
    cameraFinalPos.y + 0.12,
    Math.cos(CAMERA_START_AZIMUTH) * cameraStartRadius
  );
}

function applyResponsiveCamera(resetPosition = false): void {
  const { w, h } = getViewportSize();
  const aspect = w / h;
  camera.aspect = aspect;

  if (aspect < 0.78) {
    camera.clearViewOffset();
    cameraBaseTarget.set(0, 0.08, 0);
    cameraFinalPos.set(0, 0.72, 12.2);
  } else if (w >= 960) {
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

const initTheme = THEMES[DEFAULT_CARD.theme];
const sharedUniforms: SharedUniforms = {
  uTime: { value: 0 },
  uGrow: { value: 0 },
  uGather: { value: 1 },
  uStage2: { value: 0 },
  uStage3: { value: 0 },
  uStage4: { value: 0 },
  uStage5: { value: 0 },
  uAuroraBoost: { value: 0.22 },
  uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
  uPulseTime: { value: -10 },
  uPulseOrigin: { value: new THREE.Vector3(0, 0.5, 0) },
  uSkyTop: { value: initTheme.skyTop.clone() },
  uSkyBottom: { value: initTheme.skyBottom.clone() },
  uAuroraA: { value: initTheme.auroraA.clone() },
  uAuroraB: { value: initTheme.auroraB.clone() },
  uTreeLow: { value: initTheme.treeLow.clone() },
  uTreeMid: { value: initTheme.treeMid.clone() },
  uTreeTip: { value: initTheme.treeTip.clone() },
  uOrnA: { value: initTheme.ornamentA.clone() },
  uOrnB: { value: initTheme.ornamentB.clone() },
  uOrnC: { value: initTheme.ornamentC.clone() },
  uJewelAccent: { value: initTheme.jewelAccent.clone() },
  uRibbon: { value: initTheme.ribbon.clone() },
  uStar: { value: initTheme.star.clone() },
  uRing: { value: initTheme.ring.clone() },
  uSnow: { value: initTheme.snow.clone() }
};

function applyTheme(themeKey: string, animate = false): void {
  const resolvedKey: ThemeKey = isThemeKey(themeKey) ? themeKey : DEFAULT_CARD.theme;
  const t = THEMES[resolvedKey];
  currentCard.theme = resolvedKey;
  document.body.setAttribute('data-theme', currentCard.theme);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', t.bgMeta);
  themeLabel.textContent = t.label;
  if (inputTheme) inputTheme.value = currentCard.theme;

  if (!animate) {
    sharedUniforms.uSkyTop.value.copy(t.skyTop);
    sharedUniforms.uSkyBottom.value.copy(t.skyBottom);
    sharedUniforms.uAuroraA.value.copy(t.auroraA);
    sharedUniforms.uAuroraB.value.copy(t.auroraB);
    sharedUniforms.uTreeLow.value.copy(t.treeLow);
    sharedUniforms.uTreeMid.value.copy(t.treeMid);
    sharedUniforms.uTreeTip.value.copy(t.treeTip);
    sharedUniforms.uOrnA.value.copy(t.ornamentA);
    sharedUniforms.uOrnB.value.copy(t.ornamentB);
    sharedUniforms.uOrnC.value.copy(t.ornamentC);
    sharedUniforms.uJewelAccent.value.copy(t.jewelAccent);
    sharedUniforms.uRibbon.value.copy(t.ribbon);
    sharedUniforms.uStar.value.copy(t.star);
    sharedUniforms.uRing.value.copy(t.ring);
    sharedUniforms.uSnow.value.copy(t.snow);
    sceneFog.color.copy(t.skyTop);
  }
}

function lerpSceneColors(dt: number): void {
  const t = THEMES[currentCard.theme] || THEMES[DEFAULT_CARD.theme];
  const k = Math.min(1, dt * 4.5);
  sharedUniforms.uSkyTop.value.lerp(t.skyTop, k);
  sharedUniforms.uSkyBottom.value.lerp(t.skyBottom, k);
  sharedUniforms.uAuroraA.value.lerp(t.auroraA, k);
  sharedUniforms.uAuroraB.value.lerp(t.auroraB, k);
  sharedUniforms.uTreeLow.value.lerp(t.treeLow, k);
  sharedUniforms.uTreeMid.value.lerp(t.treeMid, k);
  sharedUniforms.uTreeTip.value.lerp(t.treeTip, k);
  sharedUniforms.uOrnA.value.lerp(t.ornamentA, k);
  sharedUniforms.uOrnB.value.lerp(t.ornamentB, k);
  sharedUniforms.uOrnC.value.lerp(t.ornamentC, k);
  sharedUniforms.uJewelAccent.value.lerp(t.jewelAccent, k);
  sharedUniforms.uRibbon.value.lerp(t.ribbon, k);
  sharedUniforms.uStar.value.lerp(t.star, k);
  sharedUniforms.uRing.value.lerp(t.ring, k);
  sharedUniforms.uSnow.value.lerp(t.snow, k);
  sceneFog.color.lerp(t.skyTop, k);
}

// ---------- 1. High-Density Fine Star-Sand Christmas Tree ----------
const TREE_HEIGHT = 5.65;
const TREE_BASE_Y = -2.45;
const TREE_MAX_RADIUS = 2.38;

function createChaosPosition(radiusMin = 3.5, radiusMax = 9.5): [number, number, number] {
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

function buildTreeSystem(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  // Adaptive high-density star-sand particle counts (Desktop high: 42,000 / Mid: 28,000 / Mobile: 14,000)
  const counts = perfTier === 'high'
    ? { needle: 38000, ornament: 2600, trunk: 1400 }
    : perfTier === 'mid'
      ? { needle: 25200, ornament: 1800, trunk: 1000 }
      : { needle: 12400, ornament: 1050, trunk: 550 };

  const total = counts.needle + counts.ornament + counts.trunk;
  const positions = new Float32Array(total * 3);
  const chaosPos = new Float32Array(total * 3);
  const roles = new Float32Array(total);
  const phases = new Float32Array(total);
  const sizes = new Float32Array(total);
  const heightNorms = new Float32Array(total);
  const radialNorms = new Float32Array(total);

  let idx = 0;
  const tiers = 9;

  // Ultra-fine luminous star-sand needles sculpted into 9 lush drooping conifer boughs
  for (let i = 0; i < counts.needle; i++) {
    const h = Math.pow(Math.random(), 0.90);
    const y = TREE_BASE_Y + h * TREE_HEIGHT;

    const tierPos = (h * tiers) % 1;
    const tierFlare = 1.0 - 0.54 * Math.pow(tierPos, 0.72);
    const coneRadius = (1.0 - h) * TREE_MAX_RADIUS * (0.62 + 0.44 * tierFlare);

    const branches = 7 + Math.floor((1 - h) * 6);
    const branchIdx = Math.floor(Math.random() * branches);
    const spokeAngle = branchIdx * ((Math.PI * 2) / branches) + h * 1.45;

    const radialBias = 0.20 + 0.80 * Math.pow(Math.random(), 0.48);
    const twigFan = (Math.random() - 0.5) * (0.22 + 0.36 * radialBias);
    const twigSubAngle = (Math.random() - 0.5) * 0.10;
    const angle = spokeAngle + twigFan + twigSubAngle;

    const r = coneRadius * radialBias + (Math.random() - 0.5) * 0.03;
    const droop = -0.25 * Math.pow(radialBias, 1.15) * (1 - h * 0.40) + (Math.random() - 0.5) * 0.022;

    positions[idx * 3] = Math.cos(angle) * r;
    positions[idx * 3 + 1] = y + droop;
    positions[idx * 3 + 2] = Math.sin(angle) * r;

    const c = createChaosPosition(3.0, 8.8);
    chaosPos[idx * 3] = c[0];
    chaosPos[idx * 3 + 1] = c[1];
    chaosPos[idx * 3 + 2] = c[2];

    roles[idx] = 0;
    phases[idx] = Math.random() * Math.PI * 2;
    sizes[idx] = (0.62 + Math.random() * 0.56) * (radialBias > 0.76 ? 1.14 : 0.94);
    heightNorms[idx] = h;
    radialNorms[idx] = radialBias;
    idx++;
  }

  // Jewel ornaments & warm champagne micro bulbs along outer bough tips
  for (let i = 0; i < counts.ornament; i++) {
    const tierIdx = Math.floor(Math.random() * tiers);
    const tierLocal = 0.04 + Math.random() * 0.52;
    const h = Math.min(0.95, Math.max(0.03, (tierIdx + tierLocal) / tiers));
    const y = TREE_BASE_Y + h * TREE_HEIGHT;
    const tierPos = (h * tiers) % 1;
    const tierFlare = 1.0 - 0.54 * Math.pow(tierPos, 0.72);
    const coneRadius = (1.0 - h) * TREE_MAX_RADIUS * (0.62 + 0.44 * tierFlare);

    const angle = Math.random() * Math.PI * 2;
    const r = coneRadius * (0.86 + Math.random() * 0.15);

    positions[idx * 3] = Math.cos(angle) * r;
    positions[idx * 3 + 1] = y - 0.12;
    positions[idx * 3 + 2] = Math.sin(angle) * r;

    const c = createChaosPosition(3.5, 9.5);
    chaosPos[idx * 3] = c[0];
    chaosPos[idx * 3 + 1] = c[1];
    chaosPos[idx * 3 + 2] = c[2];

    roles[idx] = 1 + (i % 3);
    phases[idx] = Math.random() * Math.PI * 2;
    sizes[idx] = 1.35 + Math.random() * 1.0;
    heightNorms[idx] = h;
    radialNorms[idx] = 1.0;
    idx++;
  }

  // Fine shimmering base trunk
  for (let i = 0; i < counts.trunk; i++) {
    const h = Math.random();
    const y = TREE_BASE_Y - 0.36 + h * 0.68;
    const angle = Math.random() * Math.PI * 2;
    const r = (0.11 + Math.random() * 0.13) * (1.12 - h * 0.28);

    positions[idx * 3] = Math.cos(angle) * r;
    positions[idx * 3 + 1] = y;
    positions[idx * 3 + 2] = Math.sin(angle) * r;

    const c = createChaosPosition(2.5, 6.5);
    chaosPos[idx * 3] = c[0];
    chaosPos[idx * 3 + 1] = c[1];
    chaosPos[idx * 3 + 2] = c[2];

    roles[idx] = 4;
    phases[idx] = Math.random() * Math.PI * 2;
    sizes[idx] = 0.5 + Math.random() * 0.38;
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

      float easeOutCubic(float t) {
        float inv = 1.0 - clamp(t, 0.0, 1.0);
        return 1.0 - inv * inv * inv;
      }

      void main() {
        vRole = aRole;
        vPhase = aPhase;
        vHeight = aHeightNorm;
        vRadial = aRadialNorm;

        // Stage 4: strict bottom-to-top tiered emergence from nebula silhouette
        float azim = mod(atan(position.z, position.x) + 6.2831853, 6.2831853) / 6.2831853;
        float waveSpan = 0.22;
        float startAt = aHeightNorm * (1.0 - waveSpan) + azim * 0.03;
        float localGrow = clamp((uGrow - startAt) / waveSpan, 0.0, 1.0);
        float growEase = easeOutCubic(localGrow);
        vGrowVis = smoothstep(0.0, 0.24, localGrow);

        vec3 grownPos = mix(vec3(position.x * 0.42, position.y - 0.14, position.z * 0.42), position, growEase);

        // Air-gesture scatter/gather wave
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
        float breeze = sin(uTime * 1.25 + aHeightNorm * 4.5 + aPhase) * 0.028 * aRadialNorm * ease * growEase;
        targetPos.x += breeze;
        targetPos.z += cos(uTime * 1.0 + aPhase) * 0.02 * aRadialNorm * ease * growEase;

        vec3 finalPos = mix(chaosSwirled, targetPos, ease);

        float age = uTime - uPulseTime;
        float pulse = 0.0;
        if (age >= 0.0 && age < 1.8) {
          float dist = distance(finalPos, uPulseOrigin);
          float waveRadius = age * 4.4;
          float waveDiff = (dist - waveRadius) * 1.7;
          float band = exp(-(waveDiff * waveDiff));
          pulse = band * (1.0 - age / 1.8);
          finalPos += normalize(finalPos - uPulseOrigin + vec3(0.0001)) * pulse * 0.13;
        }
        vPulse = pulse;

        vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float twinkle = 0.82 + 0.24 * sin(uTime * 1.9 + aPhase * 3.0);
        float sizeScale = aSize * twinkle * (0.55 + 0.45 * growEase) * (1.0 + pulse * 0.65);
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        float maxPt = (aRole > 0.5 && aRole < 3.5) ? 13.5 : (aRole > 3.5 ? 5.5 : 6.2);
        gl_PointSize = clamp(sizeScale * uPixelRatio * atten, 1.0, maxPt);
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
      uniform vec3 uJewelAccent;

      varying float vRole;
      varying float vPhase;
      varying float vHeight;
      varying float vRadial;
      varying float vGather;
      varying float vGrowVis;
      varying float vPulse;

      void main() {
        if (vGrowVis <= 0.002) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        float breathe = 0.78 + 0.24 * sin(uTime * 1.95 + vPhase * 4.2);
        vec3 col;
        float alpha;

        if (vRole < 0.5) {
          // Luminous frosted pine needles with velvety star-sand sheen
          float core = exp(-d * d * 28.0);
          float rim = exp(-d * d * 9.5) * 0.30;
          float depthShade = 0.72 + 0.28 * vRadial;
          vec3 lowToMid = mix(uTreeLow, uTreeMid, smoothstep(0.14, 0.62, vHeight));
          vec3 gradCol = mix(lowToMid, uTreeTip, smoothstep(0.60, 0.96, vHeight));
          float tipLight = smoothstep(0.72, 1.0, vRadial) * 0.28 * smoothstep(0.18, 0.75, vHeight);
          col = mix(gradCol, uTreeTip, tipLight) * depthShade;
          col = mix(col, vec3(1.0), core * (0.16 + 0.24 * vHeight) + vPulse * 0.5);
          alpha = (core + rim) * (0.64 + 0.30 * vGather) * vGrowVis;
        } else if (vRole < 3.5) {
          vec3 gemCol = vRole < 1.5 ? uOrnA : (vRole < 2.5 ? uOrnB : uOrnC);
          // Warm holiday ruby/coral/jewel glints on ~14% of outer baubles for luminous contrast
          float jewelPick = step(0.86, fract(vPhase * 3.17));
          gemCol = mix(gemCol, uJewelAccent, jewelPick * 0.88);
          float spec = exp(-d * d * 52.0);
          float gemBody = smoothstep(0.34, 0.05, d) * 0.48;
          float flareWeight = step(0.85, mod(vPhase, 2.0));
          float rayH = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 7.0);
          float rayV = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 7.0);
          vec2 diagUv = vec2(uv.x * 0.7071 - uv.y * 0.7071, uv.x * 0.7071 + uv.y * 0.7071);
          float rayX = (exp(-abs(diagUv.y) * 30.0) * exp(-abs(diagUv.x) * 9.0) + exp(-abs(diagUv.x) * 30.0) * exp(-abs(diagUv.y) * 9.0)) * 0.52;
          float starBreath = 0.55 + 0.45 * sin(uTime * 2.6 + vPhase * 2.2);
          float crossFlare = (rayH + rayV + rayX) * 0.52 * flareWeight * starBreath;

          col = mix(gemCol, vec3(1.0), spec * 0.74 + crossFlare * 0.72 + vPulse * 0.45);
          alpha = (spec + gemBody + crossFlare) * (0.48 + 0.62 * vGather) * vGrowVis;
        } else {
          float core = exp(-d * d * 44.0);
          float rim = exp(-d * d * 16.0) * 0.24;
          col = mix(vec3(0.82, 0.56, 0.28), vec3(1.0, 0.88, 0.68), core * 0.4);
          alpha = (core + rim) * 0.74 * vGrowVis;
        }

        gl_FragColor = vec4(col * breathe * (1.0 + vPulse * 0.85), clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 2. Multi-Layer Luminous Spiral Filaments (THREE.Line) + Fine Companion Bulbs ----------
function buildSpiralFilaments(): THREE.Line<THREE.BufferGeometry, THREE.ShaderMaterial>[] {
  const configs: readonly SpiralFilamentConfig[] = [
    { turns: 5.4, phase: 0.0, radiusScale: 1.005, amp: 0.025, opacity: 0.68, useRibbonCol: 1.0 },
    { turns: 4.8, phase: Math.PI * 0.88, radiusScale: 0.985, amp: 0.022, opacity: 0.48, useRibbonCol: 0.55 }
  ];

  const lines: THREE.Line<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  const segs = 520;

  configs.forEach((cfg) => {
    const pos = new Float32Array((segs + 1) * 3);
    const heights = new Float32Array(segs + 1);

    for (let i = 0; i <= segs; i++) {
      const h = i / segs;
      const y = TREE_BASE_Y + 0.08 + h * (TREE_HEIGHT - 0.10);
      const wave = Math.sin(h * Math.PI * 16.0 + cfg.phase) * cfg.amp * (1.0 - h * 0.5);
      const r = (1.0 - h) * (TREE_MAX_RADIUS * cfg.radiusScale) + 0.03 + wave;
      const ang = h * Math.PI * 2 * cfg.turns + cfg.phase;

      pos[i * 3] = Math.cos(ang) * r;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = Math.sin(ang) * r;
      heights[i] = h;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aHeightNorm', new THREE.BufferAttribute(heights, 1));

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: sharedUniforms.uTime,
        uGrow: sharedUniforms.uGrow,
        uGather: sharedUniforms.uGather,
        uRibbon: sharedUniforms.uRibbon,
        uStar: sharedUniforms.uStar,
        uOrnA: sharedUniforms.uOrnA,
        uOpacity: { value: cfg.opacity },
        uColorMix: { value: cfg.useRibbonCol }
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute float aHeightNorm;
        uniform float uTime;
        uniform float uGrow;
        uniform float uGather;
        varying float vAlpha;
        varying float vHeight;

        void main() {
          vHeight = aHeightNorm;
          float waveSpan = 0.22;
          float startAt = aHeightNorm * (1.0 - waveSpan);
          float localGrow = clamp((uGrow - startAt) / waveSpan, 0.0, 1.0);
          float growVis = smoothstep(0.0, 0.35, localGrow);
          float gatherFade = smoothstep(0.45, 1.0, uGather);
          float shimmer = 0.78 + 0.22 * sin(uTime * 2.1 - aHeightNorm * 20.0);
          vAlpha = growVis * gatherFade * shimmer;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uRibbon;
        uniform vec3 uStar;
        uniform vec3 uOrnA;
        uniform float uOpacity;
        uniform float uColorMix;
        varying float vAlpha;
        varying float vHeight;

        void main() {
          if (vAlpha <= 0.004) discard;
          vec3 icySilver = vec3(0.84, 0.93, 1.0);
          vec3 col = mix(icySilver, uRibbon, uColorMix);
          col = mix(col, uStar, smoothstep(0.65, 1.0, vHeight) * 0.45);

          // Traveling golden-white light comet pulses spiraling up the ribbon
          float flowA = abs(fract(vHeight * 2.0 - uTime * 0.24) - 0.5);
          float flowB = abs(fract(vHeight * 1.4 - uTime * 0.16 + 0.5) - 0.5);
          float comet = exp(-flowA * flowA * 220.0) + 0.75 * exp(-flowB * flowB * 180.0);
          col = mix(col, mix(uOrnA, vec3(1.0), 0.55), clamp(comet, 0.0, 1.0));

          float outAlpha = uOpacity * vAlpha * (1.0 + comet * 0.85);
          gl_FragColor = vec4(col, clamp(outAlpha, 0.0, 1.0));
        }
      `
    });

    lines.push(new THREE.Line(geo, mat));
  });

  return lines;
}

function buildRibbonSystem(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const count = perfTier === 'mobile' ? 950 : (perfTier === 'mid' ? 1600 : 2400);
  const positions = new Float32Array(count * 3);
  const chaosPos = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const heightNorms = new Float32Array(count);
  const isBulb = new Float32Array(count);

  const turns = 5.4;
  for (let i = 0; i < count; i++) {
    const strand = i % 2;
    const h = i / count;
    const y = TREE_BASE_Y + 0.1 + h * (TREE_HEIGHT - 0.12);
    const radius = (1.0 - h) * (TREE_MAX_RADIUS * 1.005) + 0.03;
    const angle = h * Math.PI * 2 * turns + strand * Math.PI;

    const bulb = i % 7 === 0 ? 1.0 : 0.0;
    const jitter = bulb ? 0.015 : 0.04;
    positions[i * 3] = Math.cos(angle) * (radius + (Math.random() - 0.5) * jitter);
    positions[i * 3 + 1] = y + (Math.random() - 0.5) * jitter;
    positions[i * 3 + 2] = Math.sin(angle) * (radius + (Math.random() - 0.5) * jitter);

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
      varying float vSurge;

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

        vec3 grownPos = mix(vec3(position.x * 0.45, position.y - 0.14, position.z * 0.45), position, growEase);
        float localP = clamp((uGather * 1.45) - aHeightNorm * 0.45, 0.0, 1.0);
        float ease = easeOutCubic(localP);
        vGather = ease;

        vec3 pos = mix(aChaosPos, grownPos, ease);
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float surgeWave = pow(0.5 + 0.5 * sin(uTime * 3.1 - aHeightNorm * 22.0), 10.0);
        vSurge = surgeWave;
        float wave = 0.80 + 0.26 * sin(uTime * 2.4 - aPhase) + surgeWave * 0.72;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        float baseSize = aIsBulb > 0.5 ? 1.28 : 0.64;
        float maxPt = aIsBulb > 0.5 ? 13.5 : 6.4;
        gl_PointSize = clamp(baseSize * wave * (0.45 + 0.55 * growEase) * uPixelRatio * atten, 1.0, maxPt);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uRibbon;
      uniform vec3 uOrnA;
      varying float vPhase;
      varying float vGather;
      varying float vGrowVis;
      varying float vIsBulb;
      varying float vSurge;

      void main() {
        if (vGrowVis <= 0.002) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        float core = exp(-d * d * 46.0);
        float rim = exp(-d * d * 14.0) * 0.28;
        float flare = 0.0;
        if (vIsBulb > 0.5 || vSurge > 0.35) {
          float rx = exp(-abs(uv.y) * 26.0) * exp(-abs(uv.x) * 7.5);
          float ry = exp(-abs(uv.x) * 26.0) * exp(-abs(uv.y) * 7.5);
          flare = (rx + ry) * (vIsBulb > 0.5 ? 0.38 : 0.24) * (1.0 + vSurge * 0.8);
        }
        float flow = 0.78 + 0.26 * sin(uTime * 2.6 - vPhase) + vSurge * 0.55;
        vec3 baseTint = mix(uRibbon, uOrnA, clamp(vSurge * 0.75, 0.0, 0.85));
        vec3 col = mix(baseTint, vec3(1.0), core * 0.68 + flare * 0.65);
        float alpha = (core + rim + flare) * (0.35 + 0.72 * vGather) * flow * vGrowVis;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 3. Crown 3D Faceted Crystal Star ----------
const STAR_Y = TREE_BASE_Y + TREE_HEIGHT + 0.28;

function buildCrownStar(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const count = 720;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const sizes = new Float32Array(count);

  const outerR = 0.44;
  const innerR = 0.17;

  for (let i = 0; i < count; i++) {
    let x: number;
    let y: number;
    let z: number;
    if (i < 360) {
      const pointIdx = i % 10;
      const nextIdx = (pointIdx + 1) % 10;
      const a0 = (pointIdx * Math.PI) / 5 + Math.PI / 2;
      const a1 = (nextIdx * Math.PI) / 5 + Math.PI / 2;
      const r0 = pointIdx % 2 === 0 ? outerR : innerR;
      const r1 = nextIdx % 2 === 0 ? outerR : innerR;

      const t = Math.random();
      const layer = i % 2 === 0 ? 1.0 : 0.72;
      x = (Math.cos(a0) * r0 * (1 - t) + Math.cos(a1) * r1 * t) * layer + (Math.random() - 0.5) * 0.006;
      y = (Math.sin(a0) * r0 * (1 - t) + Math.sin(a1) * r1 * t) * layer + (Math.random() - 0.5) * 0.006;
      z = (Math.random() - 0.5) * 0.036;
    } else if (i < 540) {
      const pointIdx = i % 10;
      const ang = (pointIdx * Math.PI) / 5 + Math.PI / 2;
      const rVertex = pointIdx % 2 === 0 ? outerR : innerR;
      const t = Math.random();
      const apexZ = i % 2 === 0 ? 0.095 : -0.095;
      x = Math.cos(ang) * rVertex * t;
      y = Math.sin(ang) * rVertex * t;
      z = apexZ * (1 - t);
    } else {
      const angle = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 1.35) * 0.34;
      x = Math.cos(angle) * r;
      y = Math.sin(angle) * r;
      z = (Math.random() - 0.5) * 0.12;
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y + STAR_Y;
    positions[i * 3 + 2] = z;
    phases[i] = Math.random() * Math.PI * 2;
    sizes[i] = i < 540 ? 0.72 + Math.random() * 0.42 : 0.55 + Math.random() * 0.45;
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
      uniform float uStage5;
      uniform float uGather;
      uniform float uPixelRatio;

      varying float vShow;
      varying float vPhase;

      void main() {
        vPhase = aPhase;
        float show = smoothstep(0.62, 1.0, uGather) * smoothstep(0.0, 0.45, uStage5);
        vShow = show;

        vec3 center = vec3(0.0, ${STAR_Y.toFixed(3)}, 0.0);
        vec3 local = position - center;

        float ang = uTime * 0.55;
        float c = cos(ang);
        float s = sin(ang);
        vec3 rot = vec3(local.x * c - local.z * s, local.y, local.x * s + local.z * c);

        float scale = 0.15 + 0.85 * show + 0.04 * sin(uTime * 2.5);
        vec3 pos = center + rot * scale;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp(aSize * uPixelRatio * atten * (0.35 + 0.65 * show), 1.0, 9.5);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uStar;
      varying float vShow;
      varying float vPhase;

      void main() {
        if (vShow <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;

        float core = exp(-d * d * 48.0);
        float rim = exp(-d * d * 15.0) * 0.34;
        float pulse = 0.86 + 0.22 * sin(uTime * 3.5 + vPhase);
        vec3 col = mix(uStar, vec3(1.0), core * 0.78);
        gl_FragColor = vec4(col * pulse, clamp((core + rim) * vShow, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 4. Magic Floor Stardust Rings ----------
function buildFloorRings(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const count = perfTier === 'mobile' ? 600 : 1150;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  const ringRadii = [1.35, 2.1, 2.9, 3.7, 4.55];
  for (let i = 0; i < count; i++) {
    const rBase = ringRadii[i % ringRadii.length];
    const r = rBase + (Math.random() - 0.5) * 0.26;
    const angle = Math.random() * Math.PI * 2;
    positions[i * 3] = Math.cos(angle) * r;
    positions[i * 3 + 1] = TREE_BASE_Y - 0.35 + (Math.random() - 0.5) * 0.03;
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
        float rad = length(pos.xz);
        float ripple = pow(0.5 + 0.5 * sin(rad * 2.5 - uTime * 1.4), 4.0);
        pos.y += sin(uTime * 1.6 + aPhase) * 0.02 + ripple * 0.03;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp((0.72 + ripple * 0.42) * uPixelRatio * atten, 1.0, 7.2);
        vAlpha = smoothstep(0.05, 0.45, uGrow) * (0.20 + 0.58 * smoothstep(0.15, 0.9, uGather)) * (0.55 + 0.35 * sin(uTime * 1.8 + aPhase * 2.0) + ripple * 0.35);
      }
    `,
    fragmentShader: `
      uniform vec3 uRing;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float alpha = exp(-d * d * 24.0) * vAlpha;
        gl_FragColor = vec4(uRing, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

// ---------- 5. Falling Layered Snow & Starfield ----------
function buildSnowSystem(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const count = perfTier === 'mobile' ? 360 : (perfTier === 'mid' ? 680 : 920);
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  const layers = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 20;
    positions[i * 3 + 1] = Math.random() * 13 - 4;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 20;
    phases[i] = Math.random() * Math.PI * 2;
    const isNear = i % 4 === 0;
    layers[i] = isNear ? 1.0 : 0.45;
    speeds[i] = isNear ? (0.35 + Math.random() * 0.45) : (0.18 + Math.random() * 0.25);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  geo.setAttribute('aLayer', new THREE.BufferAttribute(layers, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      attribute float aSpeed;
      attribute float aLayer;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vFade;

      void main() {
        vec3 pos = position;
        float fall = mod(pos.y - uTime * aSpeed + 4.0, 13.0) - 4.0;
        pos.y = fall;
        pos.x += sin(uTime * 0.65 + aPhase) * 0.42;
        pos.z += cos(uTime * 0.50 + aPhase) * 0.42;

        vFade = smoothstep(-4.0, -2.5, pos.y) * (1.0 - smoothstep(6.8, 9.0, pos.y)) * (0.45 + 0.45 * aLayer);
        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp((0.55 + aLayer * 0.65) * uPixelRatio * atten, 1.0, 8.5);
      }
    `,
    fragmentShader: `
      uniform vec3 uSnow;
      varying float vFade;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float alpha = exp(-d * d * 18.0) * 0.62 * vFade;
        gl_FragColor = vec4(uSnow, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  return new THREE.Points(geo, mat);
}

function buildSkyStars(): THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const count = perfTier === 'mobile' ? 280 : 480;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 26 + Math.random() * 20;
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) - 2.0;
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
        gl_PointSize = clamp(1.6 * uPixelRatio, 1.2, 3.6);
      }
    `,
    fragmentShader: `
      varying float vTwinkle;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float alpha = exp(-d * d * 22.0) * 0.55 * vTwinkle;
        gl_FragColor = vec4(0.86, 0.93, 1.0, alpha);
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
  size: 0.08,
  vertexColors: true,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  blending: THREE.AdditiveBlending
});

const burstPoints = new THREE.Points(burstGeo, burstMat);
burstPoints.frustumCulled = false;

function triggerBurst(origin: THREE.Vector3): void {
  const t = THEMES[currentCard.theme] || THEMES[DEFAULT_CARD.theme];
  const palette: readonly THREE.Color[] = [t.star, t.ribbon, t.ornamentA, t.ornamentB, new THREE.Color('#ffffff')];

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

function updateBurst(dt: number): void {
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

// Assemble Scene
const skyAndAurora = buildSkyAndAurora(sharedUniforms);
const distantForest = buildDistantForest(sharedUniforms, TREE_BASE_Y);
const treeSystem = buildTreeSystem();
const spiralFilaments = buildSpiralFilaments();
const ribbonSystem = buildRibbonSystem();
const crownStar = buildCrownStar();
const crownFlareHalo = buildCrownFlareAndHalo(sharedUniforms, STAR_Y, perfTier);
const floorRings = buildFloorRings();
const iceReflection = buildIceReflection(sharedUniforms, TREE_BASE_Y);
const leadRig = buildLeadOrbAndTrail(sharedUniforms, TREE_BASE_Y, TREE_HEIGHT, TREE_MAX_RADIUS);
const galaxyAndRing = buildGalaxySwirlAndRing(sharedUniforms, TREE_BASE_Y, TREE_HEIGHT, TREE_MAX_RADIUS, perfTier);
const atmosphereExtras = buildAtmosphereExtras(sharedUniforms, TREE_BASE_Y, TREE_HEIGHT, perfTier);
const snowSystem = buildSnowSystem();
const skyStars = buildSkyStars();

const treeLayers: TreeLayer[] = [
  floorRings,
  treeSystem,
  ...spiralFilaments,
  ribbonSystem,
  crownStar,
  crownFlareHalo.flareMesh,
  crownFlareHalo.haloPoints,
  burstPoints
];

scene.add(skyAndAurora.mesh);
scene.add(distantForest.mesh);
scene.add(skyStars);
scene.add(atmosphereExtras.meteorsLine);
scene.add(snowSystem);
scene.add(atmosphereExtras.fireflies);
scene.add(iceReflection.icePlane);
scene.add(leadRig.orbMesh);
scene.add(leadRig.spiralLine);
scene.add(leadRig.sparksPoints);
scene.add(galaxyAndRing.galaxyPoints);
scene.add(galaxyAndRing.upperRingPoints);
treeLayers.forEach((layer) => scene.add(layer));

const fireworkShow = new FireworkShowManager(
  scene,
  sharedUniforms,
  (origin: THREE.Vector3, shellType: FireworkShellType) => {
    sharedUniforms.uPulseTime.value = sharedUniforms.uTime.value;
    sharedUniforms.uPulseOrigin.value.copy(origin);
    if (!userMutedAudio) {
      audio.playFireworkBurst(shellType);
    }
  }
);

// Scratch vectors for zero per-frame allocations
const _crownOrigin = new THREE.Vector3(0, STAR_Y, 0);
const _tmpCamDir = new THREE.Vector3();
const _tmpHitPoint = new THREE.Vector3();
const _tmpOriginAnchor = new THREE.Vector3(0, 0.2, 0);

// ---------- Interaction & Raycast Tap Detection ----------
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const treePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
let pointerDownInfo: PointerDownInfo | null = null;

canvas.addEventListener('pointerdown', (e: PointerEvent) => {
  if (!e.isPrimary) {
    pointerDownInfo = null;
    return;
  }
  pointerDownInfo = { x: e.clientX, y: e.clientY, time: performance.now() };
});

canvas.addEventListener('pointerup', (e: PointerEvent) => {
  if (!isRevealed || !pointerDownInfo || !e.isPrimary) return;
  const dx = e.clientX - pointerDownInfo.x;
  const dy = e.clientY - pointerDownInfo.y;
  const dist = Math.hypot(dx, dy);
  const elapsed = performance.now() - pointerDownInfo.time;
  pointerDownInfo = null;

  if (dist < 10 && elapsed < 380) {
    pointerNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointerNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;

    camera.getWorldDirection(_tmpCamDir);
    treePlane.setFromNormalAndCoplanarPoint(_tmpCamDir.negate(), _tmpOriginAnchor);
    raycaster.setFromCamera(pointerNDC, camera);
    if (raycaster.ray.intersectPlane(treePlane, _tmpHitPoint)) {
      const localY = _tmpHitPoint.y - treeSystem.position.y;
      const hNorm = (localY - TREE_BASE_Y) / TREE_HEIGHT;
      const axisDist = Math.hypot(_tmpHitPoint.x, _tmpHitPoint.z);
      const coneR = hNorm >= 0 && hNorm <= 1 ? (1 - hNorm) * TREE_MAX_RADIUS : 0;

      if (hNorm >= -0.08 && hNorm <= 1.1 && axisDist <= coneR + 0.45) {
        _tmpHitPoint.y = localY;
        _tmpHitPoint.x = THREE.MathUtils.clamp(_tmpHitPoint.x, -2.2, 2.2);
        _tmpHitPoint.y = THREE.MathUtils.clamp(_tmpHitPoint.y, -2.1, 3.4);
        _tmpHitPoint.z = THREE.MathUtils.clamp(_tmpHitPoint.z, -2.2, 2.2);
        triggerBurst(_tmpHitPoint);
        audio.playSparkleChime();
      } else if (typeof fireworkShow.launchClickFirework === 'function') {
        const activeTheme = THEMES[currentCard.theme] || THEMES[DEFAULT_CARD.theme];
        const skyX = THREE.MathUtils.clamp(_tmpHitPoint.x, -5.2, 5.2);
        const skyY = THREE.MathUtils.clamp(_tmpHitPoint.y, 1.35, 4.65);
        fireworkShow.launchClickFirework(skyX, skyY, -2.1, activeTheme);
        if (!userMutedAudio) audio.playSparkleChime();
      }
    }
  }
});

// ---------- Ceremonial 6-Stage Entrance ----------
function setupAudioUnlockFallback(): void {
  const cleanup = (): void => {
    window.removeEventListener('pointerdown', unlockFromGesture);
    window.removeEventListener('touchstart', unlockFromGesture);
    window.removeEventListener('keydown', unlockFromGesture);
    document.removeEventListener('WeixinJSBridgeReady', unlockFromBridge);
  };

  const tryResumeAndPlay = async (): Promise<void> => {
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
    const remainingPrologueMs = TIMELINE_CONFIG.stage5Start * 1000 - elapsedMs;
    if (remainingPrologueMs > 1200) {
      updateMusicUi(audio.startPrologue(remainingPrologueMs));
    } else {
      updateMusicUi(audio.start());
    }
  };

  const unlockFromGesture = (e: Event): void => {
    if (e.target instanceof Element && e.target.closest('.toolbar, .modal-backdrop')) {
      return;
    }
    void tryResumeAndPlay();
  };

  const unlockFromBridge = (): void => {
    void tryResumeAndPlay();
  };

  window.addEventListener('pointerdown', unlockFromGesture, { passive: true });
  window.addEventListener('touchstart', unlockFromGesture, { passive: true });
  window.addEventListener('keydown', unlockFromGesture);
  document.addEventListener('WeixinJSBridgeReady', unlockFromBridge, false);
}

function startEntrance(): void {
  if (isRevealed) return;
  isRevealed = true;
  gatherTarget = 1;
  revealStartPerf = performance.now();
  starBurstFired = false;
  openingSalvoFired = false;
  nextAmbientFireworkSec = 0;
  ambientSideIdx = 0;
  finaleRevealed = false;
  cameraChoreoActive = !userTookCameraControl;
  controls.autoRotate = false;

  if (topBar) topBar.classList.add('is-cinematic-hidden');

  let started = false;
  try {
    started = audio.startPrologue(TIMELINE_CONFIG.stage5Start * 1000);
  } catch {
    started = false;
  }
  updateMusicUi(started);
  if (!started) {
    setupAudioUnlockFallback();
  }

  window.setTimeout(() => {
    if (!finaleRevealed) {
      finaleRevealed = true;
      if (topBar) topBar.classList.remove('is-cinematic-hidden');
      artDock.hidden = false;
      artDock.classList.add('is-revealed');
    }
  }, (TIMELINE_CONFIG.finaleRevealSec + 1.2) * 1000);
}

// ---------- UI Controls ----------
btnMusic.addEventListener('click', async () => {
  const playing = await audio.toggleAsync();
  userMutedAudio = !playing;
  updateMusicUi(playing);
});

function orbitBy(dTheta: number, dPhi: number): void {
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

function zoomBy(scaleFactor: number): void {
  const offset = camera.position.clone().sub(controls.target);
  const nextLen = THREE.MathUtils.clamp(
    offset.length() * scaleFactor,
    controls.minDistance,
    controls.maxDistance
  );
  offset.setLength(nextLen);
  camera.position.copy(controls.target).add(offset);
}

let gesturePaneCollapsed = false;
let lastGestureLandmarks: NormalizedLandmark[] | null = null;
let lastGestureName: GestureSkeletonState = 'none';

const HAND_SKELETON_CONNECTIONS: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];
const HAND_FINGERTIPS = new Set<number>([4, 8, 12, 16, 20]);

function highlightActiveGestureTip(gestureName: GestureSkeletonState): void {
  gestureTipItems.forEach((item) => {
    item.classList.toggle('is-active', item.dataset.gesture === gestureName);
  });
}

function drawGestureSkeleton(
  landmarks: NormalizedLandmark[] | null,
  gestureName: GestureSkeletonState = 'none'
): void {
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

  ctx2d.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx2d.lineWidth = 1;
  const m = 8;
  const arm = 8;
  const corners: readonly (readonly [number, number, number, number, number, number])[] = [
    [m, m + arm, m, m, m + arm, m],
    [w - m - arm, m, w - m, m, w - m, m + arm],
    [m, h - m - arm, m, h - m, m + arm, h - m],
    [w - m - arm, h - m, w - m, h - m, w - m, h - m - arm]
  ];
  corners.forEach(([x1, y1, x2, y2, x3, y3]) => {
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
  const pts = landmarks.map((pt) => ({
    x: padX + (1 - pt.x) * (w - padX * 2),
    y: padY + pt.y * (h - padY * 2)
  }));

  // Preserve runtime Canvas2D behavior: original JS referenced missing theme.accent (undefined),
  // which Canvas2D silently ignores on style assignments.
  const strokeColor: string | undefined = gestureName === 'victory' ? '#fde047' : undefined;

  ctx2d.lineCap = 'round';
  ctx2d.lineJoin = 'round';
  if (strokeColor !== undefined) {
    ctx2d.strokeStyle = strokeColor;
    ctx2d.shadowColor = strokeColor;
  }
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
    if (isTip) {
      ctx2d.fillStyle = '#ffffff';
    } else if (strokeColor !== undefined) {
      ctx2d.fillStyle = strokeColor;
    }
    ctx2d.fill();
    if (isTip) {
      ctx2d.lineWidth = 1.2;
      if (strokeColor !== undefined) {
        ctx2d.strokeStyle = strokeColor;
      }
      ctx2d.stroke();
    }
  });

  ctx2d.restore();
}

function syncGesturePaneCollapseUi(): void {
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
  btnGestureHelp.addEventListener('click', (e: MouseEvent) => {
    e.stopPropagation();
    gesturePaneCollapsed = !gesturePaneCollapsed;
    syncGesturePaneCollapseUi();
  });
}

let gatherAnim: GatherAnimState = {
  active: false,
  from: 1,
  to: 1,
  elapsed: 0,
  duration: 1.6,
  easing: 'ceremonial',
  pulsePending: false,
  pulseFired: false
};

function startGatherTransition(
  target: number,
  { duration = 1.6, easing = 'sine', withCrownBurst = false }: GatherTransitionOptions = {}
): void {
  const clampedTarget = THREE.MathUtils.clamp(target, 0, 1);
  gatherTarget = clampedTarget;

  if (Math.abs(gatherProgress - clampedTarget) < 0.002) {
    gatherProgress = clampedTarget;
    sharedUniforms.uGather.value = gatherProgress;
    gatherAnim.active = false;
    gatherAnim.pulsePending = false;
    if (withCrownBurst) {
      triggerBurst(_crownOrigin);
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

function getFullscreenElement(): Element | null {
  const doc: VendorFullscreenDocument = document;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function setImmersiveUi(active: boolean): void {
  isImmersive = active;
  document.body.classList.toggle('is-immersive', active);
  if (btnExitImmersive) btnExitImmersive.hidden = !active;
  if (btnFullscreen) btnFullscreen.setAttribute('aria-pressed', String(active));
}

async function enterImmersive(): Promise<void> {
  if (isImmersive) return;
  closeModal();
  setImmersiveUi(true);

  const root: VendorFullscreenElement = document.documentElement;
  const reqFs = root.requestFullscreen || root.webkitRequestFullscreen;
  if (typeof reqFs === 'function') {
    try {
      const maybePromise = reqFs.call(root);
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {});
      }
    } catch {
      // UI-only fallback on unsupported environments
    }
  }
  showToast('已进入沉浸全屏模式 · 按 ESC 或轻触右上角退出');
}

function exitImmersive(): void {
  if (!isImmersive && !getFullscreenElement()) return;
  setImmersiveUi(false);
  nativeFullscreenActive = false;

  if (getFullscreenElement()) {
    const doc: VendorFullscreenDocument = document;
    const exitFs = doc.exitFullscreen || doc.webkitExitFullscreen;
    if (typeof exitFs === 'function') {
      try {
        const maybePromise = exitFs.call(doc);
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
    void enterImmersive();
  });
}
if (btnExitImmersive) {
  btnExitImmersive.addEventListener('click', exitImmersive);
}

function handleFullscreenChange(): void {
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
document.addEventListener('keydown', (e: KeyboardEvent) => {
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
        gestureHud.classList.remove('is-loading', 'is-error', 'is-collapsed');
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
    if (state === 'loading' && text.includes('模型') && !text.includes('%')) {
      gestureModelHintTimer = window.setTimeout(() => {
        if (gesture.loading && gesturePill && !(gesturePill.textContent ?? '').includes('%')) {
          gesturePill.textContent = `${text} ${MODEL_LOADING_HINT_SUFFIX}`;
        }
      }, GESTURE_MODEL_HINT_DELAY_MS);
    }
    if (gestureLabel) {
      gestureLabel.textContent = state === 'loading' ? '加载中…' : '手势开';
    }
    if (btnGesture) {
      btnGesture.disabled = false;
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
    fireworkShow.launchVictoryShow(THEMES[currentCard.theme] || THEMES[DEFAULT_CARD.theme]);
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
    } catch (err: unknown) {
      controls.autoRotate = true;
      const message = err instanceof Error && err.message ? err.message : '摄像头手势启动失败，请重试';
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

function clampDockToViewport(): void {
  if (!artDock.classList.contains('is-positioned') || artDock.hidden) return;
  const rect = artDock.getBoundingClientRect();
  const minX = 10;
  const minY = 58;
  const maxX = Math.max(minX, window.innerWidth - rect.width - 10);
  const maxY = Math.max(minY, window.innerHeight - rect.height - 10);

  artDock.style.left = `${THREE.MathUtils.clamp(rect.left, minX, maxX)}px`;
  artDock.style.top = `${THREE.MathUtils.clamp(rect.top, minY, maxY)}px`;
}

function initDraggableGreeting(): void {
  let dragState: DragState | null = null;

  artGreeting.addEventListener('pointerdown', (e: PointerEvent) => {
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
      // Ignore
    }
  });

  artGreeting.addEventListener('pointermove', (e: PointerEvent) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    const dy = e.clientY - dragState.startY;
    const minX = 10;
    const minY = 58;
    const maxX = Math.max(minX, window.innerWidth - dragState.width - 10);
    const maxY = Math.max(minY, window.innerHeight - dragState.height - 10);

    artDock.style.left = `${THREE.MathUtils.clamp(dragState.originLeft + dx, minX, maxX)}px`;
    artDock.style.top = `${THREE.MathUtils.clamp(dragState.originTop + dy, minY, maxY)}px`;
  });

  const endDrag = (e: PointerEvent): void => {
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
function getFormCardData(): CardState {
  return {
    to: inputTo.value.trim().slice(0, 40),
    from: inputFrom.value.trim().slice(0, 30) || DEFAULT_CARD.from,
    theme: isThemeKey(inputTheme.value) ? inputTheme.value : DEFAULT_CARD.theme
  };
}

function buildShareUrl(cardData: CardState): string {
  const params = new URLSearchParams();
  if (cardData.to) params.set('to', cardData.to);
  if (cardData.from !== DEFAULT_CARD.from) params.set('from', cardData.from);
  if (cardData.theme !== DEFAULT_CARD.theme) params.set('theme', cardData.theme);

  const query = params.toString();
  const baseHref = window.location.href.split('?')[0].split('#')[0];
  return `${baseHref}${query ? `?${query}` : ''}`;
}

function syncSharePreview(): void {
  const shareUrl = buildShareUrl(getFormCardData());
  if (shareUrlOutput) shareUrlOutput.value = shareUrl;
  if (btnTestNewTab) btnTestNewTab.href = shareUrl;
  if (copyStatusEl) copyStatusEl.textContent = '';
}

function openModal(): void {
  inputTo.value = currentCard.to;
  inputFrom.value = currentCard.from;
  inputTheme.value = currentCard.theme;
  syncSharePreview();
  customModal.hidden = false;
  customModal.setAttribute('aria-hidden', 'false');
}

function closeModal(): void {
  customModal.hidden = true;
  customModal.setAttribute('aria-hidden', 'true');
}

if (btnCustomize) {
  btnCustomize.addEventListener('click', openModal);
}
btnModalClose.addEventListener('click', closeModal);
customModal.addEventListener('click', (e: MouseEvent) => {
  if (e.target === customModal) closeModal();
});

[inputTo, inputFrom, inputTheme].forEach((el) => {
  el.addEventListener('input', syncSharePreview);
  el.addEventListener('change', syncSharePreview);
});

function readFormIntoCard(): CardState {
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
  if (currentCard.theme !== DEFAULT_CARD.theme) previewParams.set('theme', currentCard.theme);
  const query = previewParams.toString();
  try {
    window.history.replaceState(null, '', query ? `?${query}` : window.location.pathname);
  } catch {
    // Ignore file:// restrictions
  }
  closeModal();
  showToast('已应用到当前页面（收件人打开此链接时将自动隐藏定制按钮）');
});

async function copyText(text: string): Promise<boolean> {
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

customForm.addEventListener('submit', async (e: SubmitEvent) => {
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

// Visibility lifecycle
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

function syncViewportSize(): void {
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

let resizeTimer: number | null = null;
window.addEventListener('resize', () => {
  if (resizeTimer !== null) clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(syncViewportSize, 80);
});

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function phaseProgress(t: number, start: number, end: number): number {
  if (t <= start) return 0;
  if (t >= end) return 1;
  return (t - start) / Math.max(0.0001, end - start);
}

// ---------- Render Loop ----------
let lastTime = performance.now();

function animate(now: number): void {
  requestAnimationFrame(animate);

  const { w, h } = getViewportSize();
  if (w !== lastViewportW || h !== lastViewportH) {
    syncViewportSize();
  }

  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;

  sharedUniforms.uTime.value += dt;

  // Gentle vertical levitation once tree begins forming in Stage 4+
  const floatEnvelope = sharedUniforms.uGrow.value;
  const floatY = Math.sin(sharedUniforms.uTime.value * 0.65) * 0.065 * floatEnvelope;
  for (let i = 0; i < treeLayers.length; i++) {
    treeLayers[i].position.y = floatY;
  }

  if (isRevealed && revealStartPerf > 0) {
    const elapsedSec = (now - revealStartPerf) / 1000;

    // Stage 1 (0.0s ~ 2.2s): Lead Orb + Anamorphic Flare + Conical Helix Line + Trail Stardust
    const t1 = phaseProgress(elapsedSec, TIMELINE_CONFIG.stage1Start, TIMELINE_CONFIG.stage1End);
    const s1 = easeInOutCubic(t1);
    let orbAlpha = 0;
    if (elapsedSec < TIMELINE_CONFIG.stage1End) {
      orbAlpha = Math.min(1, elapsedSec / 0.18);
    } else if (elapsedSec < TIMELINE_CONFIG.stage1End + 0.42) {
      orbAlpha = 1 - (elapsedSec - TIMELINE_CONFIG.stage1End) / 0.42;
    }
    let lineFade = 1;
    if (elapsedSec >= TIMELINE_CONFIG.stage1End) {
      lineFade = Math.max(0, 1 - (elapsedSec - TIMELINE_CONFIG.stage1End) / 0.95);
    }
    leadRig.updateLead(s1, orbAlpha, lineFade, dt);

    // Stage 2 (2.2s ~ 3.5s): Galaxy Swirl Disk + Upper Horizontal Particle Ring Burst
    const t2 = phaseProgress(elapsedSec, TIMELINE_CONFIG.stage2Start, TIMELINE_CONFIG.stage2End);
    sharedUniforms.uStage2.value = easeOutCubic(t2);

    // Stage 3 (3.5s ~ 4.8s): Compress to Central Axis & Stretch Vertically into Ghost Tree
    const t3 = phaseProgress(elapsedSec, TIMELINE_CONFIG.stage3Start, TIMELINE_CONFIG.stage3End);
    sharedUniforms.uStage3.value = t3;

    // Stage 4 (4.8s ~ 7.0s): Bottom-to-Top Layered Tree Illumination + Filaments + Aurora Rise
    const t4 = phaseProgress(elapsedSec, TIMELINE_CONFIG.stage4Start, TIMELINE_CONFIG.stage4End);
    growProgress = 0.45 * easeOutQuart(t4) + 0.55 * easeInOutSine(t4);
    sharedUniforms.uGrow.value = growProgress;
    sharedUniforms.uStage4.value = t4;
    sharedUniforms.uAuroraBoost.value = 0.22 + 0.78 * growProgress;

    if (t4 >= 1 && !cameraChoreoActive && !gesture.active) {
      controls.autoRotate = true;
    }

    // Stage 5 (7.0s ~ 8.0s): Crown Star Ignition + Multi-Ray Flare + Expanding Halo Crown
    const t5 = phaseProgress(elapsedSec, TIMELINE_CONFIG.stage5Start, TIMELINE_CONFIG.stage5End);
    sharedUniforms.uStage5.value = t5;
    if (!starBurstFired && elapsedSec >= TIMELINE_CONFIG.stage5Start) {
      starBurstFired = true;
      triggerBurst(_crownOrigin);
    }

    // Stage 6 (8.0s+): Left/Right Flanking Fireworks + Periodic Ambient Sky Show + Greeting Reveal
    if (!openingSalvoFired && elapsedSec >= TIMELINE_CONFIG.stage6Start) {
      openingSalvoFired = true;
      nextAmbientFireworkSec = elapsedSec + 3.4;
      const activeTheme = THEMES[currentCard.theme] || THEMES[DEFAULT_CARD.theme];
      if (typeof fireworkShow.launchOpeningSalvo === 'function') {
        fireworkShow.launchOpeningSalvo(activeTheme);
      } else if (typeof fireworkShow.launchVictoryShow === 'function') {
        fireworkShow.launchVictoryShow(activeTheme);
      }
    }

    if (openingSalvoFired && nextAmbientFireworkSec > 0 && elapsedSec >= nextAmbientFireworkSec) {
      nextAmbientFireworkSec = elapsedSec + 4.6 + Math.random() * 1.6;
      if (typeof fireworkShow.launchAmbientBurst === 'function') {
        const activeTheme = THEMES[currentCard.theme] || THEMES[DEFAULT_CARD.theme];
        fireworkShow.launchAmbientBurst(activeTheme, ambientSideIdx++);
      }
    }

    atmosphereExtras.update(dt, elapsedSec, elapsedSec >= TIMELINE_CONFIG.stage4Start);

    if (!finaleRevealed && elapsedSec >= TIMELINE_CONFIG.finaleRevealSec) {
      finaleRevealed = true;
      if (topBar) topBar.classList.remove('is-cinematic-hidden');
      artDock.hidden = false;
      artDock.classList.add('is-revealed');
    }

    // Smooth camera dolly-in across intro timeline (yields immediately on drag or gesture)
    if (cameraChoreoActive && !userTookCameraControl) {
      const camT = phaseProgress(elapsedSec, 0, TIMELINE_CONFIG.cameraGlideSec);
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

    // Timed ceremonial gesture transitions (after Stage 4+)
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
        triggerBurst(_crownOrigin);
        if (!userMutedAudio) audio.playSparkleChime();
      }

      if (rawT >= 1) {
        gatherProgress = gatherAnim.to;
        sharedUniforms.uGather.value = gatherProgress;
        gatherAnim.active = false;
        gatherAnim.pulsePending = false;
      }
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

loadParamsFromUrl();
renderCardContent();
applyTheme(currentCard.theme, false);
startEntrance();
requestAnimationFrame(animate);
