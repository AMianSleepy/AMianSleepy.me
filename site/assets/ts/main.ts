export type Theme = "light" | "dark";
export type ContactIntent = "tech" | "casual" | "other";

export interface ContactPayload {
  intent: ContactIntent;
  name: string;
  email: string;
  message: string;
  website?: string;
  turnstileToken?: string;
  elapsedMs?: number;
}

const THEME_STORAGE_KEY = "theme";

function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore
  }
}

function getStoredTheme(): Theme | null {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw === "light" || raw === "dark" ? raw : null;
  } catch {
    return null;
  }
}

function getSystemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function initThemeToggle(): void {
  const btn = document.querySelector("[data-theme-toggle]");
  if (!(btn instanceof HTMLButtonElement)) return;

  const initial = getStoredTheme() ?? getSystemTheme();
  setTheme(initial);
  btn.setAttribute("aria-pressed", initial === "light" ? "true" : "false");

  btn.addEventListener("click", () => {
    const current: Theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    const next: Theme = current === "light" ? "dark" : "light";
    setTheme(next);
    btn.setAttribute("aria-pressed", next === "light" ? "true" : "false");
  });
}

export function initNavToggle(): void {
  const header = document.querySelector(".site-header");
  const btn = document.querySelector("[data-nav-toggle]");
  const nav = document.getElementById("primary-nav");

  if (!(header instanceof HTMLElement)) return;
  if (!(btn instanceof HTMLButtonElement)) return;
  if (!(nav instanceof HTMLElement)) return;

  const close = (): void => {
    header.dataset.navOpen = "false";
    btn.setAttribute("aria-expanded", "false");
  };

  const open = (): void => {
    header.dataset.navOpen = "true";
    btn.setAttribute("aria-expanded", "true");
  };

  header.dataset.navOpen = "false";

  btn.addEventListener("click", () => {
    const isOpen = header.dataset.navOpen === "true";
    if (isOpen) close();
    else open();
  });

  nav.addEventListener("click", (ev: MouseEvent) => {
    const target = ev.target;
    if (target instanceof HTMLAnchorElement && target.getAttribute("href")?.startsWith("#")) close();
  });

  document.addEventListener("keydown", (ev: KeyboardEvent) => {
    if (ev.key === "Escape") close();
  });

  document.addEventListener("click", (ev: MouseEvent) => {
    const target = ev.target;
    if (!(target instanceof Node)) return;
    if (!header.contains(target)) close();
  });
}

