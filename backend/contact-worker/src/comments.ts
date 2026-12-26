export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

export interface CommentsEnv {
  EMAIL?: { send: (msg: Record<string, unknown>) => Promise<{ messageId: string }> };
  TURNSTILE_SECRET_KEY?: string;
  RATE_KV?: {
    get: (k: string) => Promise<string | null>;
    put: (k: string, v: string, o?: { expirationTtl: number }) => Promise<void>;
  };
  COMMENTS_DB?: D1Database;
  ADMIN_SIGNING_SECRET?: string;
  TARGET_EMAIL?: string;
  FROM_EMAIL?: string;
  ALLOWED_ORIGIN?: string;
}

export type ReactionKey = "useful" | "hype" | "question";

interface CommentRow {
  id: string;
  slug: string;
  parent_id: string | null;
  reply_to_name: string | null;
  name: string;
  content: string;
  created_at: string;
  status?: string;
}

export interface PublicCommentReply {
  id: string;
  parentId: string;
  replyToName: string | null;
  name: string;
  content: string;
  createdAt: string;
}

export interface PublicCommentRoot {
  id: string;
  floor: number;
  name: string;
  content: string;
  createdAt: string;
  replies: PublicCommentReply[];
}

export interface ReactionCounts {
  useful: number;
  hype: number;
  question: number;
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,80}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_REACTIONS: ReadonlySet<string> = new Set<ReactionKey>(["useful", "hype", "question"]);
const MAX_BODY_BYTES = 16 * 1024;
const COMMENT_COOLDOWN_SECONDS = 30;
const COMMENT_IP_HOURLY_LIMIT = 10;
const REACTION_IP_MINUTE_LIMIT = 30;
const MIN_ELAPSED_MS = 1200;
const MODERATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function escapeHtml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeSingleLine(str: string): string {
  return str.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeMessageText(str: string): string {
  return str
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function json(
  data: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders,
    },
  });
}

function htmlPage(title: string, heading: string, detail: string, accentColor: string, linkUrl?: string, linkLabel?: string, status = 200): Response {
  const actionHtml = linkUrl && linkLabel
    ? `<p style="margin:24px 0 0"><a href="${escapeHtml(linkUrl)}" style="display:inline-block;padding:10px 18px;border-radius:999px;background:#6344f5;color:#fff;text-decoration:none;font-size:14px;font-weight:600">${escapeHtml(linkLabel)}</a></p>`
    : "";
  const body = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b1020;color:#eef2ff;font-family:system-ui,-apple-system,sans-serif;padding:24px;box-sizing:border-box">
  <main style="max-width:460px;width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:18px;padding:32px 28px;text-align:center">
    <div style="width:48px;height:48px;border-radius:999px;margin:0 auto 16px;background:${escapeHtml(accentColor)}22;color:${escapeHtml(accentColor)};display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:700">${status >= 400 ? "!" : "✓"}</div>
    <h1 style="margin:0 0 10px;font-size:22px">${escapeHtml(heading)}</h1>
    <p style="margin:0;color:rgba(238,242,255,0.75);font-size:15px;line-height:1.6">${escapeHtml(detail)}</p>
    ${actionHtml}
  </main>
</body>
</html>`;
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function signModerationToken(
  secret: string,
  id: string,
  action: "approve" | "delete",
  expMs: number
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${id}:${action}:${expMs}`));
  return bytesToBase64Url(new Uint8Array(sig));
}

export async function verifyModerationToken(
  secret: string,
  id: string,
  action: "approve" | "delete",
  expMs: number,
  providedSig: string
): Promise<boolean> {
  if (!secret || !providedSig || !Number.isFinite(expMs) || expMs < Date.now()) {
    return false;
  }
  const expected = await signModerationToken(secret, id, action, expMs);
  return timingSafeEqual(expected, providedSig);
}

export function groupCommentsTree(rows: CommentRow[]): {
  comments: PublicCommentRoot[];
  totalCount: number;
} {
  const roots: PublicCommentRoot[] = [];
  const rootById = new Map<string, PublicCommentRoot>();

  for (const row of rows) {
    if (!row.parent_id) {
      const node: PublicCommentRoot = {
        id: row.id,
        floor: roots.length + 1,
        name: row.name,
        content: row.content,
        createdAt: row.created_at,
        replies: [],
      };
      roots.push(node);
      rootById.set(node.id, node);
    }
  }

  let totalCount = roots.length;
  for (const row of rows) {
    if (!row.parent_id) continue;
    const parentRoot = rootById.get(row.parent_id);
    if (!parentRoot) continue;
    parentRoot.replies.push({
      id: row.id,
      parentId: row.parent_id,
      replyToName: row.reply_to_name || parentRoot.name,
      name: row.name,
      content: row.content,
      createdAt: row.created_at,
    });
    totalCount += 1;
  }

  return { comments: roots, totalCount };
}

