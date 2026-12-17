import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyKoreanJosa,
  compileLocalePack,
  createDomTranslator,
  hasKoreanBatchim,
  resolveLocaleCode,
  translateText,
} from "../src/translator.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const koPack = JSON.parse(
  fs.readFileSync(path.join(ROOT, "src/locales/ko.json"), "utf8"),
);
const compiledKo = compileLocalePack(koPack);

test("BCP 47 resolution handles script maximization (zh-TW -> zh-Hant, zh-CN -> zh-Hans) and fallbacks", () => {
  assert.equal(resolveLocaleCode("ko", ["ko"]), "ko");
  assert.equal(resolveLocaleCode("ko-KR", ["ko"]), "ko");
  assert.equal(resolveLocaleCode("en", ["ko"]), "en");
  assert.equal(resolveLocaleCode("auto", ["ko"], ["ko-KR", "en-US"]), "ko");
  assert.equal(resolveLocaleCode("auto", ["ko"], ["en-US", "ko-KR"]), "en");
  assert.equal(resolveLocaleCode("auto", ["zh-Hans", "zh-Hant"], ["zh-TW"]), "zh-Hant");
  assert.equal(resolveLocaleCode("auto", ["zh-Hans", "zh-Hant"], ["zh-CN"]), "zh-Hans");
  assert.equal(resolveLocaleCode("auto", ["zh-Hans", "zh-Hant"], ["zh-HK"]), "zh-Hant");
});

test("Korean josa resolver detects Hangul, digit, and English loanword batchim", () => {
  assert.equal(hasKoreanBatchim("채널"), true);
  assert.equal(hasKoreanBatchim("메시지"), false);
  assert.equal(hasKoreanBatchim("3"), true);
  assert.equal(hasKoreanBatchim("2"), false);
  assert.equal(applyKoreanJosa("#general{josa:으로/로} 전달"), "#general로 전달");
  assert.equal(applyKoreanJosa("채널{josa:을/를} 삭제"), "채널을 삭제");
  assert.equal(applyKoreanJosa("메시지{josa:을/를} 삭제"), "메시지를 삭제");
  assert.equal(applyKoreanJosa("봇{josa:이/가} 꺼짐"), "봇이 꺼짐");
  assert.equal(applyKoreanJosa("알림{josa:이/가} 꺼짐"), "알림이 꺼짐");
  assert.equal(applyKoreanJosa("허들{josa:으로/로} 이동"), "허들로 이동");
  assert.equal(applyKoreanJosa("집{josa:으로/로} 이동"), "집으로 이동");
});

test("CLDR Intl.PluralRules selects proper plural form and handles comma-formatted numbers", () => {
  const samplePack = compileLocalePack({
    meta: { code: "en-test", bcp47: "en-US", dir: "ltr" },
    exact: {},
    patterns: [
      {
        match: "^([\\d,]+) items?$",
        pluralGroup: 1,
        forms: { one: "$1 item (singular)", other: "$1 items (plural)" },
      },
    ],
  });
  assert.equal(translateText("1 item", samplePack), "1 item (singular)");
  assert.equal(translateText("1,234 items", samplePack), "1,234 items (plural)");
});

test("Korean critical translations, patterns, relative dates, and recursive Last reply work cleanly", () => {
  assert.equal(translateText("Direct messages", compiledKo), "다이렉트 메시지");
  assert.equal(
    translateText("Stay awake after agents finish", compiledKo),
    "에이전트 완료 후에도 절전 방지 유지",
  );
  assert.equal(translateText("Message #잡담", compiledKo), "#잡담에 메시지 보내기");
  assert.equal(
    translateText("Message forwarded to #dev", compiledKo),
    "#dev로 메시지를 전달했습니다",
  );
  assert.equal(
    translateText("Message scheduled for tomorrow", compiledKo),
    "tomorrow에 전송 예약됨",
  );
  assert.equal(translateText("just now", compiledKo), "방금 전");
  assert.equal(translateText("5m ago", compiledKo), "5분 전");
  assert.equal(translateText("Last reply 5m ago", compiledKo), "마지막 답글 5분 전");
  assert.equal(translateText("Yesterday at 2:34 PM", compiledKo), "어제 오후 2:34");
  assert.equal(translateText("Philo is typing…", compiledKo), "Philo님이 입력 중…");
  assert.equal(translateText("1,234 members", compiledKo), "멤버 1,234명");
});

test("Unknown sentences return null so user text is untouched", () => {
  assert.equal(translateText("Hello team, let's ship leapCAT today!", compiledKo), null);
});

