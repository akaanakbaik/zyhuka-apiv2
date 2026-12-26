// Panel log interaksi: klik, navigasi, render, animasi, jaringan, error, dan waktu.
// Opt-in: tertutup secara default, dibuka lewat tombol Log, Ctrl+Shift+L, atau ?log=1.
(() => {
  if (typeof window === "undefined" || window.ZYHUKA_LOG) return;
  const MAX = 200;
  const entries = [];
  const started = performance.now();
  const errors = [];
  let paused = false;
  let frame;
  let navMark = 0;
  let ui = null;
  let lcp = 0;
  let shiftValue = 0;
  let shiftLogged = 0;

  const now = () => performance.now() - started;
  const stamp = (ms) => (ms < 1000 ? `${ms.toFixed(0)}ms` : `${(ms / 1000).toFixed(2)}s`);
  const clip = (text, size = 34) => {
    const value = String(text || "").replace(/\s+/g, " ").trim();
    return value.length > size ? `${value.slice(0, size - 1)}…` : value;
  };

  function label(el) {
    const named = el.getAttribute("aria-label");
    if (named) return clip(`${el.tagName.toLowerCase()} "${named}"`, 40);
    const heading = el.querySelector("h1,h2,h3,h4,strong");
    if (heading && heading.textContent.trim())
      return clip(`${el.tagName.toLowerCase()} "${heading.textContent}"`, 40);
    const text = el.textContent;
    if (text && text.trim()) return clip(`${el.tagName.toLowerCase()} "${text}"`);
    const href = el.getAttribute("href");
    if (href) return clip(`${el.tagName.toLowerCase()} ${href}`);
    return el.tagName.toLowerCase();
  }

  function record(category, name, status, ms, detail) {
    if (paused) return;
    const entry = {
      category,
      name,
      status,
      ms: Math.max(0, Math.round(ms)),
      detail: detail || "",
      at: Math.round(now()),
    };
    entries.push(entry);
    if (entries.length > MAX) entries.splice(0, entries.length - MAX);
    if (status === "err") {
      errors.push(entry);
      if (errors.length > 20) errors.shift();
    }
    if (ui) scheduleRender();
  }

  function scheduleRender() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      paint();
    });
  }

  function paint() {
    if (!ui) return;
    const list = ui.list;
    list.textContent = "";
    const fragment = document.createDocumentFragment();
    for (const item of entries.slice(-60)) {
      const row = document.createElement("li");
      row.className = `zlog-row is-${item.status}`;
      const time = document.createElement("span");
      time.className = "zlog-time";
      time.textContent = `+${stamp(item.at)}`;
      const chip = document.createElement("span");
      chip.className = "zlog-chip";
      chip.textContent = item.category;
      const name = document.createElement("span");
      name.className = "zlog-name";
      name.textContent = item.name;
      name.title = item.detail || item.name;
      const speed = document.createElement("span");
      speed.className = "zlog-ms";
      speed.textContent = stamp(item.ms);
      row.append(time, chip, name, speed);
      fragment.append(row);
    }
    list.append(fragment);
    list.scrollTop = list.scrollHeight;
    const total = entries.length;
    const bad = entries.filter((item) => item.status === "err").length;
    ui.counts.textContent = `${total} aktivitas, ${bad} error`;
    ui.counts.dataset.state = bad ? "err" : "ok";
  }

  function buildUi() {
    const panel = document.createElement("section");
    panel.className = "zlog";
    panel.id = "zlog";
    panel.hidden = true;
    panel.setAttribute("aria-label", "Log interaksi web");

    const head = document.createElement("div");
    head.className = "zlog-head";
    const title = document.createElement("strong");
    title.textContent = "Web log";
    const counts = document.createElement("span");
    counts.className = "zlog-counts";
    counts.setAttribute("aria-live", "polite");
    counts.textContent = "0 aktivitas, 0 error";
    const actions = document.createElement("div");
    actions.className = "zlog-actions";
    for (const [action, text, aria] of [
      ["pause", "Jeda", "Jeda pencatatan log"],
      ["clear", "Bersihkan", "Bersihkan log"],
      ["close", "×", "Tutup log"],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.act = action;
      button.textContent = text;
      button.setAttribute("aria-label", aria);
      actions.append(button);
    }

    const list = document.createElement("ol");
    list.className = "zlog-list";
    const foot = document.createElement("p");
    foot.className = "zlog-foot";
    foot.textContent =
      "Klik, navigasi, render, animasi, jaringan, dan error. Ctrl+Shift+L menutup.";

    const heading = document.createElement("div");
    heading.className = "zlog-title";
    heading.append(title, counts);
    head.append(heading, actions);
    panel.append(head, list, foot);
    document.body.append(panel);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.id = "zlog-toggle";
    toggle.className = "zlog-toggle";
    toggle.textContent = "Log";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", "zlog");
    document.body.append(toggle);

    ui = { panel, list, counts, toggle, foot };
    actions.addEventListener("click", (event) => {
      const action = event.target.closest("button")?.dataset.act;
      if (action === "clear") {
        entries.length = 0;
        errors.length = 0;
        paint();
      } else if (action === "pause") {
        paused = !paused;
        event.target.textContent = paused ? "Lanjut" : "Jeda";
        event.target.setAttribute(
          "aria-label",
          paused ? "Lanjutkan pencatatan log" : "Jeda pencatatan log",
        );
        ui.foot.textContent = paused
          ? "Pencatatan dijeda. Tekan Lanjut untuk meneruskan."
          : "Klik, navigasi, render, animasi, jaringan, dan error. Ctrl+Shift+L menutup.";
      } else if (action === "close") {
        togglePanel(false);
      }
    });
    toggle.addEventListener("click", () => togglePanel(panel.hidden));
    return ui;
  }

  function togglePanel(open) {
    if (!ui && !open) return;
    if (!ui) buildUi();
    ui.panel.hidden = !open;
    ui.toggle.setAttribute("aria-expanded", String(open));
    ui.toggle.textContent = open ? "Tutup log" : "Log";
    if (open) {
      record("panel", "buka panel log", "ok", 0);
      paint();
    }
  }

  // Klik dan perubahan nilai.
  document.addEventListener(
    "click",
    (event) => {
      const el = event.target.closest?.(
        "a[href],button,[role='button'],summary,[role='tab']",
      );
      if (!el || el.closest("#zlog")) return;
      const start = performance.now();
      const name = label(el);
      const disabled =
        el.disabled === true || el.getAttribute("aria-disabled") === "true";
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const took = performance.now() - start;
          record("klik", name, disabled ? "err" : "ok", took, disabled ? "elemen nonaktif" : "");
        }),
      );
    },
    true,
  );

  document.addEventListener(
    "change",
    (event) => {
      const el = event.target;
      if (!el || el.closest?.("#zlog")) return;
      if (!/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return;
      const name = el.getAttribute("aria-label") || el.getAttribute("name") || el.tagName.toLowerCase();
      record("ubah", clip(`${el.tagName.toLowerCase()} "${name}"`), "ok", 0);
    },
    true,
  );

  // Navigasi klien dan waktu render sesudahnya.
  function afterNav(from) {
    navMark = from;
    record("nav", clip(location.pathname + location.search), "ok", performance.now() - from);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const root = document.getElementById("root");
        const nodes = root ? root.getElementsByTagName("*").length : 0;
        record("render", `${location.pathname} (${nodes} elemen)`, "ok", performance.now() - from);
        const animations = document.getAnimations?.() ?? [];
        if (animations.length) {
          const names = animations
            .map((animation) => animation.animationName || "animasi")
            .slice(0, 3)
            .join(", ");
          record("anim", `${animations.length} animasi aktif`, "ok", 0, names);
        }
      }),
    );
  }

  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    history[method] = function patched(...args) {
      const start = performance.now();
      const result = original.apply(this, args);
      afterNav(start);
      return result;
    };
  }
  window.addEventListener("popstate", () => afterNav(performance.now()));

  // Jaringan: fetch dan XHR.
  const originalFetch = window.fetch;
  if (originalFetch) {
    window.fetch = function loggedFetch(...args) {
      const start = performance.now();
      const input = args[0];
      const url = typeof input === "string" ? input : input?.url || "";
      const method = (args[1]?.method || input?.method || "GET").toUpperCase();
      return originalFetch
        .apply(this, args)
        .then((response) => {
          record(
            "net",
            `${method} ${clip(new URL(url, location.href).pathname, 20)}`,
            response.ok ? "ok" : "err",
            performance.now() - start,
            `HTTP ${response.status}`,
          );
          return response;
        })
        .catch((error) => {
          record(
            "net",
            `${method} ${clip(url, 30)}`,
            "err",
            performance.now() - start,
            error?.message || "jaringan gagal",
          );
          throw error;
        });
    };
  }

  if (typeof XMLHttpRequest !== "undefined") {
    const xhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function patchedOpen(method, url, ...rest) {
      this.__zlog = { method: String(method).toUpperCase(), url: String(url), start: performance.now() };
      return xhrOpen.call(this, method, url, ...rest);
    };
    const xhrSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function patchedSend(...args) {
      this.addEventListener("loadend", () => {
        const meta = this.__zlog;
        if (!meta) return;
        const ok = this.status >= 200 && this.status < 400;
        record("net", `${meta.method} ${clip(meta.url, 30)}`, ok ? "ok" : "err", performance.now() - meta.start, `HTTP ${this.status}`);
      });
      return xhrSend.apply(this, args);
    };
  }

  // Error runtime.
  window.addEventListener("error", (event) => {
    if (event.target && event.target !== window && event.target.tagName) {
      record("error", `aset gagal ${clip(event.target.src || event.target.href || event.target.tagName, 48)}`, "err", 0);
      return;
    }
    record("error", clip(event.message || "error skrip", 70), "err", 0, clip(event.filename || "", 60));
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    record("error", clip(reason?.message || String(reason) || "promise ditolak", 70), "err", 0, "unhandled rejection");
  });
  const nativeError = console.error;
  console.error = function loggedError(...args) {
    record("error", clip(args.map((value) => value?.message || String(value)).join(" "), 70), "err", 0, "console.error");
    return nativeError.apply(this, args);
  };

  // Jank dan pergeseran layout, bila didukung.
  try {
    new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        record(
          "jank",
          `frame ${Math.round(item.duration)}ms`,
          item.duration > 200 ? "err" : "warn",
          item.duration,
          "long task",
        );
      }
    }).observe({ type: "longtask", buffered: true });
  } catch {}

  try {
    new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        lcp = Math.max(lcp, item.startTime);
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}

  try {
    new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        if (item.hadRecentInput) continue;
        shiftValue += item.value;
        if (shiftValue > 0.1 && now() - shiftLogged > 1000) {
          shiftLogged = now();
          record("geser", `layout shift ${shiftValue.toFixed(3)}`, "warn", 0, "CLS sesi");
        }
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch {}

  // Render awal dan metrik muat.
  window.addEventListener("load", () => {
    setTimeout(() => {
      record("render", "halaman siap", "ok", now(), `LCP ${lcp ? stamp(lcp) : "belum terukur"}`);
    }, 0);
  });
  requestAnimationFrame(() => record("render", "render pertama", "ok", now()));

  // Pintasan dan ?log=1.
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey && event.shiftKey && (event.key === "L" || event.key === "l")) {
      event.preventDefault();
      togglePanel(!ui || ui.panel.hidden);
    } else if (event.key === "Escape" && ui && !ui.panel.hidden) {
      togglePanel(false);
    }
  });

  window.ZYHUKA_LOG = {
    entries: () => entries.map((entry) => ({ ...entry })),
    summary: () => {
      const counts = entries.reduce(
        (acc, entry) => {
          acc[entry.status] = (acc[entry.status] || 0) + 1;
          acc.byCategory[entry.category] = (acc.byCategory[entry.category] || 0) + 1;
          return acc;
        },
        { ok: 0, warn: 0, err: 0, byCategory: {} },
      );
      const slowest = [...entries].sort((a, b) => b.ms - a.ms).slice(0, 5);
      return {
        route: location.pathname,
        total: entries.length,
        counts,
        errors: errors.slice(-5),
        slowest,
        lcp: Math.round(lcp),
        cls: Number(shiftValue.toFixed(3)),
        animations: (document.getAnimations?.() ?? []).length,
        paused,
      };
    },
    open: () => togglePanel(true),
    close: () => togglePanel(false),
    clear: () => {
      entries.length = 0;
      errors.length = 0;
      paint();
    },
  };

  if (new URLSearchParams(location.search).get("log") === "1") {
    const openWhenReady = () => togglePanel(true);
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", openWhenReady, { once: true });
    } else openWhenReady();
  }
})();
