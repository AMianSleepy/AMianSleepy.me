import * as THREE from './vendor/three-bundle.js';

// Pre-allocated Physical Multi-Shell Firework Show (Rising Rockets + Chrysanthemum / Willow / Ring Bursts + Streak Trails)
const MAX_PARTICLES = 3200;

export class FireworkShowManager {
  constructor(scene, sharedUniforms, onShellDetonate) {
    this.scene = scene;
    this.sharedUniforms = sharedUniforms;
    this.onShellDetonate = onShellDetonate;

    this.shells = [];
    this.particles = [];
    this.freeIndices = [];
    for (let i = MAX_PARTICLES - 1; i >= 0; i--) {
      this.freeIndices.push(i);
    }

    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.sizes = new Float32Array(MAX_PARTICLES);
    this.alphas = new Float32Array(MAX_PARTICLES);

    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: sharedUniforms.uPixelRatio,
        uTime: sharedUniforms.uTime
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
          float atten = 24.0 / max(-mvPosition.z, 1.5);
          gl_PointSize = clamp(aSize * uPixelRatio * atten, 0.0, 26.0);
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

          float core = exp(-d * d * 42.0);
          float halo = exp(-d * d * 10.0) * 0.45;
          float rx = exp(-abs(uv.y) * 24.0) * exp(-abs(uv.x) * 7.5);
          float ry = exp(-abs(uv.x) * 24.0) * exp(-abs(uv.y) * 7.5);
          float glint = (rx + ry) * 0.25 * smoothstep(0.45, 0.95, vAlpha);

          vec3 col = mix(vColor, vec3(1.0), core * 0.68 + glint * 0.5);
          float alpha = (core + halo + glint) * vAlpha;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
        }
      `
    });

    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  allocParticle(x, y, z, vx, vy, vz, color, size, life, drag, gravity, twinkle = false) {
    if (this.freeIndices.length === 0) return;
    const idx = this.freeIndices.pop();
    this.particles.push({
      idx,
      x,
      y,
      z,
      vx,
      vy,
      vz,
      color,
      size,
      age: 0,
      life,
      drag,
      gravity,
      twinkle
    });
    this.positions[idx * 3] = x;
    this.positions[idx * 3 + 1] = y;
    this.positions[idx * 3 + 2] = z;
    this.colors[idx * 3] = color.r;
    this.colors[idx * 3 + 1] = color.g;
    this.colors[idx * 3 + 2] = color.b;
    this.sizes[idx] = size;
    this.alphas[idx] = 1.0;
  }

  launchVictoryShow(theme) {
    const palettes = [
      [new THREE.Color('#ff3d8b'), new THREE.Color('#48f5ff'), new THREE.Color('#ffffff')],
      [new THREE.Color('#ffd166'), new THREE.Color('#ff4d6d'), new THREE.Color('#fff5cc')],
      [new THREE.Color('#54e8ff'), new THREE.Color('#a78bfa'), new THREE.Color('#ffffff')],
      [new THREE.Color('#ff79c6'), new THREE.Color('#ffe66d'), new THREE.Color('#fff8dc')],
      [new THREE.Color('#fbbf24'), new THREE.Color('#fb7185'), new THREE.Color('#fff7d6')],
      [theme.star.clone(), theme.ornamentA.clone(), new THREE.Color('#ffffff')]
    ];

    const specs = [
      { delay: 0.0, sx: 0.0, sz: -1.6, tx: 0.0, ty: 2.15, tz: -1.1, type: 'victory', pal: palettes[0] },
      { delay: 0.18, sx: -2.8, sz: -1.4, tx: -2.4, ty: 3.15, tz: -1.0, type: 'chrysanthemum', pal: palettes[1] },
      { delay: 0.34, sx: 2.8, sz: -1.4, tx: 2.4, ty: 3.35, tz: -1.0, type: 'ring', pal: palettes[2] },
      { delay: 0.62, sx: -1.4, sz: -1.8, tx: -1.1, ty: 4.0, tz: -1.5, type: 'willow', pal: palettes[3] },
      { delay: 0.82, sx: 1.4, sz: -1.8, tx: 1.1, ty: 4.15, tz: -1.5, type: 'chrysanthemum', pal: palettes[4] },
      { delay: 1.06, sx: 0.0, sz: -1.7, tx: 0.0, ty: 4.55, tz: -1.3, type: 'chrysanthemum', pal: palettes[5] }
    ];

    specs.forEach((spec) => {
      const riseDur = 0.55 + Math.random() * 0.14;
      const g = 2.6;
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
        trailAcc: 0
      });
    });
  }

  detonateShell(shell) {
    const origin = new THREE.Vector3(shell.x, shell.y, shell.z);
    if (this.onShellDetonate) {
      this.onShellDetonate(origin, shell.type);
    }

    const [cMain, cAccent, cCore] = shell.pal;

    // Bright central flash core
    for (let i = 0; i < 18; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 0.4 + Math.random() * 1.1;
      this.allocParticle(
        shell.x,
        shell.y,
        shell.z,
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed,
        Math.sin(phi) * Math.sin(theta) * speed,
        cCore,
        2.3,
        0.55 + Math.random() * 0.25,
        0.08,
        0.35,
        false
      );
    }

    if (shell.type === 'chrysanthemum') {
      // Outer vibrant chrysanthemum bloom
      const outerCount = 240;
      for (let i = 0; i < outerCount; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 2.4 + Math.random() * 1.35;
        const vx = Math.sin(phi) * Math.cos(theta) * speed;
        const vy = Math.cos(phi) * speed;
        const vz = Math.sin(phi) * Math.sin(theta) * speed;
        const col = i % 4 === 0 ? cAccent : cMain;

        this.allocParticle(
          shell.x,
          shell.y,
          shell.z,
          vx,
          vy,
          vz,
          col,
          1.45 + Math.random() * 0.55,
          1.45 + Math.random() * 0.55,
          0.14,
          1.15,
          true
        );

        // Trailing ember partner for streak depth
        if (i % 2 === 0) {
          this.allocParticle(
            shell.x,
            shell.y,
            shell.z,
            vx * 0.84,
            vy * 0.84,
            vz * 0.84,
            cCore,
            0.9,
            1.05 + Math.random() * 0.35,
            0.12,
            1.15,
            false
          );
        }
      }
      // Contrasting inner core sphere
      for (let i = 0; i < 80; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 1.2 + Math.random() * 0.65;
        this.allocParticle(
          shell.x,
          shell.y,
          shell.z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          cAccent,
          1.3,
          1.1 + Math.random() * 0.3,
          0.16,
          0.9,
          true
        );
      }
    } else if (shell.type === 'victory') {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 150; i++) {
          const progress = 0.18 + Math.random() * 0.82;
          const speed = 2.0 + progress * 1.45;
          const spread = (Math.random() - 0.5) * 0.16;
          const color = i % 4 === 0 ? cAccent : cMain;
          this.allocParticle(
            shell.x,
            shell.y,
            shell.z,
            side * speed * 0.72 + spread,
            speed * 0.7 - spread,
            (Math.random() - 0.5) * 0.28,
            color,
            1.75 + Math.random() * 0.8,
            1.35 + Math.random() * 0.45,
            0.12,
            1.05,
            true
          );
        }
      }

      for (let i = 0; i < 144; i++) {
        const angle = (i / 144) * Math.PI * 2;
        const speed = 1.8 + Math.random() * 0.65;
        this.allocParticle(
          shell.x,
          shell.y,
          shell.z,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          (Math.random() - 0.5) * 0.18,
          i % 3 === 0 ? cCore : cAccent,
          1.35 + Math.random() * 0.5,
          0.9 + Math.random() * 0.3,
          0.1,
          0.8,
          true
        );
      }
    } else if (shell.type === 'willow') {
      // Graceful weeping golden willow tendrils
      const count = 230;
      for (let i = 0; i < count; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 1.85 + Math.random() * 1.25;
        const vx = Math.sin(phi) * Math.cos(theta) * speed;
        const vy = Math.cos(phi) * speed + 0.35;
        const vz = Math.sin(phi) * Math.sin(theta) * speed;
        const col = i % 3 === 0 ? cCore : cMain;

        this.allocParticle(
          shell.x,
          shell.y,
          shell.z,
          vx,
          vy,
          vz,
          col,
          1.35 + Math.random() * 0.5,
          2.25 + Math.random() * 0.75,
          0.18,
          1.55,
          true
        );
      }
    } else {
      // Inclined 3D Saturn ring burst + core sparkles
      const ringCount = 150;
      const tiltX = (Math.random() - 0.5) * 0.85;
      const tiltZ = (Math.random() - 0.5) * 0.85;
      const cx = Math.cos(tiltX);
      const sx = Math.sin(tiltX);
      const cz = Math.cos(tiltZ);
      const sz = Math.sin(tiltZ);

      for (let i = 0; i < ringCount; i++) {
        const ang = (i / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
        const speed = 2.6 + (Math.random() - 0.5) * 0.35;
        let px = Math.cos(ang) * speed;
        let py = (Math.random() - 0.5) * 0.16;
        let pz = Math.sin(ang) * speed;

        // Apply 3D tilt
        const y1 = py * cx - pz * sx;
        const z1 = py * sx + pz * cx;
        const x2 = px * cz - y1 * sz;
        const y2 = px * sz + y1 * cz;

        this.allocParticle(
          shell.x,
          shell.y,
          shell.z,
          x2,
          y2,
          z1,
          i % 2 === 0 ? cMain : cAccent,
          1.55,
          1.55 + Math.random() * 0.35,
          0.14,
          0.85,
          true
        );
      }
      for (let i = 0; i < 65; i++) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const speed = 0.9 + Math.random() * 0.8;
        this.allocParticle(
          shell.x,
          shell.y,
          shell.z,
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed,
          Math.sin(phi) * Math.sin(theta) * speed,
          cCore,
          1.35,
          1.2 + Math.random() * 0.35,
          0.16,
          0.8,
          true
        );
      }
    }
  }

  update(dt, onLaunchSound) {
    // Update rising firework shells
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

      // Shed golden rocket spark trail while ascending
      s.trailAcc += dt;
      while (s.trailAcc >= 0.018) {
        s.trailAcc -= 0.018;
        this.allocParticle(
          s.x + (Math.random() - 0.5) * 0.04,
          s.y + (Math.random() - 0.5) * 0.04,
          s.z + (Math.random() - 0.5) * 0.04,
          (Math.random() - 0.5) * 0.35,
          -0.5 - Math.random() * 0.5,
          (Math.random() - 0.5) * 0.35,
          s.pal[2],
          1.05,
          0.32 + Math.random() * 0.14,
          0.25,
          0.9,
          false
        );
      }

      if (s.age >= s.riseDur) {
        this.detonateShell(s);
        this.shells.splice(i, 1);
      }
    }

    // Update active firework particles
    if (this.particles.length === 0) return;

    const nowSec = this.sharedUniforms.uTime.value;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.alphas[p.idx] = 0;
        this.freeIndices.push(p.idx);
        this.particles.splice(i, 1);
        continue;
      }

      const dragFactor = Math.pow(p.drag, dt);
      p.vx *= dragFactor;
      p.vy = p.vy * dragFactor - p.gravity * dt;
      p.vz *= dragFactor;

      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const t = p.age / p.life;
      const fade = Math.pow(1 - t, 1.55);
      const shimmer = p.twinkle ? 0.68 + 0.32 * Math.sin(nowSec * 18.0 + p.idx * 2.1) : 1.0;

      this.positions[p.idx * 3] = p.x;
      this.positions[p.idx * 3 + 1] = p.y;
      this.positions[p.idx * 3 + 2] = p.z;
      this.alphas[p.idx] = fade * shimmer;
    }

    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aColor.needsUpdate = true;
    this.geo.attributes.aSize.needsUpdate = true;
    this.geo.attributes.aAlpha.needsUpdate = true;
  }
}