export function initYear(): void {
  const el = document.querySelector("[data-year]");
  if (el) el.textContent = String(new Date().getFullYear());
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTACT_DRAFT_KEY = "contact_draft_v1";
const CONTACT_COOLDOWN_KEY = "contact_cooldown_until";
const DEFAULT_COOLDOWN_SECONDS = 60;
const SUCCESS_HOLD_MS = 2500;

type SendButtonState = "idle" | "sending" | "success" | "cooldown";
type ContactFieldName = "name" | "email" | "message";

interface ContactDraft {
  intent: ContactIntent;
  name: string;
  email: string;
  message: string;
}

interface IntentConfig {
  emailRequired: boolean;
  emailNote: string;
  namePlaceholder: string;
  emailPlaceholder: string;
  messagePlaceholder: string;
}

const INTENT_CONFIG: Record<ContactIntent, IntentConfig> = {
  tech: {
    emailRequired: true,
    emailNote: "必填，便于回复",
    namePlaceholder: "怎么称呼您",
    emailPlaceholder: "you@example.com",
    messagePlaceholder: "聊聊某个技术问题、文章想法或开源项目…"
  },
  casual: {
    emailRequired: false,
    emailNote: "选填，如需回复请填写",
    namePlaceholder: "怎么称呼您（昵称即可）",
    emailPlaceholder: "选填，留邮箱可收到回复",
    messagePlaceholder: "随便说点什么，打个招呼、催更或留句反馈…"
  },
  other: {
    emailRequired: true,
    emailNote: "必填，便于回复",
    namePlaceholder: "怎么称呼您 / 公司或团队",
    emailPlaceholder: "you@example.com",
    messagePlaceholder: "说明想聊的事项、合作方向或反馈…"
  }
};

function isContactIntent(value: unknown): value is ContactIntent {
  return value === "tech" || value === "casual" || value === "other";
}

function readContactDraft(): ContactDraft | null {
  try {
    const raw = sessionStorage.getItem(CONTACT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ContactDraft>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      intent: isContactIntent(parsed.intent) ? parsed.intent : "casual",
      name: typeof parsed.name === "string" ? parsed.name : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
      message: typeof parsed.message === "string" ? parsed.message : ""
    };
  } catch {
    return null;
  }
}

function writeContactDraft(draft: ContactDraft): void {
  try {
    sessionStorage.setItem(CONTACT_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore
  }
}

function clearContactDraft(): void {
  try {
    sessionStorage.removeItem(CONTACT_DRAFT_KEY);
  } catch {
    // ignore
  }
}

function readCooldownUntil(): number {
  try {
    const raw = sessionStorage.getItem(CONTACT_COOLDOWN_KEY);
    const num = Number(raw || 0);
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

function writeCooldownUntil(timestampMs: number): void {
  try {
    sessionStorage.setItem(CONTACT_COOLDOWN_KEY, String(timestampMs));
  } catch {
    // ignore
  }
}

function clearCooldownUntil(): void {
  try {
    sessionStorage.removeItem(CONTACT_COOLDOWN_KEY);
  } catch {
    // ignore
  }
}

function resolveContactEndpoint(form: HTMLFormElement): string | null {
  const configured = form.dataset.contactEndpoint?.trim() || "";
  if (configured) return configured;

  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    return "/api/contact";
  }
  return null;
}

class ContactRequestError extends Error {
  status: number;
  retryAfter?: number;

  constructor(message: string, status: number, retryAfter?: number) {
    super(message);
    this.name = "ContactRequestError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function postContact(endpoint: string, payload: ContactPayload): Promise<void> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json"
    },
    body: JSON.stringify(payload)
  });

  if (!res.ok) {
    let message = "";
    let retryAfter: number | undefined;
    try {
      const data = (await res.json()) as { error?: unknown; retryAfter?: unknown };
      if (typeof data.error === "string") message = data.error;
      if (typeof data.retryAfter === "number" && Number.isFinite(data.retryAfter) && data.retryAfter > 0) {
        retryAfter = Math.ceil(data.retryAfter);
      }
    } catch {
      // ignore non-JSON body
    }
    throw new ContactRequestError(message || `HTTP ${res.status}`, res.status, retryAfter);
  }
}

function setFormHint(hint: HTMLElement, text: string, state: "idle" | "success" | "error"): void {
  hint.textContent = text;
  hint.hidden = !text;
  hint.classList.toggle("is-success", state === "success");
  hint.classList.toggle("is-error", state === "error");
}

interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "light" | "dark" | "auto";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    }
  ): string;
  reset(widgetId?: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<void> | null = null;
function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;
  turnstileScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      turnstileScriptPromise = null;
      reject(new Error("Turnstile load failed"));
    });
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

function sanitizeSingleLine(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();
}

