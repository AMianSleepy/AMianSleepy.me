# AI_HANDOFF.md

> 本文档面向接手本仓库的 AI Coding Agent 与开发者，沉淀全仓架构、核心模块设计、关键不变量及历史踩坑清单，尤其详细说明 `christmas/`（3D 粒子圣诞贺卡）模块。

---

## 1. 仓库定位与协作规范

- **站点性质**：`AMianSleepy.me` 个人主页（静态优先），通过 GitHub Actions（[`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml)）构建输出到 `_site/` 并部署至 GitHub Pages（自定义域名见 [`CNAME`](../CNAME)）。
- **技术栈特点**：纯原生 HTML / CSS / Vanilla JS（ES Modules）+ TypeScript（主页与博客构建脚本），**无 React/Vue 等前端构建框架**；本地调试可选接入 `backend/` 下的 `.NET 8` ASP.NET Core Minimal API。
- **Git 协作红线**：
  - 未经用户明确许可，**禁止擅自执行 `git push`**。
  - 注意检查 `git status`：用户可能有未提交的本地代码（例如 `backend/PersonalSite.Api/Endpoints/ContactEndpoints.cs`），提交前仅暂存自己负责改动的文件。

---

## 2. 全仓目录架构

```text
AMianSleepy.me/
├── .github/workflows/          # GitHub Actions 部署工作流
├── docs/AI_HANDOFF.md          # 本文档
├── site/                       # 主站源码（构建时原样铺回 _site/ 根路径，URL 不变）
│   ├── index.html              # 个人主页入口（强制 <meta name="viewport" content="width=1280" />）
│   ├── csharp-journey.html     # 首页嵌入的 C# 成长旅程动画（通过 #journey-frame iframe 播放）
│   ├── resume.html             # 简历页
│   ├── 炫酷仪表盘.html          # 独立前端视觉实验页
│   ├── tsconfig.json           # 主页 TypeScript 编译配置
│   ├── assets/
│   │   ├── ts/main.ts          # 主页交互源码（编译输出到 site/assets/js/main.js）
│   │   ├── js/main.js & resume.js
│   │   └── css/{main,journey,resume}.css
│   └── christmas/              # ★ 核心重点模块：3D 粒子圣诞树交互贺卡
│       ├── index.html
│       ├── style.css
│       ├── app.js              # 主控：Three.js 场景、Shader、开局生长、沉浸全屏、手势黑窗格 UI、定制弹窗
│       ├── audio.js            # 零外链 Web Audio API 八音盒 & 烟花音效合成器
│       ├── fireworks.js        # 物理粒子多发烟花秀管理器（FireworkShowManager）
│       ├── gesture.js          # MediaPipe HandLandmarker 隔空手势识别控制器
│       └── vendor/             # 本地离线运行时依赖（零 CDN，兼容微信/国内网络）
│           ├── three-bundle.js # ★ Tree-shaken Three.js 精简包（仅含特定导出符号，见第 4 节）
│           └── mediapipe/
│               ├── vision_bundle.mjs
│               ├── hand_landmarker.task
│               └── wasm/vision_wasm_internal.{js,wasm}
├── blog/                       # 独立博客模块（posts/ templates/ scripts/ tsconfig.json）
├── backend/                    # 可选 .NET 8 Minimal API 后端（含 AMianSleepy.github.io.sln）
├── CNAME
├── README.md
└── package.json & package-lock.json
```

### 首页内嵌动画（`csharp-journey.html`）维护要点
- 主页 `#journey-visual` 通过 `IntersectionObserver` 向 `#journey-frame` 发送 `'play'` / `'pause'` / `'resume'` `postMessage`。
- 第 3 幕（`setupOOP`，“进阶：面向对象”）中，`#connections` 画布覆盖整个 `#cinema-container`（100% 高度），而 `#stage` 仅占 85% 高度。**禁止使用 `window.innerWidth` / `window.innerHeight` 硬编码连线坐标**：当前已实现基于 `devicePixelRatio` 的高清缩放 + 每帧 `getBoundingClientRect()` 实时测量（蓝图右中点 → 卡片左中点），卡片自身使用 `transform: translate(-50%, -50%)` 保持对称居中。

---

## 3. 重点模块：`christmas/` 3D 粒子圣诞树贺卡架构

### 3.1 模块关系图

```text
christmas/index.html
  ├── style.css          # Apple 风格磨砂玻璃控件、#art-dock、body.is-immersive、#gesture-hud 黑窗格
  └── app.js (ES Module)
        ├── vendor/three-bundle.js   # Three.js WebGL 渲染 + OrbitControls
        ├── audio.js                 # ChristmasAudio (Web Audio 合成序曲/循环旋律/烟花与铃声)
        ├── fireworks.js             # FireworkShowManager (3200 粒子池，含 victory 礼花彩蛋)
        └── gesture.js               # AirGestureController (MediaPipe HandLandmarker -> 回调驱动)
              └── vendor/mediapipe/* # 按需懒加载模型与 WASM（约 22MB），不阻塞首屏
```

### 3.2 核心渲染层与双阶段 Uniform 设计（`christmas/app.js`）

场景包含两条主控管线，**必须保持完全解耦**：
1. **`uGrow`（`0 -> 1`）— 6.8 秒开局逐层向上生长**：
   - 常量：`GATHER_DURATION_SEC = 6.8`，`STAR_IGNITE_SEC = 6.35`，`FINALE_REVEAL_SEC = 6.8`，`CAMERA_GLIDE_SEC = 7.0`。
   - 开场纯暗星空 + 稀疏缓落雪花（桌面 `520` / 手机 `260`）+ 树底光环唤醒；树体按窄波段（`waveSpan = 0.22`）严格**自下而上逐层螺旋展开**，最后点亮旋转晶星（`buildCrownStar` 在 `uGrow` `0.82 -> 1.0` 显露）并触发顶部星爆。
   - **树形层次**：`buildTreeSystem()` 采用 `tiers = 8`、`TREE_HEIGHT = 5.65`、`TREE_BASE_Y = -2.45`、`TREE_MAX_RADIUS = 2.38`，每层通过 `tierFlare = 1.0 - 0.56 * Math.pow(tierPos, 0.78)` 雕刻出宽下摆、层间内收的松树裙摆轮廓（防止堆成圆柱）。移动端大幅降低粒子数（枝叶 `5800` vs `12600`、装饰 `480` vs `880`、灯带 `1050` vs `2100`、光环 `480` vs `950`、光斑 `28` vs `54`）。
   - **纵向色彩渐变**：默认 `gold` 主题由底部松绿（`#189b62`）→ 中段蜜糖暖金（`#ebb44d`）→ 树梢暖白星辉（`#fff1d2`），点缀绯红（`#ff4d66`）、金黄、暖白灯珠，带呼吸明暗与十字星芒。
   - **平视轻推镜头与呼吸浮动**：`treeLayers`（`[floorRings, treeSystem, ribbonSystem, crownStar, burstPoints]`）统一随 `Math.sin(uTime * 0.65) * 0.075` 缓慢上下漂浮；`CAMERA_START_AZIMUTH = -0.16`，镜头几乎平视缓缓推近（桌面 `z: 11.4 -> 9.2`、手机 `z: 15.1 -> 12.2`）。
2. **`uGather`（`1.0 <-> 0.24`）— 隔空手势聚散控制**：
   - 默认值即为 `1.0`。通过 `startGatherTransition()` + `gatherAnim` 实现平滑定时过渡，与 `uGrow` 互不冲突（即便在开局 6.8s 内激活手势，也不会卡死 `uGrow`）。
   - `🖐 张掌`：`1.0 -> 0.24`（`~1.8s`，`easeInOutSine`）散开为旋转星尘。
   - `✊ 握拳`：`0.24 -> 1.0`（`~2.8s`，`0.45 * easeOutQuart + 0.55 * easeInOutSine` 仪式感聚拢），在进度达到 `>= 0.9` 树冠锁定时才触发树顶星爆与 `audio.playSparkleChime()`；中途张掌可无缝打断。

### 3.3 URL 状态协议与隐式隐藏定制按钮

- 支持参数：`?to=`（收件人，最多 40 字）、`?from=`（署名，最多 30 字，默认 `AMian`）、`?theme=`（`gold` / `aurora` / `nebula`）。
- **隐式隐藏 `#btn-customize`**：`loadParamsFromUrl()` 中，只要 URL 带有 `?to=` 或 `?from=`（同时向下兼容 `?hide=1` / `hide=true` / `clean=1`），即隐藏右上角「定制转发」按钮；生成分享链接时**不再拼入 `hide=1`**，保持链接简洁自然；「应用到当前页」(`#btn-preview-apply`) 不隐藏本地编辑页按钮，仅用于就地预览效果。

### 3.4 沉浸式全屏模式（`body.is-immersive`）

- 点击 `#btn-fullscreen` 进入 `enterImmersive()`：添加 `body.is-immersive`，优先调用 `requestFullscreen` / `webkitRequestFullscreen`（若在 iOS Safari 等环境被拒/不支持则优雅降级为纯 UI 沉浸模式）。
- **显隐规则**：隐藏 `#top-bar`、`.art-toggle`（「收起」按钮）和 `#audio-hint-pill`，**保留左侧 `#art-dock` 艺术字祝福**以及**手势黑窗格 `#gesture-hud`**；右上角展示低透明度微按钮 `#btn-exit-immersive`，并监听 `fullscreenchange` 与 `Escape` 键保持原生全屏退出同步。

### 3.5 隔空手势系统与「黑窗格」HUD（`gesture.js` + `app.js`）

- **环境要求**：必须处于 HTTPS 安全上下文（或 `localhost` / `127.0.0.1`），`getGestureEnvironmentError()` 会在非安全连接或缺少 `getUserMedia` 时给出明确中文报错。
- **手势分类与防抖**（`AirGestureController`）：
  - `✌️ victory`：食指+中指张开、无名指+小指弯曲 → 触发 `fireworkShow.launchVictoryShow()`（2800ms 冷却）。
  - `🖐 open`：4~5 指张开且 `pinchRatio > 0.45` → 散开成星尘。
  - `✊ fist`：四指闭合 → 2.8s 仪式感凝聚成树。
  - `🤏 pinch`：仅食指与拇指配合且 `pinchRatio < 0.58`（需连续 7 帧确认防误触）→ 隔空缩放视角。
  - `👋 move`：单手移动 → 旋转视角。
- **黑窗格 UI（`#gesture-hud`）**：
  - 加载中与报错状态自动呈现紧凑暗黑胶囊；就绪后展开为暗黑磨砂窗格，顶部为实时状态灯+文字与折叠按钮（`#btn-gesture-help`，支持常规与全屏下随时收起/展开），中部 `#gesture-skeleton`（Canvas 2D）通过 `onLandmarks` 回调实时绘制主题色 21 点发光手部骨骼线框（不曝光真人背景），底部 5 项速查卡随当前识别手势自动高亮。
  - 定位：桌面端固定在右下角（`right: 22px; bottom: 22px; width: 244px`）；移动端（`≤ 768px`）自动移至右上角退出按钮正下方（`top: 48px..50px; right: 12px; width: 188px`），避免遮挡树顶星与左下角 `#art-dock`。

### 3.6 零外链音频与物理烟花（`audio.js` / `fireworks.js`）

- `ChristmasAudio`：纯 Web Audio API 合成音乐盒主旋律（*We Wish You a Merry Christmas* + *Jingle Bells*）与低音伴奏，外加开场星尘渐入序曲（`startPrologue`）、点树铃音与烟花升空/爆裂声。微信 WebView / iOS Safari 若拦截自动播音，由 `setupAudioUnlockFallback()` 挂载全屏首次轻触/按键/WeixinJSBridgeReady 解锁。
- `FireworkShowManager`：预分配 `MAX_PARTICLES = 3200` 粒子缓冲池（零 GC 抖动），支持 `launchVictoryShow(theme)` 多礼花连发，爆炸坐标同步传入 `sharedUniforms.uPulseOrigin` 让圣诞树产生共鸣发光波纹。

---

## 4. 关键不变量与历史踩坑清单（修改代码前必读）

1. **`christmas/vendor/three-bundle.js` 严格按需裁剪（最高危陷阱）**：
   - 该文件由构建脚本静态打包并 Tree-Shaking，**仅导出以下 16 个符号**：
     `AdditiveBlending`, `BufferAttribute`, `BufferGeometry`, `Color`, `MathUtils`, `OrbitControls`, `PerspectiveCamera`, `Plane`, `Points`, `PointsMaterial`, `Raycaster`, `Scene`, `ShaderMaterial`, `Vector2`, `Vector3`, `WebGLRenderer`。
   - **禁止直接在 `app.js` / `fireworks.js` 中使用未导出的类**（例如 `new THREE.Group()` 曾在运行时直接抛出 `TypeError: THREE.Group is not a constructor` 并导致整页黑屏）。若需批量变换多个物体，像 `treeLayers` 一样维护数组或重新打包 `three-bundle.js` 并核对 `export{...}`。
2. **禁止引入外部 CDN 运行时资源**：
   - Three.js、MediaPipe JS/WASM 与 `.task` 模型全部内嵌于 `christmas/vendor/`，保证微信内置浏览器及国内无翻墙网络环境秒开可用。不要改为 `unpkg`/`jsdelivr`/`cdn.jsdelivr.net`。
3. **CSS 隐藏属性与动画覆盖陷阱**：
   - 凡是设置了 `display: inline-flex` / `flex` 的组件（如 `.pill-btn`、`.exit-immersive-btn`、`#gesture-hud`、`#gesture-stage-empty`），**必须显式编写 `.class[hidden] { display: none; }`**，否则浏览器默认 `[hidden]` 规则会被 `display` 覆盖失效。
   - 对带有 `animation: ... forwards` 或 `infinite` 的元素（如 `.art-dock.is-revealed .art-toggle` 和 `.audio-hint-pill`），仅写 `opacity: 0` 无法在 `body.is-immersive` 下隐藏，**必须同时设置 `animation: none;` 并保证选择器优先级高于显露态规则**。
4. **静态托管与 MIME 类型要求**：
   - 本地测试时不能直接用 `file://` 双击打开（ES Modules、WASM 与 MediaPipe `.task` 模型都会被 CORS 拦截）。
   - 使用支持 `.wasm` (`application/wasm`)、`.task` (`application/octet-stream`)、`.mjs` (`application/javascript`) 的本地 HTTP 服务（仓库内置 [`backend/PersonalSite.Api/Program.cs`](../backend/PersonalSite.Api/Program.cs) 已配置好全部 MIME 映射，或使用 `npm run blog:preview`）。
5. **移动端与高分屏 DPR 约束**：
   - `christmas/` 全部交互需同时兼容桌面（`1280×800`）与移动端窄屏（`390×844`），零横向滚动条（`scrollWidth <= innerWidth`）。
   - `uPixelRatio` 与 2D Canvas DPR 统一封顶在 `2`，防止部分 3x 屏幕移动端出现显存/帧率过载。

---

## 5. 本地开发与验证指令

### 启动本地预览服务
```powershell
# 方式 A：使用 .NET 8 后端同时托管 site/ 静态站点与 /api/contact
dotnet run --project backend/PersonalSite.Api

# 方式 B：构建并启动 Node 轻量静态预览（含 .wasm / .task / .mjs MIME 映射）
npm run blog:build
npm run blog:preview
```

### 代码与构建检查
```powershell
# 圣诞贺卡前端脚本语法检查
node --check site/christmas/app.js
node --check site/christmas/audio.js
node --check site/christmas/fireworks.js
node --check site/christmas/gesture.js

# 主页 TypeScript 编译（如需改动 site/assets/ts/main.ts）
npm run build

# 博客脚本类型检查与整站构建
npm run blog:check
npm run blog:build
```

### 发布前建议人工 / 浏览器自检清单
1. 访问 `/christmas/`：确认无参数时右上角「定制转发」可见；开局 ~6.8s 内呈现暗场自底向上螺旋成树，树形呈 8 层锥形轮廓、底部偏绿向上渐变为金/红/暖白，无 Console/WebGL 报错。
2. 弹窗生成链接：输入收件人后 URL 仅包含 `?to=...`（不含 `hide=`）；新窗口打开后「定制转发」自动隐藏。
3. 沉浸全屏（桌面 & `390×844` 手机）：点击「全屏」，确认顶部工具栏、左下角「收起」与音频提示条均彻底消失，仅保留左侧艺术字、右上角「退出全屏」及右下角/右上角手势黑窗格（若已开启手势）。
4. 首页嵌入动画：打开 `index.html` 滚至 Journey 卡片第 3 幕“进阶：面向对象”，确认三条蓝色虚线与蓝图右中点、`new Hero()` 左中点精准对接。
