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

function setupGiscusLazyLoad() {
  const section = document.querySelector("[data-giscus-section]");
  const mount = document.querySelector("[data-giscus-mount]");
  const fallback = document.querySelector("[data-giscus-fallback]");
  if (!(section instanceof HTMLElement) || !(mount instanceof HTMLElement)) return;

  let started = false;
  let loaded = false;

  const showFallback = () => {
    if (!loaded && fallback instanceof HTMLElement) {
      fallback.hidden = false;
    }
  };

  window.addEventListener("message", (event) => {
    if (event.origin === "https://giscus.app" && event.data && typeof event.data === "object" && "giscus" in event.data) {
      loaded = true;
      if (fallback instanceof HTMLElement) fallback.hidden = true;
    }
  });

  const loadScript = () => {
    if (started) return;
    started = true;

    const script = document.createElement("script");
    script.src = "https://giscus.app/client.js";
    script.async = true;
    script.crossOrigin = "anonymous";
    script.setAttribute("data-repo", section.dataset.repo || "");
    script.setAttribute("data-repo-id", section.dataset.repoId || "");
    script.setAttribute("data-category", section.dataset.category || "");
    script.setAttribute("data-category-id", section.dataset.categoryId || "");
    script.setAttribute("data-mapping", section.dataset.mapping || "pathname");
    script.setAttribute("data-strict", "0");
    script.setAttribute("data-reactions-enabled", section.dataset.reactionsEnabled || "1");
    script.setAttribute("data-emit-metadata", "0");
    script.setAttribute("data-input-position", "top");
    script.setAttribute("data-theme", getCurrentTheme() === "light" ? "light" : "dark_dimmed");
    script.setAttribute("data-lang", section.dataset.lang || "zh-CN");
    script.setAttribute("data-loading", "lazy");

    script.addEventListener("error", showFallback);
    mount.appendChild(script);

    // 若国内网络阻断或超时未挂载，则展示 GitHub Discussions 直链降级提示
    window.setTimeout(showFallback, 8000);
  };

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          loadScript();
        }
      },
      { rootMargin: "320px 0px" }
    );
    observer.observe(section);
  } else {
    loadScript();
  }
}

setupThemeToggle();
setupReadingProgress();
setupCopyActions();
setupTocScrollSpy();
setupLightbox();
setupDemoFullscreen();
setupListFilters();
setupGiscusLazyLoad();
