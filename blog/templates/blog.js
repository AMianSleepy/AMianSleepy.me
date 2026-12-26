const THEME_KEY = "theme";

function getCurrentTheme() {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function sendGiscusTheme(theme) {
  const iframe = document.querySelector("iframe.giscus-frame");
  if (!iframe || !iframe.contentWindow) return;
  iframe.contentWindow.postMessage(
    {
      giscus: {
        setConfig: {
          theme: theme === "light" ? "light" : "dark_dimmed",
        },
      },
    },
    "https://giscus.app"
  );
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // 忽略无痕模式存储限制
  }
  const btn = document.querySelector("[data-theme-toggle]");
  if (btn) {
    btn.setAttribute("aria-pressed", String(theme === "light"));
  }
  sendGiscusTheme(theme);
}

function setupThemeToggle() {
  const btn = document.querySelector("[data-theme-toggle]");
  if (!btn) return;
  btn.setAttribute("aria-pressed", String(getCurrentTheme() === "light"));
  btn.addEventListener("click", () => {
    applyTheme(getCurrentTheme() === "light" ? "dark" : "light");
  });
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  document.execCommand("copy");
  ta.remove();
}

function flashDone(button, doneText = "已复制 ✓", duration = 1600) {
  const original = button.dataset.origLabel || button.textContent || "";
  button.dataset.origLabel = original;
  button.textContent = doneText;
  button.classList.add("is-done");
  clearTimeout(Number(button.dataset.timerId || 0));
  const id = window.setTimeout(() => {
    button.textContent = original;
    button.classList.remove("is-done");
  }, duration);
  button.dataset.timerId = String(id);
}

function setupReadingProgress() {
  const bar = document.querySelector("[data-progress-bar]");
  if (!bar) return;
  let ticking = false;

  const update = () => {
    const doc = document.documentElement;
    const max = doc.scrollHeight - doc.clientHeight;
    const pct = max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0;
    bar.style.width = `${pct.toFixed(1)}%`;
    ticking = false;
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(update);
      }
    },
    { passive: true }
  );
  update();
}

function setupCopyActions() {
  document.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const codeBtn = target.closest("[data-copy-code]");
    if (codeBtn instanceof HTMLButtonElement) {
      const code = codeBtn.closest(".code-wrap")?.querySelector("pre code");
      if (code) {
        try {
          await copyText(code.textContent || "");
          flashDone(codeBtn);
        } catch {
          flashDone(codeBtn, "复制失败");
        }
      }
      return;
    }

    const mdBtn = target.closest("[data-copy-markdown]");
    if (mdBtn instanceof HTMLButtonElement) {
      const rawUrl = mdBtn.dataset.copyMarkdown;
      if (!rawUrl) return;
      try {
        mdBtn.textContent = "读取中…";
        const res = await fetch(rawUrl);
        if (!res.ok) throw new Error("fetch failed");
        const text = await res.text();
        await copyText(text);
        flashDone(mdBtn, "已复制 Markdown ✓");
      } catch {
        flashDone(mdBtn, "复制失败");
      }
      return;
    }

    const linkBtn = target.closest("[data-copy-link]");
    if (linkBtn instanceof HTMLButtonElement) {
      try {
        await copyText(window.location.href);
        flashDone(linkBtn, "已复制链接 ✓");
      } catch {
        flashDone(linkBtn, "复制失败");
      }
      return;
    }

    const anchor = target.closest("[data-copy-anchor]");
    if (anchor instanceof HTMLAnchorElement) {
      const href = anchor.getAttribute("href") || "";
      if (href.startsWith("#")) {
        event.preventDefault();
        const full = `${window.location.origin}${window.location.pathname}${href}`;
        history.replaceState(null, "", href);
        try {
          await copyText(full);
          anchor.textContent = "✓";
          window.setTimeout(() => {
            anchor.textContent = "#";
          }, 1200);
        } catch {
          // 忽略剪贴板失败
        }
      }
    }
  });
}

