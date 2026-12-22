#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import hljs from "highlight.js";
import { Marked } from "marked";
import { pinyin } from "pinyin-pro";

const ROOT_DIR = process.cwd();
const POSTS_DIR = path.join(ROOT_DIR, "_posts");
const TEMPLATES_DIR = path.join(ROOT_DIR, "blog", "templates");
const OUT_DIR = path.join(ROOT_DIR, "_site");
const BLOG_OUT_DIR = path.join(OUT_DIR, "blog");
const BLOG_ASSETS_OUT_DIR = path.join(BLOG_OUT_DIR, "assets");
const BLOG_DATA_OUT_DIR = path.join(BLOG_OUT_DIR, "data");
const BLOG_RAW_OUT_DIR = path.join(BLOG_OUT_DIR, "raw");

const DEFAULT_SITE_URL = "https://amiansleepy.me";
const DEFAULT_SITE_TITLE = "AMianSleepy";
const DEFAULT_AUTHOR = "AMianSleepy";
const DEFAULT_CATEGORY = "未分类";
const DISPLAY_TIMEZONE = "Asia/Shanghai";

// 根目录下复制到 _site/ 时排除的文件与目录
const ROOT_EXCLUDES = new Set([
  ".git",
  ".github",
  ".gitignore",
  ".vscode",
  ".vs",
  ".idea",
  "node_modules",
  "_site",
  "_posts",
  "_layouts",
  "_config.yml",
  "backend",
  "blog",
  "scripts",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "AMianSleepy.github.io.sln",
  "README.md",
  "AI_HANDOFF.md",
]);

const RESERVED_ASSET_DIRS = new Set([
  "images",
  "img",
  "assets",
  "static",
  "media",
  "attachments",
]);

const MARKDOWN_EXTS = new Set([".md", ".markdown"]);
const IMAGE_EXTS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".avif",
  ".bmp",
  ".ico",
]);
const DEMO_EXTS = new Set([".html", ".htm"]);

const warnings = [];
const seenWarnings = new Set();
function warn(msg) {
  if (seenWarnings.has(msg)) return;
  seenWarnings.add(msg);
  warnings.push(msg);
  console.warn(`[blog:warn] ${msg}`);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function escapeAttr(str) {
  return escapeHtml(str);
}

function stripHtmlTags(html) {
  return String(html ?? "").replace(/<[^>]*>/g, "");
}

function decodeBasicEntities(str) {
  return String(str ?? "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&nbsp;", " ");
}

function isExternalOrRootUrl(rawUrl) {
  if (!rawUrl) return true;
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed);
}

function splitUrlSuffix(rawUrl) {
  const hashIdx = rawUrl.indexOf("#");
  const queryIdx = rawUrl.indexOf("?");
  let cutIdx = -1;
  if (hashIdx >= 0 && queryIdx >= 0) cutIdx = Math.min(hashIdx, queryIdx);
  else cutIdx = Math.max(hashIdx, queryIdx);
  if (cutIdx < 0) return { pathPart: rawUrl, suffix: "" };
  return { pathPart: rawUrl.slice(0, cutIdx), suffix: rawUrl.slice(cutIdx) };
}

