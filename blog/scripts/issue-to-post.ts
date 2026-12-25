import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  DISPLAY_TIMEZONE,
  ensureDir,
  formatDateDisplay,
  getSiteUrl,
  normalizeTags,
  slugifyText,
  toPosix,
} from "./utils.ts";

export interface ParsedIssuePost {
  category: string;
  tags: string[];
  featured: boolean;
  draft: boolean;
  unlisted: boolean;
  comments: boolean;
  excerpt: string;
  content: string;
}

export interface IssueEventPayload {
  issue?: {
    number?: number;
    title?: string;
    body?: string | null;
    created_at?: string;
    user?: {
      login?: string;
    };
    labels?: Array<{ name?: string }>;
  };
  repository?: {
    owner?: {
      login?: string;
    };
  };
}

export interface GeneratedPostResult {
  filePath: string;
  relPath: string;
  slug: string;
  title: string;
  category: string;
  draft: boolean;
  unlisted: boolean;
  postUrl: string;
  markdown: string;
}

const KNOWN_SECTIONS = new Map<string, keyof ParsedSectionMap>([
  ["### 分类", "category"],
  ["### 标签（可选）", "tags"],
  ["### 发布选项（可选）", "options"],
  ["### 摘要（可选）", "excerpt"],
  ["### 正文（Markdown）", "content"],
]);

interface ParsedSectionMap {
  category: string;
  tags: string;
  options: string;
  excerpt: string;
  content: string;
}

const INVALID_CATEGORY_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;
const DEFAULT_POST_CATEGORY = "其他";

export function cleanNoResponse(value: string): string {
  const trimmed = value.trim();
  return trimmed === "_No response_" ? "" : trimmed;
}

export function sanitizeCategory(raw: string): string {
  const cleaned = cleanNoResponse(raw).replace(INVALID_CATEGORY_CHARS, "").trim();
  if (!cleaned || cleaned === "." || cleaned === ".." || cleaned.startsWith(".") || cleaned.startsWith("_")) {
    return DEFAULT_POST_CATEGORY;
  }
  return cleaned;
}

export function cleanIssueTitle(rawTitle: string): string {
  return rawTitle
    .replace(/^\[(?:博客|文章|blog|post)\]\s*/i, "")
    .trim();
}

export function parseIssueFormBody(rawBody: string): ParsedIssuePost {
  const lines = rawBody.replace(/\r\n/g, "\n").split("\n");
  const buckets: ParsedSectionMap = {
    category: "",
    tags: "",
    options: "",
    excerpt: "",
    content: "",
  };

  let activeKey: keyof ParsedSectionMap | null = null;
  let buffer: string[] = [];

  const flush = (): void => {
    if (!activeKey) return;
    buckets[activeKey] = buffer.join("\n");
    buffer = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    const matchedKey = KNOWN_SECTIONS.get(trimmed);
    if (matchedKey) {
      flush();
      if (matchedKey === "content") {
        // 正文是表单最后一项，保留其后所有内容（包含文章内的 ### 标题）
        buckets.content = lines.slice(i + 1).join("\n");
        activeKey = null;
        break;
      }
      activeKey = matchedKey;
      continue;
    }
    if (activeKey) {
      buffer.push(line);
    }
  }
  flush();

  const optionLines = cleanNoResponse(buckets.options)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^-\s*\[[xX]\]/.test(line));

  const hasChecked = (keyword: string): boolean =>
    optionLines.some((line) => line.toLowerCase().includes(keyword.toLowerCase()));

  const content = cleanNoResponse(buckets.content).replace(/^\n+|\n+$/g, "");

  return {
    category: sanitizeCategory(buckets.category),
    tags: normalizeTags(cleanNoResponse(buckets.tags)),
    featured: hasChecked("featured") || hasChecked("首页"),
    draft: hasChecked("draft") || hasChecked("草稿"),
    unlisted: hasChecked("unlisted") || hasChecked("直链"),
    comments: !(hasChecked("comments: false") || hasChecked("关闭底部评论区")),
    excerpt: cleanNoResponse(buckets.excerpt),
    content,
  };
}

export function formatShanghaiTimestamp(dateObj: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: DISPLAY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(dateObj);

  const pick = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "00";

  const hour = pick("hour") === "24" ? "00" : pick("hour");
  return `${pick("year")}-${pick("month")}-${pick("day")} ${hour}:${pick("minute")}:${pick("second")} +0800`;
}

function collectExistingSlugsAndFiles(postsDir: string): {
  files: Set<string>;
  slugs: Set<string>;
} {
  const files = new Set<string>();
  const slugs = new Set<string>();
  if (!fs.existsSync(postsDir)) return { files, slugs };

  const walk = (dir: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile() && entry.name.endsWith(".md")) {
        files.add(toPosix(path.relative(postsDir, abs)));
        const head = fs.readFileSync(abs, "utf8").slice(0, 1200);
        const match = head.match(/^slug:\s*["']?([^"'\r\n]+)["']?/m);
        if (match?.[1]) {
          slugs.add(match[1].trim());
        }
      }
    }
  };

  walk(postsDir);
  return { files, slugs };
}

