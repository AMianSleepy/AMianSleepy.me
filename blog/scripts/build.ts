import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  MARKDOWN_EXTS,
  countWordsAndReadingTime,
  extractExcerpt,
  extractLeadingH1,
  renderMarkdownWithMetadata,
  rewriteMarkdownAssetPaths,
  safeParseFrontmatter,
  stripLeadingH1,
} from "./markdown.ts";
import {
  buildBlogLlmsTxt,
  buildHomeBlogCardsHtml,
  buildListHtml,
  buildPostHtml,
  buildRootLlmsTxt,
  buildRssFeed,
  buildYamlFrontmatter,
  injectHomeBlogCards,
  toPublicPostMeta,
} from "./render.ts";
import type {
  AssetResolver,
  PostDataPayload,
  PostRecord,
  PostsIndexPayload,
  TaxonomyCount,
  WarningTracker,
} from "./types.ts";
import {
  DEFAULT_AUTHOR,
  DEFAULT_CATEGORY,
  DEFAULT_SITE_TITLE,
  copyDirectoryFiltered,
  createWarningTracker,
  encodeUrlPath,
  ensureDir,
  extractFilenameDate,
  formatDateDisplay,
  getGitDates,
  getSiteUrl,
  isExternalOrRootUrl,
  isSubPath,
  normalizeCategory,
  normalizeTags,
  parseFlexibleDate,
  slugifyText,
  splitUrlSuffix,
  stripDatePrefix,
  toBoolean,
  toPosix,
} from "./utils.ts";

const ROOT_DIR = process.cwd();
const SITE_SRC_DIR = path.join(ROOT_DIR, "site");
const BLOG_SRC_DIR = path.join(ROOT_DIR, "blog");
const POSTS_DIR = path.join(BLOG_SRC_DIR, "posts");
const TEMPLATES_DIR = path.join(BLOG_SRC_DIR, "templates");
const OUT_DIR = path.join(ROOT_DIR, "_site");
const BLOG_OUT_DIR = path.join(OUT_DIR, "blog");
const BLOG_ASSETS_OUT_DIR = path.join(BLOG_OUT_DIR, "assets");
const BLOG_DATA_OUT_DIR = path.join(BLOG_OUT_DIR, "data");
const BLOG_RAW_OUT_DIR = path.join(BLOG_OUT_DIR, "raw");

const SITE_EXCLUDES = new Set(["tsconfig.json"]);
const CHRISTMAS_MODULES = [
  "audio.js",
  "fireworks.js",
  "gesture.js",
  "scene-builders.js",
  "app.js",
];
const CHRISTMAS_HASH_FILES = [
  ...CHRISTMAS_MODULES,
  "style.css",
  "vendor/three-bundle.js",
];
const CHRISTMAS_SPECIFIERS = new Set([
  "./vendor/three-bundle.js",
  ...CHRISTMAS_MODULES.map((file) => `./${file}`),
]);
const CHRISTMAS_HTML_ASSETS = new Set([...CHRISTMAS_SPECIFIERS, "./style.css"]);

function collectChristmasSourceExcludes(siteSrcDir: string): Set<string> {
  const excludes = new Set<string>(["assets/ts", "christmas/tsconfig.json"]);
  const christmasDir = path.join(siteSrcDir, "christmas");
  if (!fs.existsSync(christmasDir)) return excludes;

  const walk = (currDir: string): void => {
    for (const entry of fs.readdirSync(currDir, { withFileTypes: true })) {
      const fullPath = path.join(currDir, entry.name);
      const relFromSite = toPosix(path.relative(siteSrcDir, fullPath));
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const isTopLevelTs = currDir === christmasDir && entry.name.endsWith(".ts");
        const isDeclTs = entry.name.endsWith(".d.ts");
        if (isTopLevelTs || isDeclTs || relFromSite === "christmas/tsconfig.json") {
          excludes.add(relFromSite);
        }
      }
    }
  };

  walk(christmasDir);
  return excludes;
}

function computeChristmasBundleHash(christmasOutDir: string): string {
  const hasher = crypto.createHash("sha256");
  for (const relPath of CHRISTMAS_HASH_FILES) {
    const absPath = path.join(christmasOutDir, relPath);
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      throw new Error(`Missing christmas asset for cache-bust hash: ${relPath}`);
    }
    hasher.update(relPath);
    hasher.update("\0");
    hasher.update(fs.readFileSync(absPath));
    hasher.update("\0");
  }
  return hasher.digest("hex").slice(0, 10);
}