function isSubPath(parentDir, targetPath) {
  const rel = path.relative(parentDir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function getSiteUrl() {
  const cnamePath = path.join(ROOT_DIR, "CNAME");
  if (fs.existsSync(cnamePath)) {
    const domain = fs.readFileSync(cnamePath, "utf8").trim().split(/\s+/)[0];
    if (domain) {
      return domain.startsWith("http") ? domain.replace(/\/+$/, "") : `https://${domain}`;
    }
  }
  return DEFAULT_SITE_URL;
}

function toBoolean(val) {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") return val.trim().toLowerCase() === "true";
  return false;
}

function normalizeTags(rawTags) {
  if (!rawTags) return [];
  if (Array.isArray(rawTags)) {
    return [...new Set(rawTags.map((t) => String(t).trim()).filter(Boolean))];
  }
  if (typeof rawTags === "string") {
    return [
      ...new Set(
        rawTags
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean)
      ),
    ];
  }
  return [];
}

function normalizeCategory(frontmatter, relFromPosts) {
  if (typeof frontmatter.category === "string" && frontmatter.category.trim()) {
    return frontmatter.category.trim();
  }
  if (Array.isArray(frontmatter.categories) && frontmatter.categories.length > 0) {
    const first = String(frontmatter.categories[0]).trim();
    if (first) return first;
  }
  if (typeof frontmatter.categories === "string" && frontmatter.categories.trim()) {
    const first = frontmatter.categories.split(/[,，/]/)[0].trim();
    if (first) return first;
  }
  const parts = toPosix(relFromPosts).split("/");
  if (parts.length > 1) {
    return parts[0];
  }
  return DEFAULT_CATEGORY;
}

function stripDatePrefix(name) {
  return name.replace(/^\d{4}[-_]\d{2}[-_]\d{2}[-_\s]+/, "");
}

function extractFilenameDate(name) {
  const m = name.match(/^(\d{4})[-_](\d{2})[-_](\d{2})(?:[-_\s]|$)/);
  if (!m) return null;
  const [, y, mo, d] = m;
  const iso = `${y}-${mo}-${d}T12:00:00+08:00`;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function parseFlexibleDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const raw = String(value).trim();
  if (!raw) return null;

  // 仅日期 YYYY-MM-DD 按东八区中午解析，避免跨时区显示退一天
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T12:00:00+08:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // 兼容 Jekyll 格式 "2026-02-25 12:00:00 +0800"
  const normalized = raw
    .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/, "$1T$2")
    .replace(/\s*([+-]\d{2})(\d{2})$/, "$1:$2");
  const d = new Date(normalized);
  if (!Number.isNaN(d.getTime())) return d;

  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

function formatDateDisplay(dateObj) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DISPLAY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dateObj);
}

function getGitDates(absFilePath) {
  const relRepo = toPosix(path.relative(ROOT_DIR, absFilePath));
  try {
    const out = execFileSync(
      "git",
      ["log", "--follow", "--format=%aI", "--", relRepo],
      { cwd: ROOT_DIR, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    if (!out) return { created: null, updated: null };
    const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return { created: null, updated: null };
    return {
      updated: parseFlexibleDate(lines[0]),
      created: parseFlexibleDate(lines[lines.length - 1]),
    };
  } catch {
    return { created: null, updated: null };
  }
}

function slugifyText(input, { maxLength = 64, fallbackPrefix = "post", fallbackSeed = "" } = {}) {
  const raw = String(input ?? "").trim();
  const segments = raw
    ? pinyin(raw, {
        toneType: "none",
        type: "array",
        nonZh: "consecutive",
      })
    : [];
  let slug = segments
    .join("-")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (slug.length > maxLength) {
    const cut = slug.slice(0, maxLength);
    const lastDash = cut.lastIndexOf("-");
    slug = (lastDash >= Math.floor(maxLength * 0.5) ? cut.slice(0, lastDash) : cut).replace(
      /-+$/g,
      ""
    );
  }

  if (!slug) {
    const hash = crypto
      .createHash("sha1")
      .update(fallbackSeed || raw || String(Date.now()))
      .digest("hex")
      .slice(0, 6);
    slug = `${fallbackPrefix}-${hash}`;
  }
  return slug;
}

function safeParseFrontmatter(rawText, relPath) {
  try {
    const parsed = matter(rawText);
    const data = parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data)
      ? parsed.data
      : {};
    return { data, content: parsed.content };
  } catch (err) {
    warn(`Frontmatter 解析失败（已按宽容模式跳过坏字段）：${relPath} — ${err.message}`);
    const fenceMatch = rawText.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
    return {
      data: {},
      content: fenceMatch ? rawText.slice(fenceMatch[0].length) : rawText,
    };
  }
}

function extractLeadingH1(markdownBody) {
  const lines = markdownBody.split(/\r?\n/);
  let inFence = false;
  let fenceChar = "";
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      continue;
    }
    if (inFence) continue;
    if (!line.trim()) continue;
    const h1 = line.match(/^#\s+(.+?)\s*#*$/);
    if (h1) {
      return {
        title: h1[1].trim(),
        lineIndex: i,
      };
    }
    // 仅检测开头首个非空内容块是否为 H1
    return null;
  }
  return null;
}