function emptyReactions(): ReactionCounts {
  return { useful: 0, hype: 0, question: 0 };
}

async function fetchReactions(db: D1Database, slug: string): Promise<ReactionCounts> {
  const counts = emptyReactions();
  const { results } = await db
    .prepare("SELECT emoji, count FROM reactions WHERE slug = ?")
    .bind(slug)
    .all<{ emoji: string; count: number }>();

  for (const row of results) {
    if (ALLOWED_REACTIONS.has(row.emoji)) {
      counts[row.emoji as ReactionKey] = Math.max(0, Number(row.count || 0));
    }
  }
  return counts;
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown> | null | "too_large"> {
  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > MAX_BODY_BYTES) return "too_large";
  let raw = "";
  try {
    raw = await request.text();
  } catch {
    return null;
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return "too_large";
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function handleGetComments(
  url: URL,
  env: CommentsEnv,
  corsHeaders: Record<string, string>
): Promise<Response> {
  const slug = url.searchParams.get("slug")?.trim() || "";
  if (!SLUG_PATTERN.test(slug)) {
    return json({ error: "无效的文章标识" }, 400, corsHeaders);
  }
  if (!env.COMMENTS_DB) {
    return json({ error: "评论数据库尚未完成绑定" }, 503, corsHeaders);
  }

  try {
    const [{ results }, reactions] = await Promise.all([
      env.COMMENTS_DB.prepare(
        "SELECT id, slug, parent_id, reply_to_name, name, content, created_at FROM comments WHERE slug = ? AND status = 'approved' ORDER BY created_at ASC"
      )
        .bind(slug)
        .all<CommentRow>(),
      fetchReactions(env.COMMENTS_DB, slug),
    ]);

    const { comments, totalCount } = groupCommentsTree(results);
    return json({ ok: true, slug, totalCount, comments, reactions }, 200, corsHeaders);
  } catch (err) {
    console.error("[comments] 读取评论失败：", err);
    return json({ error: "评论服务暂不可用" }, 502, corsHeaders);
  }
}

export async function handlePostComment(
  request: Request,
  url: URL,
  env: CommentsEnv,
  corsHeaders: Record<string, string>,
  originAllowed: boolean
): Promise<Response> {
  if (!originAllowed) {
    return json({ error: "来源域名不被允许" }, 403, corsHeaders);
  }
  if (!env.COMMENTS_DB) {
    return json({ error: "评论数据库尚未完成绑定" }, 503, corsHeaders);
  }

  const body = await parseJsonBody(request);
  if (body === "too_large") return json({ error: "请求体过大" }, 413, corsHeaders);
  if (!body) return json({ error: "JSON 格式错误" }, 400, corsHeaders);

  const website = typeof body.website === "string" ? body.website.trim() : "";
  if (website) {
    return json({ ok: true }, 202, corsHeaders);
  }

  if (
    typeof body.elapsedMs === "number" &&
    Number.isFinite(body.elapsedMs) &&
    body.elapsedMs >= 0 &&
    body.elapsedMs < MIN_ELAPSED_MS
  ) {
    return json({ ok: true }, 202, corsHeaders);
  }

  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  const name = typeof body.name === "string" ? sanitizeSingleLine(body.name) : "";
  const email = typeof body.email === "string" ? sanitizeSingleLine(body.email) : "";
  const content = typeof body.content === "string" ? normalizeMessageText(body.content) : "";
  const rawParentId = typeof body.parentId === "string" ? body.parentId.trim() : "";
  const rawReplyToName = typeof body.replyToName === "string" ? sanitizeSingleLine(body.replyToName).slice(0, 40) : "";

  if (!SLUG_PATTERN.test(slug)) {
    return json({ error: "无效的文章标识" }, 400, corsHeaders);
  }
  if (!name || !content) {
    return json({ error: "请填写称呼和评论内容" }, 400, corsHeaders);
  }
  if (name.length > 40) {
    return json({ error: "称呼最多 40 个字符" }, 400, corsHeaders);
  }
  if (content.length > 1000) {
    return json({ error: "评论内容最多 1000 个字符" }, 400, corsHeaders);
  }
  if (email && email.length > 120) {
    return json({ error: "邮箱最多 120 个字符" }, 400, corsHeaders);
  }
  if (email && !EMAIL_PATTERN.test(email)) {
    return json({ error: "邮箱格式不正确" }, 400, corsHeaders);
  }

  const clientIp = request.headers.get("CF-Connecting-IP")?.trim() || "";

  // Turnstile 人机验证
  const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
  if (!turnstileToken || !env.TURNSTILE_SECRET_KEY) {
    return json({ error: "人机验证未通过，请刷新页面重试" }, 403, corsHeaders);
  }
  try {
    const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: env.TURNSTILE_SECRET_KEY,
        response: turnstileToken,
        remoteip: clientIp || undefined,
      }),
    });
    const verifyData = (await verifyRes.json()) as { success?: boolean };
    if (!verifyData.success) {
      return json({ error: "人机验证未通过，请刷新页面重试" }, 403, corsHeaders);
    }
  } catch {
    return json({ error: "人机验证服务暂不可用，请稍后重试" }, 502, corsHeaders);
  }

  // 限流（先检查冷却与每小时上限，发成功后写入冷却）
  if (env.RATE_KV && clientIp) {
    const cooldownKey = `cmip:${clientIp}`;
    const cooldownRaw = await env.RATE_KV.get(cooldownKey);
    if (cooldownRaw) {
      const expiresAt = Number(cooldownRaw);
      const retryAfter =
        Number.isFinite(expiresAt) && expiresAt > Date.now()
          ? Math.max(1, Math.ceil((expiresAt - Date.now()) / 1000))
          : COMMENT_COOLDOWN_SECONDS;
      return json(
        { error: `发送过于频繁，请 ${retryAfter} 秒后再试`, retryAfter },
        429,
        corsHeaders
      );
    }

    const hourKey = `cmiph:${clientIp}:${new Date().toISOString().slice(0, 13)}`;
    const hourCount = Number((await env.RATE_KV.get(hourKey)) || 0);
    if (hourCount >= COMMENT_IP_HOURLY_LIMIT) {
      return json({ error: "评论过于频繁，请稍后再试", retryAfter: 3600 }, 429, corsHeaders);
    }
    await env.RATE_KV.put(hourKey, String(hourCount + 1), { expirationTtl: 7200 });
  }

  // 若是回复，规范化归属到主评论（视觉上永远只缩进 1 层）
  let resolvedParentId: string | null = null;
  let resolvedReplyToName: string | null = null;
  if (rawParentId) {
    const parentRow = await env.COMMENTS_DB.prepare(
      "SELECT id, parent_id, name FROM comments WHERE id = ? AND slug = ?"
    )
      .bind(rawParentId, slug)
      .first<{ id: string; parent_id: string | null; name: string }>();

    if (!parentRow) {
      return json({ error: "被回复的评论不存在或已被删除" }, 400, corsHeaders);
    }
    resolvedParentId = parentRow.parent_id ? parentRow.parent_id : parentRow.id;
    resolvedReplyToName = rawReplyToName || parentRow.name;
  }

  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();

  try {
    await env.COMMENTS_DB.prepare(
      "INSERT INTO comments (id, slug, parent_id, reply_to_name, name, email, content, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)"
    )
      .bind(id, slug, resolvedParentId, resolvedReplyToName, name, email || null, content, createdAt)
      .run();

    if (env.RATE_KV && clientIp) {
      await env.RATE_KV.put(
        `cmip:${clientIp}`,
        String(Date.now() + COMMENT_COOLDOWN_SECONDS * 1000),
        { expirationTtl: Math.max(60, COMMENT_COOLDOWN_SECONDS) } // KV 最小 TTL 为 60 秒
      );
    }
  } catch (err) {
    console.error("[comments] 写入评论失败：", err);
    return json({ error: "评论保存失败，请稍后重试" }, 502, corsHeaders);
  }

  // 异步通知博主并附带 HMAC 签名的一键审核链接（邮件失败不影响已落库评论）
  if (env.EMAIL && env.TARGET_EMAIL && env.FROM_EMAIL) {
    try {
      const expMs = Date.now() + MODERATION_TTL_MS;
      const articleUrl = `https://amiansleepy.me/blog/${encodeURIComponent(slug)}/`;
      const displayEmail = email || "未填写";
      let approveHtml = "";
      let approveText = "";
      if (env.ADMIN_SIGNING_SECRET) {
        const [approveSig, deleteSig] = await Promise.all([
          signModerationToken(env.ADMIN_SIGNING_SECRET, id, "approve", expMs),
          signModerationToken(env.ADMIN_SIGNING_SECRET, id, "delete", expMs),
        ]);
        const base = `${url.origin}/api/comments/moderate?id=${encodeURIComponent(id)}&exp=${expMs}`;
        const approveUrl = `${base}&action=approve&sig=${encodeURIComponent(approveSig)}`;
        const deleteUrl = `${base}&action=delete&sig=${encodeURIComponent(deleteSig)}`;
        approveHtml = `
  <div style="margin:20px 0 0;display:flex;gap:12px">
    <a href="${escapeHtml(approveUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#16a34a;color:#ffffff;text-decoration:none;font-weight:600;margin-right:10px">✓ 通过并公开</a>
    <a href="${escapeHtml(deleteUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#dc2626;color:#ffffff;text-decoration:none;font-weight:600">✕ 删除</a>
  </div>
  <p style="margin:12px 0 0;font-size:12px;color:#6b7280">审核链接 7 天内有效，无需登录后台。</p>`;
        approveText = `\n通过并公开：${approveUrl}\n删除：${deleteUrl}\n`;
      } else {
        approveHtml = `<p style="margin:12px 0 0;font-size:12px;color:#b45309">提示：尚未配置 ADMIN_SIGNING_SECRET，暂未生成一键审核链接。</p>`;
        approveText = "\n提示：尚未配置 ADMIN_SIGNING_SECRET。\n";
      }

      const replyLine = resolvedReplyToName ? `回复对象：@${resolvedReplyToName}` : "类型：新主楼评论";
      const textBody = [
        `文章：${articleUrl}`,
        replyLine,
        `称呼：${name}`,
        `邮箱：${displayEmail}`,
        `时间：${createdAt}`,
        "",
        content,
        approveText,
      ].join("\n");

      const htmlBody = `
<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">
  <h2 style="margin:0 0 12px;font-size:18px">[博客新评论] ${escapeHtml(slug)}</h2>
  <p style="margin:4px 0"><strong>文章：</strong><a href="${escapeHtml(articleUrl)}">${escapeHtml(articleUrl)}</a></p>
  <p style="margin:4px 0"><strong>${resolvedReplyToName ? "回复：" : "类型："}</strong>${escapeHtml(resolvedReplyToName ? `@${resolvedReplyToName}` : "新主楼评论")}</p>
  <p style="margin:4px 0"><strong>称呼：</strong>${escapeHtml(name)}</p>
  <p style="margin:4px 0"><strong>邮箱：</strong>${escapeHtml(displayEmail)}</p>
  <hr style="border:0;border-top:1px solid #e5e7eb;margin:16px 0" />
  <div style="white-space:pre-wrap">${escapeHtml(content)}</div>
  ${approveHtml}
</div>`.trim();

      const mailPayload: Record<string, unknown> = {
        from: env.FROM_EMAIL,
        to: env.TARGET_EMAIL,
        subject: `[博客新评论] ${slug} · 来自 ${name}`,
        text: textBody,
        html: htmlBody,
      };
      if (email) {
        mailPayload.replyTo = email;
      }
      await env.EMAIL.send(mailPayload);
    } catch (err) {
      console.error("[comments] 发送审核通知邮件失败：", err);
    }
  }

  return json(
    {
      ok: true,
      comment: {
        id,
        parentId: resolvedParentId,
        replyToName: resolvedReplyToName,
        name,
        content,
        createdAt,
      },
    },
    202,
    corsHeaders
  );
}