function rewriteChristmasModuleSpecifiers(code: string, version: string): string {
  return code
    .replace(
      /(\b(?:import|export)\b[^;'"]*?\bfrom\s*)(["'])(\.\.?\/[^"'?#]+(?:\?[^"'#]*)?)\2/g,
      (full, prefix: string, quote: string, spec: string) => {
        const baseSpec = spec.split("?")[0];
        if (!CHRISTMAS_SPECIFIERS.has(baseSpec)) return full;
        return `${prefix}${quote}${baseSpec}?v=${version}${quote}`;
      }
    )
    .replace(
      /(\bimport\s*)(["'])(\.\.?\/[^"'?#]+(?:\?[^"'#]*)?)\2/g,
      (full, prefix: string, quote: string, spec: string) => {
        const baseSpec = spec.split("?")[0];
        if (!CHRISTMAS_SPECIFIERS.has(baseSpec)) return full;
        return `${prefix}${quote}${baseSpec}?v=${version}${quote}`;
      }
    );
}

function rewriteChristmasHtmlAssets(html: string, version: string): string {
  return html.replace(
    /(\b(?:href|src)=)(["'])(\.\.?\/[^"'?#]+(?:\?[^"'#]*)?)\2/gi,
    (full, prefix: string, quote: string, urlPath: string) => {
      const basePath = urlPath.split("?")[0];
      if (!CHRISTMAS_HTML_ASSETS.has(basePath)) return full;
      return `${prefix}${quote}${basePath}?v=${version}${quote}`;
    }
  );
}

const RESERVED_ASSET_DIRS = new Set([
  "images",
  "img",
  "assets",
  "static",
  "media",
  "attachments",
]);

const DEMO_EXTS = new Set([".html", ".htm"]);

function discoverPosts(dir: string, results: string[] = []): string[] {
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, "en"));

  for (const entry of entries) {
    const name = entry.name;
    if (name.startsWith(".") || name.startsWith("_")) continue;
    const fullPath = path.join(dir, name);
    if (entry.isDirectory()) {
      if (RESERVED_ASSET_DIRS.has(name.toLowerCase())) continue;
      discoverPosts(fullPath, results);
    } else if (entry.isFile() && MARKDOWN_EXTS.has(path.extname(name).toLowerCase())) {
      results.push(fullPath);
    }
  }
  return results;
}

function copyBundleCompanionFiles(bundleDir: string, slug: string): boolean {
  let hasDemo = false;
  const destRoot = path.join(BLOG_ASSETS_OUT_DIR, slug);

  const walk = (currDir: string): void => {
    for (const entry of fs.readdirSync(currDir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
      const srcPath = path.join(currDir, entry.name);
      if (entry.isDirectory()) {
        walk(srcPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (MARKDOWN_EXTS.has(ext)) continue;
        if (DEMO_EXTS.has(ext)) hasDemo = true;
        const destPath = path.join(destRoot, path.relative(bundleDir, srcPath));
        ensureDir(path.dirname(destPath));
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };

  walk(bundleDir);
  return hasDemo;
}

function createAssetResolver(post: PostRecord, warnings: WarningTracker): AssetResolver {
  const copied = new Map<string, string>();
  let detectedDemo = post.hasDemo;

  return {
    resolve(rawUrl: string): string {
      if (isExternalOrRootUrl(rawUrl)) return rawUrl;
      const { pathPart, suffix } = splitUrlSuffix(rawUrl.trim());
      if (!pathPart) return rawUrl;

      let decodedPath = pathPart;
      try {
        decodedPath = decodeURIComponent(pathPart);
      } catch {
        // 保留原始路径
      }

      const absTarget = path.resolve(post.postDir, decodedPath);
      if (!isSubPath(POSTS_DIR, absTarget)) {
        warnings.warn(`文章资源路径超出 blog/posts/ 目录，已跳过：${post.relPath} -> ${rawUrl}`);
        return rawUrl;
      }
      if (!fs.existsSync(absTarget) || !fs.statSync(absTarget).isFile()) {
        warnings.warn(`引用的本地资源不存在：${post.relPath} -> ${rawUrl}`);
        return rawUrl;
      }

      const cached = copied.get(absTarget);
      if (cached) return `${cached}${suffix}`;

      if (DEMO_EXTS.has(path.extname(absTarget).toLowerCase())) {
        detectedDemo = true;
      }

      const publicRelPath = isSubPath(post.postDir, absTarget)
        ? `blog/assets/${post.slug}/${toPosix(path.relative(post.postDir, absTarget))}`
        : `blog/assets/_shared/${toPosix(path.relative(POSTS_DIR, absTarget))}`;

      const destPath = path.join(OUT_DIR, publicRelPath);
      ensureDir(path.dirname(destPath));
      fs.copyFileSync(absTarget, destPath);

      const publicUrl = `/${encodeUrlPath(publicRelPath)}`;
      copied.set(absTarget, publicUrl);
      return `${publicUrl}${suffix}`;
    },
    hasDemo(): boolean {
      return detectedDemo;
    },
  };
}

function computeRelatedPosts(listedPosts: PostRecord[]): void {
  for (const post of listedPosts) {
    const postTagSet = new Set(post.tags);
    const scored: Array<{ candidate: PostRecord; score: number }> = [];

    for (const candidate of listedPosts) {
      if (candidate.slug === post.slug) continue;
      let score = 0;
      if (post.category !== DEFAULT_CATEGORY && candidate.category === post.category) {
        score += 3;
      }
      if (post.series && candidate.series && candidate.series === post.series) {
        score += 3;
      }
      for (const tag of candidate.tags) {
        if (postTagSet.has(tag)) score += 2;
      }
      if (score > 0) scored.push({ candidate, score });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return new Date(b.candidate.date).getTime() - new Date(a.candidate.date).getTime();
    });

    post.related = scored.slice(0, 3).map(({ candidate }) => ({
      slug: candidate.slug,
      title: candidate.title,
      url: candidate.url,
      dateDisplay: candidate.dateDisplay,
      category: candidate.category,
    }));
  }
}

function aggregateTaxonomy(listedPosts: PostRecord[]): {
  categories: TaxonomyCount[];
  tags: TaxonomyCount[];
} {
  const catCount = new Map<string, number>();
  const tagCount = new Map<string, number>();
  for (const post of listedPosts) {
    catCount.set(post.category, (catCount.get(post.category) || 0) + 1);
    for (const tag of post.tags) {
      tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
    }
  }
  const sortFn = (a: TaxonomyCount, b: TaxonomyCount): number =>
    b.count - a.count || a.name.localeCompare(b.name, "zh-CN");
  return {
    categories: [...catCount.entries()].map(([name, count]) => ({ name, count })).sort(sortFn),
    tags: [...tagCount.entries()].map(([name, count]) => ({ name, count })).sort(sortFn),
  };
}

async function main(): Promise<void> {
  const startTime = Date.now();
  const warnings = createWarningTracker();
  const siteUrl = getSiteUrl(ROOT_DIR);

  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  ensureDir(OUT_DIR);
  copyDirectoryFiltered(SITE_SRC_DIR, OUT_DIR, {
    excludeNames: SITE_EXCLUDES,
    excludeRelative: collectChristmasSourceExcludes(SITE_SRC_DIR),
  });
  const cnameSrc = path.join(ROOT_DIR, "CNAME");
  if (fs.existsSync(cnameSrc)) {
    fs.copyFileSync(cnameSrc, path.join(OUT_DIR, "CNAME"));
  }

  ensureDir(BLOG_OUT_DIR);
  ensureDir(BLOG_ASSETS_OUT_DIR);
  ensureDir(BLOG_DATA_OUT_DIR);
  ensureDir(BLOG_RAW_OUT_DIR);

  const discoveredFiles = discoverPosts(POSTS_DIR).sort((a, b) =>
    toPosix(path.relative(POSTS_DIR, a)).localeCompare(
      toPosix(path.relative(POSTS_DIR, b)),
      "en"
    )
  );

  const usedSlugs = new Map<string, string>();
  const allPosts: PostRecord[] = [];

  for (const absPath of discoveredFiles) {
    const relFromPosts = toPosix(path.relative(POSTS_DIR, absPath));
    const postDir = path.dirname(absPath);
    const fileBase = path.basename(absPath, path.extname(absPath));
    const isBundle = fileBase.toLowerCase() === "index" && postDir !== POSTS_DIR;
    const sourceStem = isBundle ? path.basename(postDir) : fileBase;

    const rawText = fs.readFileSync(absPath, "utf8");
    const { data: fm, content: rawBody } = safeParseFrontmatter(rawText, relFromPosts, warnings);
    if (toBoolean(fm.draft)) continue;

    const leadingH1 = extractLeadingH1(rawBody);
    const cleanStem = stripDatePrefix(sourceStem).trim() || sourceStem;
    const title =
      (typeof fm.title === "string" && fm.title.trim()) ||
      leadingH1?.title ||
      cleanStem;

    const bodyForHtml =
      leadingH1 && (!fm.title || String(fm.title).trim() === leadingH1.title)
        ? stripLeadingH1(rawBody, leadingH1.lineIndex)
        : rawBody;

    const preferredSlugSource =
      typeof fm.slug === "string" && fm.slug.trim() ? fm.slug.trim() : cleanStem;
    let slug = slugifyText(preferredSlugSource, {
      maxLength: 64,
      fallbackPrefix: "post",
      fallbackSeed: relFromPosts,
    });
    if (usedSlugs.has(slug)) {
      let suffix = 2;
      while (usedSlugs.has(`${slug}-${suffix}`)) suffix += 1;
      const resolved = `${slug}-${suffix}`;
      warnings.warn(
        `Slug 冲突："${slug}" 已被 "${usedSlugs.get(slug)}" 占用，${relFromPosts} 自动调整为 "${resolved}"`
      );
      slug = resolved;
    }
    usedSlugs.set(slug, relFromPosts);

    const gitDates = getGitDates(ROOT_DIR, absPath);
    const stat = fs.statSync(absPath);
    const createdDate =
      parseFlexibleDate(fm.date) ||
      extractFilenameDate(sourceStem) ||
      gitDates.created ||
      stat.mtime;
    const updatedDate = parseFlexibleDate(fm.updated) || gitDates.updated || createdDate;

    const post: PostRecord = {
      relPath: relFromPosts,
      postDir,
      isBundle,
      slug,
      title,
      url: `/blog/${slug}/`,
      dataUrl: `/blog/data/${slug}.json`,
      rawUrl: `/blog/raw/${slug}.md`,
      date: createdDate.toISOString(),
      dateDisplay: formatDateDisplay(createdDate),
      updated: updatedDate.toISOString(),
      updatedDisplay: formatDateDisplay(updatedDate),
      category: normalizeCategory(fm, relFromPosts),
      tags: normalizeTags(fm.tags),
      pinned: toBoolean(fm.pinned ?? fm.pin),
      featured: toBoolean(fm.featured),
      comments: fm.comments === undefined ? true : toBoolean(fm.comments),
      unlisted: toBoolean(fm.unlisted ?? fm.hidden),
      status: typeof fm.status === "string" && fm.status.trim() ? fm.status.trim() : null,
      series: typeof fm.series === "string" && fm.series.trim() ? fm.series.trim() : null,
      author:
        typeof fm.author === "string" && fm.author.trim() ? fm.author.trim() : DEFAULT_AUTHOR,
      hasDemo: isBundle ? copyBundleCompanionFiles(postDir, slug) : false,
      excerpt: "",
      cover: null,
      wordCount: 0,
      readingTimeMinutes: 1,
      toc: [],
      related: [],
      html: "",
      rawMarkdown: "",
    };

    const assetResolver = createAssetResolver(post, warnings);
    const rendered = await renderMarkdownWithMetadata(bodyForHtml, assetResolver.resolve, slug);
    post.html = rendered.html;
    post.toc = rendered.toc;

    const fmExcerpt = fm.excerpt ?? fm.description ?? fm.summary;
    post.excerpt =
      typeof fmExcerpt === "string" && fmExcerpt.trim()
        ? fmExcerpt.trim()
        : extractExcerpt(bodyForHtml, 140);

    const fmCover = fm.cover ?? fm.image;
    if (typeof fmCover === "string" && fmCover.trim()) {
      post.cover = assetResolver.resolve(fmCover.trim());
    } else if (rendered.firstImageUrl) {
      post.cover = rendered.firstImageUrl;
    }

    const metrics = countWordsAndReadingTime(bodyForHtml);
    post.wordCount = metrics.wordCount;
    post.readingTimeMinutes = metrics.readingTimeMinutes;
    post.hasDemo = assetResolver.hasDemo();

    const normalizedBody = rewriteMarkdownAssetPaths(rawBody.trim(), assetResolver.resolve);
    const normalizedFm = buildYamlFrontmatter({
      title: post.title,
      date: post.date,
      updated: post.updated,
      category: post.category,
      tags: post.tags,
      url: `${siteUrl}${post.url}`,
      status: post.status,
      series: post.series,
      author: post.author,
      cover: post.cover,
      readingTimeMinutes: post.readingTimeMinutes,
    });
    post.rawMarkdown = `${normalizedFm}\n\n${normalizedBody}\n`;

    allPosts.push(post);
  }

  allPosts.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
    return diff !== 0 ? diff : a.slug.localeCompare(b.slug, "en");
  });

  const listedPosts = allPosts.filter((p) => !p.unlisted);
  computeRelatedPosts(listedPosts);
  const { categories, tags } = aggregateTaxonomy(listedPosts);

  const listTemplate = fs.readFileSync(path.join(TEMPLATES_DIR, "list.html"), "utf8");
  const postTemplate = fs.readFileSync(path.join(TEMPLATES_DIR, "post.html"), "utf8");
  const cssSrc = path.join(TEMPLATES_DIR, "blog.css");
  if (fs.existsSync(cssSrc)) {
    fs.copyFileSync(cssSrc, path.join(BLOG_OUT_DIR, "blog.css"));
  }
  const clientTsconfig = path.join(BLOG_SRC_DIR, "tsconfig.client.json");
  const tscBin = path.join(ROOT_DIR, "node_modules", "typescript", "bin", "tsc");
  if (fs.existsSync(clientTsconfig)) {
    execFileSync(process.execPath, [tscBin, "-p", clientTsconfig, "--outDir", BLOG_OUT_DIR], {
      cwd: ROOT_DIR,
      stdio: "inherit",
    });
  }

  const christmasOutDir = path.join(OUT_DIR, "christmas");
  const christmasTsconfig = path.join(SITE_SRC_DIR, "christmas", "tsconfig.json");
  if (fs.existsSync(christmasTsconfig)) {
    execFileSync(
      process.execPath,
      [tscBin, "-p", christmasTsconfig, "--outDir", christmasOutDir],
      {
        cwd: ROOT_DIR,
        stdio: "inherit",
      }
    );

    const christmasHash = computeChristmasBundleHash(christmasOutDir);
    for (const entry of fs.readdirSync(christmasOutDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
      const jsPath = path.join(christmasOutDir, entry.name);
      const rawJs = fs.readFileSync(jsPath, "utf8");
      const nextJs = rewriteChristmasModuleSpecifiers(rawJs, christmasHash);
      if (nextJs !== rawJs) {
        fs.writeFileSync(jsPath, nextJs, "utf8");
      }
    }

    const christmasIndexPath = path.join(christmasOutDir, "index.html");
    if (fs.existsSync(christmasIndexPath)) {
      const rawChristmasHtml = fs.readFileSync(christmasIndexPath, "utf8");
      fs.writeFileSync(
        christmasIndexPath,
        rewriteChristmasHtmlAssets(rawChristmasHtml, christmasHash),
        "utf8"
      );
    }
  }

  fs.writeFileSync(
    path.join(BLOG_OUT_DIR, "index.html"),
    buildListHtml(listTemplate, listedPosts, categories, tags),
    "utf8"
  );

  for (const post of allPosts) {
    const listedIdx = listedPosts.findIndex((p) => p.slug === post.slug);
    const prevPost =
      listedIdx >= 0 && listedIdx < listedPosts.length - 1 ? listedPosts[listedIdx + 1] : null;
    const nextPost = listedIdx > 0 ? listedPosts[listedIdx - 1] : null;

    const postOutDir = path.join(BLOG_OUT_DIR, post.slug);
    ensureDir(postOutDir);
    fs.writeFileSync(
      path.join(postOutDir, "index.html"),
      buildPostHtml(postTemplate, siteUrl, post, prevPost, nextPost),
      "utf8"
    );

    const postData: PostDataPayload = {
      ...toPublicPostMeta(post),
      unlisted: post.unlisted,
      html: post.html,
      prev: prevPost ? { slug: prevPost.slug, title: prevPost.title, url: prevPost.url } : null,
      next: nextPost ? { slug: nextPost.slug, title: nextPost.title, url: nextPost.url } : null,
    };
    fs.writeFileSync(
      path.join(BLOG_DATA_OUT_DIR, `${post.slug}.json`),
      JSON.stringify(postData, null, 2),
      "utf8"
    );

    fs.writeFileSync(path.join(BLOG_RAW_OUT_DIR, `${post.slug}.md`), post.rawMarkdown, "utf8");
  }

  const postsIndex: PostsIndexPayload = {
    generatedAt: new Date().toISOString(),
    site: {
      title: DEFAULT_SITE_TITLE,
      url: siteUrl,
      blogUrl: "/blog/",
      llmsUrl: "/blog/llms.txt",
      feedUrl: "/blog/feed.xml",
    },
    count: listedPosts.length,
    categories,
    tags,
    posts: listedPosts.map(toPublicPostMeta),
  };
  fs.writeFileSync(
    path.join(BLOG_OUT_DIR, "posts.json"),
    JSON.stringify(postsIndex, null, 2),
    "utf8"
  );

  fs.writeFileSync(
    path.join(BLOG_OUT_DIR, "feed.xml"),
    buildRssFeed(siteUrl, listedPosts),
    "utf8"
  );

  fs.writeFileSync(
    path.join(BLOG_OUT_DIR, "llms.txt"),
    buildBlogLlmsTxt(siteUrl, listedPosts),
    "utf8"
  );
  fs.writeFileSync(path.join(OUT_DIR, "llms.txt"), buildRootLlmsTxt(siteUrl, listedPosts), "utf8");

  const fileHashCache = new Map<string, string>();
  const getShortHash = (absFile: string): string | null => {
    const cached = fileHashCache.get(absFile);
    if (cached) return cached;
    if (!fs.existsSync(absFile) || !fs.statSync(absFile).isFile()) return null;
    const hash = crypto
      .createHash("sha256")
      .update(fs.readFileSync(absFile))
      .digest("hex")
      .slice(0, 8);
    fileHashCache.set(absFile, hash);
    return hash;
  };

  const bustAssetUrls = (html: string, htmlFilePath: string): string =>
    html.replace(
      /(\b(?:href|src)=)(["'])([^"'?#]+\.(?:css|js))(\2)/gi,
      (full, prefix: string, quote: string, urlPath: string) => {
        if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(urlPath)) return full;
        const absTarget = urlPath.startsWith("/")
          ? path.join(OUT_DIR, urlPath.slice(1))
          : path.resolve(path.dirname(htmlFilePath), urlPath);
        const hash = getShortHash(absTarget);
        return hash ? `${prefix}${quote}${urlPath}?v=${hash}${quote}` : full;
      }
    );

  // 注入首页 #blog 卡片并追加静态资源哈希版本参数（杜绝 HTML/CSS/JS 缓存错位）
  const outIndexPath = path.join(OUT_DIR, "index.html");
  if (fs.existsSync(outIndexPath)) {
    const rawIndexHtml = fs.readFileSync(outIndexPath, "utf8");
    const cardsHtml = buildHomeBlogCardsHtml(listedPosts, 3);
    const updatedIndexHtml = injectHomeBlogCards(rawIndexHtml, cardsHtml);
    if (updatedIndexHtml !== null) {
      fs.writeFileSync(outIndexPath, bustAssetUrls(updatedIndexHtml, outIndexPath), "utf8");
    } else {
      warnings.warn("未在 site/index.html 中找到 BLOG_CARDS_START/END 标记，已跳过首页卡片注入");
      fs.writeFileSync(outIndexPath, bustAssetUrls(rawIndexHtml, outIndexPath), "utf8");
    }
  }

  const blogListHtmlPath = path.join(BLOG_OUT_DIR, "index.html");
  if (fs.existsSync(blogListHtmlPath)) {
    const rawList = fs.readFileSync(blogListHtmlPath, "utf8");
    fs.writeFileSync(blogListHtmlPath, bustAssetUrls(rawList, blogListHtmlPath), "utf8");
  }
  for (const post of allPosts) {
    const postHtmlPath = path.join(BLOG_OUT_DIR, post.slug, "index.html");
    if (fs.existsSync(postHtmlPath)) {
      const rawPost = fs.readFileSync(postHtmlPath, "utf8");
      fs.writeFileSync(postHtmlPath, bustAssetUrls(rawPost, postHtmlPath), "utf8");
    }
  }

  const unlistedCount = allPosts.length - listedPosts.length;
  console.log(
    `[blog:build] 完成：发布 ${listedPosts.length} 篇文章` +
      (unlistedCount > 0 ? `（另 ${unlistedCount} 篇未公开列表）` : "") +
      `，分类 ${categories.length} 个，标签 ${tags.length} 个，警告 ${warnings.count()} 条，耗时 ${Date.now() - startTime}ms → _site/`
  );
}

main().catch((err) => {
  console.error("[blog:build] 构建失败：", err);
  process.exit(1);
});