function stripLeadingH1(markdownBody, lineIndex) {
  const lines = markdownBody.split(/\r?\n/);
  lines.splice(lineIndex, 1);
  while (lines.length > 0 && !lines[0].trim()) {
    lines.shift();
  }
  return lines.join("\n");
}

function stripMarkdownToText(md) {
  return String(md ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractExcerpt(markdownBody, maxLen = 140) {
  const lines = markdownBody.split(/\r?\n/);
  let inFence = false;
  let paragraphLines = [];

  const flush = () => {
    const joined = stripMarkdownToText(paragraphLines.join(" "));
    paragraphLines = [];
    return joined;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      if (paragraphLines.length > 0) {
        const text = flush();
        if (text) return truncateText(text, maxLen);
      }
      continue;
    }
    if (inFence) continue;
    if (!trimmed) {
      if (paragraphLines.length > 0) {
        const text = flush();
        if (text) return truncateText(text, maxLen);
      }
      continue;
    }
    if (
      /^#{1,6}\s+/.test(trimmed) ||
      /^!\[.*\]\(.*\)$/.test(trimmed) ||
      /^<!--/.test(trimmed) ||
      /^\|.*\|$/.test(trimmed) ||
      /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed) ||
      /^<(?:iframe|div|section|script|style|figure|img)\b/i.test(trimmed)
    ) {
      continue;
    }
    paragraphLines.push(trimmed);
  }
  const tail = flush();
  return tail ? truncateText(tail, maxLen) : "";
}

