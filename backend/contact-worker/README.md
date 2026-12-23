# 联系表单 Worker（Cloudflare 一条龙 + 防恶意轰炸）

使用 **Cloudflare Workers + 原生 Email Service（`send_email` 绑定）** 实现零服务器、零 API Key 的联系表单转发服务。在 **Workers Free** 免费计划下，向已验证的目标邮箱发信完全免费且不计入限额。

> 仓库内不包含任何密钥或真实私人收件邮箱。

## 当前内置防线

1. **CORS 白名单**（仅允许 `ALLOWED_ORIGIN` 跨域调用）；
2. **隐藏蜜罐字段 `website`**（已加内联隐藏，命中后静默返回 `202` 不发信）；
3. **最小填写时间陷阱**（页面打开不足 `2s` 提交视作脚本静默丢弃）；
4. **字段格式 / 长度 / 16KB 体积限制**；
5. **开关式 Cloudflare Turnstile 人机验证**（填入 Key 后自动启用）；
6. **配合 Cloudflare 后台 WAF 限流规则**（拦截单 IP 高频刷接口）。

## 一、基础部署（已完成可跳过）

1. Cloudflare 控制台 → `amiansleepy.me` → **Compute → Email Service → Email Sending → Onboard Domain** 接入域名。
2. **Email Routing → Destination Addresses** 添加并验证真实收件邮箱。
3. 在 Worker 中绑定 **`send_email`**（变量名 **`EMAIL`**），并在 **Variables and Secrets** 写入：
   - `TARGET_EMAIL`（Secret，已验证的真实收件邮箱）
   - `FROM_EMAIL`（如 `noreply@amiansleepy.me`）
   - `ALLOWED_ORIGIN`（`https://amiansleepy.me`）
4. 绑定自定义域名 `contact.amiansleepy.me`（或你的子域名），填入 [site/index.html](../../site/index.html) 的 `data-contact-endpoint`。

## 二、开启「真·防轰炸」（强烈推荐，全免费）

### 1. WAF 单 IP 限流（5 分钟，无需改代码）

Cloudflare Free 计划自带 **1 条免费 Rate Limiting 规则**：

1. 打开 `amiansleepy.me` → **Security → WAF → Rate limiting rules → Create rule**；
2. 匹配条件：
   - `Hostname` equals `contact.amiansleepy.me`
   - `AND` `URI Path` equals `/api/contact`
   - `AND` `Request Method` equals `POST`
3. 限流阈值：例如 **同一 IP 每 10 秒 / 1 分钟最多 3 次**（按 Free 计划支持的时间窗口选最短或最合适档位）；
4. 动作：**Block**。

### 2. Cloudflare Turnstile 无感人机验证（防多 IP / 脚本轰炸）

1. Cloudflare 控制台 → **Turnstile → Add widget**：
   - Hostname 填写 `amiansleepy.me`（本地调试可加上 `127.0.0.1` / `localhost`）
   - 模式选 **Managed**（绝大多数真人自动无感通过）
2. 复制生成的 **Site Key**（公开）填入 [site/index.html](../../site/index.html)：
   ```html
   <form class="contact-form" data-contact-form data-contact-endpoint="https://contact.amiansleepy.me/api/contact" data-turnstile-sitekey="你的_SITE_KEY" novalidate>
   ```
3. 复制生成的 **Secret Key**（**绝不写入仓库！**）填入 Worker 的 **Settings → Variables and Secrets**：
   - 新增 **Secret**：`TURNSTILE_SECRET_KEY` = `你的_SECRET_KEY`
4. 把最新 `src/index.ts` 重新部署到 Worker，并推送前端改动即可生效。

> 未填写 `TURNSTILE_SECRET_KEY` / `data-turnstile-sitekey` 时，验证自动处于关闭状态，不影响现有正常使用。

## 随时更换收件邮箱

1. 在 **Email Routing → Destination Addresses** 新增并验证新邮箱；
2. 在 Worker 的 **Variables and Secrets** 中修改 `TARGET_EMAIL` 保存即可，**秒生效，无需改代码或重新部署**。
