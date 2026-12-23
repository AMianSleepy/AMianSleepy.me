# 联系表单 Worker（Cloudflare Workers + Resend）

零服务器、零依赖的联系表单转发服务。所有密钥和真实私人收件邮箱仅保存在 **Cloudflare 后台加密变量 / Secrets** 中，仓库内不包含任何敏感信息。

## 1. 在 Resend 验证发信域名

1. 注册 [resend.com](https://resend.com/)（免费额度 3000 封/月）。
2. 进入 **Domains → Add Domain**，添加 `amiansleepy.me`。
3. 按页面提示把 **DKIM / SPF** 等 DNS 记录添加到你的域名解析商（Cloudflare / 阿里云 / 腾讯云等），等待状态变为 **Verified**。
4. 进入 **API Keys → Create API Key**，创建一个仅含发信权限（Sending access）的 Key 并妥善保存。

## 2. 部署 Cloudflare Worker

### 方式 A：CLI 部署（推荐）

在 `backend/contact-worker/` 目录下执行：

```bash
# 登录 Cloudflare（仅需一次）
npx wrangler login

# 部署 Worker
npx wrangler deploy

# 写入加密环境变量（绝不会提交到 Git）
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put TARGET_EMAIL    # 你的真实私人收件邮箱
npx wrangler secret put FROM_EMAIL      # 例如：AMianSleepy Contact <noreply@amiansleepy.me>
```

### 方式 B：网页控制台部署

1. 打开 Cloudflare 控制台 → **Workers & Pages → Create → Create Worker**；
2. 将 `src/index.ts` 的代码粘贴部署；
3. 进入 Worker 的 **Settings → Variables and Secrets**，添加：
   - `RESEND_API_KEY`（**Secret**）
   - `TARGET_EMAIL`（**Secret**，真实收件箱）
   - `FROM_EMAIL`（Text 或 Secret，如 `AMianSleepy Contact <noreply@amiansleepy.me>`）
   - `ALLOWED_ORIGIN`（Text，`https://amiansleepy.me`）

## 3. 绑定自定义子域名（推荐，提升国内稳定性）

Cloudflare 默认的 `*.workers.dev` 域名在国内网络偶尔不稳定。若你的域名 DNS 托管在 Cloudflare：

- 在 Worker 的 **Settings → Domains & Routes → Add → Custom Domain** 中绑定 `api.amiansleepy.me`（或取消注释 `wrangler.toml` 中的 `[[routes]]` 再 `deploy`）。

## 4. 回填前端接口地址

打开 [site/index.html](../../site/index.html)，将联系表单的 `data-contact-endpoint` 改为你的 Worker 地址：

```html
<form class="contact-form" data-contact-form data-contact-endpoint="https://api.amiansleepy.me/api/contact" novalidate>
```

推送到 `main` 后 GitHub Actions 会自动编译上线。

## 随时更换收件邮箱

打开 Cloudflare 控制台 → 对应 Worker → **Settings → Variables and Secrets** → 修改 `TARGET_EMAIL` 保存即可，**秒生效，无需改代码或重新部署前端**。

## 本地调试提示

本地测试 Worker 时可将密钥写入 `backend/contact-worker/.dev.vars`（已加入根 `.gitignore`，不会被提交到 Git）。
