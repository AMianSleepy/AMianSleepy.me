import type { PostRecord, PublicPostMeta, TaxonomyCount } from "./types.ts";
import { DEFAULT_SITE_TITLE, escapeAttr, escapeHtml } from "./utils.ts";

export function toPublicPostMeta(post: PostRecord): PublicPostMeta {
  return {
    slug: post.slug,
    title: post.title,
    url: post.url,
    dataUrl: post.dataUrl,
    rawUrl: post.rawUrl,
    date: post.date,
    dateDisplay: post.dateDisplay,
    updated: post.updated,
    updatedDisplay: post.updatedDisplay,
    category: post.category,
    tags: post.tags,
    excerpt: post.excerpt,
    cover: post.cover,
    pinned: post.pinned,
    featured: post.featured,
    status: post.status,
    series: post.series,
    author: post.author,
    wordCount: post.wordCount,
    readingTimeMinutes: post.readingTimeMinutes,
    hasDemo: post.hasDemo,
    toc: post.toc,
    related: post.related,
  };
}

export function buildYamlFrontmatter(
  metaObj: Record<string, string | number | boolean | string[] | null | undefined>
): string {
  const lines = ["---"];
  for (const [key, val] of Object.entries(metaObj)) {
    if (val === null || val === undefined || val === "") continue;
    if (Array.isArray(val)) {
      if (val.length === 0) continue;
      lines.push(`${key}: [${val.map((item) => JSON.stringify(String(item))).join(", ")}]`);
    } else if (typeof val === "boolean" || typeof val === "number") {
      lines.push(`${key}: ${val}`);
    } else {
      lines.push(`${key}: ${JSON.stringify(String(val))}`);
    }
  }
  lines.push("---");
  return lines.join("\n");
}

export function renderTemplate(
  templateStr: string,
  vars: Record<string, string | number>
): string {
  return templateStr.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : ""
  );
}