function truncateText(text, maxLen) {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen).trimEnd()}…`;
}

function countWordsAndReadingTime(markdownBody) {
  const plain = stripMarkdownToText(markdownBody);
  const cjkMatches = plain.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = plain.replace(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/g, " ");
  const wordMatches = nonCjk.match(/[a-zA-Z0-9]+(?:['’-][a-zA-Z0-9]+)*/g);
  const latinWords = wordMatches ? wordMatches.length : 0;
  const wordCount = cjkCount + latinWords;
  const readingTimeMinutes = Math.max(1, Math.ceil(cjkCount / 300 + latinWords / 200));
  return { wordCount, readingTimeMinutes };
}

function discoverPosts(dir, results = []) {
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
    } else if (entry.isFile()) {
      const ext = path.extname(name).toLowerCase();
      if (MARKDOWN_EXTS.has(ext)) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

function copyDirectoryFiltered(srcDir, destDir, { excludeNames = new Set(), excludeRelative = new Set(), baseDir = srcDir } = {}) {
  ensureDir(destDir);
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const relFromBase = toPosix(path.relative(baseDir, srcPath));
    if (srcDir === baseDir && excludeNames.has(entry.name)) continue;
    if (excludeRelative.has(relFromBase)) continue;
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectoryFiltered(srcPath, destPath, { excludeNames, excludeRelative, baseDir });
    } else if (entry.isFile()) {
      ensureDir(path.dirname(destPath));
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function copyBundleCompanionFiles(bundleDir, slug) {
  let hasDemo = false;
  const destRoot = path.join(BLOG_ASSETS_OUT_DIR, slug);

  const walk = (currDir) => {
    const entries = fs.readdirSync(currDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
      const srcPath = path.join(currDir, entry.name);
      if (entry.isDirectory()) {
        walk(srcPath);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (MARKDOWN_EXTS.has(ext)) continue;
        if (DEMO_EXTS.has(ext)) hasDemo = true;
        const rel = path.relative(bundleDir, srcPath);
        const destPath = path.join(destRoot, rel);
        ensureDir(path.dirname(destPath));
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };

  walk(bundleDir);
  return hasDemo;
}

function encodeUrlPath(posixPath) {
  return posixPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

function createAssetResolver(post) {
  const copied = new Map();
  let detectedDemo = post.hasDemo;

  const resolve = (rawUrl) => {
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
      warn(`文章资源路径超出 _posts/ 目录，已跳过：${post.relPath} -> ${rawUrl}`);
      return rawUrl;
    }
    if (!fs.existsSync(absTarget) || !fs.statSync(absTarget).isFile()) {
      warn(`引用的本地资源不存在：${post.relPath} -> ${rawUrl}`);
      return rawUrl;
    }

    const cached = copied.get(absTarget);
    if (cached) return `${cached}${suffix}`;

    const ext = path.extname(absTarget).toLowerCase();
    if (DEMO_EXTS.has(ext)) detectedDemo = true;

    let publicRelPath;
    if (post.isBundle && isSubPath(post.postDir, absTarget)) {
      const innerRel = toPosix(path.relative(post.postDir, absTarget));
      publicRelPath = `blog/assets/${post.slug}/${innerRel}`;
    } else if (isSubPath(post.postDir, absTarget)) {
      const innerRel = toPosix(path.relative(post.postDir, absTarget));
      publicRelPath = `blog/assets/${post.slug}/${innerRel}`;
    } else {
      const sharedRel = toPosix(path.relative(POSTS_DIR, absTarget));
      publicRelPath = `blog/assets/_shared/${sharedRel}`;
    }

    const destPath = path.join(OUT_DIR, publicRelPath);
    ensureDir(path.dirname(destPath));
    fs.copyFileSync(absTarget, destPath);

    const publicUrl = `/${encodeUrlPath(publicRelPath)}`;
    copied.set(absTarget, publicUrl);
    return `${publicUrl}${suffix}`;
  };

  return {
    resolve,
    hasDemo: () => detectedDemo,
  };
}

function rewriteHtmlAssetAttrs(htmlFragment, resolveAsset) {
  return htmlFragment.replace(
    /(<(?:img|iframe|source|video|audio|a)\b[^>]*?\b(?:src|href|poster)=)(["'])([^"']+)\2/gi,
    (full, prefix, quote, urlVal) => {
      if (isExternalOrRootUrl(urlVal)) return full;
      const rewritten = resolveAsset(urlVal);
      return `${prefix}${quote}${rewritten}${quote}`;
    }
  );
}

function rewriteMarkdownAssetPaths(markdownBody, resolveAsset) {
  const lines = markdownBody.split(/\r?\n/);
  let inFence = false;
  let fenceChar = "";
  const out = [];

  for (const line of lines) {
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!inFence) {
        inFence = true;
        fenceChar = marker;
      } else if (marker === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }

    // 重写 Markdown 图片/链接中的相对本地资源路径
    let nextLine = line.replace(
      /(!?\[[^\]]*\]\()([^)\s]+)(\s+"[^"]*")?(\))/g,
      (full, open, urlVal, titlePart = "", close) => {
        if (isExternalOrRootUrl(urlVal)) return full;
        const isImg = open.startsWith("!");
        const { pathPart } = splitUrlSuffix(urlVal);
        const ext = path.extname(pathPart).toLowerCase();
        // 图片全部重写；普通链接仅当指向非 markdown 的本地静态文件时重写
        if (isImg || (ext && !MARKDOWN_EXTS.has(ext))) {
          const rewritten = resolveAsset(urlVal);
          return `${open}${rewritten}${titlePart}${close}`;
        }
        return full;
      }
    );
    nextLine = rewriteHtmlAssetAttrs(nextLine, resolveAsset);
    out.push(nextLine);
  }
  return out.join("\n");
}

function renderMarkdownWithMetadata(markdownBody, resolveAsset, postSlug) {
  const toc = [];
  const usedHeadingIds = new Map();
  let firstImageUrl = null;

  const uniqueHeadingId = (rawText) => {
    const base = slugifyText(rawText, {
      maxLength: 48,
      fallbackPrefix: "sec",
      fallbackSeed: `${postSlug}-${rawText}`,
    });
    const count = usedHeadingIds.get(base) || 0;
    usedHeadingIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };

  const marked = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      heading(token) {
        const innerHtml = this.parser.parseInline(token.tokens);
        const plainText = decodeBasicEntities(stripHtmlTags(innerHtml)).trim();
        const id = uniqueHeadingId(plainText);
        if (token.depth >= 2 && token.depth <= 4 && plainText) {
          toc.push({ level: token.depth, text: plainText, id });
        }
        return `<h${token.depth} id="${escapeAttr(id)}">${innerHtml}<a class="heading-anchor" href="#${escapeAttr(id)}" aria-label="锚点">#</a></h${token.depth}>\n`;
      },
      code({ text, lang }) {
        const cleanLang = (lang || "").trim().split(/\s+/)[0].toLowerCase();
        if (cleanLang && hljs.getLanguage(cleanLang)) {
          const highlighted = hljs.highlight(text, { language: cleanLang }).value;
          return `<pre class="code-block"><code class="hljs language-${escapeAttr(cleanLang)}">${highlighted}</code></pre>\n`;
        }
        const cls = cleanLang ? ` class="language-${escapeAttr(cleanLang)}"` : "";
        return `<pre class="code-block"><code${cls}>${escapeHtml(text)}</code></pre>\n`;
      },
      image(token) {
        const resolved = resolveAsset(token.href);
        if (!firstImageUrl && resolved) {
          firstImageUrl = resolved;
        }
        const alt = escapeAttr(token.text || "");
        const titleAttr = token.title ? ` title="${escapeAttr(token.title)}"` : "";
        return `<img src="${escapeAttr(resolved)}" alt="${alt}"${titleAttr} loading="lazy" decoding="async" />`;
      },
      link(token) {
        let href = token.href || "";
        if (!isExternalOrRootUrl(href)) {
          const { pathPart } = splitUrlSuffix(href);
          const ext = path.extname(pathPart).toLowerCase();
          if (ext && !MARKDOWN_EXTS.has(ext)) {
            href = resolveAsset(href);
          }
        }
        const inner = this.parser.parseInline(token.tokens);
        const titleAttr = token.title ? ` title="${escapeAttr(token.title)}"` : "";
        const isExt = /^https?:\/\//i.test(href);
        const extAttrs = isExt ? ' target="_blank" rel="noopener noreferrer"' : "";
        return `<a href="${escapeAttr(href)}"${titleAttr}${extAttrs}>${inner}</a>`;
      },
      html(token) {
        const rewritten = rewriteHtmlAssetAttrs(token.text, resolveAsset);
        if (!firstImageUrl) {
          const imgMatch = rewritten.match(/<img\b[^>]*?\bsrc=(["'])([^"']+)\1/i);
          if (imgMatch) firstImageUrl = imgMatch[2];
        }
        return rewritten;
      },
    },
  });

  const html = marked.parse(markdownBody);
  return { html, toc, firstImageUrl };
}

