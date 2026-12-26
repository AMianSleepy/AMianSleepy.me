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
    comments: post.comments,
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
    `- 订阅源 RSS: ${siteUrl}/blog/feed.xml`,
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
    `- [博客 RSS](${siteUrl}/blog/feed.xml): RSS 2.0 全文订阅源`,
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

const STATUS_LABELS: Record<string, string> = {
  evergreen: "常青",
  wip: "迭代中",
  note: "随记",
  archived: "归档",
};

function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status.toLowerCase()] || status;
}

function renderBadges(post: PostRecord, { includeUnlisted = false } = {}): string {
  const badges: string[] = [];
  if (post.pinned) badges.push('<span class="badge badge-pin">置顶</span>');
  if (post.featured) badges.push('<span class="badge badge-featured">精选</span>');
  if (includeUnlisted && post.unlisted) badges.push('<span class="badge">未公开列表</span>');
  if (post.hasDemo) badges.push('<span class="badge badge-demo">交互 Demo</span>');
  if (post.status) {
    badges.push(
      `<span class="badge badge-status badge-status-${escapeAttr(post.status.toLowerCase())}">${escapeHtml(formatStatusLabel(post.status))}</span>`
    );
  }
  if (post.series) badges.push(`<span class="badge">系列 · ${escapeHtml(post.series)}</span>`);
  return badges.join("");
}

