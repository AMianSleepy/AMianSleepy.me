import * as THREE from './vendor/three-bundle.js';

// Cinema Environment & 6-Stage Opening Sequence Builders (GPU ShaderMaterial + Pre-allocated Pools)

export type PerfTier = 'mobile' | 'mid' | 'high';

export interface UniformValue<T> {
  value: T;
}

export type SharedUniforms = {
  uTime: UniformValue<number>;
  uGrow: UniformValue<number>;
  uGather: UniformValue<number>;
  uStage2: UniformValue<number>;
  uStage3: UniformValue<number>;
  uStage4: UniformValue<number>;
  uStage5: UniformValue<number>;
  uAuroraBoost: UniformValue<number>;
  uPixelRatio: UniformValue<number>;
  uPulseTime: UniformValue<number>;
  uPulseOrigin: UniformValue<THREE.Vector3>;
  uSkyTop: UniformValue<THREE.Color>;
  uSkyBottom: UniformValue<THREE.Color>;
  uAuroraA: UniformValue<THREE.Color>;
  uAuroraB: UniformValue<THREE.Color>;
  uTreeLow: UniformValue<THREE.Color>;
  uTreeMid: UniformValue<THREE.Color>;
  uTreeTip: UniformValue<THREE.Color>;
  uOrnA: UniformValue<THREE.Color>;
  uOrnB: UniformValue<THREE.Color>;
  uOrnC: UniformValue<THREE.Color>;
  uJewelAccent: UniformValue<THREE.Color>;
  uRibbon: UniformValue<THREE.Color>;
  uStar: UniformValue<THREE.Color>;
  uRing: UniformValue<THREE.Color>;
  uSnow: UniformValue<THREE.Color>;
};

