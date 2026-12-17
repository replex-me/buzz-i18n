// Core BCP 47 / CLDR / RTL UI translation engine for Buzz Languages.
// Pure, reversible DOM localization with surgical safe-zone guards,
// WeakRef memory hygiene, IME/ProseMirror churn protection, and Korean josa support.

const SKIP_TEXT_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "SVG",
  "MATH",
  "PRE",
  "CODE",
  "KBD",
  "SAMP",
  "TEXTAREA",
  "INPUT",
]);

const REJECT_SUBTREE_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "SVG",
  "MATH",
  "PRE",
  "CODE",
  "KBD",
  "SAMP",
]);

const TRANSLATABLE_ATTRS = [
  "placeholder",
  "data-placeholder",
  "aria-label",
  "title",
  "data-text",
  "data-tooltip",
  "data-reserve",
  "data-lead",
];

// Explicit Buzz UI chrome inside [data-message-id] that SHOULD still be translated
const MESSAGE_UI_CONTROL_SELECTOR = [
  "button",
  '[role="button"]',
  '[role="menuitem"]',
  '[role="tooltip"]',
  "[data-message-actions]",
  "[data-message-notice]",
  "[data-message-pin]",
  "[data-message-waiting]",
  "[data-day]",
  "time",
  "[data-inbox-date]",
  "[data-inbox-unread]",
].join(", ");

// User-authored content & names whose TEXT NODES must never be translated
const PROTECTED_TEXT_SELECTOR = [
  "[data-message-payload]",
  "[data-message-author]",
  "[data-message-attachments]",
  "[data-row-author]",
  ".ProseMirror",
  "[data-canvas-body]",
  "[data-doc-body]",
  "[data-diff]",
  "[data-channel-id] .navigation-item-label",
  "[data-solo-destination-id] .navigation-item-label",
  "[data-solo-chat-title]",
  "[data-dm-identity]",
  '[data-sidebar-section^="group:"] summary',
  '[data-workspace-identity] button[aria-haspopup="dialog"]',
  "[data-link-label]",
  "[data-inbox-source]",
  "[data-buzz-i18n-ignore]",
].join(", ");

// Containers whose descendant attributes must also never be touched
const PROTECTED_ATTR_ANCESTOR_SELECTOR = [
  "[data-message-payload]",
  "[data-message-author]",
  "[data-message-attachments]",
  "[data-canvas-body]",
  "[data-doc-body]",
  "[data-diff]",
  "[data-buzz-i18n-ignore]",
].join(", ");

const RTL_ISOLATION_CSS = [
  'html[dir="rtl"] pre, html[dir="rtl"] code, html[dir="rtl"] kbd, html[dir="rtl"] samp { direction: ltr; unicode-bidi: isolate; }',
  'html[dir="rtl"] [data-message-payload] { unicode-bidi: plaintext; }',
].join("\n");

const MAX_CACHE_ENTRIES = 4000;
const CHURN_WINDOW_MS = 1000;
const CHURN_LIMIT = 3;

export function normalizeLookupKey(text) {
  return text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\u2019/g, "'")
    .replace(/\u2018/g, "'")
    .replace(/\u201C/g, '"')
    .replace(/\u201D/g, '"');
}

function maximizeLocaleTag(tag) {
  try {
    if (typeof Intl !== "undefined" && typeof Intl.Locale === "function") {
      const loc = new Intl.Locale(tag).maximize();
      return {
        full: `${loc.language}-${loc.script || ""}-${loc.region || ""}`.toLowerCase(),
        langScript: loc.script ? `${loc.language}-${loc.script}`.toLowerCase() : loc.language.toLowerCase(),
        lang: loc.language.toLowerCase(),
      };
    }
  } catch {}
  const parts = String(tag || "").trim().toLowerCase().split("-");
  return {
    full: parts.join("-"),
    langScript: parts.length >= 2 && parts[1].length === 4 ? `${parts[0]}-${parts[1]}` : parts[0],
    lang: parts[0],
  };
}

