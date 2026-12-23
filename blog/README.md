# 博客模块说明

所有博客源码、模板、构建脚本与文档均收拢在 `blog/` 下，构建产物输出到 `_site/`（不提交回 Git），彻底解耦「内容发布」与「外观设计」。

## 目录结构

```text
blog/
├── posts/        # 源 Markdown 文章（上传 .md 到这里即可自动发布）
├── templates/    # 极简外观模板与零 CDN 样式（未来换皮只动这里）
├── scripts/      # TypeScript 构建与预览脚本（Node 22 原生执行）
│   ├── types.ts
│   ├── utils.ts
│   ├── markdown.ts
│   ├── render.ts
│   ├── build.ts
│   └── preview.ts
├── tsconfig.json # 博客脚本严格类型检查配置（noEmit）
└── README.md
```

## 日常发布文章

把任意 `.md` 文件上传（或 `git push`）到 `blog/posts/` 即可自动发布：

- **零门槛**：可不写 YAML frontmatter，也不要求 `YYYY-MM-DD-` 文件名前缀。
  - 标题：`frontmatter.title` → 首个 `# H1` → 文件名（去日期前缀）。
  - 日期：`frontmatter.date` → 文件名日期前缀 → Git 首次提交时间 → 文件修改时间。
  - 更新时间：`frontmatter.updated` → Git 最近提交时间。
  - URL：`/blog/<slug>/`（中文自动转拼音，`frontmatter.slug` 可覆盖；冲突自动加后缀并告警）。
- **子目录自动分类**：`blog/posts/随笔/xxx.md` 自动归类为「随笔」，根目录归为「未分类」。
- **草稿跳过**：`blog/posts/_drafts/`（任何 `_` 开头目录）或 `draft: true` 不会发布。
- **本地图片与交互 Demo**：
  - 共享图片可放 `blog/posts/images/`，用相对路径引用（如 `../images/a.png`）。
  - 带交互 Demo 的文章可用文件夹包：`blog/posts/实验/某个主题/index.md` + `demo.html` + `app.js` + `cover.png`，构建时自动拷贝到 `/blog/assets/<slug>/`。

## 可选 Frontmatter 字段

```yaml
---
title: "文章标题"
date: 2026-02-25 12:00:00 +0800
updated: 2026-03-01
slug: custom-slug
category: 技术
tags: [架构, AI]
excerpt: "自定义摘要"
cover: ./cover.png
pinned: false
featured: false   # true 时优先展示在首页 #blog 区域（最多 3 篇，不足用最新文章补齐）
unlisted: false   # true 时不进入列表/JSON/llms.txt/RSS，但直链可访问
comments: true    # false 时关闭该篇文章的 Giscus 评论区
draft: false
status: evergreen # 可选：evergreen / wip / note / archived
series: 系列名     # 可选
---
```

## 三轨输出产物（生成在 `_site/`）

- **面向人类 / SEO**：`/blog/index.html`、`/blog/<slug>/index.html`（含 JSON-LD `BlogPosting`、RSS 与 `alternate` Markdown 链接，文末集成基于 GitHub Discussions 的 Giscus 懒加载评论）
- **面向未来外观换皮**：`/blog/posts.json`（列表索引、分类/标签统计、TOC、自动关联 `related`）、`/blog/data/<slug>.json`（含渲染后 HTML）
- **面向订阅与 AI / Agent**：`/blog/feed.xml`（RSS 2.0 全文订阅源）、`/llms.txt`、`/blog/llms.txt`、`/blog/raw/<slug>.md`（规范化纯净 Markdown 原文）

## 本地命令

```bash
npm run blog:check    # TypeScript 类型检查（tsc -p blog/tsconfig.json）
npm run blog:build    # 构建整站到 _site/
npm run blog:preview  # 启动本地静态预览服务（默认 http://127.0.0.1:4173）
```
