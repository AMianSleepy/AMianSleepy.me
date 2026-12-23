import path from "node:path";
import matter from "gray-matter";
import hljs from "highlight.js";
import { Marked } from "marked";
import type { AssetResolver, FrontmatterData, TocItem, WarningTracker } from "./types.ts";
import {
  decodeBasicEntities,
  escapeAttr,
  escapeHtml,
  isExternalOrRootUrl,
  slugifyText,
  splitUrlSuffix,
  stripHtmlTags,
  truncateText,
} from "./utils.ts";

export const MARKDOWN_EXTS = new Set([".md", ".markdown"]);

export function safeParseFrontmatter(
  rawText: string,
  relPath: string,
  warnings: WarningTracker
): { data: FrontmatterData; content: string } {
  try {
    const parsed = matter(rawText);
    const data =
      parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data)
        ? (parsed.data as FrontmatterData)
        : {};
    return { data, content: parsed.content };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    warnings.warn(`Frontmatter 解析失败（已按宽容模式跳过坏字段）：${relPath} — ${message}`);
    const fenceMatch = rawText.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
    return {
      data: {},
      content: fenceMatch ? rawText.slice(fenceMatch[0].length) : rawText,
    };
  }
}

export function extractLeadingH1(
  markdownBody: string
): { title: string; lineIndex: number } | null {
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
    if (inFence || !line.trim()) continue;
    const h1 = line.match(/^#\s+(.+?)\s*#*$/);
    if (h1) return { title: h1[1].trim(), lineIndex: i };
    return null;
  }
  return null;
}

export function stripLeadingH1(markdownBody: string, lineIndex: number): string {
  const lines = markdownBody.split(/\r?\n/);
  lines.splice(lineIndex, 1);
  while (lines.length > 0 && !lines[0].trim()) lines.shift();
  return lines.join("\n");
}