export interface SkyAndAuroraResult {
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

export interface DistantForestResult {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

export interface IceReflectionResult {
  icePlane: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

export interface LeadOrbAndTrailResult {
  orbMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  spiralLine: THREE.Line<THREE.BufferGeometry, THREE.ShaderMaterial>;
  sparksPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  updateLead: (sProgress: number, orbAlpha: number, lineFade: number, dt: number) => void;
}

export interface GalaxySwirlAndRingResult {
  galaxyPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  upperRingPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

export interface CrownFlareAndHaloResult {
  flareMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  haloPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
}

export interface AtmosphereExtrasResult {
  fireflies: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  meteorsLine: THREE.LineSegments<THREE.BufferGeometry, THREE.ShaderMaterial>;
  update: (dt: number, elapsedSec: number, enabled: boolean) => void;
}

interface OrbSpark {
  idx: number;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
}

interface MeteorSlot {
  active: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  nextSpawn: number;
}

export function createLeadHelixPoint(
  s: number,
  treeBaseY: number,
  treeHeight: number,
  maxRadius: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const turns = 5.4;
  const radius = (1.0 - s) * (maxRadius * 1.03) + 0.03;
  const theta = s * Math.PI * 2 * turns;
  const y = treeBaseY + s * (treeHeight + 0.28);
  out.set(Math.cos(theta) * radius, y, Math.sin(theta) * radius);
  return out;
}

// 1. Midnight Polar Sky & Diagonal Emerald-Teal Flowing Aurora Curtain
export function buildSkyAndAurora(sharedUniforms: SharedUniforms): SkyAndAuroraResult {
  const geo = new THREE.PlaneGeometry(2, 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    depthWrite: false,
    depthTest: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uAuroraBoost;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyBottom;
      uniform vec3 uAuroraA;
      uniform vec3 uAuroraB;
      varying vec2 vUv;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise2(p);
          p = p * 2.04 + vec2(13.1, 7.7);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 sky = mix(uSkyBottom, uSkyTop, smoothstep(0.0, 0.85, vUv.y));

        // Sweeping diagonal aurora ribbons across upper sky (mid-left -> upper-right)
        float diag = vUv.x * 0.24 + sin(vUv.x * 3.8 + uTime * 0.18) * 0.09 + cos(vUv.x * 6.5 - uTime * 0.14) * 0.035;
        float ridgeA = exp(-pow((vUv.y - (0.60 + diag)) * 4.8, 2.0));
        float ridgeB = exp(-pow((vUv.y - (0.48 + diag * 0.82)) * 4.0, 2.0));

        float curtain = fbm(vec2(vUv.x * 3.6 - uTime * 0.055, vUv.y * 1.6 + uTime * 0.025));
        float streaks = 0.58 + 0.42 * sin(vUv.x * 42.0 + curtain * 6.5 + uTime * 0.42);
        float verticalMask = smoothstep(0.24, 0.58, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
        float horizontalMask = smoothstep(0.05, 0.35, vUv.x);

        float intensity = (ridgeA * 1.05 + ridgeB * 0.72) * smoothstep(0.22, 0.82, curtain) * streaks * verticalMask * horizontalMask;
        intensity *= (0.20 + 0.80 * uAuroraBoost);

        vec3 auroraCol = mix(uAuroraA, uAuroraB, smoothstep(0.35, 0.82, curtain));
        vec3 col = sky + auroraCol * intensity * 0.92;

        // Soft polar mist along lower horizon
        float horizonGlow = exp(-pow((vUv.y - 0.18) * 5.2, 2.0)) * 0.12;
        col += uAuroraA * horizonGlow;

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return { mesh };
}

// 2. Rolling Mountain Ridges + Horizon Pine Forest Silhouettes (Single Merged Draw Call + FogExp2)
export function buildDistantForest(
  sharedUniforms: SharedUniforms,
  treeBaseY: number
): DistantForestResult {
  const mountainSegs = 28;
  const pineCount = 46;
  const tiersPerPine = 3;
  const totalVerts = mountainSegs * 3 + pineCount * tiersPerPine * 3;

  const positions = new Float32Array(totalVerts * 3);
  const heights = new Float32Array(totalVerts);
  let ptr = 0;

  // Back rolling dark mountain ridge triangles
  const mBaseY = treeBaseY - 0.7;
  for (let i = 0; i < mountainSegs; i++) {
    const t0 = i / mountainSegs;
    const t1 = (i + 1) / mountainSegs;
    const ang0 = Math.PI * 0.04 + t0 * Math.PI * 0.92;
    const ang1 = Math.PI * 0.04 + t1 * Math.PI * 0.92;
    const angM = (ang0 + ang1) * 0.5;
    const r = 24.0 + (i % 2) * 3.5;

    const peakH = 2.6 + Math.sin(i * 1.7) * 1.3 + Math.cos(i * 0.9) * 0.8;

    positions[ptr * 3] = Math.cos(ang0) * r * 1.25;
    positions[ptr * 3 + 1] = mBaseY;
    positions[ptr * 3 + 2] = -Math.sin(ang0) * r - 2.0;
    heights[ptr++] = 0.0;

    positions[ptr * 3] = Math.cos(ang1) * r * 1.25;
    positions[ptr * 3 + 1] = mBaseY;
    positions[ptr * 3 + 2] = -Math.sin(ang1) * r - 2.0;
    heights[ptr++] = 0.0;

    positions[ptr * 3] = Math.cos(angM) * r * 1.25;
    positions[ptr * 3 + 1] = mBaseY + peakH;
    positions[ptr * 3 + 2] = -Math.sin(angM) * r - 2.0;
    heights[ptr++] = 0.65;
  }

  // Mid-ground dark conifer silhouettes along ridge
  for (let i = 0; i < pineCount; i++) {
    const t = i / (pineCount - 1);
    const angle = Math.PI * 0.08 + t * Math.PI * 0.84 + (Math.random() - 0.5) * 0.03;
    const dist = 13.5 + (i % 4) * 2.2 + Math.random() * 1.6;
    const cx = Math.cos(angle) * dist * 1.22;
    const cz = -Math.sin(angle) * dist - 1.5;

    const totalH = 2.4 + Math.random() * 2.4;
    const baseWidth = totalH * (0.36 + Math.random() * 0.10);
    const baseY = treeBaseY - 0.52;

    const tx = -cz;
    const tz = cx;
    const tLen = Math.hypot(tx, tz) || 1;
    const rx = (tx / tLen) * 0.5;
    const rz = (tz / tLen) * 0.5;

    for (let k = 0; k < tiersPerPine; k++) {
      const f0 = k / tiersPerPine;
      const tierY0 = baseY + f0 * totalH * 0.62;
      const tierY1 = tierY0 + totalH * (0.54 - f0 * 0.08);
      const halfW = baseWidth * (1.0 - f0 * 0.30);

      positions[ptr * 3] = cx - rx * halfW;
      positions[ptr * 3 + 1] = tierY0;
      positions[ptr * 3 + 2] = cz - rz * halfW;
      heights[ptr++] = f0 * 0.5;

      positions[ptr * 3] = cx + rx * halfW;
      positions[ptr * 3 + 1] = tierY0;
      positions[ptr * 3 + 2] = cz + rz * halfW;
      heights[ptr++] = f0 * 0.5;

      positions[ptr * 3] = cx;
      positions[ptr * 3 + 1] = tierY1;
      positions[ptr * 3 + 2] = cz;
      heights[ptr++] = 0.55 + f0 * 0.45;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aHeight', new THREE.BufferAttribute(heights, 1));

  const mat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `
      attribute float aHeight;
      varying float vHeight;
      varying float vDist;

      void main() {
        vHeight = aHeight;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vDist = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uSkyBottom;
      uniform vec3 uAuroraA;
      varying float vHeight;
      varying float vDist;

      void main() {
        vec3 darkPine = uSkyBottom * 0.36;
        vec3 rim = uAuroraA * 0.14 * smoothstep(0.45, 1.0, vHeight);
        float fogDensity = 0.032;
        float fogFactor = 1.0 - exp(-fogDensity * fogDensity * vDist * vDist);
        vec3 col = mix(darkPine + rim, uSkyBottom * 0.85, clamp(fogFactor * 0.72, 0.0, 1.0));
        float alpha = mix(0.95, 0.45, clamp(fogFactor, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -20;
  return { mesh };
}

// 3. Horizontal Ice-Crystal Ripple Pool & Swirling Snow Floor Haze (no inverted reflection cone)
export function buildIceReflection(
  sharedUniforms: SharedUniforms,
  treeBaseY: number
): IceReflectionResult {
  const planeGeo = new THREE.PlaneGeometry(46, 46);
  const planeMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uGrow;
      uniform float uStage2;
      uniform float uPulseTime;
      uniform vec3 uRing;
      uniform vec3 uAuroraA;
      uniform vec3 uStar;
      varying vec3 vWorldPos;

      void main() {
        float r = length(vWorldPos.xz);
        // Snowy ground mist wave bands (emerald-cyan & icy glow)
        float snowSwirl = 0.55 + 0.45 * sin(vWorldPos.x * 0.65 + cos(vWorldPos.z * 0.55) * 1.4 - uTime * 0.35);
        float centerPool = exp(-r * r * 0.16) * (0.11 + 0.20 * uGrow + 0.14 * uStage2);

        // Continuous subtle expanding horizontal water/ice-crystal ripples from tree base
        float ringWave = pow(0.5 + 0.5 * sin(r * 2.8 - uTime * 1.35), 6.0);
        float rippleEnv = smoothstep(0.6, 2.0, r) * (1.0 - smoothstep(4.2, 8.8, r));
        float ripples = ringWave * rippleEnv * (0.10 + 0.14 * uGrow);

        // Reactive expanding shockwave ripple synced to uPulseTime (tap / firework)
        float pulseAge = uTime - uPulseTime;
        float shockwave = 0.0;
        if (pulseAge >= 0.0 && pulseAge < 2.2) {
          float pRad = 0.6 + pulseAge * 3.8;
          float pDist = (r - pRad) * 2.2;
          shockwave = exp(-(pDist * pDist)) * (1.0 - pulseAge / 2.2) * 0.24 * (1.0 - smoothstep(5.0, 10.5, r));
        }

        float outerMist = smoothstep(1.4, 5.5, r) * (1.0 - smoothstep(7.5, 16.0, r)) * 0.11 * snowSwirl;
        vec3 baseCol = mix(uAuroraA * 0.62, uRing, smoothstep(4.8, 0.5, r));
        vec3 col = mix(baseCol, uStar, clamp(ripples * 2.2 + shockwave * 2.5, 0.0, 0.75));
        float alpha = centerPool + ripples + shockwave + outerMist;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.40));
      }
    `
  });

  const icePlane = new THREE.Mesh(planeGeo, planeMat);
  icePlane.rotation.x = -Math.PI / 2;
  icePlane.position.y = treeBaseY - 0.36;
  icePlane.renderOrder = -5;

  return { icePlane };
}

// 4. Stage 1: Lead Orb (Anamorphic Lens Flare Billboard) + Conical Helix Line + Stardust Trail Pool
export function buildLeadOrbAndTrail(
  sharedUniforms: SharedUniforms,
  treeBaseY: number,
  treeHeight: number,
  maxRadius: number
): LeadOrbAndTrailResult {
  const orbGeo = new THREE.PlaneGeometry(5.0, 2.0);
  const orbUniforms = {
    uOrbPos: { value: new THREE.Vector3(0, treeBaseY, 0) },
    uOrbAlpha: { value: 0 },
    uTime: sharedUniforms.uTime,
    uStar: sharedUniforms.uStar
  };

  const orbMat = new THREE.ShaderMaterial({
    uniforms: orbUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform vec3 uOrbPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 mvCenter = viewMatrix * vec4(uOrbPos, 1.0);
        mvCenter.xy += position.xy;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: `
      uniform float uOrbAlpha;
      uniform float uTime;
      uniform vec3 uStar;
      varying vec2 vUv;

      void main() {
        if (uOrbAlpha <= 0.004) discard;
        vec2 p = vUv - vec2(0.5);
        float edgeMask = 1.0 - smoothstep(0.60, 0.96, length(p * 2.0));

        vec2 pc = vec2(p.x * (5.0 / 2.0), p.y);
        float r = length(pc);
        float core = exp(-r * r * 170.0);
        float innerHalo = exp(-r * r * 24.0) * 0.78;
        float outerRing = exp(-pow((r - 0.17) * 24.0, 2.0)) * 0.40;

        float streak = exp(-abs(p.y) * 58.0) * exp(-abs(p.x) * 4.0) * 1.25;
        float streakGlow = exp(-abs(p.y) * 16.0) * exp(-abs(p.x) * 2.8) * 0.38;

        float shimmer = 0.92 + 0.08 * sin(uTime * 16.0);
        vec3 icy = mix(uStar, vec3(0.78, 0.93, 1.0), 0.55);
        vec3 col = mix(icy, vec3(1.0), clamp(core + streak * 0.8, 0.0, 1.0));
        float alpha = (core + innerHalo + outerRing + streak + streakGlow) * edgeMask * uOrbAlpha * shimmer;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  const orbMesh = new THREE.Mesh(orbGeo, orbMat);
  orbMesh.frustumCulled = false;

  const segments = 680;
  const linePos = new Float32Array((segments + 1) * 3);
  const lineProg = new Float32Array(segments + 1);
  const tmpPt = new THREE.Vector3();

  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    createLeadHelixPoint(s, treeBaseY, treeHeight, maxRadius, tmpPt);
    linePos[i * 3] = tmpPt.x;
    linePos[i * 3 + 1] = tmpPt.y;
    linePos[i * 3 + 2] = tmpPt.z;
    lineProg[i] = s;
  }

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePos, 3));
  lineGeo.setAttribute('aProg', new THREE.BufferAttribute(lineProg, 1));

  const lineUniforms = {
    uHead: { value: 0 },
    uLineFade: { value: 1 },
    uStar: sharedUniforms.uStar
  };

  const lineMat = new THREE.ShaderMaterial({
    uniforms: lineUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aProg;
      varying float vProg;
      void main() {
        vProg = aProg;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uHead;
      uniform float uLineFade;
      uniform vec3 uStar;
      varying float vProg;

      void main() {
        if (vProg > uHead || uLineFade <= 0.004) discard;
        float distFromHead = max(0.0, uHead - vProg);
        float headGlow = exp(-distFromHead * 14.0);
        float trailBody = smoothstep(0.0, 0.08, vProg) * (0.34 + 0.66 * exp(-distFromHead * 2.0));
        vec3 col = mix(vec3(0.75, 0.92, 1.0), vec3(1.0), headGlow * 0.88);
        col = mix(col, uStar, 0.25);
        gl_FragColor = vec4(col, clamp((trailBody + headGlow * 0.75) * uLineFade, 0.0, 1.0));
      }
    `
  });

  const spiralLine = new THREE.Line(lineGeo, lineMat);
  spiralLine.frustumCulled = false;

  const MAX_ORB_SPARKS = 400;
  const spPos = new Float32Array(MAX_ORB_SPARKS * 3);
  const spAlpha = new Float32Array(MAX_ORB_SPARKS);
  const spSize = new Float32Array(MAX_ORB_SPARKS);

  const spPosAttr = new THREE.BufferAttribute(spPos, 3);
  const spAlphaAttr = new THREE.BufferAttribute(spAlpha, 1);
  const spSizeAttr = new THREE.BufferAttribute(spSize, 1);

  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute('position', spPosAttr);
  spGeo.setAttribute('aAlpha', spAlphaAttr);
  spGeo.setAttribute('aSize', spSizeAttr);

  const spMat = new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: sharedUniforms.uPixelRatio },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aAlpha;
      attribute float aSize;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp(aSize * uPixelRatio * atten, 0.0, 9.5);
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = exp(-d * d * 42.0);
        gl_FragColor = vec4(0.90, 0.96, 1.0, clamp(core * vAlpha, 0.0, 1.0));
      }
    `
  });

  const sparksPoints = new THREE.Points(spGeo, spMat);
  sparksPoints.frustumCulled = false;

  const sparkPool: OrbSpark[] = Array.from({ length: MAX_ORB_SPARKS }, (_, idx) => ({
    idx, active: false,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    age: 0, life: 1.0
  }));
  let cursor = 0;
  let emitAcc = 0;

  function updateLead(sProgress: number, orbAlpha: number, lineFade: number, dt: number): void {
    createLeadHelixPoint(sProgress, treeBaseY, treeHeight, maxRadius, orbUniforms.uOrbPos.value);
    orbUniforms.uOrbAlpha.value = orbAlpha;
    lineUniforms.uHead.value = sProgress;
    lineUniforms.uLineFade.value = lineFade;

    orbMesh.visible = orbAlpha > 0.004;
    spiralLine.visible = lineFade > 0.004 && sProgress > 0.001;

    if (orbAlpha > 0.05 && sProgress < 0.995) {
      emitAcc += dt * 155;
      while (emitAcc >= 1) {
        emitAcc -= 1;
        const sp = sparkPool[cursor];
        cursor = (cursor + 1) % MAX_ORB_SPARKS;
        sp.active = true;
        sp.age = 0;
        sp.life = 0.8 + Math.random() * 0.75;
        sp.x = orbUniforms.uOrbPos.value.x + (Math.random() - 0.5) * 0.06;
        sp.y = orbUniforms.uOrbPos.value.y + (Math.random() - 0.5) * 0.06;
        sp.z = orbUniforms.uOrbPos.value.z + (Math.random() - 0.5) * 0.06;
        sp.vx = (Math.random() - 0.5) * 0.35;
        sp.vy = -0.25 - Math.random() * 0.45;
        sp.vz = (Math.random() - 0.5) * 0.35;
        spSize[sp.idx] = 0.85 + Math.random() * 0.95;
      }
    }

    let anyUpdated = false;
    for (let i = 0; i < MAX_ORB_SPARKS; i++) {
      const sp = sparkPool[i];
      if (!sp.active) continue;
      anyUpdated = true;
      sp.age += dt;
      if (sp.age >= sp.life) {
        sp.active = false;
        spAlpha[i] = 0;
        continue;
      }
      sp.vy -= 0.42 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      spPos[i * 3] = sp.x;
      spPos[i * 3 + 1] = sp.y;
      spPos[i * 3 + 2] = sp.z;
      spAlpha[i] = Math.pow(1.0 - sp.age / sp.life, 1.5);
    }

    if (anyUpdated) {
      spPosAttr.needsUpdate = true;
      spAlphaAttr.needsUpdate = true;
      spSizeAttr.needsUpdate = true;
    }
    sparksPoints.visible = anyUpdated;
  }

  return { orbMesh, spiralLine, sparksPoints, updateLead };
}

// 5. Stage 2 & 3: Ground Galaxy Swirl Disk + Upper Ring -> Central Compression & Vertical Tree Haze
export function buildGalaxySwirlAndRing(
  sharedUniforms: SharedUniforms,
  treeBaseY: number,
  treeHeight: number,
  maxRadius: number,
  perfTier: PerfTier
): GalaxySwirlAndRingResult {
  const galaxyCount = perfTier === 'mobile' ? 3800 : (perfTier === 'mid' ? 6500 : 9500);
  const gPos = new Float32Array(galaxyCount * 3);
  const gTargetCone = new Float32Array(galaxyCount * 3);
  const gPhase = new Float32Array(galaxyCount);
  const gSize = new Float32Array(galaxyCount);

  const arms = 4;
  for (let i = 0; i < galaxyCount; i++) {
    const rNorm = Math.pow(Math.random(), 0.72);
    const radius = 0.18 + rNorm * 6.5;
    const armAngle = (i % arms) * ((Math.PI * 2) / arms);
    const spiralTwist = rNorm * 3.8;
    const scatter = (Math.random() - 0.5) * (0.28 + rNorm * 0.48);
    const angle = armAngle + spiralTwist + scatter;

    gPos[i * 3] = Math.cos(angle) * radius;
    gPos[i * 3 + 1] = treeBaseY - 0.28 + (Math.random() - 0.5) * 0.08;
    gPos[i * 3 + 2] = Math.sin(angle) * radius;

    const h = Math.pow(Math.random(), 0.85);
    const coneR = (1.0 - h) * maxRadius * 0.94 * (0.4 + 0.6 * Math.random());
    const cAng = angle + h * 1.4;
    gTargetCone[i * 3] = Math.cos(cAng) * coneR;
    gTargetCone[i * 3 + 1] = treeBaseY + h * treeHeight;
    gTargetCone[i * 3 + 2] = Math.sin(cAng) * coneR;

    gPhase[i] = Math.random() * Math.PI * 2;
    gSize[i] = 0.85 + Math.random() * 1.05;
  }

  const gGeo = new THREE.BufferGeometry();
  gGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
  gGeo.setAttribute('aConePos', new THREE.BufferAttribute(gTargetCone, 3));
  gGeo.setAttribute('aPhase', new THREE.BufferAttribute(gPhase, 1));
  gGeo.setAttribute('aSize', new THREE.BufferAttribute(gSize, 1));

  const gMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aConePos;
      attribute float aPhase;
      attribute float aSize;

      uniform float uTime;
      uniform float uStage2;
      uniform float uStage3;
      uniform float uStage4;
      uniform float uPixelRatio;

      varying float vAlpha;
      varying float vHeat;

      void main() {
        float expand = smoothstep(0.0, 1.0, uStage2);
        float spin = uTime * 0.48 + (1.0 - expand) * 1.8;
        float cs = cos(spin);
        float sn = sin(spin);

        vec3 diskPos = vec3(
          (position.x * cs - position.z * sn) * (0.06 + 0.94 * expand),
          position.y,
          (position.x * sn + position.z * cs) * (0.06 + 0.94 * expand)
        );

        float compT = smoothstep(0.0, 0.55, uStage3);
        vec3 waistPos = vec3(
          diskPos.x * mix(1.0, 0.16, compT),
          mix(diskPos.y, ${treeBaseY.toFixed(2)} + 0.55, compT),
          diskPos.z * mix(1.0, 0.16, compT)
        );

        float stretchT = smoothstep(0.45, 1.0, uStage3);
        vec3 finalPos = mix(waistPos, aConePos, stretchT);

        vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp(aSize * (0.68 + 0.42 * compT) * uPixelRatio * atten, 0.0, 8.0);

        float appear = smoothstep(0.0, 0.25, uStage2);
        float fadeOut = 1.0 - smoothstep(0.05, 0.65, uStage4);
        vAlpha = appear * fadeOut * (0.58 + 0.35 * sin(uTime * 3.0 + aPhase));
        vHeat = compT * (1.0 - stretchT * 0.5);
      }
    `,
    fragmentShader: `
      uniform vec3 uStar;
      uniform vec3 uAuroraA;
      varying float vAlpha;
      varying float vHeat;

      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = exp(-d * d * 34.0);
        vec3 coldIce = mix(vec3(0.75, 0.90, 1.0), uAuroraA, 0.22);
        vec3 col = mix(coldIce, mix(uStar, vec3(1.0), 0.72), vHeat * 0.75 + core * 0.45);
        gl_FragColor = vec4(col, clamp(core * vAlpha, 0.0, 1.0));
      }
    `
  });