function buildYamlFrontmatter(metaObj) {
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

function computeRelatedPosts(listedPosts) {
  for (const post of listedPosts) {
    const postTagSet = new Set(post.tags);
    const scored = [];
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
      if (score > 0) {
        scored.push({ candidate, score });
      }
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

function renderTemplate(templateStr, vars) {
  return templateStr.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) =>
    key in vars ? String(vars[key]) : ""
  );
}

function toPublicPostMeta(post) {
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

function buildBlogLlmsTxt(siteUrl, listedPosts) {
  const lines = [
    `# ${DEFAULT_SITE_TITLE} Blog`,
    "",
    `> 个人博客内容索引（面向人类与 AI Agent 双端可读）。每篇文章同时提供语义化 HTML 与纯净 Markdown 原文。`,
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

function buildRootLlmsTxt(siteUrl, listedPosts) {
  const lines = [
    `# ${DEFAULT_SITE_TITLE}`,
    "",
    `> AMianSleepy 的个人主页、交互式前端实验与技术博客（纯静态站点）。`,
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

function buildListHtml(listTemplate, listedPosts, categories, tags) {
  const catHtml =
    categories.length > 0
      ? categories
          .map((c) => `<span class="chip">${escapeHtml(c.name)} <small>${c.count}</small></span>`)
          .join("\n")
      : '<span class="muted">暂无分类</span>';

  const tagHtml =
    tags.length > 0
      ? tags
          .map((t) => `<span class="chip chip-tag">#${escapeHtml(t.name)} <small>${t.count}</small></span>`)
          .join("\n")
      : '<span class="muted">暂无标签</span>';

  const postsHtml =
    listedPosts.length > 0
      ? listedPosts
          .map((post) => {
            const badges = [];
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
    · <a href="${escapeAttr(post.rawUrl)}">MD</a>
  </p>
</li>`;
          })
          .join("\n")
      : '<li class="empty">还没有已发布文章，往 <code>_posts/</code> 上传一个 <code>.md</code> 文件即可自动发布。</li>';

  return renderTemplate(listTemplate, {
    siteTitle: escapeHtml(DEFAULT_SITE_TITLE),
    postCount: listedPosts.length,
    categoriesHtml: catHtml,
    tagsHtml: tagHtml,
    postsHtml,
  });
}

function buildPostHtml(postTemplate, siteUrl, post, prevPost, nextPost) {
  const fullUrl = `${siteUrl}${post.url}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.excerpt || post.title,
    datePublished: post.date,
    dateModified: post.updated,
    author: {
      "@type": "Person",
      name: post.author,
    },
    url: fullUrl,
    mainEntityOfPage: fullUrl,
    articleSection: post.category,
    wordCount: post.wordCount,
    ...(post.tags.length > 0 ? { keywords: post.tags.join(", ") } : {}),
    ...(post.cover
      ? { image: post.cover.startsWith("http") ? post.cover : `${siteUrl}${post.cover}` }
      : {}),
  };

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

  const badges = [];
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

  const navParts = [];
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

function main() {
  const startTime = Date.now();
  const siteUrl = getSiteUrl();

  // 1. 清理并重建 _site/
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  ensureDir(OUT_DIR);

  // 2. 拷贝现有纯静态站点文件（不动 index.html 等模块）
  copyDirectoryFiltered(ROOT_DIR, OUT_DIR, {
    excludeNames: ROOT_EXCLUDES,
    excludeRelative: new Set(["assets/ts"]),
  });

  ensureDir(BLOG_OUT_DIR);
  ensureDir(BLOG_ASSETS_OUT_DIR);
  ensureDir(BLOG_DATA_OUT_DIR);
  ensureDir(BLOG_RAW_OUT_DIR);

  // 3. 扫描 _posts/
  const discoveredFiles = discoverPosts(POSTS_DIR);
  discoveredFiles.sort((a, b) =>
    toPosix(path.relative(POSTS_DIR, a)).localeCompare(
      toPosix(path.relative(POSTS_DIR, b)),
      "en"
    )
  );

  const usedSlugs = new Map();
  const allPosts = [];

  for (const absPath of discoveredFiles) {
    const relFromPosts = toPosix(path.relative(POSTS_DIR, absPath));
    const postDir = path.dirname(absPath);
    const fileBase = path.basename(absPath, path.extname(absPath));
    const isIndexFile = fileBase.toLowerCase() === "index" && postDir !== POSTS_DIR;
    const isBundle = isIndexFile;
    const sourceStem = isBundle ? path.basename(postDir) : fileBase;

    const rawText = fs.readFileSync(absPath, "utf8");
    const { data: fm, content: rawBody } = safeParseFrontmatter(rawText, relFromPosts);

    if (toBoolean(fm.draft)) {
      continue;
    }

    // 解析标题与去除重复的开头 H1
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

    // 解析 Slug（稳定唯一，冲突自动加后缀并告警）
    const preferredSlugSource =
      typeof fm.slug === "string" && fm.slug.trim() ? fm.slug.trim() : cleanStem;
    let baseSlug = slugifyText(preferredSlugSource, {
      maxLength: 64,
      fallbackPrefix: "post",
      fallbackSeed: relFromPosts,
    });
    if (usedSlugs.has(baseSlug)) {
      let suffix = 2;
      while (usedSlugs.has(`${baseSlug}-${suffix}`)) suffix += 1;
      const resolved = `${baseSlug}-${suffix}`;
      warn(
        `Slug 冲突："${baseSlug}" 已被 "${usedSlugs.get(baseSlug)}" 占用，${relFromPosts} 自动调整为 "${resolved}"`
      );
      baseSlug = resolved;
    }
    usedSlugs.set(baseSlug, relFromPosts);

    // 解析日期（frontmatter -> 文件名日期 -> Git 首次提交 -> 文件 mtime）
    const gitDates = getGitDates(absPath);
    const stat = fs.statSync(absPath);
    const createdDate =
      parseFlexibleDate(fm.date) ||
      extractFilenameDate(sourceStem) ||
      gitDates.created ||
      stat.mtime;
    const updatedDate =
      parseFlexibleDate(fm.updated) ||
      gitDates.updated ||
      createdDate;

    const category = normalizeCategory(fm, relFromPosts);
    const tags = normalizeTags(fm.tags);
    const pinned = toBoolean(fm.pinned ?? fm.pin);
    const unlisted = toBoolean(fm.unlisted ?? fm.hidden);
    const status = typeof fm.status === "string" && fm.status.trim() ? fm.status.trim() : null;
    const series = typeof fm.series === "string" && fm.series.trim() ? fm.series.trim() : null;
    const author =
      typeof fm.author === "string" && fm.author.trim() ? fm.author.trim() : DEFAULT_AUTHOR;

    const post = {
      relPath: relFromPosts,
      postDir,
      isBundle,
      slug: baseSlug,
      title,
      url: `/blog/${baseSlug}/`,
      dataUrl: `/blog/data/${baseSlug}.json`,
      rawUrl: `/blog/raw/${baseSlug}.md`,
      date: createdDate.toISOString(),
      dateDisplay: formatDateDisplay(createdDate),
      updated: updatedDate.toISOString(),
      updatedDisplay: formatDateDisplay(updatedDate),
      category,
      tags,
      pinned,
      unlisted,
      status,
      series,
      author,
      hasDemo: false,
      excerpt: "",
      cover: null,
      wordCount: 0,
      readingTimeMinutes: 1,
      toc: [],
      related: [],
      html: "",
      rawMarkdown: "",
    };

    // 若是文件夹文章包（index.md），先拷贝同目录伴生非 md 静态资源（支持 demo.html + js/css）
    if (isBundle) {
      post.hasDemo = copyBundleCompanionFiles(postDir, baseSlug);
    }

    const assetResolver = createAssetResolver(post);
    const { html, toc, firstImageUrl } = renderMarkdownWithMetadata(
      bodyForHtml,
      assetResolver.resolve,
      baseSlug
    );
    post.html = html;
    post.toc = toc;

    // 摘要 & 封面
    const fmExcerpt = fm.excerpt ?? fm.description ?? fm.summary;
    post.excerpt =
      typeof fmExcerpt === "string" && fmExcerpt.trim()
        ? fmExcerpt.trim()
        : extractExcerpt(bodyForHtml, 140);

    const fmCover = fm.cover ?? fm.image;
    if (typeof fmCover === "string" && fmCover.trim()) {
      post.cover = assetResolver.resolve(fmCover.trim());
    } else if (firstImageUrl) {
      post.cover = firstImageUrl;
    }

    const { wordCount, readingTimeMinutes } = countWordsAndReadingTime(bodyForHtml);
    post.wordCount = wordCount;
    post.readingTimeMinutes = readingTimeMinutes;
    post.hasDemo = assetResolver.hasDemo();

    // 生成纯净规范化 Markdown 原文（供 AI / Agent / 读者直接读取）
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

  // 4. 排序：置顶优先，其次发布日期倒序
  allPosts.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const diff = new Date(b.date).getTime() - new Date(a.date).getTime();
    if (diff !== 0) return diff;
    return a.slug.localeCompare(b.slug, "en");
  });

  const listedPosts = allPosts.filter((p) => !p.unlisted);
  computeRelatedPosts(listedPosts);

  // 分类与标签聚合统计（仅统计 listed 文章）
  const catCount = new Map();
  const tagCount = new Map();
  for (const post of listedPosts) {
    catCount.set(post.category, (catCount.get(post.category) || 0) + 1);
    for (const tag of post.tags) {
      tagCount.set(tag, (tagCount.get(tag) || 0) + 1);
    }
  }
  const categories = [...catCount.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));
  const tags = [...tagCount.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-CN"));

  // 5. 加载极简模板并输出 HTML / JSON / Raw MD / llms.txt
  const listTemplate = fs.readFileSync(path.join(TEMPLATES_DIR, "list.html"), "utf8");
  const postTemplate = fs.readFileSync(path.join(TEMPLATES_DIR, "post.html"), "utf8");
  const cssSrc = path.join(TEMPLATES_DIR, "blog.css");
  if (fs.existsSync(cssSrc)) {
    fs.copyFileSync(cssSrc, path.join(BLOG_OUT_DIR, "blog.css"));
  }

  // 博客列表页
  fs.writeFileSync(
    path.join(BLOG_OUT_DIR, "index.html"),
    buildListHtml(listTemplate, listedPosts, categories, tags),
    "utf8"
  );

  // 单篇文章三轨产物
  for (const post of allPosts) {
    const listedIdx = listedPosts.findIndex((p) => p.slug === post.slug);
    const prevPost = listedIdx >= 0 && listedIdx < listedPosts.length - 1 ? listedPosts[listedIdx + 1] : null;
    const nextPost = listedIdx > 0 ? listedPosts[listedIdx - 1] : null;

    // 静态 HTML
    const postOutDir = path.join(BLOG_OUT_DIR, post.slug);
    ensureDir(postOutDir);
    fs.writeFileSync(
      path.join(postOutDir, "index.html"),
      buildPostHtml(postTemplate, siteUrl, post, prevPost, nextPost),
      "utf8"
    );

    // JSON 数据契约
    const postData = {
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

    // 纯净 Markdown 原文
    fs.writeFileSync(path.join(BLOG_RAW_OUT_DIR, `${post.slug}.md`), post.rawMarkdown, "utf8");
  }

  // posts.json 全局索引
  const postsIndex = {
    generatedAt: new Date().toISOString(),
    site: {
      title: DEFAULT_SITE_TITLE,
      url: siteUrl,
      blogUrl: "/blog/",
      llmsUrl: "/blog/llms.txt",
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

  // llms.txt（博客级 + 站点级）
  fs.writeFileSync(path.join(BLOG_OUT_DIR, "llms.txt"), buildBlogLlmsTxt(siteUrl, listedPosts), "utf8");
  fs.writeFileSync(path.join(OUT_DIR, "llms.txt"), buildRootLlmsTxt(siteUrl, listedPosts), "utf8");

  const elapsed = Date.now() - startTime;
  const unlistedCount = allPosts.length - listedPosts.length;
  console.log(
    `[blog:build] 完成：发布 ${listedPosts.length} 篇文章` +
      (unlistedCount > 0 ? `（另 ${unlistedCount} 篇未公开列表）` : "") +
      `，分类 ${categories.length} 个，标签 ${tags.length} 个，警告 ${warnings.length} 条，耗时 ${elapsed}ms → _site/`
  );
}

main();