export function buildListHtml(
  listTemplate: string,
  listedPosts: PostRecord[],
  categories: TaxonomyCount[],
  tags: TaxonomyCount[]
): string {
  const latestUpdated =
    listedPosts.length > 0
      ? listedPosts.reduce((latest, p) =>
          p.updatedDisplay > latest ? p.updatedDisplay : latest
        , listedPosts[0].updatedDisplay)
      : "暂无";

  const catHtml =
    categories.length > 0
      ? [
          `<button class="filter-chip is-active" type="button" data-filter-cat="">全部 <small>${listedPosts.length}</small></button>`,
          ...categories.map(
            (c) =>
              `<button class="filter-chip" type="button" data-filter-cat="${escapeAttr(c.name)}">${escapeHtml(c.name)} <small>${c.count}</small></button>`
          ),
        ].join("\n")
      : '<span class="muted">暂无分类</span>';

  const tagHtml =
    tags.length > 0
      ? tags
          .map(
            (t) =>
              `<button class="filter-chip filter-chip-tag" type="button" data-filter-tag="${escapeAttr(t.name)}">#${escapeHtml(t.name)} <small>${t.count}</small></button>`
          )
          .join("\n")
      : '<span class="muted">暂无标签</span>';

  // 仅当文章数 >= 2 且存在 featured / pinned / hasDemo 时展示顶部精选卡片区，避免单篇文章重复出现
  const highlighted =
    listedPosts.length >= 2
      ? listedPosts.filter((p) => p.featured || p.pinned || p.hasDemo).slice(0, 3)
      : [];

  const featuredSectionHtml =
    highlighted.length > 0
      ? `<section class="featured-section" data-featured-section aria-label="精选与交互实验">
      <div class="section-bar">
        <h2 class="section-label">精选与实验</h2>
      </div>
      <div class="featured-grid">
        ${highlighted
          .map((post) => {
            const excerptHtml = post.excerpt
              ? `<p class="featured-excerpt">${escapeHtml(post.excerpt)}</p>`
              : "";
            const badgesHtml = renderBadges(post);
            return `<article class="featured-card">
          ${badgesHtml ? `<div class="badge-row">${badgesHtml}</div>` : ""}
          <h3 class="featured-title"><a class="card-cover-link" href="${escapeAttr(post.url)}">${escapeHtml(post.title)}</a></h3>
          ${excerptHtml}
          <p class="post-item-meta">
            <time datetime="${escapeAttr(post.date)}">${escapeHtml(post.dateDisplay)}</time>
            · ${escapeHtml(post.category)}
            · ${post.readingTimeMinutes} 分钟
          </p>
        </article>`;
          })
          .join("\n        ")}
      </div>
    </section>`
      : "";

  const postsHtml =
    listedPosts.length > 0
      ? listedPosts
          .map((post) => {
            const badgesHtml = renderBadges(post);
            const updatedHtml =
              post.updatedDisplay && post.updatedDisplay !== post.dateDisplay
                ? `<span class="meta-item">更新 <time datetime="${escapeAttr(post.updated)}">${escapeHtml(post.updatedDisplay)}</time></span>`
                : "";
            const tagsInline =
              post.tags.length > 0
                ? `<span class="meta-item meta-tags">${post.tags.map((t) => `#${escapeHtml(t)}`).join(" ")}</span>`
                : "";
            const excerptHtml = post.excerpt
              ? `<p class="post-item-excerpt">${escapeHtml(post.excerpt)}</p>`
              : "";
            const searchHaystack = [
              post.title,
              post.excerpt,
              post.category,
              post.tags.join(" "),
              post.series || "",
              post.status ? formatStatusLabel(post.status) : "",
            ]
              .join(" ")
              .toLowerCase();

            return `<li class="post-item" data-post-item data-slug="${escapeAttr(post.slug)}" data-category="${escapeAttr(post.category)}" data-tags="${escapeAttr(post.tags.join("||"))}" data-search="${escapeAttr(searchHaystack)}">
  <div class="post-item-date">
    <time datetime="${escapeAttr(post.date)}">${escapeHtml(post.dateDisplay)}</time>
  </div>
  <div class="post-item-body">
    <div class="post-item-head">
      <a class="post-item-title" href="${escapeAttr(post.url)}">${escapeHtml(post.title)}</a>
      ${badgesHtml}
    </div>
    ${excerptHtml}
    <p class="post-item-meta">
      <span class="meta-item">${escapeHtml(post.category)}</span>
      ${updatedHtml}
      <span class="meta-item">约 ${post.readingTimeMinutes} 分钟阅读</span>
      ${tagsInline}
      <a class="meta-item meta-raw-link" href="${escapeAttr(post.rawUrl)}" target="_blank" rel="noopener noreferrer">MD ↗</a>
    </p>
  </div>
</li>`;
          })
          .join("\n")
      : '<li class="empty">还没有已发布文章，往 <code>blog/posts/</code> 上传一个 <code>.md</code> 文件即可自动发布。</li>';

  return renderTemplate(listTemplate, {
    siteTitle: escapeHtml(DEFAULT_SITE_TITLE),
    postCount: listedPosts.length,
    categoryCount: categories.length,
    latestUpdated: escapeHtml(latestUpdated),
    categoriesHtml: catHtml,
    tagsHtml: tagHtml,
    featuredSectionHtml,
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

  const badgesMarkup = renderBadges(post, { includeUnlisted: true });
  const badgesRowHtml = badgesMarkup ? `<div class="badge-row">${badgesMarkup}</div>` : "";

  const tocItemsHtml = post.toc
    .map(
      (item) =>
        `<li class="toc-level-${item.level}"><a href="#${escapeAttr(item.id)}" data-toc-link="${escapeAttr(item.id)}">${escapeHtml(item.text)}</a></li>`
    )
    .join("\n    ");

  const tocMobileHtml =
    post.toc.length > 0
      ? `<details class="toc-mobile">
  <summary>文章目录（${post.toc.length} 节）</summary>
  <nav aria-label="文章目录">
    <ul>
      ${tocItemsHtml}
    </ul>
  </nav>
</details>`
      : "";

  const tocSidebarHtml =
    post.toc.length > 0
      ? `<aside class="toc-sidebar" aria-label="文章目录">
  <nav class="post-toc" data-toc>
    <div class="post-toc-title">目录</div>
    <ul>
      ${tocItemsHtml}
    </ul>
  </nav>
</aside>`
      : "";

  const tocShellClass = post.toc.length > 0 ? " has-toc" : "";

  const navParts: string[] = [];
  if (prevPost) {
    navParts.push(
      `<a class="nav-card nav-prev" href="${escapeAttr(prevPost.url)}"><span class="nav-card-label">← 上一篇</span><span class="nav-card-title">${escapeHtml(prevPost.title)}</span></a>`
    );
  }
  if (nextPost) {
    navParts.push(
      `<a class="nav-card nav-next" href="${escapeAttr(nextPost.url)}"><span class="nav-card-label">下一篇 →</span><span class="nav-card-title">${escapeHtml(nextPost.title)}</span></a>`
    );
  }
  const postNavHtml =
    navParts.length > 0 ? `<nav class="post-nav" aria-label="上下篇">${navParts.join("\n")}</nav>` : "";

  const relatedHtml =
    post.related.length > 0
      ? `<section class="related-posts" aria-label="相关文章">
  <div class="section-bar">
    <h2 class="section-label">相关文章</h2>
  </div>
  <div class="related-grid">
    ${post.related
      .map(
        (r) =>
          `<a class="related-card" href="${escapeAttr(r.url)}"><span class="related-card-title">${escapeHtml(r.title)}</span><span class="related-card-meta">${escapeHtml(r.dateDisplay)} · ${escapeHtml(r.category)}</span></a>`
      )
      .join("\n    ")}
  </div>
</section>`
      : "";

  const discussionUrl = "https://github.com/AMianSleepy/AMianSleepy.me/discussions/categories/announcements";
  const commentsEndpoint = "https://contact.amiansleepy.me";
  const turnstileSitekey = "0x4AAAAAAG-StkONGzpnudb1";
  const commentsHtml = post.comments
    ? `<section
  class="comments-section"
  id="comments"
  aria-label="评论与互动"
  data-comments-root
  data-comments-endpoint="${escapeAttr(commentsEndpoint)}"
  data-turnstile-sitekey="${escapeAttr(turnstileSitekey)}"
  data-post-slug="${escapeAttr(post.slug)}"
  data-giscus-repo="AMianSleepy/AMianSleepy.me"
  data-giscus-repo-id="R_kgDOQ6E79g"
  data-giscus-category="Announcements"
  data-giscus-category-id="DIC_kwDOQ6E79s4C2L3u"
  data-giscus-mapping="pathname"
  data-giscus-reactions-enabled="1"
  data-giscus-lang="zh-CN"
  data-fallback-url="${escapeAttr(discussionUrl)}"
>
  <div class="reactions-bar" role="group" aria-label="文章表情表态" data-reactions-bar>
    <button class="reaction-btn" type="button" data-reaction="useful" aria-pressed="false">
      <span aria-hidden="true">👍</span>
      <span>有用</span>
      <span class="reaction-count" data-reaction-count="useful">0</span>
    </button>
    <button class="reaction-btn" type="button" data-reaction="hype" aria-pressed="false">
      <span aria-hidden="true">🔥</span>
      <span>催更</span>
      <span class="reaction-count" data-reaction-count="hype">0</span>
    </button>
    <button class="reaction-btn" type="button" data-reaction="question" aria-pressed="false">
      <span aria-hidden="true">🤔</span>
      <span>疑问</span>
      <span class="reaction-count" data-reaction-count="question">0</span>
    </button>
  </div>

  <div class="comments-header">
    <div class="comments-tabs" role="tablist" aria-label="评论方式">
      <button
        class="comments-tab is-active"
        id="tab-guest-comments"
        type="button"
        role="tab"
        aria-selected="true"
        aria-controls="panel-guest-comments"
        data-comment-tab="guest"
      >
        <span>访客评论</span>
        <span class="tab-count" data-comments-count hidden>0</span>
      </button>
      <button
        class="comments-tab"
        id="tab-github-comments"
        type="button"
        role="tab"
        aria-selected="false"
        aria-controls="panel-github-comments"
        data-comment-tab="github"
      >
        <span>GitHub 讨论</span>
      </button>
    </div>
    <a class="comments-ext-link" href="${escapeAttr(discussionUrl)}" target="_blank" rel="noopener noreferrer">Discussions ↗</a>
  </div>

  <div
    class="comments-panel"
    id="panel-guest-comments"
    role="tabpanel"
    aria-labelledby="tab-guest-comments"
    data-comment-panel="guest"
  >
    <form class="comment-form" data-comment-form novalidate>
      <div class="reply-banner" data-reply-banner hidden>
        <span>正在回复 <strong data-reply-target></strong></span>
        <button class="reply-cancel-btn" type="button" data-reply-cancel>取消</button>
      </div>

      <div class="comment-form-grid">
        <div class="comment-field" data-comment-field="name">
          <label for="comment-name">称呼</label>
          <input id="comment-name" name="name" maxlength="40" autocomplete="name" placeholder="怎么称呼您" required />
          <p class="comment-field-error" data-comment-error="name" hidden></p>
        </div>
        <div class="comment-field" data-comment-field="email">
          <label for="comment-email">
            <span>邮箱</span>
            <span class="comment-field-note">选填，不公开</span>
          </label>
          <input id="comment-email" name="email" type="email" maxlength="120" autocomplete="email" placeholder="如需回复可留下邮箱" />
          <p class="comment-field-error" data-comment-error="email" hidden></p>
        </div>
      </div>

      <div class="comment-field" data-comment-field="content">
        <label for="comment-content">
          <span>评论内容</span>
          <span class="comment-field-note comment-char-counter" data-comment-counter>0 / 1000</span>
        </label>
        <textarea id="comment-content" name="content" rows="3" maxlength="1000" placeholder="写下想法、问题或建议…" required></textarea>
        <p class="comment-field-error" data-comment-error="content" hidden></p>
      </div>

      <div aria-hidden="true" style="position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none">
        <label for="comment-website">网站</label>
        <input id="comment-website" name="website" type="text" tabindex="-1" autocomplete="off" />
      </div>

      <div class="comment-turnstile" data-comment-turnstile hidden></div>

      <div class="comment-actions">
        <button class="comment-submit-btn" type="submit" data-comment-submit data-state="idle">
          <span class="comment-btn-icon" aria-hidden="true">
            <svg class="icon-spinner" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="2.5" stroke-opacity="0.25" />
              <path d="M12 3a9 9 0 0 1 9 9" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
            </svg>
            <svg class="icon-check" viewBox="0 0 24 24" fill="none">
              <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </span>
          <span data-comment-submit-label>发送评论</span>
        </button>
        <p class="comment-form-hint" data-comment-hint aria-live="polite" hidden></p>
      </div>
    </form>

    <div class="comments-list" data-comments-list>
      <p class="comments-empty" data-comments-empty>还没有评论，来坐 1 楼吧。</p>
    </div>
    <p class="comments-notice" data-comments-notice hidden></p>
  </div>

  <div
    class="comments-panel"
    id="panel-github-comments"
    role="tabpanel"
    aria-labelledby="tab-github-comments"
    data-comment-panel="github"
    hidden
  >
    <div class="giscus-mount" data-giscus-mount></div>
    <p class="comments-fallback" data-giscus-fallback hidden>
      评论组件加载较慢或当前网络无法连接 giscus.app，欢迎直接前往
      <a href="${escapeAttr(discussionUrl)}" target="_blank" rel="noopener noreferrer">GitHub Discussions ↗</a>
      参与讨论。
    </p>
  </div>

  <noscript>
    <p class="comments-fallback">
      启用 JavaScript 后可在此直接评论，或前往
      <a href="${escapeAttr(discussionUrl)}" target="_blank" rel="noopener noreferrer">GitHub Discussions ↗</a>
      参与讨论。
    </p>
  </noscript>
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
    badgesRowHtml,
    tagsHtml,
    tocShellClass,
    tocMobileHtml,
    tocSidebarHtml,
    contentHtml: post.html,
    postNavHtml,
    relatedHtml,
    commentsHtml,
  });
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function wrapCdata(html: string): string {
  return `<![CDATA[${html.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

function absolutizeRootUrls(html: string, siteUrl: string): string {
  return html.replace(
    /(\b(?:href|src|poster)=)(["'])\/(?!\/)([^"']*)\2/gi,
    `$1$2${siteUrl}/$3$2`
  );
}

/**
 * 生成标准 RSS 2.0 全文订阅源（/blog/feed.xml），兼容阅读器与 AI 资讯聚合器。
 */
export function buildRssFeed(siteUrl: string, listedPosts: PostRecord[]): string {
  const feedUrl = `${siteUrl}/blog/feed.xml`;
  const lastBuild =
    listedPosts.length > 0
      ? new Date(
          listedPosts.reduce((max, p) => {
            const t = new Date(p.updated).getTime();
            return t > max ? t : max;
          }, 0)
        ).toUTCString()
      : new Date().toUTCString();

  const itemsXml = listedPosts
    .map((post) => {
      const link = `${siteUrl}${post.url}`;
      const pubDate = new Date(post.date).toUTCString();
      const categoriesXml = [
        `<category>${escapeXml(post.category)}</category>`,
        ...post.tags.map((t) => `<category>${escapeXml(t)}</category>`),
      ].join("\n      ");

      const demoNote = post.hasDemo
        ? `\n<p><em>本文包含交互式演示，建议前往网页体验：<a href="${escapeAttr(link)}">${escapeHtml(post.title)} →</a></em></p>`
        : "";
      const fullHtml = absolutizeRootUrls(`${post.html}${demoNote}`, siteUrl);

      return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="true">${escapeXml(link)}</guid>
      <pubDate>${escapeXml(pubDate)}</pubDate>
      <description>${escapeXml(post.excerpt || post.title)}</description>
      ${categoriesXml}
      <content:encoded>${wrapCdata(fullHtml)}</content:encoded>
    </item>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
  <channel>
    <title>${escapeXml(DEFAULT_SITE_TITLE)} Blog</title>
    <link>${escapeXml(`${siteUrl}/blog/`)}</link>
    <description>${escapeXml("记录真实踩坑、工程权衡与可交互前端实验。")}</description>
    <language>zh-CN</language>
    <lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>
    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />
${itemsXml}
  </channel>
</rss>
`;
}