  const galaxyPoints = new THREE.Points(gGeo, gMat);
  galaxyPoints.frustumCulled = false;

  const ringCount = perfTier === 'mobile' ? 1050 : (perfTier === 'mid' ? 1800 : 2500);
  const rPos = new Float32Array(ringCount * 3);
  const rCone = new Float32Array(ringCount * 3);
  const rPhase = new Float32Array(ringCount);

  const ringY = treeBaseY + treeHeight * 0.78;
  for (let i = 0; i < ringCount; i++) {
    const ang = (i / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.05;
    const rad = 4.35 + (Math.random() - 0.5) * 0.55;
    rPos[i * 3] = Math.cos(ang) * rad;
    rPos[i * 3 + 1] = ringY + (Math.random() - 0.5) * 0.14;
    rPos[i * 3 + 2] = Math.sin(ang) * rad;

    const h = 0.35 + Math.random() * 0.65;
    const cR = (1.0 - h) * maxRadius * 0.95;
    rCone[i * 3] = Math.cos(ang + h) * cR;
    rCone[i * 3 + 1] = treeBaseY + h * treeHeight;
    rCone[i * 3 + 2] = Math.sin(ang + h) * cR;
    rPhase[i] = Math.random() * Math.PI * 2;
  }

  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  rGeo.setAttribute('aConePos', new THREE.BufferAttribute(rCone, 3));
  rGeo.setAttribute('aPhase', new THREE.BufferAttribute(rPhase, 1));

  const rMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aConePos;
      attribute float aPhase;

      uniform float uTime;
      uniform float uStage2;
      uniform float uStage3;
      uniform float uStage4;
      uniform float uPixelRatio;

      varying float vAlpha;

      void main() {
        float expand = smoothstep(0.0, 0.92, uStage2);
        vec3 burstPos = vec3(
          position.x * (0.04 + 0.96 * expand),
          mix(${(treeBaseY + treeHeight + 0.25).toFixed(2)}, position.y, expand),
          position.z * (0.04 + 0.96 * expand)
        );

        float compT = smoothstep(0.0, 0.52, uStage3);
        vec3 compressed = vec3(
          burstPos.x * mix(1.0, 0.15, compT),
          mix(burstPos.y, ${(treeBaseY + 1.2).toFixed(2)}, compT),
          burstPos.z * mix(1.0, 0.15, compT)
        );

        float stretchT = smoothstep(0.45, 1.0, uStage3);
        vec3 finalPos = mix(compressed, aConePos, stretchT);

        vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp(1.15 * uPixelRatio * atten, 0.0, 8.0);

        float appear = smoothstep(0.0, 0.18, uStage2);
        float fadeOut = 1.0 - smoothstep(0.02, 0.58, uStage4);
        vAlpha = appear * fadeOut * (0.65 + 0.35 * sin(uTime * 3.5 + aPhase));
      }
    `,
    fragmentShader: `
      uniform vec3 uStar;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = exp(-d * d * 40.0);
        vec3 col = mix(vec3(0.84, 0.95, 1.0), mix(uStar, vec3(1.0), 0.72), core);
        gl_FragColor = vec4(col, clamp(core * vAlpha, 0.0, 1.0));
      }
    `
  });

  const upperRingPoints = new THREE.Points(rGeo, rMat);
  upperRingPoints.frustumCulled = false;

  return { galaxyPoints, upperRingPoints };
}

// 6. Stage 5: Tilted 4-Point X-Cross Crown Star + Wide Anamorphic Bar + Halo Crown Ring
export function buildCrownFlareAndHalo(
  sharedUniforms: SharedUniforms,
  starY: number,
  perfTier: PerfTier
): CrownFlareAndHaloResult {
  const flareGeo = new THREE.PlaneGeometry(7.2, 3.0);
  const flareMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec4 mvCenter = modelViewMatrix * vec4(0.0, ${starY.toFixed(3)}, 0.0, 1.0);
        mvCenter.xy += position.xy;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uStage5;
      uniform float uGather;
      uniform vec3 uStar;
      varying vec2 vUv;

      void main() {
        float vis = smoothstep(0.02, 0.60, uStage5) * smoothstep(0.60, 1.0, uGather);
        if (vis <= 0.004) discard;

        vec2 p = vUv - vec2(0.5);
        float edgeMask = 1.0 - smoothstep(0.56, 0.96, length(p * 2.0));
        if (edgeMask <= 0.001) discard;

        vec2 pc = vec2(p.x * (7.2 / 3.0), p.y);
        float r = length(pc);

        float core = exp(-r * r * 125.0);
        float glow = exp(-r * r * 16.0) * 0.65;

        // Signature tilted ~32 deg 4-point diffraction X-cross rays
        float ang = 0.56;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 pr = vec2(pc.x * ca - pc.y * sa, pc.x * sa + pc.y * ca);
        float rayA = exp(-abs(pr.x) * 48.0) * exp(-abs(pr.y) * 3.8);
        float rayB = exp(-abs(pr.y) * 48.0) * exp(-abs(pr.x) * 3.8);

        // Subtle secondary upright vertical spike + long horizontal anamorphic bar
        float rayV = exp(-abs(pc.x) * 52.0) * exp(-abs(pc.y) * 5.8) * 0.45;
        float anamorphic = exp(-abs(p.y) * 66.0) * exp(-abs(p.x) * 2.8) * 1.15;

        float flashBoost = 1.0 + exp(-pow((uStage5 - 0.25) * 4.2, 2.0)) * 0.72;
        float breathe = 0.88 + 0.12 * sin(uTime * 2.4);

        float rays = (rayA + rayB) * 0.92 + rayV + anamorphic;
        vec3 col = mix(uStar, vec3(1.0), clamp(core * 0.92 + rays * 0.7, 0.0, 1.0));
        float alpha = (core + glow + rays) * edgeMask * vis * flashBoost * breathe;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
      }
    `
  });