function setupTocScrollSpy() {
  const tocLinks = [...document.querySelectorAll("[data-toc] [data-toc-link]")];
  if (tocLinks.length === 0) return;

  const map = new Map();
  const headings = [];
  for (const link of tocLinks) {
    const id = link.dataset.tocLink;
    if (!id) continue;
    const el = document.getElementById(id);
    if (el) {
      map.set(id, link);
      headings.push(el);
    }
  }
  if (headings.length === 0) return;

  const setActive = (id) => {
    for (const link of tocLinks) {
      link.classList.toggle("is-active", link.dataset.tocLink === id);
    }
  };

  let ticking = false;
  const onScroll = () => {
    const offset = 110;
    let activeId = headings[0].id;
    for (const h of headings) {
      if (h.getBoundingClientRect().top <= offset) {
        activeId = h.id;
      } else {
        break;
      }
    }
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24) {
      activeId = headings[headings.length - 1].id;
    }
    setActive(activeId);
    ticking = false;
  };

  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(onScroll);
      }
    },
    { passive: true }
  );
  onScroll();
}

function setupLightbox() {
  const dialog = document.querySelector("[data-lightbox]");
  const content = document.querySelector("[data-post-content]");
  if (!(dialog instanceof HTMLDialogElement) || !content) return;

  const imgEl = dialog.querySelector("[data-lightbox-img]");
  const closeBtn = dialog.querySelector("[data-lightbox-close]");
  if (!(imgEl instanceof HTMLImageElement)) return;

  content.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLImageElement)) return;
    if (target.closest("a")) return;
    imgEl.src = target.currentSrc || target.src;
    imgEl.alt = target.alt || "";
    dialog.showModal();
  });

  closeBtn?.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

function setupDemoFullscreen() {
  const frames = [...document.querySelectorAll("[data-demo-frame]")];
  if (frames.length === 0) return;

  const exitPseudo = (frame) => {
    frame.classList.remove("is-pseudo-fullscreen");
    const btn = frame.querySelector("[data-demo-fullscreen]");
    if (btn) btn.textContent = "全屏";
  };

  document.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const btn = target.closest("[data-demo-fullscreen]");
    if (!(btn instanceof HTMLButtonElement)) return;
    const frame = btn.closest("[data-demo-frame]");
    if (!(frame instanceof HTMLElement)) return;

    if (document.fullscreenElement === frame) {
      await document.exitFullscreen?.();
      return;
    }
    if (frame.classList.contains("is-pseudo-fullscreen")) {
      exitPseudo(frame);
      return;
    }
    if (typeof frame.requestFullscreen === "function") {
      try {
        await frame.requestFullscreen();
        btn.textContent = "退出全屏";
        return;
      } catch {
        // 降级为 CSS 伪全屏
      }
    }
    frame.classList.add("is-pseudo-fullscreen");
    btn.textContent = "退出全屏";
  });

  document.addEventListener("fullscreenchange", () => {
    for (const frame of frames) {
      const btn = frame.querySelector("[data-demo-fullscreen]");
      if (btn) {
        btn.textContent = document.fullscreenElement === frame ? "退出全屏" : "全屏";
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      for (const frame of frames) {
        if (frame.classList.contains("is-pseudo-fullscreen")) exitPseudo(frame);
      }
    }
  });
}

