// Buzz API v1 plugin entry point:
// - Supports unlimited global languages via inline default + on-demand fetch from
//   declared raw.githubusercontent.com origin with localStorage offline caching.
// - Lazy compilation, multi-window storage sync, and clean disposal.
import {
  compileLocalePack,
  createDomTranslator,
  resolveLocaleCode,
} from "./translator.mjs";
import { createSettingsPanel } from "./settings-panel.mjs";

const STORAGE_KEY = "replex.buzz-i18n.prefs.v1";
const CACHE_KEY = "replex.buzz-i18n.pack-cache.v1";
const REMOTE_BASE =
  "https://raw.githubusercontent.com/replex-me/buzz-i18n/main/src/locales";

function loadPrefs(availableCodes) {
  const validSelections = new Set(["auto", "en", ...availableCodes]);
  const fallbackSelection = availableCodes.length === 1 ? availableCodes[0] : "auto";
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return { selection: fallbackSelection, enabled: true };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { selection: fallbackSelection, enabled: true };
    }
    const sel =
      typeof parsed.selection === "string" && validSelections.has(parsed.selection)
        ? parsed.selection
        : fallbackSelection;
    return {
      selection: sel,
      enabled: parsed.enabled !== false,
    };
  } catch {
    return { selection: fallbackSelection, enabled: true };
  }
}

function savePrefs(prefs) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {}
}

function readCachedPack(code, expectedVersion) {
  try {
    const raw = globalThis.localStorage?.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      parsed.meta?.code === code &&
      (!expectedVersion || parsed.meta?.version === expectedVersion) &&
      parsed.exact
    ) {
      return parsed;
    }
  } catch {}
  return null;
}

function writeCachedPack(pack) {
  try {
    // Cache only the single active remote pack to stay well within WKWebView 5 MiB quota
    globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify(pack));
  } catch {}
}