  const flareMesh = new THREE.Mesh(flareGeo, flareMat);
  flareMesh.frustumCulled = false;

  const haloCount = perfTier === 'mobile' ? 620 : 1400;
  const hPos = new Float32Array(haloCount * 3);
  const hDir = new Float32Array(haloCount * 3);
  const hPhase = new Float32Array(haloCount);

  for (let i = 0; i < haloCount; i++) {
    const ang = (i / haloCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.06;
    const speed = 2.6 + Math.random() * 1.2;
    hPos[i * 3] = Math.cos(ang) * 0.08;
    hPos[i * 3 + 1] = starY + (Math.random() - 0.5) * 0.06;
    hPos[i * 3 + 2] = Math.sin(ang) * 0.08;

    hDir[i * 3] = Math.cos(ang) * speed;
    hDir[i * 3 + 1] = (Math.random() - 0.5) * 0.28;
    hDir[i * 3 + 2] = Math.sin(ang) * speed;
    hPhase[i] = Math.random() * Math.PI * 2;
  }

  const hGeo = new THREE.BufferGeometry();
  hGeo.setAttribute('position', new THREE.BufferAttribute(hPos, 3));
  hGeo.setAttribute('aDir', new THREE.BufferAttribute(hDir, 3));
  hGeo.setAttribute('aPhase', new THREE.BufferAttribute(hPhase, 1));

  const hMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aDir;
      attribute float aPhase;

      uniform float uStage5;
      uniform float uPixelRatio;

      varying float vAlpha;

      void main() {
        float t = clamp(uStage5, 0.0, 1.0);
        float ease = 1.0 - pow(1.0 - t, 3.0);
        vec3 pos = position + aDir * ease * 1.55;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.5);
        gl_PointSize = clamp(1.15 * uPixelRatio * atten, 0.0, 9.0);

        float fadeIn = smoothstep(0.0, 0.14, t);
        float fadeOut = 1.0 - smoothstep(0.35, 1.0, t);
        vAlpha = fadeIn * fadeOut * (0.7 + 0.3 * sin(aPhase * 5.0));
      }
    `,
    fragmentShader: `
      uniform vec3 uStar;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = exp(-d * d * 42.0);
        vec3 col = mix(uStar, vec3(1.0), core * 0.78);
        gl_FragColor = vec4(col, clamp(core * vAlpha, 0.0, 1.0));
      }
    `
  });

  const haloPoints = new THREE.Points(hGeo, hMat);
  haloPoints.frustumCulled = false;

  return { flareMesh, haloPoints };
}

// 7. Ambient Post-Intro Life: Drifting Firefly Bokeh Orbs + Night Sky Shooting Stars
export function buildAtmosphereExtras(
  sharedUniforms: SharedUniforms,
  treeBaseY: number,
  treeHeight: number,
  perfTier: PerfTier
): AtmosphereExtrasResult {
  const fireflyCount = perfTier === 'mobile' ? 56 : (perfTier === 'mid' ? 84 : 112);
  const fPos = new Float32Array(fireflyCount * 3);
  const fPhase = new Float32Array(fireflyCount);
  const fKind = new Float32Array(fireflyCount);
  const fSize = new Float32Array(fireflyCount);

  for (let i = 0; i < fireflyCount; i++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 1.65 + Math.random() * 4.4;
    const y = treeBaseY - 0.1 + Math.random() * (treeHeight + 1.65);
    fPos[i * 3] = Math.cos(angle) * radius;
    fPos[i * 3 + 1] = y;
    fPos[i * 3 + 2] = Math.sin(angle) * radius;
    fPhase[i] = Math.random() * Math.PI * 2;
    fKind[i] = i % 3;
    fSize[i] = 0.85 + Math.random() * 1.15;
  }

  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  fGeo.setAttribute('aPhase', new THREE.BufferAttribute(fPhase, 1));
  fGeo.setAttribute('aKind', new THREE.BufferAttribute(fKind, 1));
  fGeo.setAttribute('aSize', new THREE.BufferAttribute(fSize, 1));

  const fMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aPhase;
      attribute float aKind;
      attribute float aSize;

      uniform float uTime;
      uniform float uGrow;
      uniform float uPixelRatio;

      varying float vKind;
      varying float vAlpha;

      void main() {
        vKind = aKind;
        float t = uTime * 0.42 + aPhase;
        vec3 pos = position;
        // Gentle orbital wander & buoyant upward drift
        float ang = uTime * (0.08 + 0.04 * mod(aPhase, 1.0));
        float cs = cos(ang);
        float sn = sin(ang);
        pos = vec3(pos.x * cs - pos.z * sn, pos.y, pos.x * sn + pos.z * cs);
        pos.y += mod(uTime * 0.22 + aPhase, 1.8) - 0.9;
        pos.x += sin(t * 1.3) * 0.28;
        pos.z += cos(t * 1.1) * 0.28;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float atten = 22.0 / max(-mvPosition.z, 1.8);
        float pulse = 0.62 + 0.38 * sin(uTime * 1.9 + aPhase * 3.0);
        gl_PointSize = clamp(aSize * pulse * uPixelRatio * atten, 1.5, 11.5);
        vAlpha = smoothstep(0.15, 0.95, uGrow) * (0.35 + 0.65 * pulse) * 0.68;
      }
    `,
    fragmentShader: `
      uniform vec3 uOrnA;
      uniform vec3 uOrnB;
      uniform vec3 uJewelAccent;
      varying float vKind;
      varying float vAlpha;

      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = exp(-d * d * 36.0);
        float halo = exp(-d * d * 7.5) * 0.38;
        vec3 baseCol = vKind < 0.5 ? uOrnA : (vKind < 1.5 ? uOrnB : mix(uJewelAccent, uOrnA, 0.45));
        vec3 col = mix(baseCol, vec3(1.0), core * 0.62);
        gl_FragColor = vec4(col, clamp((core + halo) * vAlpha, 0.0, 0.85));
      }
    `
  });

  const fireflies = new THREE.Points(fGeo, fMat);
  fireflies.frustumCulled = false;

  // Shooting stars pool (3 concurrent pre-allocated comet slots in LineSegments)
  const MAX_METEORS = 3;
  const mPos = new Float32Array(MAX_METEORS * 6);
  const mAlpha = new Float32Array(MAX_METEORS * 2);
  const mPosAttr = new THREE.BufferAttribute(mPos, 3);
  const mAlphaAttr = new THREE.BufferAttribute(mAlpha, 1);
  const mGeo = new THREE.BufferGeometry();
  mGeo.setAttribute('position', mPosAttr);
  mGeo.setAttribute('aAlpha', mAlphaAttr);

  const mMat = new THREE.ShaderMaterial({
    uniforms: sharedUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aAlpha;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uStar;
      uniform vec3 uRing;
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.004) discard;
        vec3 col = mix(uRing, vec3(1.0), clamp(vAlpha, 0.0, 1.0));
        gl_FragColor = vec4(col * 1.15, clamp(vAlpha, 0.0, 1.0));
      }
    `
  });

  const meteorsLine = new THREE.LineSegments(mGeo, mMat);
  meteorsLine.frustumCulled = false;

  const meteors: MeteorSlot[] = [
    { active: false, age: 0, life: 0.9, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, nextSpawn: 3.8 },
    { active: false, age: 0, life: 0.85, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, nextSpawn: 6.4 },
    { active: false, age: 0, life: 0.95, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, nextSpawn: 9.2 }
  ];

  function update(dt: number, elapsedSec: number, enabled: boolean): void {
    let dirty = false;
    for (let i = 0; i < MAX_METEORS; i++) {
      const m = meteors[i];
      if (!m.active) {
        if (enabled && elapsedSec >= m.nextSpawn) {
          m.active = true;
          m.age = 0;
          m.life = 0.72 + Math.random() * 0.34;
          const fromRight = Math.random() > 0.35;
          m.x = fromRight ? (2.5 + Math.random() * 5.2) : (-2.5 - Math.random() * 5.2);
          m.y = 3.6 + Math.random() * 2.5;
          m.z = -5.5 - Math.random() * 5.0;
          const speed = 7.5 + Math.random() * 3.5;
          m.vx = (fromRight ? -1 : 1) * speed;
          m.vy = -(2.4 + Math.random() * 1.8);
          m.vz = (Math.random() - 0.5) * 1.2;
          m.nextSpawn = elapsedSec + 4.8 + Math.random() * 4.8;
        } else {
          if (mAlpha[i * 2] !== 0 || mAlpha[i * 2 + 1] !== 0) {
            mAlpha[i * 2] = 0;
            mAlpha[i * 2 + 1] = 0;
            dirty = true;
          }
          continue;
        }
      }

      m.age += dt;
      if (m.age >= m.life) {
        m.active = false;
        mAlpha[i * 2] = 0;
        mAlpha[i * 2 + 1] = 0;
        dirty = true;
        continue;
      }

      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.z += m.vz * dt;

      const t = m.age / m.life;
      const env = Math.sin(t * Math.PI);
      const tailScale = 0.14;
      const base = i * 6;
      mPos[base] = m.x - m.vx * tailScale;
      mPos[base + 1] = m.y - m.vy * tailScale;
      mPos[base + 2] = m.z - m.vz * tailScale;
      mPos[base + 3] = m.x;
      mPos[base + 4] = m.y;
      mPos[base + 5] = m.z;
      mAlpha[i * 2] = 0.04 * env;
      mAlpha[i * 2 + 1] = 0.92 * env;
      dirty = true;
    }
    if (dirty) {
      mPosAttr.needsUpdate = true;
      mAlphaAttr.needsUpdate = true;
    }
  }

  return { fireflies, meteorsLine, update };
}