function setupListFilters() {
  const listEl = document.querySelector("[data-post-list]");
  if (!listEl) return;

  const items = [...listEl.querySelectorAll("[data-post-item]")];
  const searchInput = document.querySelector("[data-search-input]");
  const catButtons = [...document.querySelectorAll("[data-filter-cat]")];
  const tagButtons = [...document.querySelectorAll("[data-filter-tag]")];
  const resetButtons = [...document.querySelectorAll("[data-filter-reset]")];
  const featuredSection = document.querySelector("[data-featured-section]");
  const countEl = document.querySelector("[data-result-count]");
  const streamTitle = document.querySelector("[data-stream-title]");
  const emptyEl = document.querySelector("[data-empty-state]");

  const params = new URLSearchParams(window.location.search);
  let activeCat = params.get("cat") || "";
  let activeTag = params.get("tag") || "";
  let query = params.get("q") || "";

  if (searchInput instanceof HTMLInputElement && query) {
    searchInput.value = query;
  }

  const syncUrl = () => {
    const next = new URLSearchParams();
    if (query.trim()) next.set("q", query.trim());
    if (activeCat) next.set("cat", activeCat);
    if (activeTag) next.set("tag", activeTag);
    const qs = next.toString();
    history.replaceState(null, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname);
  };

  const applyFilters = () => {
    const q = query.trim().toLowerCase();
    const isFiltering = Boolean(q || activeCat || activeTag);
    let visible = 0;

    for (const item of items) {
      const cat = item.dataset.category || "";
      const tags = (item.dataset.tags || "").split("||").filter(Boolean);
      const haystack = item.dataset.search || "";

      const matchCat = !activeCat || cat === activeCat;
      const matchTag = !activeTag || tags.includes(activeTag);
      const matchQ = !q || haystack.includes(q);
      const show = matchCat && matchTag && matchQ;
      item.hidden = !show;
      if (show) visible += 1;
    }

    for (const btn of catButtons) {
      btn.classList.toggle("is-active", (btn.dataset.filterCat || "") === activeCat);
    }
    for (const btn of tagButtons) {
      btn.classList.toggle("is-active", (btn.dataset.filterTag || "") === activeTag);
    }
    for (const btn of resetButtons) {
      if (!btn.closest("[data-empty-state]")) {
        btn.hidden = !isFiltering;
      }
    }

    if (featuredSection instanceof HTMLElement) {
      featuredSection.hidden = isFiltering;
    }
    if (countEl) {
      countEl.textContent = `${visible} 篇`;
    }
    if (streamTitle) {
      streamTitle.textContent = isFiltering ? "筛选结果" : "全部文章";
    }
    if (emptyEl instanceof HTMLElement) {
      emptyEl.hidden = visible > 0 || items.length === 0;
    }

    syncUrl();
  };

  if (searchInput instanceof HTMLInputElement) {
    searchInput.addEventListener("input", () => {
      query = searchInput.value;
      applyFilters();
    });
  }

  for (const btn of catButtons) {
    btn.addEventListener("click", () => {
      activeCat = btn.dataset.filterCat || "";
      applyFilters();
    });
  }

  for (const btn of tagButtons) {
    btn.addEventListener("click", () => {
      const tag = btn.dataset.filterTag || "";
      activeTag = activeTag === tag ? "" : tag;
      applyFilters();
    });
  }

  for (const btn of resetButtons) {
    btn.addEventListener("click", () => {
      query = "";
      activeCat = "";
      activeTag = "";
      if (searchInput instanceof HTMLInputElement) searchInput.value = "";
      applyFilters();
    });
  }

  document.addEventListener("keydown", (event) => {
    if (!(searchInput instanceof HTMLInputElement)) return;
    const isMetaK = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
    const isSlash =
      event.key === "/" &&
      document.activeElement?.tagName !== "INPUT" &&
      document.activeElement?.tagName !== "TEXTAREA";
    if (isMetaK || isSlash) {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (event.key === "Escape" && document.activeElement === searchInput && query) {
      query = "";
      searchInput.value = "";
      applyFilters();
    }
  });

  applyFilters();
}

const COMMENT_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
let blogTurnstilePromise = null;

function loadBlogTurnstile() {
  if (window.turnstile) return Promise.resolve();
  if (blogTurnstilePromise) return blogTurnstilePromise;
  blogTurnstilePromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => {
      blogTurnstilePromise = null;
      reject(new Error("Turnstile load failed"));
    });
    document.head.appendChild(script);
  });
  return blogTurnstilePromise;
}

function formatCommentTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