export function createPlugin(localeCatalog, inlinePacks, sourceKeys = null) {
  const catalogMap = new Map();
  for (const meta of localeCatalog) {
    catalogMap.set(meta.code, meta);
  }
  const availableCodes = Array.from(catalogMap.keys());

  const inlineMap = new Map();
  for (const pack of inlinePacks || []) {
    inlineMap.set(pack.meta.code, pack);
  }

  const compiledCache = new Map();

  function inflateInlinePack(raw) {
    if (raw.exact) return raw;
    const exact = {};
    if (Array.isArray(sourceKeys) && Array.isArray(raw.values)) {
      const len = Math.min(sourceKeys.length, raw.values.length);
      for (let i = 0; i < len; i += 1) {
        const val = raw.values[i];
        if (typeof val === "string" && val) {
          exact[sourceKeys[i]] = val;
        }
      }
    }
    return {
      meta: raw.meta,
      ui: raw.ui || null,
      exact,
      patterns: raw.patterns || [],
    };
  }

  function getCompiledSync(code) {
    if (!code || code === "en") return null;
    if (compiledCache.has(code)) return compiledCache.get(code);

    const inlineRaw = inlineMap.get(code);
    if (inlineRaw) {
      const compiled = compileLocalePack(inflateInlinePack(inlineRaw));
      compiledCache.set(code, compiled);
      return compiled;
    }

    const meta = catalogMap.get(code);
    const cached = readCachedPack(code, meta?.version);
    if (cached) {
      const compiled = compileLocalePack(cached);
      compiledCache.set(code, compiled);
      return compiled;
    }
    return null;
  }

  async function fetchRemotePack(code, host) {
    const url = `${REMOTE_BASE}/${encodeURIComponent(code)}.json`;
    let bodyText = null;

    if (typeof host?.request === "function") {
      const res = await host.request({ url, method: "GET", timeoutMs: 25000 });
      if (!res || res.status < 200 || res.status >= 300) {
        throw new Error(`HTTP ${res?.status ?? "error"}`);
      }
      bodyText = res.body;
    } else if (typeof globalThis.fetch === "function") {
      const res = await globalThis.fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      bodyText = await res.text();
    } else {
      throw new Error("No HTTP client available");
    }

    const parsed = JSON.parse(bodyText);
    if (!parsed?.meta?.code || !parsed?.exact) {
      throw new Error("Invalid locale pack format");
    }
    writeCachedPack(parsed);
    const compiled = compileLocalePack(parsed);
    compiledCache.set(code, compiled);
    return compiled;
  }

  const inject = ["react", "settingsCards"];

  function apply(ctx) {
    if (!ctx?.react || !ctx?.settingsCards?.register || typeof document === "undefined") {
      return;
    }

    const React = ctx.react;
    const host = ctx.reflect?.get?.("host");
    const translator = createDomTranslator(document);
    const listeners = new Set();
    let prefs = loadPrefs(availableCodes);
    let loadingCode = null;
    let loadError = null;
    let activeCode = null;
    let disposed = false;
    let requestSeq = 0;

    const notifyListeners = () => {
      for (const fn of listeners) fn();
    };

    const resolveTargetCode = () => {
      if (!prefs.enabled) return "en";
      const navLangs =
        typeof navigator !== "undefined"
          ? navigator.languages || (navigator.language ? [navigator.language] : [])
          : [];
      return resolveLocaleCode(prefs.selection, availableCodes, navLangs);
    };

    const sync = () => {
      const seq = ++requestSeq;
      loadError = null;
      const code = resolveTargetCode();

      if (code === "en") {
        loadingCode = null;
        activeCode = "en";
        translator.setLocalePack(null);
        notifyListeners();
        return;
      }

      const immediate = getCompiledSync(code);
      if (immediate) {
        loadingCode = null;
        activeCode = code;
        translator.setLocalePack(immediate);
        notifyListeners();
        return;
      }

      // Fetch remote language pack on demand and cache locally for offline use
      loadingCode = code;
      notifyListeners();
      fetchRemotePack(code, host)
        .then((compiled) => {
          if (disposed || seq !== requestSeq) return;
          loadingCode = null;
          loadError = null;
          activeCode = code;
          translator.setLocalePack(compiled);
          notifyListeners();
        })
        .catch((err) => {
          if (disposed || seq !== requestSeq) return;
          loadingCode = null;
          loadError = err?.message || "Download failed";
          notifyListeners();
        });
    };

    const controller = {
      getState: () => ({
        selection: prefs.selection,
        enabled: prefs.enabled,
        loadingCode,
        loadError,
        translatedCount: translator.getTranslatedCount(),
      }),
      listLocales: () => localeCatalog,
      getActiveMeta: () => {
        if (!activeCode || activeCode === "en") return null;
        return compiledCache.get(activeCode)?.meta || catalogMap.get(activeCode) || null;
      },
      getActiveUi: () => {
        if (!activeCode || activeCode === "en") return null;
        return compiledCache.get(activeCode)?.ui || null;
      },
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      setSelection: (selection) => {
        prefs = { ...prefs, selection, enabled: true };
        savePrefs(prefs);
        sync();
      },
      setEnabled: (enabled) => {
        prefs = { ...prefs, enabled: Boolean(enabled) };
        savePrefs(prefs);
        sync();
      },
      collectUntranslated: () => translator.collectUntranslated(),
      copyText: async (text) => {
        try {
          if (typeof host?.writeClipboardText === "function") {
            await host.writeClipboardText(text);
            return true;
          }
        } catch {}
        try {
          if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
          }
        } catch {}
        return false;
      },
    };

    const onStorage = (ev) => {
      if (ev.key === STORAGE_KEY) {
        prefs = loadPrefs(availableCodes);
        sync();
      }
    };

    ctx.effect(() => {
      const start = () => sync();
      if (document.body) {
        start();
      } else {
        document.addEventListener("DOMContentLoaded", start, { once: true });
      }
      globalThis.addEventListener?.("storage", onStorage);

      const SettingsPanel = createSettingsPanel(React, controller);
      const unregisterCard = ctx.settingsCards.register({
        id: "language",
        title: "Language",
        group: "App",
        component: SettingsPanel,
      });

      return () => {
        disposed = true;
        document.removeEventListener("DOMContentLoaded", start);
        globalThis.removeEventListener?.("storage", onStorage);
        if (typeof unregisterCard === "function") unregisterCard();
        listeners.clear();
        translator.dispose();
      };
    });
  }

  return { inject, apply };
}
