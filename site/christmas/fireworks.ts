import * as THREE from './vendor/three-bundle.js';

// Pre-allocated High-Density Filament Firework Manager (Large Dandelion Starbursts + Tip Glints, Zero Per-Frame GC)
const MAX_RAYS = 3200;
const MAX_SPARKS = 1000;

export type FireworkShellType = 'dandelion' | 'willow' | 'ring';

export interface FireworkSharedUniforms {
  uPixelRatio: { value: number };
  uTime: { value: number };
}

export interface FireworkTheme {
  star: THREE.Color;
}

export type ShellDetonateCallback = (origin: THREE.Vector3, shellType: FireworkShellType) => void;

type ShellPalette = readonly [THREE.Color, THREE.Color, THREE.Color];

interface FireworkPaletteMap {
  iceSilver: THREE.Color;
  iceBlue: THREE.Color;
  champagneGold: THREE.Color;
  paleAmber: THREE.Color;
  softLavender: THREE.Color;
  auroraMint: THREE.Color;
  rubyCoral: THREE.Color;
  whiteCore: THREE.Color;
}

interface ShellSpec {
  delay: number;
  sx: number;
  sz: number;
  tx: number;
  ty: number;
  tz: number;
  type: FireworkShellType;
  pal: ShellPalette;
  scale?: number;
}

interface ShellRecord {
  delay: number;
  launched: boolean;
  age: number;
  riseDur: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  g: number;
  type: FireworkShellType;
  pal: ShellPalette;
  scale: number;
  trailAcc: number;
}

interface RayRecord {
  idx: number;
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  drag: number;
  gravity: number;
  trailRate: number;
  twinkle: boolean;
}

interface SparkRecord {
  idx: number;
  ptIdx: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  drag: number;
  gravity: number;
}

export class FireworkShowManager {
  private readonly scene: THREE.Scene;
  private readonly sharedUniforms: FireworkSharedUniforms;
  private readonly onShellDetonate?: ShellDetonateCallback;
  private readonly _detonateOrigin: THREE.Vector3;
  private readonly _pal: FireworkPaletteMap;

  private readonly shells: ShellRecord[];
  private readonly activeRays: RayRecord[];
  private readonly freeRayIndices: number[];
  private readonly activeSparks: SparkRecord[];
  private readonly freeSparkIndices: number[];

  private readonly rayPositions: Float32Array;
  private readonly rayColors: Float32Array;
  private readonly rayAlphas: Float32Array;
  private readonly rayPosAttr: THREE.BufferAttribute;
  private readonly rayColorAttr: THREE.BufferAttribute;
  private readonly rayAlphaAttr: THREE.BufferAttribute;
  private readonly rayGeo: THREE.BufferGeometry;
  private readonly rayMat: THREE.ShaderMaterial;
  private readonly rayLines: THREE.LineSegments;

  private readonly ptPositions: Float32Array;
  private readonly ptColors: Float32Array;
  private readonly ptSizes: Float32Array;
  private readonly ptAlphas: Float32Array;
  private readonly ptPosAttr: THREE.BufferAttribute;
  private readonly ptColorAttr: THREE.BufferAttribute;
  private readonly ptSizeAttr: THREE.BufferAttribute;
  private readonly ptAlphaAttr: THREE.BufferAttribute;
  private readonly ptGeo: THREE.BufferGeometry;
  private readonly ptMat: THREE.ShaderMaterial;
  private readonly points: THREE.Points;

  private readonly rayPool: RayRecord[];
  private readonly sparkPool: SparkRecord[];

