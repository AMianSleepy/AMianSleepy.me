// Air Gesture Controller using MediaPipe HandLandmarker (lazy-loaded on demand)
// Pure headless camera input: emits optional skeleton landmarks to the dark gesture pane.

import type {
  HandLandmarker,
  HandLandmarkerDelegate,
  MediaPipeVisionModule,
  NormalizedLandmark,
  WasmFileset
} from './vendor/mediapipe/vision_bundle.js';

export type { NormalizedLandmark };

export type GestureKind = 'none' | 'open' | 'fist' | 'victory' | 'pinch' | 'move';
export type GestureStatusState = 'off' | 'loading' | 'ready' | 'active' | 'error';
export type GestureLandmarkState = GestureKind | 'off';

export type GestureErrorCode =
  | 'INSECURE_CONTEXT'
  | 'UNSUPPORTED_CAMERA'
  | 'CAMERA_TIMEOUT'
  | 'GESTURE_ABORTED'
  | 'MODEL_TIMEOUT'
  | 'MODEL_LOAD_FAILED'
  | 'GESTURE_START_FAILED';

export interface GestureError extends Error {
  code: string;
}

export interface AirGestureCallbacks {
  onStatus?: (state: GestureStatusState, text: string) => void;
  onLandmarks?: (landmarks: NormalizedLandmark[] | null, gestureName: GestureLandmarkState) => void;
  onOrbit?: (dTheta: number, dPhi: number) => void;
  onZoom?: (scaleFactor: number) => void;
  onGatherChange?: (nextTarget: number, pulse: boolean) => void;
  onFirework?: () => void;
}

interface FetchAssetOptions {
  fallbackBytes?: number;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
  cache?: Cache | null;
}

interface ProgressEntry {
  loaded: number;
  total: number;
}

interface ErrorLike {
  code?: string;
  name?: string;
  message?: string;
}

function asErrorLike(value: unknown): ErrorLike {
  if (typeof value !== 'object' || value === null) return {};
  const record = value as { code?: unknown; name?: unknown; message?: unknown };
  return {
    code: typeof record.code === 'string' ? record.code : undefined,
    name: typeof record.name === 'string' ? record.name : undefined,
    message: typeof record.message === 'string' ? record.message : undefined
  };
}

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export const GESTURE_MODEL_HINT_DELAY_MS = 3000;
export const MOBILE_VIEWPORT_WIDTH = 768;

const CAMERA_TIMEOUT_MS = 20000;
const DOWNLOAD_STALL_TIMEOUT_MS = 25000;
const DOWNLOAD_MAX_TIMEOUT_MS = 180000;
const ENGINE_INIT_TIMEOUT_MS = 35000;
const VICTORY_DEBOUNCE_MS = 180;
const GESTURE_CACHE_NAME = 'christmas-gesture-v1';

const MEDIAPIPE_WASM_DIR = './vendor/mediapipe/wasm';
const MEDIAPIPE_BUNDLE_URL: string = './vendor/mediapipe/vision_bundle.mjs';
const MEDIAPIPE_WASM_JS_URL = './vendor/mediapipe/wasm/vision_wasm_internal.js';
const MEDIAPIPE_WASM_BIN_URL = './vendor/mediapipe/wasm/vision_wasm_internal.wasm';
const MEDIAPIPE_TASK_URL = './vendor/mediapipe/hand_landmarker.task';

const EXPECTED_ASSET_BYTES = {
  wasmJs: 336957,
  wasmBin: 14936533,
  task: 7819105
};

function createGestureError(code: string, message: string): GestureError {
  const error = new Error(message) as GestureError;
  error.code = code;
  return error;
}

function stopMediaStream(stream: MediaStream | null | undefined): void {
  if (stream && typeof stream.getTracks === 'function') {
    stream.getTracks().forEach((track) => track.stop());
  }
}

function closeLandmarker(landmarker: HandLandmarker | null | undefined): void {
  if (landmarker && typeof landmarker.close === 'function') {
    landmarker.close();
  }
}

