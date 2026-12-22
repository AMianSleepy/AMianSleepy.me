import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pinyin } from "pinyin-pro";
import type { FrontmatterData, WarningTracker } from "./types.ts";

export const DISPLAY_TIMEZONE = "Asia/Shanghai";
export const DEFAULT_SITE_URL = "https://amiansleepy.me";
export const DEFAULT_SITE_TITLE = "AMianSleepy";
export const DEFAULT_AUTHOR = "AMianSleepy";
export const DEFAULT_CATEGORY = "未分类";

export function createWarningTracker(): WarningTracker {
  const seen = new Set<string>();
  return {
    warn(message: string): void {
      if (seen.has(message)) return;
      seen.add(message);
      console.warn(`[blog:warn] ${message}`);
    },
    count(): number {
      return seen.size;
    },
  };
}

export function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

export function toPosix(filePath: string): string {
  return filePath.split(path.sep).join("/");
}

export function escapeHtml(str: unknown): string {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function escapeAttr(str: unknown): string {
  return escapeHtml(str);
}

export function stripHtmlTags(html: string): string {
  return html.replace(/<[^>]*>/g, "");
}

export function decodeBasicEntities(str: string): string {
  return str
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&nbsp;", " ");
}

export function isExternalOrRootUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("/")) return true;
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(trimmed);
}

export function splitUrlSuffix(rawUrl: string): { pathPart: string; suffix: string } {
  const hashIdx = rawUrl.indexOf("#");
  const queryIdx = rawUrl.indexOf("?");
  let cutIdx = -1;
  if (hashIdx >= 0 && queryIdx >= 0) cutIdx = Math.min(hashIdx, queryIdx);
  else cutIdx = Math.max(hashIdx, queryIdx);
  if (cutIdx < 0) return { pathPart: rawUrl, suffix: "" };
  return { pathPart: rawUrl.slice(0, cutIdx), suffix: rawUrl.slice(cutIdx) };
}

export function isSubPath(parentDir: string, targetPath: string): boolean {
  const rel = path.relative(parentDir, targetPath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function encodeUrlPath(posixPath: string): string {
  return posixPath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

export function getSiteUrl(rootDir: string): string {
  const cnamePath = path.join(rootDir, "CNAME");
  if (fs.existsSync(cnamePath)) {
    const domain = fs.readFileSync(cnamePath, "utf8").trim().split(/\s+/)[0];
    if (domain) {
      return domain.startsWith("http") ? domain.replace(/\/+$/, "") : `https://${domain}`;
    }
  }
  return DEFAULT_SITE_URL;
}

export function toBoolean(val: unknown): boolean {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") return val.trim().toLowerCase() === "true";
  return false;
}

export function normalizeTags(rawTags: unknown): string[] {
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

export function normalizeCategory(frontmatter: FrontmatterData, relFromPosts: string): string {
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
  return parts.length > 1 ? parts[0] : DEFAULT_CATEGORY;
}

export function stripDatePrefix(name: string): string {
  return name.replace(/^\d{4}[-_]\d{2}[-_]\d{2}[-_\s]+/, "");
}

export function extractFilenameDate(name: string): Date | null {
  const match = name.match(/^(\d{4})[-_](\d{2})[-_](\d{2})(?:[-_\s]|$)/);
  if (!match) return null;
  const [, y, mo, d] = match;
  const parsed = new Date(`${y}-${mo}-${d}T12:00:00+08:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseFlexibleDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const raw = String(value).trim();
  if (!raw) return null;

  // 仅日期按东八区中午解析，避免跨时区显示退一天
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const d = new Date(`${raw}T12:00:00+08:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // 兼容 Jekyll 格式 "2026-02-25 12:00:00 +0800"
  const normalized = raw
    .replace(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}(?::\d{2})?)/, "$1T$2")
    .replace(/\s*([+-]\d{2})(\d{2})$/, "$1:$2");
  const parsed = new Date(normalized);
  if (!Number.isNaN(parsed.getTime())) return parsed;

  const fallback = new Date(raw);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function formatDateDisplay(dateObj: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: DISPLAY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dateObj);
}

export function getGitDates(
  rootDir: string,
  absFilePath: string
): { created: Date | null; updated: Date | null } {
  const relRepo = toPosix(path.relative(rootDir, absFilePath));
  try {
    const out = execFileSync(
      "git",
      ["log", "--follow", "--format=%aI", "--", relRepo],
      { cwd: rootDir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    if (!out) return { created: null, updated: null };
    const lines = out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return { created: null, updated: null };
    return {
      updated: parseFlexibleDate(lines[0]),
      created: parseFlexibleDate(lines[lines.length - 1]),
    };
  } catch {
    return { created: null, updated: null };
  }
}

export interface SlugifyOptions {
  maxLength?: number;
  fallbackPrefix?: string;
  fallbackSeed?: string;
}

export function slugifyText(input: unknown, options: SlugifyOptions = {}): string {
  const { maxLength = 64, fallbackPrefix = "post", fallbackSeed = "" } = options;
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

export function truncateText(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen).trimEnd()}…`;
}

export function copyDirectoryFiltered(
  srcDir: string,
  destDir: string,
  options: { excludeNames?: Set<string>; excludeRelative?: Set<string>; baseDir?: string } = {}
): void {
  const { excludeNames = new Set(), excludeRelative = new Set(), baseDir = srcDir } = options;
  ensureDir(destDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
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