function normalizeMessageText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function initContactForm(): void {
  const form = document.querySelector("[data-contact-form]");
  const hint = document.querySelector("[data-form-hint]");
  if (!(form instanceof HTMLFormElement)) return;
  if (!(hint instanceof HTMLElement)) return;

  const submitBtn = form.querySelector("[data-submit-btn]");
  const submitButton = submitBtn instanceof HTMLButtonElement ? submitBtn : null;
  const submitLabel = submitButton?.querySelector("[data-submit-label]") ?? null;
  const intentChips = Array.from(form.querySelectorAll<HTMLButtonElement>("[data-intent]"));
  const emailNote = form.querySelector("[data-email-note]");
  const messageCounter = form.querySelector<HTMLElement>("[data-message-counter]");
  const nameInput = form.querySelector<HTMLInputElement>("#name");
  const emailInput = form.querySelector<HTMLInputElement>("#email");
  const messageInput = form.querySelector<HTMLTextAreaElement>("#message");
  const turnstileSlot = form.querySelector("[data-turnstile-slot]");
  const sitekey = form.dataset.turnstileSitekey?.trim() || "";
  const formLoadedAt = Date.now();

  let currentIntent: ContactIntent = "casual";
  let turnstileToken = "";
  let turnstileWidgetId: string | null = null;
  let btnState: SendButtonState = "idle";
  let cooldownTimer: number | null = null;
  let successTimer: number | null = null;

  const fieldElements: Record<ContactFieldName, {
    wrapper: Element | null;
    errorEl: HTMLElement | null;
    input: HTMLInputElement | HTMLTextAreaElement | null;
  }> = {
    name: {
      wrapper: form.querySelector('[data-field="name"]'),
      errorEl: form.querySelector<HTMLElement>('[data-field-error="name"]'),
      input: nameInput
    },
    email: {
      wrapper: form.querySelector('[data-field="email"]'),
      errorEl: form.querySelector<HTMLElement>('[data-field-error="email"]'),
      input: emailInput
    },
    message: {
      wrapper: form.querySelector('[data-field="message"]'),
      errorEl: form.querySelector<HTMLElement>('[data-field-error="message"]'),
      input: messageInput
    }
  };

  const setFieldError = (field: ContactFieldName, message: string): void => {
    const entry = fieldElements[field];
    entry.wrapper?.classList.toggle("is-invalid", Boolean(message));
    if (entry.input) {
      if (message) entry.input.setAttribute("aria-invalid", "true");
      else entry.input.removeAttribute("aria-invalid");
    }
    if (entry.errorEl) {
      entry.errorEl.textContent = message;
      entry.errorEl.hidden = !message;
    }
  };

  const clearAllFieldErrors = (): void => {
    setFieldError("name", "");
    setFieldError("email", "");
    setFieldError("message", "");
  };

  const updateMessageCounter = (): void => {
    if (!messageCounter || !messageInput) return;
    const max = messageInput.maxLength > 0 ? messageInput.maxLength : 1200;
    const current = messageInput.value.length;
    messageCounter.textContent = `${current} / ${max}`;
    messageCounter.classList.toggle("is-limit", current >= max);
  };

  const validateField = (field: ContactFieldName): string => {
    const raw = fieldElements[field].input?.value ?? "";
    if (field === "name") {
      const value = sanitizeSingleLine(raw);
      if (!value) return "请填写称呼";
      if (value.length > 60) return "称呼最多 60 个字符";
      return "";
    }
    if (field === "email") {
      const value = sanitizeSingleLine(raw);
      const emailRequired = INTENT_CONFIG[currentIntent].emailRequired;
      if (!value) return emailRequired ? "请填写邮箱，便于回复" : "";
      if (value.length > 120) return "邮箱最多 120 个字符";
      if (!EMAIL_PATTERN.test(value)) return "请输入有效的邮箱地址";
      return "";
    }
    const value = normalizeMessageText(raw);
    if (!value) return "请填写留言内容";
    if (value.length > 1200) return "内容最多 1200 个字符";
    return "";
  };

  const saveDraft = (): void => {
    writeContactDraft({
      intent: currentIntent,
      name: nameInput?.value ?? "",
      email: emailInput?.value ?? "",
      message: messageInput?.value ?? ""
    });
  };

  const setButtonState = (state: SendButtonState, labelText: string): void => {
    btnState = state;
    if (!submitButton) return;
    submitButton.dataset.state = state;
    submitButton.disabled = state !== "idle";
    if (submitLabel) submitLabel.textContent = labelText;
    else submitButton.textContent = labelText;
  };

  const triggerShake = (): void => {
    if (!submitButton) return;
    submitButton.classList.remove("is-shaking");
    void submitButton.offsetWidth;
    submitButton.classList.add("is-shaking");
  };

  const stopTimers = (): void => {
    if (cooldownTimer !== null) {
      window.clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
    if (successTimer !== null) {
      window.clearTimeout(successTimer);
      successTimer = null;
    }
  };

  const startCooldown = (untilMs: number): void => {
    if (cooldownTimer !== null) {
      window.clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
    const tick = (): boolean => {
      const remaining = Math.ceil((untilMs - Date.now()) / 1000);
      if (remaining <= 0) {
        clearCooldownUntil();
        if (cooldownTimer !== null) {
          window.clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
        setButtonState("idle", "发送");
        return false;
      }
      setButtonState("cooldown", `${remaining}s 后可再发`);
      return true;
    };

    if (tick()) {
      cooldownTimer = window.setInterval(tick, 500);
    }
  };

  const applyIntent = (nextIntent: ContactIntent, persist = true): void => {
    currentIntent = nextIntent;
    const cfg = INTENT_CONFIG[nextIntent];

    intentChips.forEach((chip) => {
      const isActive = chip.dataset.intent === nextIntent;
      chip.classList.toggle("is-active", isActive);
      chip.setAttribute("aria-checked", isActive ? "true" : "false");
      chip.tabIndex = isActive ? 0 : -1;
    });

    if (emailNote) emailNote.textContent = cfg.emailNote;
    if (nameInput) nameInput.placeholder = cfg.namePlaceholder;
    if (emailInput) {
      emailInput.required = cfg.emailRequired;
      emailInput.placeholder = cfg.emailPlaceholder;
    }
    if (messageInput) messageInput.placeholder = cfg.messagePlaceholder;

    if (!cfg.emailRequired && !(emailInput?.value.trim())) {
      setFieldError("email", "");
    }
    if (persist) saveDraft();
  };

  // 恢复 sessionStorage 草稿与冷却状态
  const storedDraft = readContactDraft();
  if (storedDraft) {
    if (nameInput) nameInput.value = storedDraft.name;
    if (emailInput) emailInput.value = storedDraft.email;
    if (messageInput) messageInput.value = storedDraft.message;
    applyIntent(storedDraft.intent, false);
  } else {
    applyIntent("casual", false);
  }
  updateMessageCounter();

  const storedCooldownUntil = readCooldownUntil();
  if (storedCooldownUntil > Date.now()) {
    startCooldown(storedCooldownUntil);
  } else if (storedCooldownUntil > 0) {
    clearCooldownUntil();
  }

  // 意向芯片点击与键盘方向键切换
  intentChips.forEach((chip, index) => {
    chip.addEventListener("click", () => {
      const next = chip.dataset.intent;
      if (isContactIntent(next)) applyIntent(next);
    });
    chip.addEventListener("keydown", (ev: KeyboardEvent) => {
      if (ev.key !== "ArrowRight" && ev.key !== "ArrowDown" && ev.key !== "ArrowLeft" && ev.key !== "ArrowUp") {
        return;
      }
      ev.preventDefault();
      const delta = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? 1 : -1;
      const targetIndex = (index + delta + intentChips.length) % intentChips.length;
      const targetChip = intentChips[targetIndex];
      const next = targetChip?.dataset.intent;
      if (targetChip && isContactIntent(next)) {
        applyIntent(next);
        targetChip.focus();
      }
    });
  });

  // 清除动画 class，避免后续重复抖动失效
  submitButton?.addEventListener("animationend", (ev: AnimationEvent) => {
    if (ev.animationName === "iphone-shake") {
      submitButton.classList.remove("is-shaking");
    }
  });

  // 草稿保存 + 提交报错后重新输入修正时即时清除红框（仅在点击发送时触发校验）
  (["name", "email", "message"] as ContactFieldName[]).forEach((field) => {
    const input = fieldElements[field].input;
    if (!input) return;

    input.addEventListener("input", () => {
      if (field === "message") updateMessageCounter();
      saveDraft();
      if (fieldElements[field].wrapper?.classList.contains("is-invalid")) {
        const err = validateField(field);
        if (!err) setFieldError(field, "");
      }
    });
  });

  if (sitekey && turnstileSlot instanceof HTMLElement) {
    turnstileSlot.hidden = false;
    loadTurnstileScript()
      .then(() => {
        if (!window.turnstile) return;
        const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
        turnstileWidgetId = window.turnstile.render(turnstileSlot, {
          sitekey,
          theme,
          callback: (token: string) => {
            turnstileToken = token;
            if (hint.textContent?.includes("人机验证")) {
              setFormHint(hint, "", "idle");
            }
          },
          "expired-callback": () => {
            turnstileToken = "";
          },
          "error-callback": () => {
            turnstileToken = "";
          }
        });
      })
      .catch(() => {
        setFormHint(hint, "人机验证组件加载失败，可稍后刷新或直接复制上方邮箱联系。", "error");
      });
  }

  form.addEventListener("submit", async (ev: SubmitEvent) => {
    ev.preventDefault();
    if (btnState !== "idle") return;

    const nameErr = validateField("name");
    const emailErr = validateField("email");
    const messageErr = validateField("message");
    setFieldError("name", nameErr);
    setFieldError("email", emailErr);
    setFieldError("message", messageErr);

    const firstInvalidField: ContactFieldName | null = nameErr ? "name" : emailErr ? "email" : messageErr ? "message" : null;
    if (firstInvalidField) {
      setFormHint(hint, "请检查标注的输入项后再发送。", "error");
      triggerShake();
      fieldElements[firstInvalidField].input?.focus();
      return;
    }

    if (sitekey && !turnstileToken) {
      setFormHint(hint, "请先完成人机验证后再发送。", "error");
      triggerShake();
      return;
    }

    const endpoint = resolveContactEndpoint(form);
    if (!endpoint) {
      setFormHint(hint, "表单服务暂未启用，请直接复制上方邮箱联系。", "error");
      triggerShake();
      return;
    }

    const fd = new FormData(form);
    const payload: ContactPayload = {
      intent: currentIntent,
      name: sanitizeSingleLine(String(fd.get("name") ?? "")),
      email: sanitizeSingleLine(String(fd.get("email") ?? "")),
      message: normalizeMessageText(String(fd.get("message") ?? "")),
      website: String(fd.get("website") ?? "").trim(),
      elapsedMs: Date.now() - formLoadedAt,
      ...(sitekey ? { turnstileToken } : {})
    };

    setFormHint(hint, "", "idle");
    setButtonState("sending", "发送中");

    let transitionedToCooldown = false;

    try {
      await postContact(endpoint, payload);
      const cooldownUntil = Date.now() + DEFAULT_COOLDOWN_SECONDS * 1000;
      writeCooldownUntil(cooldownUntil);
      clearContactDraft();
      clearAllFieldErrors();

      const keepIntent = currentIntent;
      form.reset();
      applyIntent(keepIntent, false);
      updateMessageCounter();

      stopTimers();
      setButtonState("success", "已发送");
      setFormHint(hint, "", "success");
      transitionedToCooldown = true;

      successTimer = window.setTimeout(() => {
        successTimer = null;
        startCooldown(cooldownUntil);
      }, SUCCESS_HOLD_MS);
    } catch (err) {
      if (err instanceof ContactRequestError && err.status === 429) {
        const seconds = Math.min(Math.max(err.retryAfter ?? DEFAULT_COOLDOWN_SECONDS, 1), 3600);
        const cooldownUntil = Date.now() + seconds * 1000;
        writeCooldownUntil(cooldownUntil);
        setFormHint(hint, err.message || `发送过于频繁，请 ${seconds} 秒后再试。`, "error");
        triggerShake();
        startCooldown(cooldownUntil);
        transitionedToCooldown = true;
      } else {
        const detail = err instanceof Error && err.message && !err.message.startsWith("HTTP ")
          ? `（${err.message}）`
          : "";
        setFormHint(hint, `发送失败${detail}，内容已保留，请稍后重试。`, "error");
        triggerShake();
      }
    } finally {
      if (sitekey && turnstileWidgetId !== null && window.turnstile) {
        turnstileToken = "";
        window.turnstile.reset(turnstileWidgetId);
      }
      if (!transitionedToCooldown) {
        setButtonState("idle", "发送");
      }
    }
  });
}

async function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to legacy textarea copy
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function initCopyEmail(): void {
  const buttons = document.querySelectorAll<HTMLButtonElement>("[data-copy-email]");
  buttons.forEach((btn) => {
    const email = btn.dataset.copyEmail?.trim() || "";
    if (!email) return;
    const badge = btn.querySelector<HTMLElement>("[data-copy-badge]");
    const defaultBadge = badge?.textContent || "复制";
    let resetTimer: number | null = null;

    btn.addEventListener("click", async () => {
      const ok = await copyText(email);
      if (!ok) return;
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      btn.classList.add("is-copied");
      if (badge) badge.textContent = "✓ 已复制";
      resetTimer = window.setTimeout(() => {
        btn.classList.remove("is-copied");
        if (badge) badge.textContent = defaultBadge;
        resetTimer = null;
      }, 2000);
    });
  });
}

export function initScrollReveal(): void {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("active");
        observer.unobserve(entry.target);
      }
    });
  }, {
    threshold: 0.1,
    rootMargin: "0px 0px -50px 0px"
  });

  document.querySelectorAll(".reveal").forEach((el) => {
    observer.observe(el);
  });
}

export function initProjectCardSpotlight(): void {
  const cards = document.querySelectorAll<HTMLElement>("[data-spotlight-card]");
  if (cards.length === 0) return;

  if (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    !window.matchMedia("(hover: hover) and (pointer: fine)").matches
  ) {
    return;
  }

  cards.forEach((card) => {
    let rafId: number | null = null;
    let clientX = 0;
    let clientY = 0;

    const update = (): void => {
      rafId = null;
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${clientX - rect.left}px`);
      card.style.setProperty("--my", `${clientY - rect.top}px`);
    };

    card.addEventListener(
      "pointermove",
      (ev: PointerEvent) => {
        clientX = ev.clientX;
        clientY = ev.clientY;
        if (rafId === null) {
          rafId = window.requestAnimationFrame(update);
        }
      },
      { passive: true }
    );

    card.addEventListener(
      "pointerleave",
      () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
      },
      { passive: true }
    );
  });
}

initThemeToggle();
initNavToggle();
initYear();
initContactForm();
initCopyEmail();
initScrollReveal();
initProjectCardSpotlight();
