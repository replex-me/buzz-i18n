// Buzz API v1 plugin entry point with lazy locale compilation, multi-window sync, and clean disposal.
import {
  compileLocalePack,
  createDomTranslator,
  resolveLocaleCode,
} from "./translator.mjs";
import { createSettingsPanel } from "./settings-panel.mjs";

const STORAGE_KEY = "replex.buzz-i18n.prefs.v1";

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

export function createPlugin(localePacks, sourceKeys = null) {
  const rawPackMap = new Map();
  const compiledCache = new Map();
  for (const pack of localePacks) {
    rawPackMap.set(pack.meta.code, pack);
  }
  const availableCodes = Array.from(rawPackMap.keys());

  function inflatePack(raw) {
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

  function getCompiledPack(code) {
    if (!code || code === "en") return null;
    if (!compiledCache.has(code)) {
      const raw = rawPackMap.get(code);
      if (!raw) return null;
      compiledCache.set(code, compileLocalePack(inflatePack(raw)));
    }
    return compiledCache.get(code);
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

    const notifyListeners = () => {
      for (const fn of listeners) fn();
    };

    const resolveActivePack = () => {
      if (!prefs.enabled) return null;
      const navLangs =
        typeof navigator !== "undefined"
          ? navigator.languages || (navigator.language ? [navigator.language] : [])
          : [];
      const code = resolveLocaleCode(prefs.selection, availableCodes, navLangs);
      return getCompiledPack(code);
    };

    const sync = () => {
      translator.setLocalePack(resolveActivePack());
      notifyListeners();
    };

    const controller = {
      getState: () => ({
        selection: prefs.selection,
        enabled: prefs.enabled,
        translatedCount: translator.getTranslatedCount(),
      }),
      listLocales: () => localePacks.map((p) => p.meta),
      getActiveMeta: () => resolveActivePack()?.meta || null,
      getActiveUi: () => resolveActivePack()?.ui || null,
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