  constructor(
    scene: THREE.Scene,
    sharedUniforms: FireworkSharedUniforms,
    onShellDetonate?: ShellDetonateCallback
  ) {
    this.scene = scene;
    this.sharedUniforms = sharedUniforms;
    this.onShellDetonate = onShellDetonate;
    this._detonateOrigin = new THREE.Vector3();

    // Pre-allocated curated festive palettes for zero GC during repeated ambient/click bursts
    this._pal = {
      iceSilver: new THREE.Color('#c8e8ff'),
      iceBlue: new THREE.Color('#7dd3fc'),
      champagneGold: new THREE.Color('#ffd374'),
      paleAmber: new THREE.Color('#f7b963'),
      softLavender: new THREE.Color('#c8b6ff'),
      auroraMint: new THREE.Color('#4be8c8'),
      rubyCoral: new THREE.Color('#ff6b7a'),
      whiteCore: new THREE.Color('#ffffff')
    };

    this.shells = [];
    this.activeRays = [];
    this.freeRayIndices = [];
    for (let i = MAX_RAYS - 1; i >= 0; i--) {
      this.freeRayIndices.push(i);
    }

    this.activeSparks = [];
    this.freeSparkIndices = [];
    for (let i = MAX_SPARKS - 1; i >= 0; i--) {
      this.freeSparkIndices.push(i);
    }

    this.rayPositions = new Float32Array(MAX_RAYS * 6);
    this.rayColors = new Float32Array(MAX_RAYS * 6);
    this.rayAlphas = new Float32Array(MAX_RAYS * 2);

    this.rayPosAttr = new THREE.BufferAttribute(this.rayPositions, 3);
    this.rayColorAttr = new THREE.BufferAttribute(this.rayColors, 3);
    this.rayAlphaAttr = new THREE.BufferAttribute(this.rayAlphas, 1);

    this.rayGeo = new THREE.BufferGeometry();
    this.rayGeo.setAttribute('position', this.rayPosAttr);
    this.rayGeo.setAttribute('aColor', this.rayColorAttr);
    this.rayGeo.setAttribute('aAlpha', this.rayAlphaAttr);

    this.rayMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          if (vAlpha <= 0.004) discard;
          gl_FragColor = vec4(vColor, clamp(vAlpha, 0.0, 1.0));
        }
      `
    });

    this.rayLines = new THREE.LineSegments(this.rayGeo, this.rayMat);
    this.rayLines.frustumCulled = false;
    this.scene.add(this.rayLines);

    const totalPoints = MAX_RAYS + MAX_SPARKS;
    this.ptPositions = new Float32Array(totalPoints * 3);
    this.ptColors = new Float32Array(totalPoints * 3);
    this.ptSizes = new Float32Array(totalPoints);
    this.ptAlphas = new Float32Array(totalPoints);

    this.ptPosAttr = new THREE.BufferAttribute(this.ptPositions, 3);
    this.ptColorAttr = new THREE.BufferAttribute(this.ptColors, 3);
    this.ptSizeAttr = new THREE.BufferAttribute(this.ptSizes, 1);
    this.ptAlphaAttr = new THREE.BufferAttribute(this.ptAlphas, 1);

    this.ptGeo = new THREE.BufferGeometry();
    this.ptGeo.setAttribute('position', this.ptPosAttr);
    this.ptGeo.setAttribute('aColor', this.ptColorAttr);
    this.ptGeo.setAttribute('aSize', this.ptSizeAttr);
    this.ptGeo.setAttribute('aAlpha', this.ptAlphaAttr);

    this.ptMat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: sharedUniforms.uPixelRatio
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        uniform float uPixelRatio;

        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          float atten = 22.0 / max(-mvPosition.z, 1.5);
          gl_PointSize = clamp(aSize * uPixelRatio * atten, 0.0, 15.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          if (vAlpha <= 0.005) discard;
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          float core = exp(-d * d * 46.0);
          float halo = exp(-d * d * 12.0) * 0.40;
          vec3 col = mix(vColor, vec3(1.0), core * 0.78);
          gl_FragColor = vec4(col, clamp((core + halo) * vAlpha, 0.0, 1.0));
        }
      `
    });

    this.points = new THREE.Points(this.ptGeo, this.ptMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    this.rayPool = Array.from({ length: MAX_RAYS }, (_, idx): RayRecord => ({
      idx,
      x: 0, y: 0, z: 0,
      tx: 0, ty: 0, tz: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0, life: 1, drag: 0.14, gravity: 1.0, trailRate: 7.5, twinkle: true
    }));

    this.sparkPool = Array.from({ length: MAX_SPARKS }, (_, idx): SparkRecord => ({
      idx,
      ptIdx: MAX_RAYS + idx,
      x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0,
      age: 0, life: 0.5, drag: 0.2, gravity: 0.8
    }));
  }

  private allocRay(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    headColor: THREE.Color,
    tailColor: THREE.Color,
    tipSize: number,
    life: number,
    drag: number,
    gravity: number,
    trailRate = 7.5,
    twinkle = true
  ): void {
    const idx = this.freeRayIndices.pop();
    if (idx === undefined) return;
    const rec = this.rayPool[idx];
    rec.x = x; rec.y = y; rec.z = z;
    rec.tx = x; rec.ty = y; rec.tz = z;
    rec.vx = vx; rec.vy = vy; rec.vz = vz;
    rec.age = 0;
    rec.life = life;
    rec.drag = drag;
    rec.gravity = gravity;
    rec.trailRate = trailRate;
    rec.twinkle = twinkle;
    this.activeRays.push(rec);

    const vBase = idx * 6;
    this.rayPositions[vBase] = x;
    this.rayPositions[vBase + 1] = y;
    this.rayPositions[vBase + 2] = z;
    this.rayPositions[vBase + 3] = x;
    this.rayPositions[vBase + 4] = y;
    this.rayPositions[vBase + 5] = z;

    this.rayColors[vBase] = tailColor.r;
    this.rayColors[vBase + 1] = tailColor.g;
    this.rayColors[vBase + 2] = tailColor.b;
    this.rayColors[vBase + 3] = headColor.r;
    this.rayColors[vBase + 4] = headColor.g;
    this.rayColors[vBase + 5] = headColor.b;

    this.rayAlphas[idx * 2] = 0.0;
    this.rayAlphas[idx * 2 + 1] = 1.0;

    this.ptPositions[idx * 3] = x;
    this.ptPositions[idx * 3 + 1] = y;
    this.ptPositions[idx * 3 + 2] = z;
    this.ptColors[idx * 3] = headColor.r;
    this.ptColors[idx * 3 + 1] = headColor.g;
    this.ptColors[idx * 3 + 2] = headColor.b;
    this.ptSizes[idx] = tipSize;
    this.ptAlphas[idx] = 1.0;
  }

  private allocSpark(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: THREE.Color,
    size: number,
    life: number,
    drag: number,
    gravity: number
  ): void {
    const idx = this.freeSparkIndices.pop();
    if (idx === undefined) return;
    const rec = this.sparkPool[idx];
    rec.x = x; rec.y = y; rec.z = z;
    rec.vx = vx; rec.vy = vy; rec.vz = vz;
    rec.age = 0;
    rec.life = life;
    rec.drag = drag;
    rec.gravity = gravity;
    this.activeSparks.push(rec);

    const p = rec.ptIdx;
    this.ptPositions[p * 3] = x;
    this.ptPositions[p * 3 + 1] = y;
    this.ptPositions[p * 3 + 2] = z;
    this.ptColors[p * 3] = color.r;
    this.ptColors[p * 3 + 1] = color.g;
    this.ptColors[p * 3 + 2] = color.b;
    this.ptSizes[p] = size;
    this.ptAlphas[p] = 1.0;
  }

  private enqueueShells(specs: readonly ShellSpec[]): void {
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i];
      const riseDur = spec.scale && spec.scale < 0.8
        ? (0.30 + Math.random() * 0.08)
        : (0.56 + Math.random() * 0.12);
      const g = 2.4;
      const startY = -2.45;
      const vx = (spec.tx - spec.sx) / riseDur;
      const vz = (spec.tz - spec.sz) / riseDur;
      const vy = (spec.ty - startY + 0.5 * g * riseDur * riseDur) / riseDur;

      this.shells.push({
        delay: spec.delay,
        launched: false,
        age: 0,
        riseDur,
        x: spec.sx,
        y: startY,
        z: spec.sz,
        vx,
        vy,
        vz,
        g,
        type: spec.type,
        pal: spec.pal,
        scale: spec.scale || 1.0,
        trailAcc: 0
      });
    }
  }

  // Stage 6 opening salvo: expansive upper-left & upper-right alternating ice-silver & champagne-gold starbursts
  launchOpeningSalvo(theme?: FireworkTheme | null): void {
    const p = this._pal;
    const specs: ShellSpec[] = [
      { delay: 0.0, sx: -4.2, sz: -2.4, tx: -3.95, ty: 2.85, tz: -2.2, type: 'dandelion', pal: [p.iceSilver, p.iceBlue, p.whiteCore] },
      { delay: 0.55, sx: 4.3, sz: -2.5, tx: 4.0, ty: 3.15, tz: -2.3, type: 'willow', pal: [p.champagneGold, p.paleAmber, p.whiteCore] },
      { delay: 1.35, sx: -3.2, sz: -2.8, tx: -3.0, ty: 3.65, tz: -2.5, type: 'dandelion', pal: [p.softLavender, theme ? theme.star : p.iceSilver, p.whiteCore] }
    ];
    this.enqueueShells(specs);
  }

  // Gentle periodic ambient sky burst (alternates left/right far night sky without overlapping tree center)
  launchAmbientBurst(theme?: FireworkTheme | null, sideIndex = 0): void {
    const p = this._pal;
    const isLeft = sideIndex % 2 === 0;
    const tx = (isLeft ? -1 : 1) * (3.2 + Math.random() * 1.45);
    const ty = 2.6 + Math.random() * 1.55;
    const tz = -2.4 - Math.random() * 1.2;
    const palettes: readonly ShellPalette[] = [
      [p.iceSilver, p.iceBlue, p.whiteCore],
      [p.champagneGold, p.paleAmber, p.whiteCore],
      [p.auroraMint, p.iceBlue, p.whiteCore],
      [p.rubyCoral, p.champagneGold, p.whiteCore],
      [p.softLavender, theme ? theme.star : p.iceSilver, p.whiteCore]
    ];
    const pal = palettes[sideIndex % palettes.length];
    const type: FireworkShellType = sideIndex % 3 === 1 ? 'willow' : (sideIndex % 5 === 4 ? 'ring' : 'dandelion');
    this.enqueueShells([{
      delay: 0.0,
      sx: tx * 1.08,
      sz: tz - 0.3,
      tx,
      ty,
      tz,
      type,
      pal,
      scale: 0.88
    }]);
  }

  // Interactive click/tap sky burst at requested 3D coordinates
  launchClickFirework(x: number, y: number, z: number, theme?: FireworkTheme | null): void {
    const p = this._pal;
    const palettes: readonly ShellPalette[] = [
      [p.iceSilver, p.iceBlue, p.whiteCore],
      [p.champagneGold, p.paleAmber, p.whiteCore],
      [p.rubyCoral, p.champagneGold, p.whiteCore],
      [p.auroraMint, theme ? theme.star : p.iceSilver, p.whiteCore]
    ];
    const pal = palettes[Math.floor(Math.random() * palettes.length)];
    this.enqueueShells([{
      delay: 0.0,
      sx: x * 1.06,
      sz: z,
      tx: x,
      ty: y,
      tz: z,
      type: Math.random() > 0.45 ? 'dandelion' : 'willow',
      pal,
      scale: 0.72
    }]);
  }

  // ✌️ Victory Gesture Show: radiant flanking starburst celebration
  launchVictoryShow(theme?: FireworkTheme | null): void {
    const p = this._pal;
    const specs: ShellSpec[] = [
      { delay: 0.0, sx: -4.2, sz: -2.2, tx: -3.9, ty: 2.9, tz: -2.0, type: 'dandelion', pal: [p.iceSilver, p.iceBlue, p.whiteCore] },
      { delay: 0.28, sx: 4.2, sz: -2.2, tx: 3.9, ty: 3.15, tz: -2.0, type: 'willow', pal: [p.champagneGold, p.softLavender, p.whiteCore] },
      { delay: 0.62, sx: -2.9, sz: -2.6, tx: -2.75, ty: 3.85, tz: -2.3, type: 'ring', pal: [p.auroraMint, p.iceBlue, p.whiteCore] },
      { delay: 0.92, sx: 2.9, sz: -2.6, tx: 2.75, ty: 4.05, tz: -2.3, type: 'dandelion', pal: [p.champagneGold, theme ? theme.star : p.champagneGold, p.whiteCore] },
      { delay: 1.25, sx: 0.0, sz: -2.8, tx: 0.0, ty: 4.55, tz: -2.4, type: 'dandelion', pal: [p.iceSilver, p.champagneGold, p.whiteCore] }
    ];
    this.enqueueShells(specs);
  }

  private detonateShell(shell: ShellRecord): void {
    this._detonateOrigin.set(shell.x, shell.y, shell.z);
    if (this.onShellDetonate) {
      this.onShellDetonate(this._detonateOrigin, shell.type);
    }

    const [cMain, cAccent, cCore] = shell.pal;

    for (let i = 0; i < 20; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 0.4 + Math.random() * 1.1;
      this.allocSpark(
        shell.x, shell.y, shell.z,
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed,
        Math.sin(phi) * Math.sin(theta) * speed,
        cCore, 2.5, 0.42 + Math.random() * 0.16, 0.08, 0.25
      );
    }

    const sc = shell.scale || 1.0;
    if (shell.type === 'dandelion') {
      // Expansive starburst with adaptive scale for ambient & click shells
      const rayCount = Math.round(380 * (0.65 + 0.35 * sc));
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < rayCount; i++) {
        const yNorm = 1 - (i / (rayCount - 1)) * 2;
        const r = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
        const theta = goldenAngle * i + (Math.random() - 0.5) * 0.06;
        const speed = (4.15 + (Math.random() - 0.5) * 0.85) * sc;
        const vx = Math.cos(theta) * r * speed;
        const vy = yNorm * speed;
        const vz = Math.sin(theta) * r * speed;

        const isOuter = i % 3 !== 0;
        const headCol = isOuter ? cMain : cAccent;
        this.allocRay(
          shell.x, shell.y, shell.z,
          vx, vy, vz,
          headCol, cCore,
          1.25 + Math.random() * 0.55,
          1.75 + Math.random() * 0.55,
          0.11,
          1.05,
          6.8,
          true
        );
      }
    } else if (shell.type === 'willow') {
      const rayCount = Math.round(320 * (0.65 + 0.35 * sc));
      for (let i = 0; i < rayCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = (3.25 + Math.random() * 1.35) * sc;
        const vx = Math.sin(phi) * Math.cos(theta) * speed;
        const vy = Math.cos(phi) * speed + 0.45;
        const vz = Math.sin(phi) * Math.sin(theta) * speed;
        const headCol = i % 3 === 0 ? cAccent : cMain;

        this.allocRay(
          shell.x, shell.y, shell.z,
          vx, vy, vz,
          headCol, cCore,
          1.15 + Math.random() * 0.5,
          2.25 + Math.random() * 0.65,
          0.14,
          1.55,
          4.4,
          true
        );
      }
    } else {
      const ringCount = 200;
      const tiltX = (Math.random() - 0.5) * 0.75;
      const tiltZ = (Math.random() - 0.5) * 0.75;
      const cx = Math.cos(tiltX);
      const sx = Math.sin(tiltX);
      const cz = Math.cos(tiltZ);
      const sz = Math.sin(tiltZ);

      for (let i = 0; i < ringCount; i++) {
        const ang = (i / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.04;
        const speed = 4.0 + (Math.random() - 0.5) * 0.35;
        const px = Math.cos(ang) * speed;
        const py = (Math.random() - 0.5) * 0.16;
        const pz = Math.sin(ang) * speed;

        const y1 = py * cx - pz * sx;
        const z1 = py * sx + pz * cx;
        const x2 = px * cz - y1 * sz;
        const y2 = px * sz + y1 * cz;

        this.allocRay(
          shell.x, shell.y, shell.z,
          x2, y2, z1,
          i % 2 === 0 ? cMain : cAccent, cCore,
          1.25,
          1.65 + Math.random() * 0.4,
          0.12,
          0.85,
          6.8,
          true
        );
      }

      for (let i = 0; i < 120; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 1.8 + Math.random() * 0.95;
        this.allocRay(
          shell.x, shell.y, shell.z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          cAccent, cCore,
          1.0,
          1.35 + Math.random() * 0.35,
          0.14,
          0.90,
          7.5,
          true
        );
      }
    }
  }

  update(dt: number, onLaunchSound?: () => void): void {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      if (s.delay > 0) {
        s.delay -= dt;
        continue;
      }
      if (!s.launched) {
        s.launched = true;
        if (onLaunchSound) onLaunchSound();
      }

      s.age += dt;
      s.vy -= s.g * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      s.trailAcc += dt;
      while (s.trailAcc >= 0.016) {
        s.trailAcc -= 0.016;
        this.allocSpark(
          s.x + (Math.random() - 0.5) * 0.03,
          s.y + (Math.random() - 0.5) * 0.03,
          s.z + (Math.random() - 0.5) * 0.03,
          (Math.random() - 0.5) * 0.28,
          -0.45 - Math.random() * 0.45,
          (Math.random() - 0.5) * 0.28,
          s.pal[2], 1.0, 0.28 + Math.random() * 0.12, 0.22, 0.85
        );
      }

      if (s.age >= s.riseDur) {
        this.detonateShell(s);
        this.shells.splice(i, 1);
      }
    }

    const hasRays = this.activeRays.length > 0;
    const hasSparks = this.activeSparks.length > 0;
    if (!hasRays && !hasSparks) return;

    const nowSec = this.sharedUniforms.uTime.value;

    for (let i = this.activeRays.length - 1; i >= 0; i--) {
      const r = this.activeRays[i];
      r.age += dt;
      const idx = r.idx;
      if (r.age >= r.life) {
        this.rayAlphas[idx * 2] = 0;
        this.rayAlphas[idx * 2 + 1] = 0;
        this.ptAlphas[idx] = 0;
        this.freeRayIndices.push(idx);
        this.activeRays.splice(i, 1);
        continue;
      }

      const dragFactor = Math.pow(r.drag, dt);
      r.vx *= dragFactor;
      r.vy = r.vy * dragFactor - r.gravity * dt;
      r.vz *= dragFactor;

      r.x += r.vx * dt;
      r.y += r.vy * dt;
      r.z += r.vz * dt;

      const trailFollow = Math.min(1, dt * r.trailRate);
      r.tx += (r.x - r.tx) * trailFollow;
      r.ty += (r.y - r.ty) * trailFollow;
      r.tz += (r.z - r.tz) * trailFollow;

      const t = r.age / r.life;
      const fade = Math.pow(1 - t, 1.35);
      const shimmer = r.twinkle ? (0.72 + 0.28 * Math.sin(nowSec * 20.0 + idx * 1.9)) : 1.0;
      const headAlpha = fade * shimmer;

      const vBase = idx * 6;
      this.rayPositions[vBase] = r.tx;
      this.rayPositions[vBase + 1] = r.ty;
      this.rayPositions[vBase + 2] = r.tz;
      this.rayPositions[vBase + 3] = r.x;
      this.rayPositions[vBase + 4] = r.y;
      this.rayPositions[vBase + 5] = r.z;

      this.rayAlphas[idx * 2] = headAlpha * 0.14;
      this.rayAlphas[idx * 2 + 1] = headAlpha;

      this.ptPositions[idx * 3] = r.x;
      this.ptPositions[idx * 3 + 1] = r.y;
      this.ptPositions[idx * 3 + 2] = r.z;
      this.ptAlphas[idx] = headAlpha;
    }

    for (let i = this.activeSparks.length - 1; i >= 0; i--) {
      const sp = this.activeSparks[i];
      sp.age += dt;
      const p = sp.ptIdx;
      if (sp.age >= sp.life) {
        this.ptAlphas[p] = 0;
        this.freeSparkIndices.push(sp.idx);
        this.activeSparks.splice(i, 1);
        continue;
      }

      const dragFactor = Math.pow(sp.drag, dt);
      sp.vx *= dragFactor;
      sp.vy = sp.vy * dragFactor - sp.gravity * dt;
      sp.vz *= dragFactor;

      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;

      const t = sp.age / sp.life;
      this.ptPositions[p * 3] = sp.x;
      this.ptPositions[p * 3 + 1] = sp.y;
      this.ptPositions[p * 3 + 2] = sp.z;
      this.ptAlphas[p] = Math.pow(1 - t, 1.45);
    }

    this.rayPosAttr.needsUpdate = true;
    this.rayColorAttr.needsUpdate = true;
    this.rayAlphaAttr.needsUpdate = true;

    this.ptPosAttr.needsUpdate = true;
    this.ptColorAttr.needsUpdate = true;
    this.ptSizeAttr.needsUpdate = true;
    this.ptAlphaAttr.needsUpdate = true;
  }
}