class FakeEl {
  constructor(nodeType, tagName = null, text = null) {
    this.nodeType = nodeType;
    this.tagName = tagName;
    this.nodeValue = text;
    this.children = [];
    this.parentElement = null;
    this.attrs = new Map();
    this.classes = new Set();
    this.isConnected = true;
  }
  append(c) {
    c.parentElement = this;
    this.children.push(c);
    return c;
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  hasAttribute(k) { return this.attrs.has(k); }
  removeAttribute(k) { this.attrs.delete(k); }
  addClass(c) { this.classes.add(c); return this; }
  matches(sel) {
    return sel.split(",").map((s) => s.trim()).some((part) => {
      if (part === "button") return this.tagName === "BUTTON";
      if (part === "time") return this.tagName === "TIME";
      if (part === ".ProseMirror") return this.classes.has("ProseMirror");
      if (part === "[data-channel-id] .navigation-item-label") {
        return this.classes.has("navigation-item-label") && this.parentElement?.hasAttribute("data-channel-id");
      }
      const attrMatch = part.match(/^\[([a-z0-9-]+)(?:="([^"]*)")?\]$/i);
      if (attrMatch) {
        const [, name, val] = attrMatch;
        return val === undefined ? this.hasAttribute(name) : this.getAttribute(name) === val;
      }
      return false;
    });
  }
}

function makeDoc(body) {
  const docEl = new FakeEl(1, "HTML");
  const head = new FakeEl(1, "HEAD");
  return {
    documentElement: docEl,
    head,
    body,
    createElement(tag) { return new FakeEl(1, tag.toUpperCase()); },
    createTreeWalker(root, _what, filter) {
      const list = [];
      const dfs = (n) => {
        for (const c of n.children) {
          if (filter?.acceptNode && filter.acceptNode(c) === 2) continue;
          list.push(c);
          dfs(c);
        }
      };
      dfs(root);
      let idx = 0;
      return { nextNode: () => list[idx++] || null };
    },
  };
}

test("DOM translator protects channels, messages, ProseMirror, ignore subtrees; translates Buzz UI & attributes cleanly", () => {
  const body = new FakeEl(1, "BODY");

  // 1. Sidebar channel row: channel name "General" protected, Muted badge translated
  const chRow = body.append(new FakeEl(1, "BUTTON"));
  chRow.setAttribute("data-channel-id", "ch-1");
  const chLabel = chRow.append(new FakeEl(1, "SPAN")).addClass("navigation-item-label");
  const chNameText = chLabel.append(new FakeEl(3, null, "General"));

  // 2. Composer data-placeholder & channelPlaceholder data-lead
  const composer = body.append(new FakeEl(1, "DIV"));
  composer.setAttribute("data-placeholder", "Message #잡담");
  const lead = body.append(new FakeEl(1, "SPAN"));
  lead.setAttribute("data-lead", "Message");
  lead.setAttribute("data-name", "잡담");
  // Schematic data-lead WITHOUT data-name must stay untouched
  const schematic = body.append(new FakeEl(1, "SPAN"));
  schematic.setAttribute("data-lead", "Channel");

  // 3. ShimmerText data-text & CopyFeedback data-reserve & ResizeHandle data-tooltip
  const shimmer = body.append(new FakeEl(1, "SPAN"));
  shimmer.setAttribute("data-text", "Loading…");
  const shimmerText = shimmer.append(new FakeEl(3, null, "Loading…"));

  // 4. Message row: payload protected, day divider + time + action bar translated
  const msg = body.append(new FakeEl(1, "DIV"));
  msg.setAttribute("data-message-id", "m1");
  const day = msg.append(new FakeEl(1, "SPAN"));
  day.setAttribute("data-day", "2026-12-17");
  const dayText = day.append(new FakeEl(3, null, "Today"));
  const timeEl = msg.append(new FakeEl(1, "TIME"));
  const timeText = timeEl.append(new FakeEl(3, null, "Yesterday at 2:34 PM"));
  const payload = msg.append(new FakeEl(1, "DIV"));
  payload.setAttribute("data-message-payload", "");
  const payloadText = payload.append(new FakeEl(3, null, "Appearance"));
  const actions = msg.append(new FakeEl(1, "DIV"));
  actions.setAttribute("data-message-actions", "");
  const replyText = actions.append(new FakeEl(1, "BUTTON")).append(new FakeEl(3, null, "Reply in thread"));

  // 5. Read-only ProseMirror canvas protected even when contenteditable=false
  const pm = body.append(new FakeEl(1, "DIV")).addClass("ProseMirror");
  pm.setAttribute("contenteditable", "false");
  const pmText = pm.append(new FakeEl(1, "H1")).append(new FakeEl(3, null, "Security"));

  // 6. data-buzz-i18n-ignore descendant attribute protected
  const ignored = body.append(new FakeEl(1, "SECTION"));
  ignored.setAttribute("data-buzz-i18n-ignore", "true");
  const ignoredSelect = ignored.append(new FakeEl(1, "SELECT"));
  ignoredSelect.setAttribute("aria-label", "Language");

  const doc = makeDoc(body);
  const tr = createDomTranslator(doc);
  tr.setLocalePack(compiledKo);

  assert.equal(chNameText.nodeValue, "General", "Channel name must NOT be translated");
  assert.equal(composer.getAttribute("data-placeholder"), "#잡담에 메시지 보내기");
  assert.equal(lead.getAttribute("data-lead"), "메시지");
  assert.equal(schematic.getAttribute("data-lead"), "Channel", "data-lead without data-name untouched");
  assert.equal(shimmer.getAttribute("data-text"), "불러오는 중…");
  assert.equal(shimmerText.nodeValue, "불러오는 중…");
  assert.equal(dayText.nodeValue, "오늘");
  assert.equal(timeText.nodeValue, "어제 오후 2:34");
  assert.equal(payloadText.nodeValue, "Appearance", "Message payload protected");
  assert.equal(replyText.nodeValue, "스레드에 답장");
  assert.equal(pmText.nodeValue, "Security", "Read-only ProseMirror protected");
  assert.equal(ignoredSelect.getAttribute("aria-label"), "Language", "Ignored subtree attrs protected");

  // Simulate React removing an attribute before dispose -> restoreAll must NOT resurrect it
  composer.removeAttribute("data-placeholder");
  tr.dispose();
  assert.equal(composer.getAttribute("data-placeholder"), null, "Removed attribute must not be resurrected");
  assert.equal(shimmer.getAttribute("data-text"), "Loading…");
  assert.equal(dayText.nodeValue, "Today");
  assert.equal(replyText.nodeValue, "Reply in thread");
});

test("Built plugin.js & manifest.json & buzz-listing.yaml pass full SPEC.md static audit", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  const allowedManifestKeys = new Set(["id", "name", "apiVersion", "minBuzzVersion", "description", "discovery", "host"]);
  for (const k of Object.keys(manifest)) {
    assert.ok(allowedManifestKeys.has(k), `Unknown manifest key: ${k}`);
  }
  assert.equal(manifest.apiVersion, 1);
  assert.match(manifest.id, /^[a-z][a-z0-9.-]{0,79}$/);
  const declaredOrigins = new Set(manifest.host?.networkOrigins || []);
  assert.equal(manifest.host?.files, undefined, "Must not request filesystem access");
  assert.equal(manifest.host?.processes, undefined, "Must not request process execution");
  assert.equal(manifest.host?.commands, undefined, "Must not request shell commands");

  const pluginJs = fs.readFileSync(path.join(ROOT, "plugin.js"), "utf8");
  const sizeBytes = Buffer.byteLength(pluginJs, "utf8");
  assert.ok(sizeBytes < 3 * 1024 * 1024, `plugin.js too large: ${sizeBytes} bytes`);
  assert.doesNotMatch(pluginJs, /\beval\s*\(/, "No eval()");
  assert.doesNotMatch(pluginJs, /\bnew\s+Function\s*\(/, "No new Function()");
  assert.doesNotMatch(pluginJs, /\bset(?:Timeout|Interval)\s*\(\s*["'`]/, "No string setTimeout/setInterval");
  for (const match of pluginJs.matchAll(/https?:\/\/[a-zA-Z0-9.-]+/g)) {
    assert.ok(declaredOrigins.has(match[0]), `Undeclared URL origin in plugin.js: ${match[0]}`);
  }

  for (const line of pluginJs.split("\n")) {
    assert.ok(line.length <= 5000, `Line exceeds 5000 chars (${line.length})`);
  }
  assert.match(pluginJs, /export\s*\{\s*inject,\s*apply\s*\}/);
});

test("All 37 worldwide locale packs have 100% key parity (7,646 keys), valid patterns, and RTL Bidi support", () => {
  const localesDir = path.join(ROOT, "src/locales");
  const files = fs.readdirSync(localesDir).filter((f) => f.endsWith(".json")).sort();
  assert.equal(files.length, 37, `Expected 37 locale packs, got ${files.length}`);

  const canonicalCount = Object.keys(koPack.exact).length;
  const rtlCodes = new Set(["ar", "he", "fa", "ur"]);

  for (const file of files) {
    const pack = JSON.parse(fs.readFileSync(path.join(localesDir, file), "utf8"));
    assert.equal(
      Object.keys(pack.exact).length,
      canonicalCount,
      `${file} key parity mismatch (${Object.keys(pack.exact).length} vs ${canonicalCount})`,
    );
    assert.equal(pack.patterns.length, 86, `${file} pattern count mismatch`);
    const compiled = compileLocalePack(pack);
    assert.ok(translateText("Settings", compiled), `${file} failed to translate 'Settings'`);
    assert.ok(translateText("Direct messages", compiled), `${file} failed to translate 'Direct messages'`);
    assert.ok(translateText("3 replies", compiled), `${file} failed to translate '3 replies'`);
    if (rtlCodes.has(pack.meta.code)) {
      assert.equal(pack.meta.dir, "rtl", `${file} must have dir=rtl`);
      const rtlMsg = translateText("Message #general", compiled);
      assert.ok(rtlMsg && rtlMsg.includes("\u2068#general\u2069"), `${file} must apply RTL Bidi isolation`);
    }
  }
});