export function stripMarkdownToText(md: string): string {
  return md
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

export function extractExcerpt(markdownBody: string, maxLen = 140): string {
  const lines = markdownBody.split(/\r?\n/);
  let inFence = false;
  let paragraphLines: string[] = [];

  const flush = (): string => {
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

export function countWordsAndReadingTime(markdownBody: string): {
  wordCount: number;
  readingTimeMinutes: number;
} {
  const plain = stripMarkdownToText(markdownBody);
  const cjkMatches = plain.match(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/g);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = plain.replace(/[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/g, " ");
  const wordMatches = nonCjk.match(/[a-zA-Z0-9]+(?:['’-][a-zA-Z0-9]+)*/g);
  const latinWords = wordMatches ? wordMatches.length : 0;
  return {
    wordCount: cjkCount + latinWords,
    readingTimeMinutes: Math.max(1, Math.ceil(cjkCount / 300 + latinWords / 200)),
  };
}

export function rewriteHtmlAssetAttrs(
  htmlFragment: string,
  resolveAsset: AssetResolver["resolve"]
): string {
  return htmlFragment.replace(
    /(<(?:img|iframe|source|video|audio|a)\b[^>]*?\b(?:src|href|poster)=)(["'])([^"']+)\2/gi,
    (full: string, prefix: string, quote: string, urlVal: string) =>
      isExternalOrRootUrl(urlVal) ? full : `${prefix}${quote}${resolveAsset(urlVal)}${quote}`
  );
}

export function rewriteMarkdownAssetPaths(
  markdownBody: string,
  resolveAsset: AssetResolver["resolve"]
): string {
  const lines = markdownBody.split(/\r?\n/);
  let inFence = false;
  let fenceChar = "";
  const out: string[] = [];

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

    let nextLine = line.replace(
      /(!?\[[^\]]*\]\()([^)\s]+)(\s+"[^"]*")?(\))/g,
      (full: string, open: string, urlVal: string, titlePart = "", close: string) => {
        if (isExternalOrRootUrl(urlVal)) return full;
        const isImg = open.startsWith("!");
        const { pathPart } = splitUrlSuffix(urlVal);
        const ext = path.extname(pathPart).toLowerCase();
        if (isImg || (ext && !MARKDOWN_EXTS.has(ext))) {
          return `${open}${resolveAsset(urlVal)}${titlePart}${close}`;
        }
        return full;
      }
    );
    nextLine = rewriteHtmlAssetAttrs(nextLine, resolveAsset);
    out.push(nextLine);
  }
  return out.join("\n");
}

export async function renderMarkdownWithMetadata(
  markdownBody: string,
  resolveAsset: AssetResolver["resolve"],
  postSlug: string
): Promise<{ html: string; toc: TocItem[]; firstImageUrl: string | null }> {
  const toc: TocItem[] = [];
  const usedHeadingIds = new Map<string, number>();
  let firstImageUrl: string | null = null;

  const uniqueHeadingId = (rawText: string): string => {
    const base = slugifyText(rawText, {
      maxLength: 48,
      fallbackPrefix: "sec",
      fallbackSeed: `${postSlug}-${rawText}`,
    });
    const count = usedHeadingIds.get(base) || 0;
    usedHeadingIds.set(base, count + 1);
    return count === 0 ? base : `${base}-${count + 1}`;
  };

  const wrapDemoIframes = (rawHtml: string): string =>
    rawHtml.replace(/<iframe\b([^>]*)>([\s\S]*?)<\/iframe>/gi, (fullRaw, rawAttrs: string) => {
      const srcMatch = rawAttrs.match(/\bsrc=(["'])([^"']+)\1/i);
      const originalSrc = srcMatch ? srcMatch[2].trim() : "";
      const isLocal = Boolean(originalSrc) && !isExternalOrRootUrl(originalSrc);
      const isExplicitDemo =
        /\bdata-demo\b/i.test(rawAttrs) || /\bclass=(["'])[^"']*\bdemo-embed\b/i.test(rawAttrs);

      const rewrittenTag = rewriteHtmlAssetAttrs(fullRaw, resolveAsset);
      if (!isLocal && !isExplicitDemo) {
        return rewrittenTag;
      }

      const rewrittenSrcMatch = rewrittenTag.match(/\bsrc=(["'])([^"']+)\1/i);
      const finalSrc = rewrittenSrcMatch ? rewrittenSrcMatch[2] : originalSrc;
      const titleMatch = rawAttrs.match(/\btitle=(["'])([^"']+)\1/i);
      const title = titleMatch ? titleMatch[2].trim() : "交互演示";
      const openLink = finalSrc
        ? `<a class="demo-action" href="${escapeAttr(finalSrc)}" target="_blank" rel="noopener noreferrer">新窗口 ↗</a>`
        : "";

      return `<figure class="demo-frame" data-demo-frame>
  <div class="demo-frame-bar">
    <span class="demo-frame-title"><span class="demo-dot" aria-hidden="true"></span>${escapeHtml(title)}</span>
    <div class="demo-frame-actions">
      ${openLink}
      <button class="demo-action" type="button" data-demo-fullscreen aria-label="全屏查看演示">全屏</button>
    </div>
  </div>
  <div class="demo-frame-body">${rewrittenTag}</div>
</figure>`;
    });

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
        return `<h${token.depth} id="${escapeAttr(id)}">${innerHtml}<a class="heading-anchor" href="#${escapeAttr(id)}" data-copy-anchor aria-label="复制章节链接">#</a></h${token.depth}>\n`;
      },
      code({ text, lang }) {
        const cleanLang = (lang || "").trim().split(/\s+/)[0].toLowerCase();
        const label = cleanLang || "text";
        const codeHtml =
          cleanLang && hljs.getLanguage(cleanLang)
            ? `<code class="hljs language-${escapeAttr(cleanLang)}">${hljs.highlight(text, { language: cleanLang }).value}</code>`
            : `<code${cleanLang ? ` class="language-${escapeAttr(cleanLang)}"` : ""}>${escapeHtml(text)}</code>`;
        return `<div class="code-wrap">
  <div class="code-header">
    <span class="code-lang">${escapeHtml(label)}</span>
    <button class="code-copy" type="button" data-copy-code aria-label="复制代码">复制</button>
  </div>
  <pre class="code-block">${codeHtml}</pre>
</div>\n`;
      },
      image(token) {
        const resolved = resolveAsset(token.href);
        if (!firstImageUrl && resolved) firstImageUrl = resolved;
        const titleAttr = token.title ? ` title="${escapeAttr(token.title)}"` : "";
        return `<img src="${escapeAttr(resolved)}" alt="${escapeAttr(token.text || "")}"${titleAttr} loading="lazy" decoding="async" />`;
      },
      link(token) {
        let href = token.href || "";
        if (!isExternalOrRootUrl(href)) {
          const { pathPart } = splitUrlSuffix(href);
          const ext = path.extname(pathPart).toLowerCase();
          if (ext && !MARKDOWN_EXTS.has(ext)) href = resolveAsset(href);
        }
        const inner = this.parser.parseInline(token.tokens);
        const titleAttr = token.title ? ` title="${escapeAttr(token.title)}"` : "";
        const extAttrs = /^https?:\/\//i.test(href)
          ? ' target="_blank" rel="noopener noreferrer"'
          : "";
        return `<a href="${escapeAttr(href)}"${titleAttr}${extAttrs}>${inner}</a>`;
      },
      html(token) {
        const rewritten = /<iframe\b/i.test(token.text)
          ? wrapDemoIframes(token.text)
          : rewriteHtmlAssetAttrs(token.text, resolveAsset);
        if (!firstImageUrl) {
          const imgMatch = rewritten.match(/<img\b[^>]*?\bsrc=(["'])([^"']+)\1/i);
          if (imgMatch) firstImageUrl = imgMatch[2];
        }
        return rewritten;
      },
    },
  });

  const html = await marked.parse(markdownBody);
  return { html, toc, firstImageUrl };
}