function withTimeout<T>(
  operation: () => T | PromiseLike<T>,
  timeoutMs: number,
  code: GestureErrorCode,
  message: string,
  onLateValue?: (value: T) => void
): Promise<T> {
  let timedOut = false;
  let timeoutId: number | undefined;
  const operationPromise = Promise.resolve().then(operation);

  operationPromise.then(
    (value) => {
      if (timedOut && onLateValue) onLateValue(value);
    },
    () => {}
  );

  const timeoutPromise = new Promise<T>((_resolve, reject) => {
    timeoutId = window.setTimeout(() => {
      timedOut = true;
      reject(createGestureError(code, message));
    }, timeoutMs);
  });

  return Promise.race([operationPromise, timeoutPromise]).finally(() => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  });
}

async function openGestureCacheSafe(): Promise<Cache | null> {
  try {
    if (typeof window !== 'undefined' && 'caches' in window && window.caches) {
      return await window.caches.open(GESTURE_CACHE_NAME);
    }
  } catch {
    // Ignore Cache API errors in Incognito or locked WebViews
  }
  return null;
}

async function fetchAssetWithProgress(
  url: string,
  { fallbackBytes, signal, onProgress, cache }: FetchAssetOptions = {}
): Promise<ArrayBuffer> {
  if (signal && signal.aborted) {
    throw createGestureError('GESTURE_ABORTED', '已取消加载');
  }

  // Try persisted Cache API first for instant reload beyond GitHub Pages 10-min Cache-Control
  if (cache) {
    try {
      const cachedRes = await cache.match(url);
      if (cachedRes && cachedRes.ok) {
        const buf = await cachedRes.arrayBuffer();
        if (buf.byteLength > 0) {
          onProgress?.(buf.byteLength, buf.byteLength);
          return buf;
        }
      }
    } catch {
      // Fallback directly to network fetch
    }
  }

  const reqController = new AbortController();
  let stallTimer = 0;
  let maxTimer = 0;
  let timedOutReason = '';

  const onParentAbort = () => reqController.abort();
  if (signal) signal.addEventListener('abort', onParentAbort, { once: true });

  const resetStallTimer = () => {
    if (stallTimer) window.clearTimeout(stallTimer);
    stallTimer = window.setTimeout(() => {
      timedOutReason = 'STALL';
      reqController.abort();
    }, DOWNLOAD_STALL_TIMEOUT_MS);
  };

  maxTimer = window.setTimeout(() => {
    timedOutReason = 'MAX';
    reqController.abort();
  }, DOWNLOAD_MAX_TIMEOUT_MS);

  resetStallTimer();

  try {
    const response = await fetch(url, { signal: reqController.signal, credentials: 'same-origin' });
    if (!response.ok) {
      throw createGestureError('MODEL_LOAD_FAILED', `手势资源加载失败 (${response.status})`);
    }

    const headerLen = Number(response.headers.get('content-length') || 0);
    const totalBytes = headerLen > 0 ? headerLen : (fallbackBytes || 0);

    if (!response.body || typeof response.body.getReader !== 'function') {
      const buf = await response.arrayBuffer();
      onProgress?.(buf.byteLength, Math.max(totalBytes, buf.byteLength));
      if (cache && buf.byteLength > 0) {
        try {
          const contentType = response.headers.get('content-type') || 'application/octet-stream';
          await cache.put(url, new Response(buf.slice(0), { headers: { 'Content-Type': contentType } }));
        } catch {
          // Ignore Cache API quota errors
        }
      }
      return buf;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      resetStallTimer();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        received += value.byteLength;
        onProgress?.(received, Math.max(totalBytes, received));
      }
    }

    const combined = new Uint8Array(received);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      combined.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }

    if (cache && received > 0) {
      try {
        const contentType = response.headers.get('content-type') || 'application/octet-stream';
        await cache.put(url, new Response(combined.slice(0), { headers: { 'Content-Type': contentType } }));
      } catch {
        // Ignore Cache API quota errors
      }
    }
    return combined.buffer;
  } catch (err) {
    if (signal && signal.aborted) {
      throw createGestureError('GESTURE_ABORTED', '已取消加载');
    }
    if (timedOutReason === 'STALL' || timedOutReason === 'MAX') {
      throw createGestureError('MODEL_TIMEOUT', '手势模型下载超时，请检查网络后重试');
    }
    const info = asErrorLike(err);
    if (info.code) throw err;
    throw createGestureError('MODEL_LOAD_FAILED', info.message || '模型下载失败');
  } finally {
    if (stallTimer) window.clearTimeout(stallTimer);
    if (maxTimer) window.clearTimeout(maxTimer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

export function getGestureEnvironmentError(): GestureError | null {
  if (!window.isSecureContext) {
    return createGestureError(
      'INSECURE_CONTEXT',
      '当前页面不是 HTTPS 安全连接，摄像头手势需要通过 HTTPS 打开'
    );
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return createGestureError(
      'UNSUPPORTED_CAMERA',
      '当前浏览器不支持摄像头手势，请用 Chrome 打开本页'
    );
  }
  return null;
}

function getGestureErrorMessage(error: unknown): string {
  const reason = asErrorLike(error);
  if (reason.code === 'UNSUPPORTED_CAMERA') {
    return '当前浏览器不支持摄像头手势，请用 Chrome 打开本页';
  }
  if (reason.code === 'INSECURE_CONTEXT') {
    return '当前页面不是 HTTPS 安全连接，摄像头手势需要通过 HTTPS 打开';
  }
  if (reason.code === 'CAMERA_TIMEOUT') {
    return '等待摄像头响应超时，请检查摄像头权限后重试';
  }
  if (reason.code === 'GESTURE_ABORTED') {
    return '已取消手势加载';
  }
  if (reason.code === 'MODEL_TIMEOUT') {
    return '手势模型下载或初始化超时，请检查网络后重试';
  }
  if (reason.name === 'NotAllowedError' || reason.name === 'SecurityError') {
    return '摄像头权限被拒绝，请在浏览器设置中允许摄像头后重试';
  }
  if (reason.name === 'NotFoundError' || reason.name === 'DevicesNotFoundError') {
    return '未检测到可用摄像头设备';
  }
  if (reason.name === 'NotReadableError' || reason.name === 'TrackStartError') {
    return '摄像头当前不可用，请关闭占用摄像头的应用后重试';
  }
  if (reason.code === 'MODEL_LOAD_FAILED') {
    return '本地手势模型加载失败，请刷新页面后重试';
  }
  return reason.message || '摄像头手势启动失败，请重试';
}

export class AirGestureController {
  private readonly callbacks: AirGestureCallbacks;
  active: boolean;
  loading: boolean;
  private landmarker: HandLandmarker | null;
  private stream: MediaStream | null;
  private video: HTMLVideoElement | null;
  private rafId: number;
  private lastVideoTime: number;
  private enableAttemptId: number;
  private abortController: AbortController | null;
  private cachedTaskBuffer: ArrayBuffer | null;

  // Smoothed tracking state
  private smoothPalmX: number | null;
  private smoothPalmY: number | null;
  private smoothPinch: number | null;
  private lastPinch: number | null;

  // Gesture hysteresis & cooldown
  private hasHand: boolean;
  private currentGesture: GestureKind;
  private pendingGesture: GestureKind;
  private pendingFrames: number;
  private victoryCandidateStartAt: number;
  private lastVictoryAt: number;
  private lastPulseAt: number;

  constructor(callbacks: AirGestureCallbacks) {
    this.callbacks = callbacks;
    this.active = false;
    this.loading = false;
    this.landmarker = null;
    this.stream = null;
    this.video = null;
    this.rafId = 0;
    this.lastVideoTime = -1;
    this.enableAttemptId = 0;
    this.abortController = null;
    this.cachedTaskBuffer = null;

    // Smoothed tracking state
    this.smoothPalmX = null;
    this.smoothPalmY = null;
    this.smoothPinch = null;
    this.lastPinch = null;

    // Gesture hysteresis & cooldown
    this.hasHand = false;
    this.currentGesture = 'none';
    this.pendingGesture = 'none';
    this.pendingFrames = 0;
    this.victoryCandidateStartAt = 0;
    this.lastVictoryAt = 0;
    this.lastPulseAt = 0;
  }

  async ensureLandmarker(signal?: AbortSignal): Promise<HandLandmarker> {
    if (this.landmarker) return this.landmarker;

    const cache = await openGestureCacheSafe();
    const progressState: Record<'wasmJs' | 'wasmBin' | 'task', ProgressEntry> = {
      wasmJs: { loaded: 0, total: EXPECTED_ASSET_BYTES.wasmJs },
      wasmBin: { loaded: 0, total: EXPECTED_ASSET_BYTES.wasmBin },
      task: { loaded: 0, total: EXPECTED_ASSET_BYTES.task }
    };
    let lastReportedPct = -1;

    const reportDownloadProgress = () => {
      if (signal && signal.aborted) return;
      const loaded = progressState.wasmJs.loaded + progressState.wasmBin.loaded + progressState.task.loaded;
      const total = Math.max(1, progressState.wasmJs.total + progressState.wasmBin.total + progressState.task.total);
      const pct = Math.min(99, Math.floor((loaded / total) * 100));
      if (pct !== lastReportedPct && (pct === 0 || pct - lastReportedPct >= 3 || pct >= 98)) {
        lastReportedPct = pct;
        this.callbacks.onStatus?.('loading', `正在加载手势模型 ${pct}%...`);
      }
    };

    try {
      const bundlePromise = import(MEDIAPIPE_BUNDLE_URL) as Promise<MediaPipeVisionModule>;
      const wasmJsPromise = fetchAssetWithProgress(MEDIAPIPE_WASM_JS_URL, {
        fallbackBytes: EXPECTED_ASSET_BYTES.wasmJs,
        signal,
        cache,
        onProgress: (l, t) => {
          progressState.wasmJs.loaded = l;
          progressState.wasmJs.total = Math.max(t, l);
          reportDownloadProgress();
        }
      });
      const wasmBinPromise = fetchAssetWithProgress(MEDIAPIPE_WASM_BIN_URL, {
        fallbackBytes: EXPECTED_ASSET_BYTES.wasmBin,
        signal,
        cache,
        onProgress: (l, t) => {
          progressState.wasmBin.loaded = l;
          progressState.wasmBin.total = Math.max(t, l);
          reportDownloadProgress();
        }
      });
      const taskPromise = this.cachedTaskBuffer
        ? Promise.resolve(this.cachedTaskBuffer)
        : fetchAssetWithProgress(MEDIAPIPE_TASK_URL, {
            fallbackBytes: EXPECTED_ASSET_BYTES.task,
            signal,
            cache,
            onProgress: (l, t) => {
              progressState.task.loaded = l;
              progressState.task.total = Math.max(t, l);
              reportDownloadProgress();
            }
          });

      const [vision, , wasmBinBuffer, taskBuffer] = await Promise.all([
        bundlePromise,
        wasmJsPromise,
        wasmBinPromise,
        taskPromise
      ]);

      if (signal && signal.aborted) {
        throw createGestureError('GESTURE_ABORTED', '已取消加载');
      }
      this.cachedTaskBuffer = taskBuffer;
      this.callbacks.onStatus?.('loading', '正在初始化手势引擎...');

      const fileset = await vision.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_DIR);
      let wasmBlobUrl = '';
      if (wasmBinBuffer && wasmBinBuffer.byteLength > 0 && typeof URL.createObjectURL === 'function') {
        try {
          wasmBlobUrl = URL.createObjectURL(new Blob([wasmBinBuffer], { type: 'application/wasm' }));
        } catch {
          wasmBlobUrl = '';
        }
      }

      const createWithDelegate = (delegate: HandLandmarkerDelegate, customWasmPath: string): Promise<HandLandmarker> =>
        withTimeout(
          () => {
            const targetFileset: WasmFileset = customWasmPath
              ? { ...fileset, wasmBinaryPath: customWasmPath }
              : fileset;
            return vision.HandLandmarker.createFromOptions(
              targetFileset,
              {
                baseOptions: {
                  modelAssetBuffer: new Uint8Array(taskBuffer.slice(0)),
                  delegate
                },
                runningMode: 'VIDEO',
                numHands: 1,
                minHandDetectionConfidence: 0.55,
                minHandPresenceConfidence: 0.55,
                minTrackingConfidence: 0.55
              }
            );
          },
          ENGINE_INIT_TIMEOUT_MS,
          'MODEL_TIMEOUT',
          '单次手势模型初始化超时',
          closeLandmarker
        );

      const preferCpu =
        /Android|Mobile/i.test(navigator.userAgent || '') ||
        window.innerWidth < MOBILE_VIEWPORT_WIDTH;

      const primary: HandLandmarkerDelegate = preferCpu ? 'CPU' : 'GPU';
      const secondary: HandLandmarkerDelegate = preferCpu ? 'GPU' : 'CPU';

      const tryCreate = async (delegate: HandLandmarkerDelegate): Promise<HandLandmarker> => {
        if (wasmBlobUrl) {
          try {
            return await createWithDelegate(delegate, wasmBlobUrl);
          } catch (blobErr) {
            const info = asErrorLike(blobErr);
            if (info.code === 'MODEL_TIMEOUT' || info.code === 'GESTURE_ABORTED') {
              throw blobErr;
            }
          }
        }
        return createWithDelegate(delegate, '');
      };

      try {
        try {
          this.landmarker = await tryCreate(primary);
        } catch (primaryErr) {
          const info = asErrorLike(primaryErr);
          if (info.code === 'MODEL_TIMEOUT' || info.code === 'GESTURE_ABORTED') {
            throw primaryErr;
          }
          this.landmarker = await tryCreate(secondary);
        }
      } finally {
        if (wasmBlobUrl) {
          try {
            URL.revokeObjectURL(wasmBlobUrl);
          } catch {
            // Ignore revoke error
          }
        }
      }
    } catch (error) {
      const info = asErrorLike(error);
      if (info.code === 'MODEL_TIMEOUT' || info.code === 'GESTURE_ABORTED') {
        throw error;
      }
      throw createGestureError('MODEL_LOAD_FAILED', info.message || '模型资源不可用');
    }
    return this.landmarker;
  }

  async enable(): Promise<boolean> {
    if (this.active || this.loading) return this.active;
    const environmentError = getGestureEnvironmentError();
    if (environmentError) {
      this.callbacks.onStatus?.('error', environmentError.message);
      throw environmentError;
    }

    const attemptId = ++this.enableAttemptId;
    this.abortController = new AbortController();
    const { signal } = this.abortController;
    this.loading = true;
    this.callbacks.onStatus?.('loading', '正在请求摄像头并预载模型...');

    try {
      // Start camera permission request AND parallel model download immediately on user tap
      const landmarkerPromise = this.ensureLandmarker(signal);
      landmarkerPromise.catch(() => {});

      const stream = await withTimeout(
        () =>
          navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: 'user',
              width: { ideal: 640 },
              height: { ideal: 480 },
              frameRate: { ideal: 24, max: 30 }
            },
            audio: false
          }),
        CAMERA_TIMEOUT_MS,
        'CAMERA_TIMEOUT',
        '摄像头请求超时',
        stopMediaStream
      );

      if (attemptId !== this.enableAttemptId || signal.aborted) {
        stopMediaStream(stream);
        return false;
      }
      this.stream = stream;

      // Start hidden video playback immediately while user activation is still fresh on mobile WebViews
      const video = document.createElement('video');
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.setAttribute('autoplay', '');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = this.stream;
      video.style.cssText =
        'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
      document.body.appendChild(video);
      this.video = video;
      try {
        await Promise.race([
          video.play(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 1800))
        ]);
      } catch {
        // Ignore transient play promise rejection while stream warms up
      }

      if (!this.landmarker) {
        this.callbacks.onStatus?.('loading', '正在加载手势模型...');
      }
      await landmarkerPromise;

      if (attemptId !== this.enableAttemptId || signal.aborted) {
        this.cleanupStream();
        return false;
      }

      this.active = true;
      this.loading = false;
      this.abortController = null;
      this.resetTrackingState();
      this.callbacks.onStatus?.('ready', '👋 请将单手放入镜头前');
      this.loop();
      return true;
    } catch (err) {
      const info = asErrorLike(err);
      const wasAborted = info.code === 'GESTURE_ABORTED' || signal.aborted;
      this.abortController?.abort();
      this.abortController = null;
      this.enableAttemptId++;
      this.active = false;
      this.loading = false;
      this.cleanupStream();
      this.resetTrackingState();
      if (wasAborted) {
        this.callbacks.onStatus?.('off', '');
        return false;
      }
      const message = getGestureErrorMessage(err);
      this.callbacks.onStatus?.('error', message);
      throw createGestureError(info.code || 'GESTURE_START_FAILED', message);
    }
  }

  private resetTrackingState(): void {
    this.lastVideoTime = -1;
    this.hasHand = false;
    this.smoothPalmX = null;
    this.smoothPalmY = null;
    this.smoothPinch = null;
    this.lastPinch = null;
    this.currentGesture = 'none';
    this.pendingGesture = 'none';
    this.pendingFrames = 0;
    this.victoryCandidateStartAt = 0;
  }

  private cleanupStream(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      if (this.video.parentNode) this.video.parentNode.removeChild(this.video);
      this.video = null;
    }
  }

  disable(): void {
    this.enableAttemptId++;
    this.abortController?.abort();
    this.abortController = null;
    this.active = false;
    this.loading = false;
    this.cleanupStream();
    this.resetTrackingState();
    this.callbacks.onLandmarks?.(null, 'off');
    this.callbacks.onStatus?.('off', '');
  }

  classifyGesture(lm: NormalizedLandmark[]): { name: GestureKind; pinchRatio: number } {
    const wrist = lm[0];
    const palmSize = Math.max(dist2D(wrist, lm[9]), 0.05);

    const indexOpen = dist2D(lm[8], wrist) > dist2D(lm[6], wrist) * 1.12;
    const middleOpen = dist2D(lm[12], wrist) > dist2D(lm[10], wrist) * 1.12;
    const ringOpen = dist2D(lm[16], wrist) > dist2D(lm[14], wrist) * 1.10;
    const pinkyOpen = dist2D(lm[20], wrist) > dist2D(lm[18], wrist) * 1.10;
    const thumbOpen = dist2D(lm[4], lm[17]) > dist2D(lm[2], lm[17]) * 1.14;

    const openCount =
      (thumbOpen ? 1 : 0) +
      (indexOpen ? 1 : 0) +
      (middleOpen ? 1 : 0) +
      (ringOpen ? 1 : 0) +
      (pinkyOpen ? 1 : 0);

    const pinchRatio = dist2D(lm[4], lm[8]) / palmSize;

    // 1. Victory ✌️: index + middle open, ring + pinky closed, plus clear V-spread angle check (>= ~14 deg)
    const idxVecX = lm[8].x - lm[5].x;
    const idxVecY = lm[8].y - lm[5].y;
    const midVecX = lm[12].x - lm[9].x;
    const midVecY = lm[12].y - lm[9].y;
    const magProduct = Math.hypot(idxVecX, idxVecY) * Math.hypot(midVecX, midVecY);
    const cosV = magProduct > 0.0001 ? (idxVecX * midVecX + idxVecY * midVecY) / magProduct : 1;
    const vSpreadRatio = dist2D(lm[8], lm[12]) / palmSize;

    if (indexOpen && middleOpen && !ringOpen && !pinkyOpen && cosV <= 0.97 && vSpreadRatio > 0.24) {
      return { name: 'victory', pinchRatio };
    }
    // 2. Open Palm 🖐: 4-5 fingers extended
    if (openCount >= 4 && pinchRatio > 0.45) {
      return { name: 'open', pinchRatio };
    }
    // 3. Closed Fist ✊: 4 main fingers curled
    if (!indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
      return { name: 'fist', pinchRatio };
    }
    // 4. Pinch Zoom 🤏: thumb & index close or pointing control without open palm
    if (pinchRatio < 0.58 && indexOpen && !middleOpen && !ringOpen && !pinkyOpen) {
      return { name: 'pinch', pinchRatio };
    }
    return { name: 'move', pinchRatio };
  }

  private processLandmarks(lm: NormalizedLandmark[], now: number): void {
    // Mirror X because front camera acts like a mirror
    const rawPalmX = 1.0 - lm[9].x;
    const rawPalmY = lm[9].y;

    if (this.smoothPalmX === null || this.smoothPalmY === null) {
      this.smoothPalmX = rawPalmX;
      this.smoothPalmY = rawPalmY;
    } else {
      const prevX = this.smoothPalmX;
      const prevY = this.smoothPalmY;
      this.smoothPalmX += (rawPalmX - this.smoothPalmX) * 0.28;
      this.smoothPalmY += (rawPalmY - this.smoothPalmY) * 0.28;

      const dx = this.smoothPalmX - prevX;
      const dy = this.smoothPalmY - prevY;
      // Rotate tree smoothly via palm motion (skip tiny jitter < 0.0025)
      if (Math.hypot(dx, dy) > 0.0025 && this.currentGesture !== 'pinch') {
        this.callbacks.onOrbit?.(-dx * 4.4, -dy * 2.2);
      }
    }

    const { name: rawGesture, pinchRatio } = this.classifyGesture(lm);

    // Temporal hysteresis + 180ms victory debounce
    if (rawGesture === this.pendingGesture) {
      this.pendingFrames++;
    } else {
      this.pendingGesture = rawGesture;
      this.pendingFrames = 1;
    }

    if (rawGesture === 'victory') {
      if (this.victoryCandidateStartAt === 0) {
        this.victoryCandidateStartAt = now;
      }
    } else {
      this.victoryCandidateStartAt = 0;
    }

    const confirmationFrames = rawGesture === 'pinch' ? 7 : 3;
    const debouncePassed =
      rawGesture !== 'victory' || (now - this.victoryCandidateStartAt >= VICTORY_DEBOUNCE_MS);
    if (this.pendingFrames >= confirmationFrames && debouncePassed && rawGesture !== this.currentGesture) {
      const prevGesture = this.currentGesture;
      this.currentGesture = rawGesture;
      this.lastPinch = null;

      if (rawGesture === 'open') {
        this.callbacks.onGatherChange?.(0.24, false);
        this.callbacks.onStatus?.('active', '🖐 张掌 · 星尘绽放');
      } else if (rawGesture === 'fist') {
        const shouldPulse = prevGesture === 'open' || now - this.lastPulseAt > 1200;
        if (shouldPulse) this.lastPulseAt = now;
        this.callbacks.onGatherChange?.(1.0, shouldPulse);
        this.callbacks.onStatus?.('active', '✊ 握拳 · 凝聚成树');
      } else if (rawGesture === 'victory') {
        this.callbacks.onStatus?.('active', '✌️ 比耶 · 超新星烟花盛典');
        if (now - this.lastVictoryAt > 2800) {
          this.lastVictoryAt = now;
          this.callbacks.onFirework?.();
        }
      } else if (rawGesture === 'pinch') {
        this.callbacks.onStatus?.('active', '🤏 捏合 · 隔空缩放');
      } else {
        this.callbacks.onStatus?.('active', '👋 移动手掌 · 旋转视角');
      }
    }

    // Continuous pinch zoom while in pinch mode
    if (this.currentGesture === 'pinch' && rawGesture === 'pinch') {
      if (this.smoothPinch === null) {
        this.smoothPinch = pinchRatio;
      } else {
        this.smoothPinch += (pinchRatio - this.smoothPinch) * 0.3;
      }
      if (this.lastPinch !== null) {
        const delta = this.smoothPinch - this.lastPinch;
        if (Math.abs(delta) > 0.008) {
          // Spreading thumb+index apart zooms in; pinching closer zooms out
          this.callbacks.onZoom?.(1 - delta * 1.45);
        }
      }
      this.lastPinch = this.smoothPinch;
    } else {
      this.smoothPinch = null;
      this.lastPinch = null;
    }

    this.callbacks.onLandmarks?.(lm, this.currentGesture);
  }

  private loop(): void {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(() => this.loop());

    if (!this.video || !this.landmarker || this.video.readyState < 2) return;
    if (this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;

    const now = performance.now();
    try {
      const result = this.landmarker.detectForVideo(this.video, now);
      if (result.landmarks && result.landmarks.length > 0) {
        this.hasHand = true;
        this.processLandmarks(result.landmarks[0], now);
      } else {
        if (this.hasHand) {
          this.hasHand = false;
          this.callbacks.onLandmarks?.(null, 'none');
        }
        if (this.currentGesture !== 'none') {
          this.currentGesture = 'none';
          this.pendingGesture = 'none';
          this.pendingFrames = 0;
          this.victoryCandidateStartAt = 0;
          this.smoothPalmX = null;
          this.smoothPalmY = null;
          this.smoothPinch = null;
          this.lastPinch = null;
          this.callbacks.onStatus?.('ready', '👋 请将单手放入镜头前');
        }
      }
    } catch {
      // Ignore transient frame inference errors
    }
  }
}