function setupCommentsAndReactions() {
  const root = document.querySelector("[data-comments-root]");
  if (!(root instanceof HTMLElement)) return;

  const endpoint = (root.dataset.commentsEndpoint || "").replace(/\/+$/, "");
  const slug = root.dataset.postSlug || "";
  const sitekey = (root.dataset.turnstileSitekey || "").trim();
  if (!endpoint || !slug) return;

  const tabButtons = Array.from(root.querySelectorAll("[data-comment-tab]"));
  const panels = Array.from(root.querySelectorAll("[data-comment-panel]"));
  const countBadge = root.querySelector("[data-comments-count]");
  const listEl = root.querySelector("[data-comments-list]");
  const noticeEl = root.querySelector("[data-comments-notice]");
  const form = root.querySelector("[data-comment-form]");
  const replyBanner = root.querySelector("[data-reply-banner]");
  const replyTargetEl = root.querySelector("[data-reply-target]");
  const replyCancelBtn = root.querySelector("[data-reply-cancel]");
  const submitBtn = root.querySelector("[data-comment-submit]");
  const submitLabel = root.querySelector("[data-comment-submit-label]");
  const hintEl = root.querySelector("[data-comment-hint]");
  const turnstileSlot = root.querySelector("[data-comment-turnstile]");
  const contentCounter = root.querySelector("[data-comment-counter]");
  const nameInput = root.querySelector("#comment-name");
  const emailInput = root.querySelector("#comment-email");
  const contentInput = root.querySelector("#comment-content");
  const websiteInput = root.querySelector("#comment-website");
  const giscusMount = root.querySelector("[data-giscus-mount]");
  const giscusFallback = root.querySelector("[data-giscus-fallback]");
  const reactionButtons = Array.from(root.querySelectorAll("[data-reaction]"));

  const sanitizeSingleLine = (value) =>
    String(value ?? "").replace(/[\u0000-\u001F\u007F]+/g, " ").replace(/\s+/g, " ").trim();

  const normalizeMessageText = (value) =>
    String(value ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  const updateContentCounter = () => {
    if (!(contentCounter instanceof HTMLElement) || !(contentInput instanceof HTMLTextAreaElement)) return;
    const max = contentInput.maxLength > 0 ? contentInput.maxLength : 1000;
    const current = contentInput.value.length;
    contentCounter.textContent = `${current} / ${max}`;
    contentCounter.classList.toggle("is-limit", current >= max);
  };

  const localCommentsKey = `blog_local_comments_${slug}`;
  const localReactionsKey = `blog_reactions_${slug}`;
  const localCooldownKey = "blog_comment_cooldown_until";
  const formLoadedAt = Date.now();

  let serverComments = [];
  let localComments = Array.isArray(readJsonStorage(localCommentsKey, []))
    ? readJsonStorage(localCommentsKey, [])
    : [];
  let reactionCounts = { useful: 0, hype: 0, question: 0 };
  let activeReactions = readJsonStorage(localReactionsKey, {});
  if (!activeReactions || typeof activeReactions !== "object") activeReactions = {};

  let replyParentId = null;
  let replyToName = null;
  let btnState = "idle";
  let cooldownTimer = null;
  let successTimer = null;
  let turnstileStarted = false;
  let turnstileToken = "";
  let turnstileWidgetId = null;
  let giscusStarted = false;
  let giscusLoaded = false;

  const setNotice = (text) => {
    if (!(noticeEl instanceof HTMLElement)) return;
    noticeEl.textContent = text;
    noticeEl.hidden = !text;
  };

  const setHint = (text, isError = false) => {
    if (!(hintEl instanceof HTMLElement)) return;
    hintEl.textContent = text;
    hintEl.hidden = !text;
    hintEl.classList.toggle("is-error", isError);
  };

  const setFieldError = (field, message) => {
    const wrapper = root.querySelector(`[data-comment-field="${field}"]`);
    const errEl = root.querySelector(`[data-comment-error="${field}"]`);
    const input = field === "name" ? nameInput : field === "email" ? emailInput : contentInput;
    wrapper?.classList.toggle("is-invalid", Boolean(message));
    if (input instanceof HTMLElement) {
      if (message) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
    if (errEl instanceof HTMLElement) {
      errEl.textContent = message;
      errEl.hidden = !message;
    }
  };

  const validateField = (field) => {
    const el = field === "name" ? nameInput : field === "email" ? emailInput : contentInput;
    const raw = el && "value" in el ? String(el.value) : "";
    if (field === "name") {
      const val = sanitizeSingleLine(raw);
      if (!val) return "请填写称呼";
      if (val.length > 40) return "称呼最多 40 个字符";
      return "";
    }
    if (field === "email") {
      const val = sanitizeSingleLine(raw);
      if (!val) return "";
      if (val.length > 120) return "邮箱最多 120 个字符";
      if (!COMMENT_EMAIL_PATTERN.test(val)) return "请输入有效的邮箱地址";
      return "";
    }
    const val = normalizeMessageText(raw);
    if (!val) return "请填写评论内容";
    if (val.length > 1000) return "评论最多 1000 个字符";
    return "";
  };

  const setButtonState = (state, text) => {
    btnState = state;
    if (!(submitBtn instanceof HTMLButtonElement)) return;
    submitBtn.dataset.state = state;
    submitBtn.disabled = state !== "idle";
    if (submitLabel) submitLabel.textContent = text;
    else submitBtn.textContent = text;
  };

  const triggerShake = () => {
    if (!(submitBtn instanceof HTMLButtonElement)) return;
    submitBtn.classList.remove("is-shaking");
    void submitBtn.offsetWidth;
    submitBtn.classList.add("is-shaking");
  };

  const startCooldown = (untilMs) => {
    if (cooldownTimer !== null) window.clearInterval(cooldownTimer);
    const tick = () => {
      const remaining = Math.ceil((untilMs - Date.now()) / 1000);
      if (remaining <= 0) {
        if (cooldownTimer !== null) {
          window.clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
        try { localStorage.removeItem(localCooldownKey); } catch { /* ignore */ }
        setButtonState("idle", "发送评论");
        return false;
      }
      setButtonState("cooldown", `${remaining}s 后可再发`);
      return true;
    };
    if (tick()) {
      cooldownTimer = window.setInterval(tick, 500);
    }
  };

  const savedCooldown = Number(readJsonStorage(localCooldownKey, 0));
  if (Number.isFinite(savedCooldown) && savedCooldown > Date.now()) {
    startCooldown(savedCooldown);
  }

  const updateReactionsUI = () => {
    reactionButtons.forEach((btn) => {
      const key = btn.getAttribute("data-reaction") || "";
      const active = Boolean(activeReactions[key]);
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
      const countEl = btn.querySelector(`[data-reaction-count="${key}"]`);
      if (countEl) countEl.textContent = String(Math.max(0, Number(reactionCounts[key] || 0)));
    });
  };

  reactionButtons.forEach((btn) => {
    btn.addEventListener("click", async () => {
      const key = btn.getAttribute("data-reaction") || "";
      if (!key) return;
      const wasActive = Boolean(activeReactions[key]);
      const delta = wasActive ? -1 : 1;

      // 乐观更新
      activeReactions[key] = !wasActive;
      reactionCounts[key] = Math.max(0, Number(reactionCounts[key] || 0) + delta);
      writeJsonStorage(localReactionsKey, activeReactions);
      updateReactionsUI();

      try {
        const res = await fetch(`${endpoint}/api/reactions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ slug, emoji: key, delta }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data && data.reactions) {
          reactionCounts = {
            useful: Number(data.reactions.useful || 0),
            hype: Number(data.reactions.hype || 0),
            question: Number(data.reactions.question || 0),
          };
          updateReactionsUI();
        }
      } catch {
        // 回滚
        activeReactions[key] = wasActive;
        reactionCounts[key] = Math.max(0, Number(reactionCounts[key] || 0) - delta);
        writeJsonStorage(localReactionsKey, activeReactions);
        updateReactionsUI();
      }
    });
  });

  const setReplyTarget = (parentId, targetName) => {
    replyParentId = parentId;
    replyToName = targetName;
    if (replyBanner instanceof HTMLElement && replyTargetEl) {
      if (parentId && targetName) {
        replyTargetEl.textContent = `@${targetName}`;
        replyBanner.hidden = false;
        if (contentInput instanceof HTMLTextAreaElement) {
          contentInput.placeholder = `回复 @${targetName}…`;
          contentInput.focus();
          contentInput.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      } else {
        replyBanner.hidden = true;
        replyTargetEl.textContent = "";
        if (contentInput instanceof HTMLTextAreaElement) {
          contentInput.placeholder = "写下想法、问题或建议…";
        }
      }
    }
  };

  replyCancelBtn?.addEventListener("click", () => setReplyTarget(null, null));

  const mergeComments = () => {
    // 若服务端已返回（通过审核），自动移除本地副本防重复
    const serverIds = new Set();
    const threads = serverComments.map((rootItem) => {
      serverIds.add(rootItem.id);
      const replies = Array.isArray(rootItem.replies)
        ? rootItem.replies.map((r) => {
            serverIds.add(r.id);
            return { ...r };
          })
        : [];
      return {
        id: rootItem.id,
        floor: rootItem.floor,
        name: rootItem.name,
        content: rootItem.content,
        createdAt: rootItem.createdAt,
        replies,
      };
    });

    const filteredLocal = localComments.filter((item) => item && item.id && !serverIds.has(item.id));
    if (filteredLocal.length !== localComments.length) {
      localComments = filteredLocal;
      writeJsonStorage(localCommentsKey, localComments);
    }

    const threadMap = new Map(threads.map((t) => [t.id, t]));
    let totalCount = threads.reduce((sum, t) => sum + 1 + t.replies.length, 0);

    // 先挂主楼（续算楼层号），再挂回复
    for (const item of filteredLocal) {
      if (item.parentId) continue;
      const node = {
        id: item.id,
        floor: threads.length + 1,
        name: item.name,
        content: item.content,
        createdAt: item.createdAt,
        replies: [],
      };
      threads.push(node);
      threadMap.set(node.id, node);
      totalCount += 1;
    }

    for (const item of filteredLocal) {
      if (!item.parentId) continue;
      const parent = threadMap.get(item.parentId);
      if (parent) {
        parent.replies.push({
          id: item.id,
          parentId: item.parentId,
          replyToName: item.replyToName || parent.name,
          name: item.name,
          content: item.content,
          createdAt: item.createdAt,
        });
        totalCount += 1;
      } else {
        // 兜底：若父评论已被删，仍保留为本人可见的独立楼层
        threads.push({
          id: item.id,
          floor: threads.length + 1,
          name: item.name,
          content: item.content,
          createdAt: item.createdAt,
          replies: [],
        });
        totalCount += 1;
      }
    }

    return { threads, totalCount };
  };

  const buildCommentHeader = (opts) => {
    const head = document.createElement("div");
    head.className = "comment-head";

    const author = document.createElement("span");
    author.className = "comment-author";
    author.textContent = opts.name;
    head.appendChild(author);

    if (typeof opts.floor === "number") {
      const floor = document.createElement("span");
      floor.className = "comment-floor";
      floor.textContent = `#${opts.floor}楼`;
      head.appendChild(floor);
    }

    if (opts.replyToName) {
      const tag = document.createElement("span");
      tag.className = "comment-reply-tag";
      tag.textContent = `回复 @${opts.replyToName}`;
      head.appendChild(tag);
    }

    const time = document.createElement("time");
    time.className = "comment-time";
    time.dateTime = opts.createdAt;
    time.textContent = formatCommentTime(opts.createdAt);
    head.appendChild(time);

    const replyBtn = document.createElement("button");
    replyBtn.type = "button";
    replyBtn.className = "comment-reply-btn";
    replyBtn.textContent = "回复";
    replyBtn.addEventListener("click", () => setReplyTarget(opts.rootId, opts.name));
    head.appendChild(replyBtn);

    return head;
  };

  const renderComments = () => {
    if (!(listEl instanceof HTMLElement)) return;
    const { threads, totalCount } = mergeComments();

    if (countBadge instanceof HTMLElement) {
      countBadge.textContent = String(totalCount);
      countBadge.hidden = totalCount === 0;
    }

    listEl.textContent = "";
    if (threads.length === 0) {
      const empty = document.createElement("p");
      empty.className = "comments-empty";
      empty.textContent = "还没有评论，来坐 1 楼吧。";
      listEl.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const thread of threads) {
      const card = document.createElement("article");
      card.className = "comment-thread";
      card.id = `comment-${thread.id}`;

      card.appendChild(buildCommentHeader({
        name: thread.name,
        floor: thread.floor,
        createdAt: thread.createdAt,
        rootId: thread.id,
      }));

      const body = document.createElement("p");
      body.className = "comment-body";
      body.textContent = thread.content;
      card.appendChild(body);

      if (thread.replies.length > 0) {
        const repliesWrap = document.createElement("div");
        repliesWrap.className = "comment-replies";
        for (const reply of thread.replies) {
          const item = document.createElement("div");
          item.className = "comment-reply-item";
          item.id = `comment-${reply.id}`;
          item.appendChild(buildCommentHeader({
            name: reply.name,
            replyToName: reply.replyToName,
            createdAt: reply.createdAt,
            rootId: thread.id,
          }));
          const rBody = document.createElement("p");
          rBody.className = "comment-body";
          rBody.textContent = reply.content;
          item.appendChild(rBody);
          repliesWrap.appendChild(item);
        }
        card.appendChild(repliesWrap);
      }

      frag.appendChild(card);
    }
    listEl.appendChild(frag);
  };

  // Giscus：仅在切换到「GitHub 讨论」Tab 时懒加载
  const showGiscusFallback = () => {
    if (!giscusLoaded && giscusFallback instanceof HTMLElement) {
      giscusFallback.hidden = false;
    }
  };

  window.addEventListener("message", (event) => {
    if (event.origin === "https://giscus.app" && event.data && typeof event.data === "object" && "giscus" in event.data) {
      giscusLoaded = true;
      if (giscusFallback instanceof HTMLElement) giscusFallback.hidden = true;
    }
  });

  const loadGiscus = () => {
    if (giscusStarted || !(giscusMount instanceof HTMLElement)) return;
    giscusStarted = true;

    const script = document.createElement("script");
    script.src = "https://giscus.app/client.js";
    script.async = true;
    script.crossOrigin = "anonymous";
    script.setAttribute("data-repo", root.dataset.giscusRepo || "");
    script.setAttribute("data-repo-id", root.dataset.giscusRepoId || "");
    script.setAttribute("data-category", root.dataset.giscusCategory || "");
    script.setAttribute("data-category-id", root.dataset.giscusCategoryId || "");
    script.setAttribute("data-mapping", root.dataset.giscusMapping || "pathname");
    script.setAttribute("data-strict", "0");
    script.setAttribute("data-reactions-enabled", root.dataset.giscusReactionsEnabled || "1");
    script.setAttribute("data-emit-metadata", "0");
    script.setAttribute("data-input-position", "top");
    script.setAttribute("data-theme", getCurrentTheme() === "light" ? "light" : "dark_dimmed");
    script.setAttribute("data-lang", root.dataset.giscusLang || "zh-CN");
    script.setAttribute("data-loading", "lazy");

    script.addEventListener("error", showGiscusFallback);
    giscusMount.appendChild(script);
    window.setTimeout(showGiscusFallback, 8000);
  };

  const activateTab = (tabName) => {
    tabButtons.forEach((btn) => {
      const active = btn.getAttribute("data-comment-tab") === tabName;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    panels.forEach((panel) => {
      const active = panel.getAttribute("data-comment-panel") === tabName;
      panel.hidden = !active;
    });
    if (tabName === "github") loadGiscus();
  };

  tabButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-comment-tab");
      if (target === "guest" || target === "github") activateTab(target);
    });
  });

  // 懒加载 Turnstile 与服务端评论
  const loadTurnstileIfNeeded = () => {
    if (turnstileStarted || !sitekey || !(turnstileSlot instanceof HTMLElement)) return;
    turnstileStarted = true;
    turnstileSlot.hidden = false;
    loadBlogTurnstile()
      .then(() => {
        if (!window.turnstile) return;
        turnstileWidgetId = window.turnstile.render(turnstileSlot, {
          sitekey,
          theme: getCurrentTheme() === "light" ? "light" : "dark",
          callback: (token) => {
            turnstileToken = token;
            if (hintEl && hintEl.textContent && hintEl.textContent.includes("人机验证")) {
              setHint("", false);
            }
          },
          "expired-callback": () => { turnstileToken = ""; },
          "error-callback": () => { turnstileToken = ""; },
        });
      })
      .catch(() => {
        setHint("人机验证组件加载失败，可稍后刷新或切换至「GitHub 讨论」。", true);
      });
  };

  const fetchComments = async () => {
    try {
      const res = await fetch(`${endpoint}/api/comments?slug=${encodeURIComponent(slug)}`, {
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data.comments)) {
        serverComments = data.comments;
      }
      if (data.reactions) {
        reactionCounts = {
          useful: Number(data.reactions.useful || 0),
          hype: Number(data.reactions.hype || 0),
          question: Number(data.reactions.question || 0),
        };
      }
      setNotice("");
      updateReactionsUI();
      renderComments();
    } catch {
      updateReactionsUI();
      renderComments();
      setNotice("评论服务暂未连接，也可切换至「GitHub 讨论」参与。");
    }
  };

  // 先渲染本地已存评论，滚近评论区后再拉取后端与 Turnstile
  updateReactionsUI();
  renderComments();

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          fetchComments();
          loadTurnstileIfNeeded();
        }
      },
      { rootMargin: "360px 0px" }
    );
    observer.observe(root);
  } else {
    fetchComments();
    loadTurnstileIfNeeded();
  }

  updateContentCounter();

  // 提交报错后重新输入修正即时清除红框（仅在点击发送时校验）
  ["name", "email", "content"].forEach((field) => {
    const input = field === "name" ? nameInput : field === "email" ? emailInput : contentInput;
    if (!(input instanceof HTMLElement)) return;
    input.addEventListener("input", () => {
      if (field === "content") updateContentCounter();
      const wrapper = root.querySelector(`[data-comment-field="${field}"]`);
      if (wrapper?.classList.contains("is-invalid") && !validateField(field)) {
        setFieldError(field, "");
      }
    });
  });

  submitBtn?.addEventListener("animationend", (ev) => {
    if (ev.animationName === "comment-shake") {
      submitBtn.classList.remove("is-shaking");
    }
  });

  form?.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    if (btnState !== "idle") return;

    const nameErr = validateField("name");
    const emailErr = validateField("email");
    const contentErr = validateField("content");
    setFieldError("name", nameErr);
    setFieldError("email", emailErr);
    setFieldError("content", contentErr);

    const firstInvalid = nameErr ? nameInput : emailErr ? emailInput : contentErr ? contentInput : null;
    if (firstInvalid) {
      setHint("请检查标注的输入项后再发送。", true);
      triggerShake();
      firstInvalid.focus();
      return;
    }

    if (sitekey && !turnstileToken) {
      loadTurnstileIfNeeded();
      setHint("请先完成人机验证后再发送。", true);
      triggerShake();
      return;
    }

    const payload = {
      slug,
      name: nameInput && "value" in nameInput ? sanitizeSingleLine(nameInput.value) : "",
      email: emailInput && "value" in emailInput ? sanitizeSingleLine(emailInput.value) : "",
      content: contentInput && "value" in contentInput ? normalizeMessageText(contentInput.value) : "",
      website: websiteInput && "value" in websiteInput ? String(websiteInput.value).trim() : "",
      elapsedMs: Date.now() - formLoadedAt,
      ...(replyParentId ? { parentId: replyParentId, replyToName: sanitizeSingleLine(replyToName).slice(0, 40) } : {}),
      ...(sitekey ? { turnstileToken } : {}),
    };

    setHint("", false);
    setButtonState("sending", "发送中");
    let transitionedToCooldown = false;

    try {
      const res = await fetch(`${endpoint}/api/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) {
          const seconds = Math.min(Math.max(Number(data.retryAfter || 30), 1), 3600);
          const untilMs = Date.now() + seconds * 1000;
          writeJsonStorage(localCooldownKey, untilMs);
          setHint(data.error || `发送过于频繁，请 ${seconds} 秒后再试。`, true);
          triggerShake();
          startCooldown(untilMs);
          transitionedToCooldown = true;
          return;
        }
        throw new Error(typeof data.error === "string" ? data.error : `HTTP ${res.status}`);
      }

      if (data && data.comment && data.comment.id) {
        localComments.push(data.comment);
        writeJsonStorage(localCommentsKey, localComments);
        renderComments();
      }

      // 保留称呼与邮箱便于下次留言，仅清空正文与回复目标
      if (contentInput && "value" in contentInput) contentInput.value = "";
      updateContentCounter();
      setReplyTarget(null, null);
      setFieldError("name", "");
      setFieldError("email", "");
      setFieldError("content", "");

      const untilMs = Date.now() + 30 * 1000;
      writeJsonStorage(localCooldownKey, untilMs);
      if (successTimer !== null) window.clearTimeout(successTimer);
      setButtonState("success", "已发送");
      setHint("", false);
      transitionedToCooldown = true;
      successTimer = window.setTimeout(() => {
        successTimer = null;
        startCooldown(untilMs);
      }, 2000);
    } catch (err) {
      const msg = err instanceof Error && err.message && !err.message.startsWith("HTTP ")
        ? `发送失败（${err.message}），内容已保留。`
        : "发送失败，内容已保留，请稍后重试。";
      setHint(msg, true);
      triggerShake();
    } finally {
      if (sitekey && turnstileWidgetId !== null && window.turnstile) {
        turnstileToken = "";
        window.turnstile.reset(turnstileWidgetId);
      }
      if (!transitionedToCooldown) {
        setButtonState("idle", "发送评论");
      }
    }
  });
}

setupThemeToggle();
setupReadingProgress();
setupCopyActions();
setupTocScrollSpy();
setupLightbox();
setupDemoFullscreen();
setupListFilters();
setupCommentsAndReactions();