export async function handleModerateComment(url: URL, env: CommentsEnv): Promise<Response> {
  if (!env.COMMENTS_DB || !env.ADMIN_SIGNING_SECRET) {
    return htmlPage("服务未配置", "审核服务未完成配置", "请先在 Worker 中绑定 COMMENTS_DB 与 ADMIN_SIGNING_SECRET。", "#f59e0b", undefined, undefined, 503);
  }

  const id = url.searchParams.get("id")?.trim() || "";
  const action = url.searchParams.get("action")?.trim() || "";
  const expMs = Number(url.searchParams.get("exp") || 0);
  const sig = url.searchParams.get("sig")?.trim() || "";

  if (!id || (action !== "approve" && action !== "delete")) {
    return htmlPage("参数无效", "审核链接参数不完整", "请确认点击的是邮件中的完整链接。", "#ef4444", undefined, undefined, 400);
  }

  const valid = await verifyModerationToken(env.ADMIN_SIGNING_SECRET, id, action, expMs, sig);
  if (!valid) {
    return htmlPage("验证失败", "审核链接无效或已过期", "链接可能已超过 7 天有效期或被修改。", "#ef4444", undefined, undefined, 403);
  }

  try {
    const existing = await env.COMMENTS_DB.prepare(
      "SELECT id, slug, name FROM comments WHERE id = ?"
    )
      .bind(id)
      .first<{ id: string; slug: string; name: string }>();

    if (!existing) {
      return htmlPage("已处理", "未找到该评论", "这条评论可能已经被删除了。", "#64748b", "https://amiansleepy.me/blog/", "返回博客", 200);
    }

    const articleUrl = `https://amiansleepy.me/blog/${encodeURIComponent(existing.slug)}/#comments`;

    if (action === "approve") {
      await env.COMMENTS_DB.prepare("UPDATE comments SET status = 'approved' WHERE id = ?")
        .bind(id)
        .run();
      return htmlPage(
        "已通过",
        "评论已通过并公开",
        `来自「${existing.name}」的评论现在已对所有访客可见。`,
        "#22c55e",
        articleUrl,
        "查看文章评论"
      );
    }

    await env.COMMENTS_DB.prepare("DELETE FROM comments WHERE id = ? OR parent_id = ?")
      .bind(id, id)
      .run();
    return htmlPage(
      "已删除",
      "评论已删除",
      `来自「${existing.name}」的评论及其关联回复已移除。`,
      "#ef4444",
      articleUrl,
      "查看文章"
    );
  } catch (err) {
    console.error("[comments] 审核操作失败：", err);
    return htmlPage("操作失败", "审核操作暂时失败", "请稍后刷新重试。", "#ef4444", undefined, undefined, 502);
  }
}

