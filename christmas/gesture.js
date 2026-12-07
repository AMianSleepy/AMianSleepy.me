// Air Gesture Controller using MediaPipe HandLandmarker (lazy-loaded on demand)
// Pure headless mode: no video preview window shown on screen.

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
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

    // Smoothed tracking state
    this.smoothPalmX = null;
    this.smoothPalmY = null;
    this.smoothPinch = null;
    this.lastPinch = null;

    // Gesture hysteresis & cooldown
    this.currentGesture = 'none';
    this.pendingGesture = 'none';
    this.pendingFrames = 0;
    this.lastVictoryAt = 0;
    this.lastPulseAt = 0;
  }

  async ensureLandmarker() {
    if (this.landmarker) return this.landmarker;

    const vision = await import('./vendor/mediapipe/vision_bundle.mjs');
    const fileset = await vision.FilesetResolver.forVisionTasks('./vendor/mediapipe/wasm');

    const baseOpts = { modelAssetPath: './vendor/mediapipe/hand_landmarker.task' };
    try {
      this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { ...baseOpts, delegate: 'GPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55
      });
    } catch {
      this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { ...baseOpts, delegate: 'CPU' },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55
      });
    }
    return this.landmarker;
  }

  async enable() {
    if (this.active || this.loading) return this.active;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('当前环境不支持摄像头访问（需在 HTTPS 或 localhost 下运行）');
    }

    this.loading = true;
    this.callbacks.onStatus?.('loading', '正在请求摄像头与手势模型...');

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24, max: 30 }
        },
        audio: false
      });

      this.callbacks.onStatus?.('loading', '正在加载本地手势模型...');
      await this.ensureLandmarker();

      const video = document.createElement('video');
      video.setAttribute('playsinline', '');
      video.setAttribute('autoplay', '');
      video.muted = true;
      video.playsInline = true;
      video.srcObject = this.stream;
      // Offscreen but actively decoded by mobile browsers (avoid display:none)
      video.style.cssText =
        'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;';
      document.body.appendChild(video);
      await video.play();

      this.video = video;
      this.active = true;
      this.loading = false;
      this.resetTrackingState();
      this.callbacks.onStatus?.('ready', '👋 请将单手放入镜头前');
      this.loop();
      return true;
    } catch (err) {
      this.loading = false;
      this.cleanupStream();
      throw err;
    }
  }

  resetTrackingState() {
    this.lastVideoTime = -1;
    this.smoothPalmX = null;
    this.smoothPalmY = null;
    this.smoothPinch = null;
    this.lastPinch = null;
    this.currentGesture = 'none';
    this.pendingGesture = 'none';
    this.pendingFrames = 0;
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
    this.active = false;
    this.loading = false;
    this.cleanupStream();
    this.resetTrackingState();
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

    // 1. Victory ✌️: index + middle open, ring + pinky closed
    if (indexOpen && middleOpen && !ringOpen && !pinkyOpen) {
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
    if (pinchRatio < 0.72 && !ringOpen && !pinkyOpen) {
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

    // Temporal hysteresis (3 frames)
    if (rawGesture === this.pendingGesture) {
      this.pendingFrames++;
    } else {
      this.pendingGesture = rawGesture;
      this.pendingFrames = 1;
    }

    if (this.pendingFrames >= 3 && rawGesture !== this.currentGesture) {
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
        this.callbacks.onStatus?.('active', '✌️ 比耶 · 盛放礼花彩蛋');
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
    if (this.currentGesture === 'pinch') {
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
        this.processLandmarks(result.landmarks[0], now);
      } else if (this.currentGesture !== 'none') {
        this.currentGesture = 'none';
        this.pendingGesture = 'none';
        this.pendingFrames = 0;
        this.smoothPalmX = null;
        this.smoothPalmY = null;
        this.smoothPinch = null;
        this.lastPinch = null;
        this.callbacks.onStatus?.('ready', '👋 请将单手放入镜头前');
      }
    } catch {
      // Ignore transient frame inference errors
    }
  }
}
