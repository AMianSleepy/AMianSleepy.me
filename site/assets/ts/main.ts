export type Theme = "light" | "dark";

export interface ContactPayload {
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

function resolveContactEndpoint(form: HTMLFormElement): string | null {
  const configured = form.dataset.contactEndpoint?.trim() || "";
  if (configured) return configured;

  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    return "/api/contact";
  }
  return null;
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
    try {
      const data = (await res.json()) as { error?: unknown };
      if (typeof data.error === "string") message = data.error;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(message || `HTTP ${res.status}`);
  }
}

function setFormHint(hint: HTMLElement, text: string, state: "idle" | "success" | "error"): void {
  hint.textContent = text;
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

export function initContactForm(): void {
  const form = document.querySelector("[data-contact-form]");
  const hint = document.querySelector("[data-form-hint]");
  if (!(form instanceof HTMLFormElement)) return;
  if (!(hint instanceof HTMLElement)) return;

  const submitBtn = form.querySelector("[data-submit-btn]");
  const submitButton = submitBtn instanceof HTMLButtonElement ? submitBtn : null;
  const turnstileSlot = form.querySelector("[data-turnstile-slot]");
  const sitekey = form.dataset.turnstileSitekey?.trim() || "";
  const formLoadedAt = Date.now();

  let turnstileToken = "";
  let turnstileWidgetId: string | null = null;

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
        setFormHint(hint, "人机验证组件加载失败，可稍后刷新或点击右侧「邮件联系」。", "error");
      });
  }

  form.addEventListener("submit", async (ev: SubmitEvent) => {
    ev.preventDefault();

    const fd = new FormData(form);
    const payload: ContactPayload = {
      name: String(fd.get("name") ?? "").trim(),
      email: String(fd.get("email") ?? "").trim(),
      message: String(fd.get("message") ?? "").trim(),
      website: String(fd.get("website") ?? "").trim(),
      elapsedMs: Date.now() - formLoadedAt,
      ...(sitekey ? { turnstileToken } : {})
    };

    if (!payload.name || !payload.email || !payload.message) {
      setFormHint(hint, "请完整填写称呼、邮箱和内容后再发送。", "error");
      return;
    }
    if (!EMAIL_PATTERN.test(payload.email)) {
      setFormHint(hint, "请输入有效的邮箱地址。", "error");
      return;
    }
    if (payload.name.length > 60 || payload.email.length > 120 || payload.message.length > 1200) {
      setFormHint(hint, "输入内容超出长度限制，请精简后再试。", "error");
      return;
    }
    if (sitekey && !turnstileToken) {
      setFormHint(hint, "请先完成人机验证后再发送。", "error");
      return;
    }

    const endpoint = resolveContactEndpoint(form);
    if (!endpoint) {
      setFormHint(hint, "表单服务暂未启用，请点击右侧「邮件联系」发送。", "error");
      return;
    }

    const originalLabel = submitButton?.textContent || "发送";
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "发送中…";
    }
    setFormHint(hint, "正在发送…", "idle");

    try {
      await postContact(endpoint, payload);
      setFormHint(hint, "留言已发送，感谢联系！", "success");
      form.reset();
    } catch (err) {
      const detail = err instanceof Error && err.message && !err.message.startsWith("HTTP ")
        ? `（${err.message}）`
        : "";
      setFormHint(hint, `发送失败${detail}，请稍后重试，或点击右侧「邮件联系」。`, "error");
    } finally {
      if (sitekey && turnstileWidgetId !== null && window.turnstile) {
        turnstileToken = "";
        window.turnstile.reset(turnstileWidgetId);
      }
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = originalLabel;
      }
    }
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

initThemeToggle();
initNavToggle();
initYear();
initContactForm();
initScrollReveal();
