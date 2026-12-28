# 博客模块说明

所有博客源码、模板、构建脚本与文档均收拢在 `blog/` 下，构建产物输出到 `_site/`（不提交回 Git），彻底解耦「内容发布」与「外观设计」。

## 目录结构

```text
blog/
├── posts/        # 源 Markdown 文章（含 _template.md 参考模板，构建自动忽略 _ 开头文件）
├── templates/    # 极简外观模板与零 CDN 样式（未来换皮只动这里）
├── scripts/      # TypeScript 构建、预览与 Issue 发布脚本（Node 22 原生执行）
│   ├── types.ts
│   ├── utils.ts
│   ├── markdown.ts
│   ├── render.ts
│   ├── build.ts
│   ├── preview.ts
│   └── issue-to-post.ts
├── tsconfig.json        # 博客脚本严格类型检查配置（noEmit）
├── tsconfig.client.json # 博客前端 blog.ts 编译配置（构建输出至 _site/blog/）
└── README.md
```

## 日常发布文章（3 种方式任选）

### 方式 1：GitHub Issue 填表发布（最省事，手机也能发）

1. 打开仓库 **Issues → New issue → 发布博客**；
2. 填写标题、下拉选择分类、按需填写标签 / 摘要 / 勾选发布选项；
3. 在正文中粘贴 Markdown（**图片直接拖进输入框粘贴即可自动托管**）；
4. 点 **Submit new issue** → GitHub Actions 自动生成 `.md` 提交到 `blog/posts/`、触发网站部署、关闭 Issue 并回复文章直链。

> 安全性：仅仓库所有者（`AMianSleepy`）提交的 Issue 会触发自动发布，他人提交不会写入仓库。

### 方式 2：直接上传 / 推送 `.md`（零参数）

把任意 `.md` 文件上传（或 `git push`）到 `blog/posts/` 即可自动发布，**可以完全不写任何头部参数**：

- **标题**：`frontmatter.title` → 首个 `# H1` → 文件名（去日期前缀）。
- **日期**：`frontmatter.date` → 文件名日期前缀 → Git 首次提交时间 → 文件修改时间。
- **更新时间**：`frontmatter.updated` → Git 最近提交时间。
- **分类**：放进子目录自动归类（如 `blog/posts/随笔/xxx.md` → `随笔`），根目录归为「未分类」。
- **URL**：`/blog/<slug>/`（中文自动转拼音，`frontmatter.slug` 可覆盖；冲突自动加后缀并告警）。
- **草稿跳过**：任何 `_` 或 `.` 开头的文件/目录（如 `_drafts/`、`_template.md`）或 `draft: true` 不会发布。

### 方式 3：复制中文参考模板 `_template.md`

想加标签、首页精选或关闭评论时，复制 [posts/_template.md](./posts/_template.md) 改名，照着中文注释取消对应行的 `#` 即可。

### 本地图片与交互 Demo

- 共享图片可放 `blog/posts/images/`，用相对路径引用（如 `../images/a.png`）。
- 带交互 Demo 的文章可用文件夹包：`blog/posts/实验/某个主题/index.md` + `demo.html` + `app.js` + `cover.png`，构建时自动拷贝到 `/blog/assets/<slug>/`。

## Frontmatter 参数速查（全部选填）

**常用 4 个：**

```yaml
---
category: 随笔      # 分类（不写则自动取子目录名）
tags: [架构, AI]    # 标签
featured: false     # true = 优先展示在首页 #blog 区域（最多 3 篇，不足用最新补齐）
draft: false        # true = 草稿，暂不发布
---
```

**进阶参数（按需使用）：**

```yaml
---
title: "文章标题"
date: 2026-02-25 12:00:00 +0800
updated: 2026-03-01
slug: custom-slug
excerpt: "自定义摘要"
cover: ./cover.png
pinned: false       # true = 列表置顶
unlisted: false     # true = 不进入列表/JSON/llms.txt/RSS，但直链可访问
comments: true      # false = 关闭该篇文章的 Giscus 评论区
status: evergreen   # 可选：evergreen / wip / note / archived
series: 系列名       # 可选
---
```

## 三轨输出产物（生成在 `_site/`）

- **面向人类 / SEO**：`/blog/index.html`、`/blog/<slug>/index.html`（含 JSON-LD `BlogPosting`、RSS 与 `alternate` Markdown 链接，文末集成基于 GitHub Discussions 的 Giscus 懒加载评论）
- **面向未来外观换皮**：`/blog/posts.json`（列表索引、分类/标签统计、TOC、自动关联 `related`）、`/blog/data/<slug>.json`（含渲染后 HTML）
- **面向订阅与 AI / Agent**：`/blog/feed.xml`（RSS 2.0 全文订阅源）、`/llms.txt`、`/blog/llms.txt`、`/blog/raw/<slug>.md`（规范化纯净 Markdown 原文）

## 本地命令

```bash
npm run typecheck     # 全仓 tsc --noEmit 检查（site / blog 脚本 / blog 前端 / contact-worker）
npm run blog:check    # 博客脚本与前端 TypeScript 类型检查
npm run blog:build    # 构建整站并编译 blog.ts → _site/blog/blog.js
npm run blog:preview  # 启动本地静态预览服务（默认 http://127.0.0.1:4173）
```