export async function handlePostReaction(
  request: Request,
  env: CommentsEnv,
  corsHeaders: Record<string, string>,
  originAllowed: boolean
): Promise<Response> {
  if (!originAllowed) {
    return json({ error: "来源域名不被允许" }, 403, corsHeaders);
  }
  if (!env.COMMENTS_DB) {
    return json({ error: "数据库尚未完成绑定" }, 503, corsHeaders);
  }

  const body = await parseJsonBody(request);
  if (body === "too_large") return json({ error: "请求体过大" }, 413, corsHeaders);
  if (!body) return json({ error: "JSON 格式错误" }, 400, corsHeaders);

  const slug = typeof body.slug === "string" ? body.slug.trim() : "";
  const emoji = typeof body.emoji === "string" ? body.emoji.trim() : "";
  const delta = body.delta === -1 ? -1 : body.delta === 1 ? 1 : 0;

  if (!SLUG_PATTERN.test(slug) || !ALLOWED_REACTIONS.has(emoji) || delta === 0) {
    return json({ error: "无效的表态参数" }, 400, corsHeaders);
  }

  const clientIp = request.headers.get("CF-Connecting-IP")?.trim() || "";
  if (env.RATE_KV && clientIp) {
    const minKey = `rxip:${clientIp}:${new Date().toISOString().slice(0, 16)}`;
    const minCount = Number((await env.RATE_KV.get(minKey)) || 0);
    if (minCount >= REACTION_IP_MINUTE_LIMIT) {
      return json({ error: "操作过于频繁，请稍后再试" }, 429, corsHeaders);
    }
    await env.RATE_KV.put(minKey, String(minCount + 1), { expirationTtl: 120 });
  }

  try {
    const initialCount = delta > 0 ? 1 : 0;
    await env.COMMENTS_DB.prepare(
      "INSERT INTO reactions (slug, emoji, count) VALUES (?, ?, ?) ON CONFLICT (slug, emoji) DO UPDATE SET count = MAX(0, count + ?)"
    )
      .bind(slug, emoji, initialCount, delta)
      .run();

    const reactions = await fetchReactions(env.COMMENTS_DB, slug);
    return json({ ok: true, slug, reactions }, 200, corsHeaders);
  } catch (err) {
    console.error("[comments] 更新表情表态失败：", err);
    return json({ error: "表态服务暂不可用" }, 502, corsHeaders);
  }
}
