export interface Env {
  /** Cloudflare Email Sending 绑定（send_email），发往已验证目的地免费 */
  EMAIL: { send: (msg: Record<string, unknown>) => Promise<{ messageId: string }> };
  /** Turnstile 服务端密钥（仅存 Worker Secrets） */
  TURNSTILE_SECRET_KEY: string;
  /** 全局熔断计数 KV */
  RATE_KV: { get: (k: string) => Promise<string | null>; put: (k: string, v: string, o?: { expirationTtl: number }) => Promise<void> };
  /** 实际接收留言的私人邮箱（须为 Cloudflare 已验证目的地地址） */
  TARGET_EMAIL: string;
  /** 发件地址，域名须已 Onboard Email Sending，例如 noreply@amiansleepy.me */
  FROM_EMAIL: string;
  /** 允许跨域调用的前端 Origin，多个用逗号分隔 */
  ALLOWED_ORIGIN: string;
}

interface ContactBody {
  name?: unknown;
  email?: unknown;
  message?: unknown;
  website?: unknown;
  turnstileToken?: unknown;
}

const MAX_BODY_BYTES = 16 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseAllowedOrigins(raw: string): Set<string> {
  return new Set(
    raw
      .split(",")
      .map((item) => item.trim().replace(/\/+$/, ""))
      .filter(Boolean)
  );
}

function buildCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("Origin")?.trim() || "";
  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGIN || "https://amiansleepy.me");
  const headers: Record<string, string> = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Max-Age": "86400",
  };
  if (origin && allowed.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(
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

function isOriginAllowed(request: Request, env: Env): boolean {
  const origin = request.headers.get("Origin")?.trim();
  if (!origin) return true; // 非浏览器直调（如 curl 健康检查）放行至后续校验
  return parseAllowedOrigins(env.ALLOWED_ORIGIN || "https://amiansleepy.me").has(origin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const corsHeaders = buildCorsHeaders(request, env);

    if (request.method === "OPTIONS") {
      if (!isOriginAllowed(request, env)) {
        return new Response(null, { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return jsonResponse({ status: "ok" }, 200, corsHeaders);
    }

    if (url.pathname !== "/api/contact") {
      return jsonResponse({ error: "Not Found" }, 404, corsHeaders);
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method Not Allowed" }, 405, corsHeaders);
    }

    if (!isOriginAllowed(request, env)) {
      return jsonResponse({ error: "来源域名不被允许" }, 403, corsHeaders);
    }

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: "请求体过大" }, 413, corsHeaders);
    }

    let rawText: string;
    try {
      rawText = await request.text();
    } catch {
      return jsonResponse({ error: "无法读取请求内容" }, 400, corsHeaders);
    }
    if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: "请求体过大" }, 413, corsHeaders);
    }

    let body: ContactBody;
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return jsonResponse({ error: "请求格式无效" }, 400, corsHeaders);
      }
      body = parsed as ContactBody;
    } catch {
      return jsonResponse({ error: "JSON 格式错误" }, 400, corsHeaders);
    }

    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const website = typeof body.website === "string" ? body.website.trim() : "";

    // 蜜罐命中：静默返回 202，不消耗发信额度
    if (website) {
      return jsonResponse({ ok: true }, 202, corsHeaders);
    }

    if (!name || !email || !message) {
      return jsonResponse({ error: "请完整填写称呼、邮箱和内容" }, 400, corsHeaders);
    }
    if (!EMAIL_PATTERN.test(email)) {
      return jsonResponse({ error: "邮箱格式不正确" }, 400, corsHeaders);
    }
    if (name.length > 60 || email.length > 120 || message.length > 1200) {
      return jsonResponse({ error: "输入内容超出长度限制" }, 400, corsHeaders);
    }

    // Turnstile 人机验证：无 token 或核验失败直接拒绝
    const turnstileToken = typeof body.turnstileToken === "string" ? body.turnstileToken : "";
    if (!turnstileToken || !env.TURNSTILE_SECRET_KEY) {
      return jsonResponse({ error: "人机验证未通过，请刷新页面重试" }, 403, corsHeaders);
    }
    try {
      const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secret: env.TURNSTILE_SECRET_KEY,
          response: turnstileToken,
          remoteip: request.headers.get("CF-Connecting-IP") || undefined,
        }),
      });
      const verifyData = (await verifyRes.json()) as { success?: boolean };
      if (!verifyData.success) {
        return jsonResponse({ error: "人机验证未通过，请刷新页面重试" }, 403, corsHeaders);
      }
    } catch {
      return jsonResponse({ error: "人机验证服务暂不可用，请稍后重试" }, 502, corsHeaders);
    }

    // 全局熔断：每小时最多 20 封、每天最多 50 封，超限静默丢弃
    if (env.RATE_KV) {
      const now = new Date();
      const hourKey = `h:${now.toISOString().slice(0, 13)}`;
      const dayKey = `d:${now.toISOString().slice(0, 10)}`;
      const [hourCount, dayCount] = await Promise.all([
        env.RATE_KV.get(hourKey).then((v) => Number(v || 0)),
        env.RATE_KV.get(dayKey).then((v) => Number(v || 0)),
      ]);
      if (hourCount >= 20 || dayCount >= 50) {
        console.error("[contact-worker] 全局熔断触发", hourKey, hourCount, dayKey, dayCount);
        return jsonResponse({ ok: true }, 202, corsHeaders);
      }
      await Promise.all([
        env.RATE_KV.put(hourKey, String(hourCount + 1), { expirationTtl: 7200 }),
        env.RATE_KV.put(dayKey, String(dayCount + 1), { expirationTtl: 172800 }),
      ]);
    }

    if (!env.EMAIL || !env.TARGET_EMAIL || !env.FROM_EMAIL) {
      console.error("[contact-worker] 缺少必要配置（EMAIL 绑定 / TARGET_EMAIL / FROM_EMAIL）");
      return jsonResponse({ error: "邮件服务尚未完成配置" }, 503, corsHeaders);
    }

    const subject = `[AMianSleepy.me 留言] 来自 ${name}`;
    const textBody = [
      `称呼：${name}`,
      `邮箱：${email}`,
      `时间：${new Date().toISOString()}`,
      "",
      message,
    ].join("\n");
    const htmlBody = `
<div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.6;color:#111827">
  <h2 style="margin:0 0 12px;font-size:18px">来自 AMianSleepy.me 的新留言</h2>
  <p style="margin:4px 0"><strong>称呼：</strong>${escapeHtml(name)}</p>
  <p style="margin:4px 0"><strong>邮箱：</strong>${escapeHtml(email)}</p>
  <hr style="border:0;border-top:1px solid #e5e7eb;margin:16px 0" />
  <div style="white-space:pre-wrap">${escapeHtml(message)}</div>
</div>`.trim();

    try {
      await env.EMAIL.send({
        from: env.FROM_EMAIL,
        to: env.TARGET_EMAIL,
        replyTo: email,
        subject,
        text: textBody,
        html: htmlBody,
      });

      return jsonResponse({ ok: true }, 202, corsHeaders);
    } catch (err) {
      console.error("[contact-worker] Email Sending 发送失败：", err);
      return jsonResponse({ error: "邮件服务暂不可用" }, 502, corsHeaders);
    }
  },
};