export function resolveUniquePostTarget(
  postsDir: string,
  category: string,
  dateDisplay: string,
  baseSlug: string
): { absPath: string; relFromPosts: string; slug: string } {
  const { files, slugs } = collectExistingSlugsAndFiles(postsDir);

  let suffix = 1;
  while (suffix < 1000) {
    const candidateSlug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
    const relFromPosts = toPosix(path.join(category, `${dateDisplay}-${candidateSlug}.md`));
    if (!files.has(relFromPosts) && !slugs.has(candidateSlug)) {
      return {
        absPath: path.join(postsDir, category, `${dateDisplay}-${candidateSlug}.md`),
        relFromPosts,
        slug: candidateSlug,
      };
    }
    suffix += 1;
  }
  throw new Error(`无法为 slug "${baseSlug}" 生成唯一文件名`);
}

export function buildPostMarkdown(params: {
  title: string;
  dateObj: Date;
  slug: string;
  parsed: ParsedIssuePost;
}): string {
  const { title, dateObj, slug, parsed } = params;
  const frontmatterLines = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `date: ${formatShanghaiTimestamp(dateObj)}`,
    `slug: ${JSON.stringify(slug)}`,
    `category: ${JSON.stringify(parsed.category)}`,
  ];

  if (parsed.tags.length > 0) {
    frontmatterLines.push(`tags: [${parsed.tags.map((tag) => JSON.stringify(tag)).join(", ")}]`);
  }
  if (parsed.excerpt) {
    frontmatterLines.push(`excerpt: ${JSON.stringify(parsed.excerpt)}`);
  }
  if (parsed.featured) {
    frontmatterLines.push("featured: true");
  }
  if (parsed.draft) {
    frontmatterLines.push("draft: true");
  }
  if (parsed.unlisted) {
    frontmatterLines.push("unlisted: true");
  }
  if (!parsed.comments) {
    frontmatterLines.push("comments: false");
  }
  frontmatterLines.push("---", "");

  return `${frontmatterLines.join("\n")}\n${parsed.content}\n`;
}

export function generatePostFromIssue(
  rootDir: string,
  event: IssueEventPayload
): GeneratedPostResult {
  const issue = event.issue;
  if (!issue) {
    throw new Error("缺少 GitHub issue 事件数据");
  }

  const title = cleanIssueTitle(String(issue.title ?? ""));
  if (!title) {
    throw new Error("文章标题不能为空");
  }

  const parsed = parseIssueFormBody(String(issue.body ?? ""));
  if (!parsed.content) {
    throw new Error("文章正文不能为空");
  }

  const dateObj = issue.created_at ? new Date(issue.created_at) : new Date();
  const safeDate = Number.isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const dateDisplay = formatDateDisplay(safeDate);
  const baseSlug = slugifyText(title, {
    maxLength: 64,
    fallbackPrefix: "post",
    fallbackSeed: `${dateDisplay}-${issue.number ?? Date.now()}`,
  });

  const postsDir = path.join(rootDir, "blog", "posts");
  const target = resolveUniquePostTarget(postsDir, parsed.category, dateDisplay, baseSlug);
  const markdown = buildPostMarkdown({
    title,
    dateObj: safeDate,
    slug: target.slug,
    parsed,
  });

  const siteUrl = getSiteUrl(rootDir);
  const relPath = toPosix(path.join("blog", "posts", target.relFromPosts));
  const postUrl = `${siteUrl}/blog/${encodeURIComponent(target.slug)}/`;

  return {
    filePath: target.absPath,
    relPath,
    slug: target.slug,
    title,
    category: parsed.category,
    draft: parsed.draft,
    unlisted: parsed.unlisted,
    postUrl,
    markdown,
  };
}

function appendGithubOutput(outputPath: string | undefined, pairs: Record<string, string>): void {
  if (!outputPath) return;
  const lines = Object.entries(pairs).map(([key, value]) => {
    const safeValue = value.replace(/\r?\n/g, " ");
    return `${key}=${safeValue}`;
  });
  fs.appendFileSync(outputPath, `${lines.join("\n")}\n`, "utf8");
}

function main(): void {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath || !fs.existsSync(eventPath)) {
    throw new Error("未找到 GITHUB_EVENT_PATH，请在 GitHub Actions 环境中运行");
  }

  const event = JSON.parse(fs.readFileSync(eventPath, "utf8")) as IssueEventPayload;
  const author = event.issue?.user?.login?.trim() || "";
  const repoOwner = event.repository?.owner?.login?.trim() || "";
  const allowedAuthors = new Set(
    (process.env.ISSUE_ALLOWED_AUTHORS || repoOwner)
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean)
  );

  if (!author || !allowedAuthors.has(author)) {
    throw new Error(`无权通过 Issue 发布博客（提交者: "${author || "unknown"}"）`);
  }

  const rootDir = process.cwd();
  const result = generatePostFromIssue(rootDir, event);
  ensureDir(path.dirname(result.filePath));
  fs.writeFileSync(result.filePath, result.markdown, "utf8");

  appendGithubOutput(process.env.GITHUB_OUTPUT, {
    file_path: result.relPath,
    slug: result.slug,
    title: result.title,
    category: result.category,
    is_draft: String(result.draft),
    is_unlisted: String(result.unlisted),
    post_url: result.postUrl,
  });

  console.log(`[issue-to-post] 已生成：${result.relPath} → ${result.postUrl}`);
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main();
}
