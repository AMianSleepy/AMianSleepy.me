// Air Gesture Controller using MediaPipe HandLandmarker (lazy-loaded on demand)
// Pure headless camera input: emits optional skeleton landmarks to the dark gesture pane.

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export const GESTURE_MODEL_HINT_DELAY_MS = 3000;
export const MOBILE_VIEWPORT_WIDTH = 768;

const GESTURE_OPERATION_TIMEOUT_MS = 15000;
const LANDMARKER_INITIALIZATION_TIMEOUT_MS = 30000;
const VICTORY_DEBOUNCE_MS = 180;

function createGestureError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function stopMediaStream(stream) {
  if (stream && typeof stream.getTracks === 'function') {
    stream.getTracks().forEach((track) => track.stop());
  }
}

function closeLandmarker(landmarker) {
  if (landmarker && typeof landmarker.close === 'function') {
    landmarker.close();
  }
}

function withTimeout(operation, timeoutMs, code, message, onLateValue) {
  let timedOut = false;
  let timeoutId;
  const operationPromise = Promise.resolve().then(operation);

  operationPromise.then(
    (value) => {
      if (timedOut && onLateValue) onLateValue(value);
    },
    () => {}
  );

  const timeoutPromise = new Promise((resolve, reject) => {
    timeoutId = window.setTimeout(() => {
      timedOut = true;
      reject(createGestureError(code, message));
    }, timeoutMs);
  });

  return Promise.race([operationPromise, timeoutPromise]).finally(() => {
    window.clearTimeout(timeoutId);
  });
}

export function getGestureEnvironmentError() {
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

function getGestureErrorMessage(error) {
  const reason = error || {};
  if (reason.code === 'UNSUPPORTED_CAMERA') {
    return '当前浏览器不支持摄像头手势，请用 Chrome 打开本页';
  }
  if (reason.code === 'INSECURE_CONTEXT') {
    return '当前页面不是 HTTPS 安全连接，摄像头手势需要通过 HTTPS 打开';
  }
  if (reason.code === 'CAMERA_TIMEOUT') {
    return '等待摄像头响应超时，请检查摄像头权限后重试';
  }
  if (reason.code === 'MODEL_TIMEOUT') {
    return '手势模型加载超时，请检查网络后重试';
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
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.active = false;
    this.loading = false;
    this.landmarker = null;
    this.stream = null;
    this.video = null;
    this.rafId = 0;
    this.lastVideoTime = -1;
    this.enableAttemptId = 0;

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

  async ensureLandmarker() {
    if (this.landmarker) return this.landmarker;

    const initialization = async () => {
      const vision = await import('./vendor/mediapipe/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks('./vendor/mediapipe/wasm');
      const baseOpts = { modelAssetPath: './vendor/mediapipe/hand_landmarker.task' };
      const createWithDelegate = (delegate) =>
        withTimeout(
          () =>
            vision.HandLandmarker.createFromOptions(fileset, {
              baseOptions: { ...baseOpts, delegate },
              runningMode: 'VIDEO',
              numHands: 1,
              minHandDetectionConfidence: 0.55,
              minHandPresenceConfidence: 0.55,
              minTrackingConfidence: 0.55
            }),
          GESTURE_OPERATION_TIMEOUT_MS,
          'MODEL_TIMEOUT',
          '单次手势模型创建超时',
          closeLandmarker
        );

      const preferCpu =
        /Android|Mobile/i.test(navigator.userAgent || '') ||
        window.innerWidth < MOBILE_VIEWPORT_WIDTH;

      if (preferCpu) return createWithDelegate('CPU');
      try {
        return await createWithDelegate('GPU');
      } catch {
        return createWithDelegate('CPU');
      }
    };

    try {
      this.landmarker = await withTimeout(
        initialization,
        LANDMARKER_INITIALIZATION_TIMEOUT_MS,
        'MODEL_TIMEOUT',
        '手势模型整体初始化超时',
        closeLandmarker
      );
    } catch (error) {
      if (error && error.code === 'MODEL_TIMEOUT') throw error;
      throw createGestureError('MODEL_LOAD_FAILED', (error && error.message) || '模型资源不可用');
    }
    return this.landmarker;
  }

  async enable() {
    if (this.active || this.loading) return this.active;
    const environmentError = getGestureEnvironmentError();
    if (environmentError) {
      this.callbacks.onStatus?.('error', environmentError.message);
      throw environmentError;
    }

    const attemptId = ++this.enableAttemptId;
    this.loading = true;
    this.callbacks.onStatus?.('loading', '正在请求摄像头权限...');

    try {
      const initialization = async () => {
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
          GESTURE_OPERATION_TIMEOUT_MS,
          'CAMERA_TIMEOUT',
          '摄像头请求超时',
          stopMediaStream
        );
        if (attemptId !== this.enableAttemptId) {
          stopMediaStream(stream);
          return false;
        }
        this.stream = stream;

        this.callbacks.onStatus?.('loading', '正在加载本地手势模型...');
        await this.ensureLandmarker();
        if (attemptId !== this.enableAttemptId) return false;

        const video = document.createElement('video');
        video.setAttribute('playsinline', '');
        video.setAttribute('autoplay', '');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = this.stream;
        video.style.cssText =
          'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
        document.body.appendChild(video);
        this.video = video;
        await video.play();

        if (attemptId !== this.enableAttemptId) {
          this.cleanupStream();
          return false;
        }
        this.active = true;
        this.loading = false;
        this.resetTrackingState();
        this.callbacks.onStatus?.('ready', '👋 请将单手放入镜头前');
        this.loop();
        return true;
      };

      const enabled = await withTimeout(
        initialization,
        LANDMARKER_INITIALIZATION_TIMEOUT_MS,
        'MODEL_TIMEOUT',
        '手势启动总时长超时',
        () => {
          this.enableAttemptId++;
          this.cleanupStream();
        }
      );
      if (!enabled) return false;
      return true;
    } catch (err) {
      this.enableAttemptId++;
      this.active = false;
      this.loading = false;
      this.cleanupStream();
      this.resetTrackingState();
      const message = getGestureErrorMessage(err);
      this.callbacks.onStatus?.('error', message);
      throw createGestureError((err && err.code) || 'GESTURE_START_FAILED', message);
    }
  }

  resetTrackingState() {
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

  cleanupStream() {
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

  disable() {
    this.enableAttemptId++;
    this.active = false;
    this.loading = false;
    this.cleanupStream();
    this.resetTrackingState();
    this.callbacks.onLandmarks?.(null, 'off');
    this.callbacks.onStatus?.('off', '');
  }

  classifyGesture(lm) {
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

  processLandmarks(lm, now) {
    // Mirror X because front camera acts like a mirror
    const rawPalmX = 1.0 - lm[9].x;
    const rawPalmY = lm[9].y;

    if (this.smoothPalmX === null) {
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

  loop() {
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