export function buildBlogLlmsTxt(siteUrl: string, listedPosts: PostRecord[]): string {
  const lines = [
    `# ${DEFAULT_SITE_TITLE} Blog`,
    "",
    "> 个人博客内容索引（面向人类与 AI Agent 双端可读）。每篇文章同时提供语义化 HTML 与纯净 Markdown 原文。",
    "",
    `- 博客首页: ${siteUrl}/blog/`,
    `- 结构化索引 JSON: ${siteUrl}/blog/posts.json`,
    `- 站点总览 llms.txt: ${siteUrl}/llms.txt`,
    "",
    "## 文章列表",
    "",
  ];

  if (listedPosts.length === 0) {
    lines.push("暂无已发布文章。");
  } else {
    for (const post of listedPosts) {
      const metaParts = [post.dateDisplay];
      if (post.updatedDisplay && post.updatedDisplay !== post.dateDisplay) {
        metaParts.push(`更新 ${post.updatedDisplay}`);
      }
      metaParts.push(post.category);
      if (post.tags.length > 0) metaParts.push(`标签: ${post.tags.join("/")}`);
      if (post.status) metaParts.push(`状态: ${post.status}`);
      if (post.hasDemo) metaParts.push("含交互演示");
      const summary = post.excerpt ? ` — ${post.excerpt}` : "";
      lines.push(
        `- [${post.title}](${siteUrl}${post.rawUrl}) (${metaParts.join(" · ")})${summary}`
      );
      lines.push(`  - HTML: ${siteUrl}${post.url}`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

export function buildRootLlmsTxt(siteUrl: string, listedPosts: PostRecord[]): string {
  const lines = [
    `# ${DEFAULT_SITE_TITLE}`,
    "",
    "> AMianSleepy 的个人主页、交互式前端实验与技术博客（纯静态站点）。",
    "",
    "## 主要入口",
    "",
    `- [个人主页](${siteUrl}/): 站点首页与项目导航`,
    `- [简历](${siteUrl}/resume.html): 个人经历与技能`,
    `- [C# 成长旅程](${siteUrl}/csharp-journey.html): 交互式动画演示`,
    `- [3D 粒子圣诞贺卡](${siteUrl}/christmas/): Three.js + Web Audio + 隔空手势交互实验`,
    `- [博客首页](${siteUrl}/blog/): 文章列表与阅读页`,
    `- [博客 llms.txt](${siteUrl}/blog/llms.txt): 完整博客 Markdown 索引`,
    `- [博客 posts.json](${siteUrl}/blog/posts.json): 结构化文章索引数据`,
    "",
  ];

  const recent = listedPosts.slice(0, 10);
  if (recent.length > 0) {
    lines.push("## 最新博客", "");
    for (const post of recent) {
      const summary = post.excerpt ? `: ${post.excerpt}` : "";
      lines.push(`- [${post.title}](${siteUrl}${post.rawUrl}) (${post.dateDisplay})${summary}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function buildListHtml(
  listTemplate: string,
  listedPosts: PostRecord[],
  categories: TaxonomyCount[],
  tags: TaxonomyCount[]
): string {
  const catHtml =
    categories.length > 0
      ? categories
          .map((c) => `<span class="chip">${escapeHtml(c.name)} <small>${c.count}</small></span>`)
          .join("\n")
      : '<span class="muted">暂无分类</span>';

  const tagHtml =
    tags.length > 0
      ? tags
          .map(
            (t) =>
              `<span class="chip chip-tag">#${escapeHtml(t.name)} <small>${t.count}</small></span>`
          )
          .join("\n")
      : '<span class="muted">暂无标签</span>';

  const postsHtml =
    listedPosts.length > 0
      ? listedPosts
          .map((post) => {
            const badges: string[] = [];
            if (post.pinned) badges.push('<span class="badge">置顶</span>');
            if (post.hasDemo) badges.push('<span class="badge badge-accent">交互 Demo</span>');
            if (post.status) badges.push(`<span class="badge">${escapeHtml(post.status)}</span>`);
            const tagsInline =
              post.tags.length > 0
                ? ` · ${post.tags.map((t) => `#${escapeHtml(t)}`).join(" ")}`
                : "";
            const excerptHtml = post.excerpt
              ? `<p class="post-item-excerpt">${escapeHtml(post.excerpt)}</p>`
              : "";
            return `<li class="post-item">
  <div class="post-item-head">
    <a class="post-item-title" href="${escapeAttr(post.url)}">${escapeHtml(post.title)}</a>
    ${badges.join(" ")}
  </div>
  ${excerptHtml}
  <p class="post-item-meta">
    <time datetime="${escapeAttr(post.date)}">${escapeHtml(post.dateDisplay)}</time>
    · ${escapeHtml(post.category)}${tagsInline}
    · 约 ${post.readingTimeMinutes} 分钟阅读
    · <a href="${escapeAttr(post.rawUrl)}" target="_blank" rel="noopener noreferrer">MD ↗</a>
  </p>
</li>`;
          })
          .join("\n")
      : '<li class="empty">还没有已发布文章，往 <code>blog/posts/</code> 上传一个 <code>.md</code> 文件即可自动发布。</li>';

  return renderTemplate(listTemplate, {
    siteTitle: escapeHtml(DEFAULT_SITE_TITLE),
    postCount: listedPosts.length,
    categoriesHtml: catHtml,
    tagsHtml: tagHtml,
    postsHtml,
  });
}

export const HOME_BLOG_CARDS_START = "<!-- BLOG_CARDS_START -->";
export const HOME_BLOG_CARDS_END = "<!-- BLOG_CARDS_END -->";

/**
 * 选出首页展示文章：优先 featured（沿用 pinned → 日期倒序），不足 limit 篇用最新文章补齐。
 */
export function selectHomeFeaturedPosts(listedPosts: PostRecord[], limit = 3): PostRecord[] {
  const featured = listedPosts.filter((p) => p.featured);
  if (featured.length >= limit) {
    return featured.slice(0, limit);
  }
  const picked = new Set(featured.map((p) => p.slug));
  const result = [...featured];
  for (const post of listedPosts) {
    if (result.length >= limit) break;
    if (!picked.has(post.slug)) {
      result.push(post);
      picked.add(post.slug);
    }
  }
  return result;
}

export function buildHomeBlogCardsHtml(listedPosts: PostRecord[], limit = 3): string {
  const selected = selectHomeFeaturedPosts(listedPosts, limit);
  if (selected.length === 0) {
    return '<p class="muted">暂无已发布文章，点击上方按钮前往博客。</p>';
  }

  return selected
    .map((post) => {
      const descHtml = post.excerpt
        ? `\n            <p class="card-desc">${escapeHtml(post.excerpt)}</p>`
        : "";
      return `          <article class="card blog-card">
            <h3 class="card-title"><a class="full-link" href="${escapeAttr(post.url)}">${escapeHtml(post.title)}</a></h3>${descHtml}
            <p class="card-meta"><time datetime="${escapeAttr(post.date)}">${escapeHtml(post.dateDisplay)}</time> · ${escapeHtml(post.category)}</p>
          </article>`;
    })
    .join("\n");
}

export function injectHomeBlogCards(indexHtml: string, cardsHtml: string): string | null {
  const startIdx = indexHtml.indexOf(HOME_BLOG_CARDS_START);
  const endIdx = indexHtml.indexOf(HOME_BLOG_CARDS_END);
  if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
    return null;
  }
  return (
    indexHtml.slice(0, startIdx + HOME_BLOG_CARDS_START.length) +
    "\n" +
    cardsHtml +
    "\n          " +
    indexHtml.slice(endIdx)
  );
}

export function buildPostHtml(
  postTemplate: string,
  siteUrl: string,
  post: PostRecord,
  prevPost: PostRecord | null,
  nextPost: PostRecord | null
): string {
  const fullUrl = `${siteUrl}${post.url}`;
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt || post.title,
    datePublished: post.date,
    dateModified: post.updated,
    author: { "@type": "Person", name: post.author },
    url: fullUrl,
    mainEntityOfPage: fullUrl,
    articleSection: post.category,
    wordCount: post.wordCount,
  };
  if (post.tags.length > 0) jsonLd.keywords = post.tags.join(", ");
  if (post.cover) {
    jsonLd.image = post.cover.startsWith("http") ? post.cover : `${siteUrl}${post.cover}`;
  }

  const updatedHtml =
    post.updatedDisplay && post.updatedDisplay !== post.dateDisplay
      ? ` · 更新于 <time datetime="${escapeAttr(post.updated)}">${escapeHtml(post.updatedDisplay)}</time>`
      : "";

  const tagsHtml =
    post.tags.length > 0
      ? `<div class="post-tags">${post.tags
          .map((t) => `<span class="chip chip-tag">#${escapeHtml(t)}</span>`)
          .join(" ")}</div>`
      : "";

  const badges: string[] = [];
  if (post.pinned) badges.push('<span class="badge">置顶</span>');
  if (post.unlisted) badges.push('<span class="badge">未公开列表</span>');
  if (post.hasDemo) badges.push('<span class="badge badge-accent">交互 Demo</span>');
  if (post.status) badges.push(`<span class="badge">${escapeHtml(post.status)}</span>`);
  if (post.series) badges.push(`<span class="badge">系列：${escapeHtml(post.series)}</span>`);

  const tocHtml =
    post.toc.length > 0
      ? `<nav class="post-toc" aria-label="文章目录">
  <div class="post-toc-title">目录</div>
  <ul>
    ${post.toc
      .map(
        (item) =>
          `<li class="toc-level-${item.level}"><a href="#${escapeAttr(item.id)}">${escapeHtml(item.text)}</a></li>`
      )
      .join("\n    ")}
  </ul>
</nav>`
      : "";

  const navParts: string[] = [];
  if (prevPost) {
    navParts.push(
      `<a class="nav-prev" href="${escapeAttr(prevPost.url)}">← 上一篇：${escapeHtml(prevPost.title)}</a>`
    );
  }
  if (nextPost) {
    navParts.push(
      `<a class="nav-next" href="${escapeAttr(nextPost.url)}">下一篇：${escapeHtml(nextPost.title)} →</a>`
    );
  }
  const postNavHtml =
    navParts.length > 0 ? `<nav class="post-nav" aria-label="上下篇">${navParts.join("\n")}</nav>` : "";

  const relatedHtml =
    post.related.length > 0
      ? `<section class="related-posts" aria-label="相关文章">
  <h2>相关文章</h2>
  <ul>
    ${post.related
      .map(
        (r) =>
          `<li><a href="${escapeAttr(r.url)}">${escapeHtml(r.title)}</a> <small>(${escapeHtml(r.dateDisplay)} · ${escapeHtml(r.category)})</small></li>`
      )
      .join("\n    ")}
  </ul>
</section>`
      : "";

  const ogImageMeta = post.cover
    ? `<meta property="og:image" content="${escapeAttr(
        post.cover.startsWith("http") ? post.cover : `${siteUrl}${post.cover}`
      )}" />`
    : "";

  return renderTemplate(postTemplate, {
    title: escapeHtml(post.title),
    siteTitle: escapeHtml(DEFAULT_SITE_TITLE),
    description: escapeAttr(post.excerpt || post.title),
    canonicalUrl: escapeAttr(fullUrl),
    rawUrl: escapeAttr(post.rawUrl),
    ogImageMeta,
    jsonLd: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
    date: escapeAttr(post.date),
    dateDisplay: escapeHtml(post.dateDisplay),
    updatedHtml,
    category: escapeHtml(post.category),
    wordCount: post.wordCount,
    readingTimeMinutes: post.readingTimeMinutes,
    badgesHtml: badges.join(" "),
    tagsHtml,
    tocHtml,
    contentHtml: post.html,
    postNavHtml,
    relatedHtml,
  });
}