export function resolveLocaleCode(requested, availableCodes, navigatorLanguages = []) {
  const available = Array.from(availableCodes || []);
  const availableMeta = available.map((code) => ({
    code,
    lower: code.toLowerCase(),
    ...maximizeLocaleTag(code),
  }));

  const matchTag = (tag) => {
    if (!tag || typeof tag !== "string") return null;
    const clean = tag.trim();
    if (!clean) return null;
    const lower = clean.toLowerCase();
    // 1. Exact tag match
    for (const item of availableMeta) {
      if (item.lower === lower) return item.code;
    }
    // 2. Language + Script match via Intl.Locale.maximize (e.g. zh-TW -> zh-Hant, zh-CN -> zh-Hans)
    const max = maximizeLocaleTag(clean);
    for (const item of availableMeta) {
      if (item.langScript === max.langScript) return item.code;
    }
    // 3. Base language fallback
    for (const item of availableMeta) {
      if (item.lang === max.lang) return item.code;
    }
    return null;
  };

  if (requested === "en") return "en";
  if (requested && requested !== "auto") {
    return matchTag(requested) || "en";
  }

  for (const lang of navigatorLanguages) {
    if (typeof lang === "string" && lang.toLowerCase().startsWith("en")) {
      return "en";
    }
    const matched = matchTag(lang);
    if (matched) return matched;
  }
  return "en";
}

// Detect whether the final audible character of a Korean/English/numeric token has a batchim (받침)
export function hasKoreanBatchim(word) {
  if (!word) return false;
  const cleaned = word.replace(/[\s"'`)\]}>.,!?…·]+$/g, "");
  if (!cleaned) return false;
  const ch = cleaned[cleaned.length - 1];
  const code = ch.charCodeAt(0);
  // Hangul syllable block (가-힣)
  if (code >= 0xac00 && code <= 0xd7a3) {
    return (code - 0xac00) % 28 !== 0;
  }
  // Digits: 0(영), 1(일), 3(삼), 6(육), 7(칠), 8(팔) have batchim
  if (/[013678]/.test(ch)) return true;
  if (/[2459]/.test(ch)) return false;
  // Common English final consonants pronounced with batchim in Korean loanwords
  if (/[lmnrLMNR]/.test(ch)) return true;
  return false;
}

function isRieulBatchim(word) {
  const cleaned = (word || "").replace(/[\s"'`)\]}>.,!?…·]+$/g, "");
  if (!cleaned) return false;
  const ch = cleaned[cleaned.length - 1];
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    return (code - 0xac00) % 28 === 8; // ㄹ
  }
  return /[178lLrR]/.test(ch);
}

export function applyKoreanJosa(text) {
  return text.replace(/([^\s]+)\{josa:(을\/를|이\/가|은\/는|으로\/로|와\/과)\}/g, (_, word, pair) => {
    const batchim = hasKoreanBatchim(word);
    if (pair === "을/를") return word + (batchim ? "을" : "를");
    if (pair === "이/가") return word + (batchim ? "이" : "가");
    if (pair === "은/는") return word + (batchim ? "은" : "는");
    if (pair === "와/과") return word + (batchim ? "과" : "와");
    if (pair === "으로/로") return word + (batchim && !isRieulBatchim(word) ? "으로" : "로");
    return word;
  });
}

export function compileLocalePack(pack) {
  const exact = new Map();
  const exactLower = new Map();
  for (const [src, dst] of Object.entries(pack.exact || {})) {
    if (typeof dst !== "string" || !dst) continue;
    exact.set(src, dst);
    const norm = normalizeLookupKey(src);
    if (!exact.has(norm)) exact.set(norm, dst);
    // Avoid identity mappings shadowing a real translation in case-insensitive lookup
    if (src !== dst) {
      const lower = norm.toLowerCase();
      if (!exactLower.has(lower)) exactLower.set(lower, dst);
    }
  }

  let pluralRules = null;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.PluralRules === "function") {
      pluralRules = new Intl.PluralRules(pack.meta.bcp47 || pack.meta.code);
    }
  } catch {}

  const patterns = (pack.patterns || []).map((rule) => ({
    regex: new RegExp(rule.match),
    replace: rule.replace || null,
    forms: rule.forms || null,
    pluralGroup: typeof rule.pluralGroup === "number" ? rule.pluralGroup : 1,
    subTranslate: Array.isArray(rule.subTranslate) ? rule.subTranslate : null,
  }));

  return {
    meta: pack.meta,
    ui: pack.ui || null,
    exact,
    exactLower,
    patterns,
    pluralRules,
    cache: new Map(),
  };
}

function preserveEdgeWhitespace(original, translated) {
  const leading = original.match(/^\s*/)?.[0] || "";
  const trailing = original.match(/\s*$/)?.[0] || "";
  return `${leading}${translated}${trailing}`;
}

export function translateText(rawText, compiledPack, depth = 0) {
  if (!compiledPack || typeof rawText !== "string") return null;
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.length > 1200) return null;

  const norm = normalizeLookupKey(trimmed);
  if (depth === 0 && compiledPack.cache.has(norm)) {
    const cached = compiledPack.cache.get(norm);
    return cached === null ? null : preserveEdgeWhitespace(rawText, cached);
  }

  let result =
    compiledPack.exact.get(trimmed) ??
    compiledPack.exact.get(norm) ??
    (trimmed === trimmed.toUpperCase() && /[A-Z]{2,}/.test(trimmed)
      ? compiledPack.exactLower.get(norm.toLowerCase())
      : undefined) ??
    null;

  if (result === null) {
    const isRtl = compiledPack.meta?.dir === "rtl";
    for (const rule of compiledPack.patterns) {
      const m = rule.regex.exec(norm);
      if (!m) continue;

      let template = rule.replace;
      if (rule.forms) {
        const rawNum = String(m[rule.pluralGroup] || "").replace(/,/g, "");
        const num = Number(rawNum);
        const category =
          Number.isFinite(num) && compiledPack.pluralRules
            ? compiledPack.pluralRules.select(num)
            : "other";
        template = rule.forms[category] ?? rule.forms.other ?? template;
      }
      if (!template) continue;

      const replaced = template.replace(/\$(\d+)/g, (_, idxStr) => {
        const idx = Number(idxStr);
        let val = m[idx] ?? "";
        if (depth < 2 && rule.subTranslate && rule.subTranslate.includes(idx)) {
          const sub = translateText(val, compiledPack, depth + 1);
          if (sub !== null) val = sub.trim();
        }
        return isRtl && val ? `\u2068${val}\u2069` : val;
      });

      const finalized =
        compiledPack.meta?.code === "ko" ? applyKoreanJosa(replaced) : replaced;
      if (finalized !== norm) {
        result = finalized;
        break;
      }
    }
  }

  if (depth === 0) {
    if (compiledPack.cache.size >= MAX_CACHE_ENTRIES) {
      compiledPack.cache.clear();
    }
    compiledPack.cache.set(norm, result);
  }

  return result === null ? null : preserveEdgeWhitespace(rawText, result);
}

