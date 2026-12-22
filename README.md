# AMianSleepy.me

AMianSleepy 的个人主页、前端交互实验与技术博客。纯静态优先（原生 HTML / CSS / JS + TypeScript，无前端打包框架），通过 GitHub Actions 构建至 `_site/` 并部署到 GitHub Pages。

- 线上站点：[amiansleepy.me](https://amiansleepy.me/)
- 博客：[amiansleepy.me/blog/](https://amiansleepy.me/blog/) · [`posts.json`](https://amiansleepy.me/blog/posts.json) · [`llms.txt`](https://amiansleepy.me/llms.txt)
- 交互实验：[3D 粒子圣诞贺卡](https://amiansleepy.me/christmas/) · [C# 成长旅程](https://amiansleepy.me/csharp-journey.html) · [炫酷仪表盘](https://amiansleepy.me/%E7%82%AB%E9%85%B7%E4%BB%AA%E8%A1%A8%E7%9B%98.html)

## 模块结构

| 目录 | 职责 |
| --- | --- |
| `site/` | 主站源码（主页、简历、交互实验与公共资源），构建时原样映射到站点根路径 |
| `blog/` | 独立博客模块（`posts/` 源文章、`templates/` 外观模板、`scripts/` TS 构建脚本） |
| `backend/` | 可选的 ASP.NET Core Minimal API（含 `.sln`，本地调试可托管 `site/`） |
| `docs/` | 项目文档与维护说明（含 `AI_HANDOFF.md`） |
| `.github/workflows/` | GitHub Pages 自动构建与部署工作流 |

## 发布博客

直接将任意 `.md` 文件上传或推送到 `blog/posts/` 即可自动构建上线（无需 frontmatter 或日期前缀，子目录自动映射为分类，详见 [blog/README.md](blog/README.md)）。

## 本地开发

```bash
npm install           # 安装构建期依赖
npm run build         # 编译主站 TS（site/assets/ts → site/assets/js）
npm run blog:check    # 博客脚本严格类型检查
npm run blog:build    # 构建整站到 _site/
npm run blog:preview  # 本地静态预览 _site/（http://127.0.0.1:4173）
```

## 更多文档

- 博客发布与数据契约：[blog/README.md](blog/README.md)
- 可选 .NET 8 后端：[backend/README.md](backend/README.md)
- 架构细节与 `christmas/` 维护说明：[docs/AI_HANDOFF.md](docs/AI_HANDOFF.md)