function isEditableElement(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  const ce = el.getAttribute?.("contenteditable");
  return ce !== null && ce !== undefined && ce !== "false";
}

export function isNodeProtected(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (!el) return true;
  if (SKIP_TEXT_TAGS.has(el.tagName)) return true;

  let cur = el;
  let insideMessage = false;
  let insideUiControl = false;

  while (cur && cur.nodeType === 1) {
    if (SKIP_TEXT_TAGS.has(cur.tagName)) return true;
    if (isEditableElement(cur)) return true;
    if (cur.matches?.(PROTECTED_TEXT_SELECTOR)) return true;
    if (!insideUiControl && cur.matches?.(MESSAGE_UI_CONTROL_SELECTOR)) {
      insideUiControl = true;
    }
    if (cur.hasAttribute?.("data-message-id")) {
      insideMessage = true;
      break;
    }
    cur = cur.parentElement;
  }

  if (insideMessage && !insideUiControl) {
    return true;
  }
  return false;
}

export function isAttrProtected(el, attr) {
  if (!el || el.nodeType !== 1) return true;
  if (attr === "data-lead") {
    // Only translate channel composer's `.channelPlaceholder` (`data-lead="Message" data-name="..."`)
    if (!el.hasAttribute?.("data-name")) return true;
  }
  if (REJECT_SUBTREE_TAGS.has(el.tagName)) return true;

  let cur = el;
  while (cur && cur.nodeType === 1) {
    if (REJECT_SUBTREE_TAGS.has(cur.tagName)) return true;
    if (cur.matches?.(PROTECTED_ATTR_ANCESTOR_SELECTOR)) return true;
    // Allow data-placeholder on composer itself, but never touch inner editable children attributes
    if (cur !== el && isEditableElement(cur)) {
      if (attr !== "data-placeholder") return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

export function createDomTranslator(doc = document) {
  // WeakMap stores { orig, translated } so restoreAll never clobbers React updates
  const originalTextMap = new WeakMap();
  const originalAttrMap = new WeakMap();

  // WeakRef + WeakSet avoids retaining detached React Fiber trees over 24/7 sessions
  const trackedTextNodes = new WeakSet();
  const trackedElements = new WeakSet();
  const touchedTextRefs = new Set();
  const touchedElementRefs = new Set();

  // Churn circuit breaker per (element -> Map<attr, { count, windowStart, blocked }>)
  const attrChurnMap = new WeakMap();

  let activePack = null;
  let observer = null;
  let mutating = false;
  let composing = false;
  let pendingNodes = new Set();
  let pendingAttrElements = new Set();
  let pendingHandle = null;
  let pendingTimerKind = null;
  let prevDocLang = null;
  let prevDocDir = null;
  let rtlStyleEl = null;
  let flushCount = 0;

  const onCompStart = () => { composing = true; };
  const onCompEnd = () => {
    composing = false;
    if (activePack && doc.activeElement) {
      scheduleAttr(doc.activeElement);
    }
  };

  function trackTextNode(node) {
    if (!trackedTextNodes.has(node)) {
      trackedTextNodes.add(node);
      touchedTextRefs.add(new WeakRef(node));
    }
  }

  function trackElement(el) {
    if (!trackedElements.has(el)) {
      trackedElements.add(el);
      touchedElementRefs.add(new WeakRef(el));
    }
  }

  function pruneDisconnectedRefs(refSet, trackedSet) {
    for (const ref of refSet) {
      const node = ref.deref();
      if (!node || !node.isConnected) {
        refSet.delete(ref);
        if (node) trackedSet.delete(node);
      }
    }
  }

  function cancelScheduledFlush() {
    if (pendingHandle !== null) {
      if (pendingTimerKind === "raf" && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(pendingHandle);
      } else {
        clearTimeout(pendingHandle);
      }
      pendingHandle = null;
      pendingTimerKind = null;
    }
  }

  function recordAttrChurn(el, attr) {
    let map = attrChurnMap.get(el);
    if (!map) {
      map = new Map();
      attrChurnMap.set(el, map);
    }
    const now = Date.now();
    const rec = map.get(attr) || { count: 0, windowStart: now, blocked: false };
    if (now - rec.windowStart > CHURN_WINDOW_MS) {
      rec.count = 1;
      rec.windowStart = now;
    } else {
      rec.count += 1;
      if (rec.count >= CHURN_LIMIT) {
        rec.blocked = true;
      }
    }
    map.set(attr, rec);
    return rec.blocked;
  }

  function isAttrChurnBlocked(el, attr) {
    return Boolean(attrChurnMap.get(el)?.get(attr)?.blocked);
  }

  function applyTextNode(textNode) {
    if (!activePack || !textNode || textNode.nodeType !== 3) return;
    if (isNodeProtected(textNode)) return;

    const current = textNode.nodeValue || "";
    const entry = originalTextMap.get(textNode);

    let source = current;
    if (entry !== undefined) {
      if (current === entry.translated) return;
      if (current === entry.orig) {
        source = entry.orig;
      } else {
        source = current;
      }
    }

    const translated = translateText(source, activePack);
    if (translated !== null && translated !== current) {
      originalTextMap.set(textNode, { orig: source, translated });
      textNode.nodeValue = translated;
      trackTextNode(textNode);
    } else if (entry !== undefined && current !== entry.translated) {
      // React changed text to a new non-translatable string; drop stale record
      originalTextMap.delete(textNode);
    }
  }

  function applyElementAttrs(el) {
    if (!activePack || !el || el.nodeType !== 1) return;

    for (const attr of TRANSLATABLE_ATTRS) {
      if (isAttrProtected(el, attr)) continue;
      if (composing && attr === "data-placeholder") continue;
      if (isAttrChurnBlocked(el, attr)) continue;

      const current = el.getAttribute?.(attr);
      let attrOriginals = originalAttrMap.get(el);
      const entry = attrOriginals?.[attr];

      // React removed the attribute -> drop cached original so restoreAll never resurrects it
      if (!current) {
        if (attrOriginals && entry !== undefined) {
          delete attrOriginals[attr];
        }
        continue;
      }

      let source = current;
      if (entry !== undefined) {
        if (current === entry.translated) continue;
        if (current === entry.orig) {
          // Host reverted attribute back to English — check churn limit
          if (recordAttrChurn(el, attr)) continue;
          source = entry.orig;
        } else {
          source = current;
        }
      }

      const translated = translateText(source, activePack);
      if (translated !== null && translated !== current) {
        if (!attrOriginals) {
          attrOriginals = {};
          originalAttrMap.set(el, attrOriginals);
        }
        attrOriginals[attr] = { orig: source, translated };
        el.setAttribute(attr, translated);
        trackElement(el);
      } else if (attrOriginals && entry !== undefined && current !== entry.translated) {
        delete attrOriginals[attr];
      }
    }
  }

  function walkAndTranslate(root) {
    if (!activePack || !root) return;
    if (root.nodeType === 3) {
      applyTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9) return;

    const rootEl = root.nodeType === 9 ? root.body : root;
    if (!rootEl) return;

    if (rootEl.nodeType === 1) {
      applyElementAttrs(rootEl);
    }

    const filter = {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (REJECT_SUBTREE_TAGS.has(node.tagName)) return 2; // FILTER_REJECT
          if (node.matches?.(PROTECTED_ATTR_ANCESTOR_SELECTOR)) return 2; // FILTER_REJECT
        }
        return 1; // FILTER_ACCEPT
      },
    };

    const walker = doc.createTreeWalker(rootEl, 5 /* SHOW_ELEMENT | SHOW_TEXT */, filter);
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === 3) {
        applyTextNode(node);
      } else if (node.nodeType === 1) {
        applyElementAttrs(node);
      }
      node = walker.nextNode();
    }
  }

  function syncRtlStyle(isRtl) {
    if (isRtl) {
      if (!rtlStyleEl && doc.head && typeof doc.createElement === "function") {
        rtlStyleEl = doc.createElement("style");
        rtlStyleEl.setAttribute("data-buzz-i18n-rtl", "true");
        rtlStyleEl.textContent = RTL_ISOLATION_CSS;
        doc.head.appendChild(rtlStyleEl);
      }
    } else if (rtlStyleEl) {
      rtlStyleEl.remove?.();
      rtlStyleEl = null;
    }
  }

  function restoreAll() {
    cancelScheduledFlush();
    pendingNodes.clear();
    pendingAttrElements.clear();

    mutating = true;
    try {
      for (const ref of touchedTextRefs) {
        const textNode = ref.deref();
        if (!textNode) continue;
        const entry = originalTextMap.get(textNode);
        if (entry && textNode.isConnected && textNode.nodeValue === entry.translated) {
          textNode.nodeValue = entry.orig;
        }
        originalTextMap.delete(textNode);
        trackedTextNodes.delete(textNode);
      }
      touchedTextRefs.clear();

      for (const ref of touchedElementRefs) {
        const el = ref.deref();
        if (!el) continue;
        const origAttrs = originalAttrMap.get(el);
        if (origAttrs && el.isConnected) {
          for (const [attr, entry] of Object.entries(origAttrs)) {
            if (entry && el.getAttribute?.(attr) === entry.translated) {
              el.setAttribute(attr, entry.orig);
            }
          }
        }
        originalAttrMap.delete(el);
        trackedElements.delete(el);
      }
      touchedElementRefs.clear();

      syncRtlStyle(false);

      if (doc.documentElement) {
        if (prevDocLang !== null) {
          if (prevDocLang) doc.documentElement.setAttribute("lang", prevDocLang);
          else doc.documentElement.removeAttribute("lang");
          prevDocLang = null;
        }
        if (prevDocDir !== null) {
          if (prevDocDir) doc.documentElement.setAttribute("dir", prevDocDir);
          else doc.documentElement.removeAttribute("dir");
          prevDocDir = null;
        }
      }
    } finally {
      mutating = false;
    }
  }

  function flushPending() {
    pendingHandle = null;
    pendingTimerKind = null;
    if (!activePack) {
      pendingNodes.clear();
      pendingAttrElements.clear();
      return;
    }

    const nodeBatch = Array.from(pendingNodes);
    const attrBatch = Array.from(pendingAttrElements);
    pendingNodes.clear();
    pendingAttrElements.clear();

    mutating = true;
    try {
      for (const el of attrBatch) {
        if (el.isConnected) applyElementAttrs(el);
      }
      for (const node of nodeBatch) {
        if (node.isConnected) walkAndTranslate(node);
      }
    } finally {
      mutating = false;
    }

    flushCount += 1;
    if (flushCount % 40 === 0) {
      pruneDisconnectedRefs(touchedTextRefs, trackedTextNodes);
      pruneDisconnectedRefs(touchedElementRefs, trackedElements);
    }
  }

  function ensureFlushScheduled() {
    if (pendingHandle !== null) return;
    if (typeof globalThis.requestAnimationFrame === "function") {
      pendingTimerKind = "raf";
      pendingHandle = globalThis.requestAnimationFrame(flushPending);
    } else {
      pendingTimerKind = "timeout";
      pendingHandle = setTimeout(flushPending, 16);
    }
  }

  function scheduleNode(node) {
    if (!node) return;
    pendingNodes.add(node);
    ensureFlushScheduled();
  }

  function scheduleAttr(el) {
    if (!el || el.nodeType !== 1) return;
    pendingAttrElements.add(el);
    ensureFlushScheduled();
  }

  function ensureObserver() {
    if (observer || typeof globalThis.MutationObserver !== "function" || !doc.body) return;
    doc.addEventListener?.("compositionstart", onCompStart, true);
    doc.addEventListener?.("compositionend", onCompEnd, true);

    observer = new globalThis.MutationObserver((mutations) => {
      if (mutating || !activePack) return;
      for (const m of mutations) {
        if (m.type === "attributes" && m.target) {
          scheduleAttr(m.target);
        } else if (m.type === "characterData" && m.target) {
          if (!isNodeProtected(m.target)) {
            scheduleNode(m.target);
          }
        } else if (m.type === "childList") {
          for (const added of m.addedNodes) {
            if (added.nodeType === 1 && added.matches?.(PROTECTED_ATTR_ANCESTOR_SELECTOR)) {
              continue;
            }
            scheduleNode(added);
          }
        }
      }
    });
    observer.observe(doc.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANSLATABLE_ATTRS,
    });
  }

  function setLocalePack(compiledPack) {
    restoreAll();
    activePack = compiledPack || null;
    if (!activePack) {
      return;
    }

    const isRtl = activePack.meta?.dir === "rtl";
    if (doc.documentElement) {
      if (prevDocLang === null) prevDocLang = doc.documentElement.getAttribute("lang") || "";
      if (prevDocDir === null) prevDocDir = doc.documentElement.getAttribute("dir") || "";
      doc.documentElement.setAttribute("lang", activePack.meta.bcp47 || activePack.meta.code);
      doc.documentElement.setAttribute("dir", isRtl ? "rtl" : "ltr");
    }
    syncRtlStyle(isRtl);

    mutating = true;
    try {
      walkAndTranslate(doc.body);
    } finally {
      mutating = false;
    }
    ensureObserver();
  }

  function collectUntranslated() {
    const found = new Set();
    if (!doc.body) return [];
    const englishLike = /[A-Za-z]{2,}/;
    const walker = doc.createTreeWalker(doc.body, 5);
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === 3 && !isNodeProtected(node)) {
        // Skip nodes we already translated (e.g. "Markdown 원본", "Buzz에서 열기")
        if (!originalTextMap.has(node)) {
          const text = normalizeLookupKey(node.nodeValue || "");
          if (text && text.length <= 160 && englishLike.test(text) && !translateText(text, activePack)) {
            found.add(text);
          }
        }
      } else if (node.nodeType === 1) {
        const attrOrig = originalAttrMap.get(node);
        for (const attr of TRANSLATABLE_ATTRS) {
          if (isAttrProtected(node, attr)) continue;
          if (attrOrig && attrOrig[attr] !== undefined) continue;
          const val = normalizeLookupKey(node.getAttribute?.(attr) || "");
          if (val && val.length <= 160 && englishLike.test(val) && !translateText(val, activePack)) {
            found.add(val);
          }
        }
      }
      node = walker.nextNode();
    }
    return Array.from(found).sort();
  }

  function dispose() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    doc.removeEventListener?.("compositionstart", onCompStart, true);
    doc.removeEventListener?.("compositionend", onCompEnd, true);
    restoreAll();
    activePack = null;
  }

  function getTranslatedCount() {
    pruneDisconnectedRefs(touchedTextRefs, trackedTextNodes);
    pruneDisconnectedRefs(touchedElementRefs, trackedElements);
    return touchedTextRefs.size + touchedElementRefs.size;
  }

  return {
    setLocalePack,
    restoreAll,
    collectUntranslated,
    dispose,
    getTranslatedCount,
  };
}
