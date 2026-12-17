#!/usr/bin/env node
// Automated multi-language locale quality, glossary, regex shadowing, CLDR plural, and SPEC.md audit linter.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES_DIR = path.join(ROOT, "src", "locales");

const KO_FORBIDDEN_TERMS = [
  { re: /워크플로(?!우)/, msg: "Use '워크플로우' instead of '워크플로'" },
  { re: /작업 공간/, msg: "Use '워크스페이스' instead of '작업 공간'" },
  { re: /비밀키/, msg: "Use '개인 키' instead of '비밀키'" },
  { re: /임시글/, msg: "Use '임시저장' instead of '임시글'" },
  { re: /리비전/, msg: "Use '수정본' instead of '리비전'" },
  { re: /새로 고침/, msg: "Use '새로고침' (no space)" },
  { re: /변경사항/, msg: "Use '변경 사항' (with space)" },
  { re: /을\(를\)|이\(가\)|\(으\)로/, msg: "Use dynamic {josa:...} instead of mechanical parenthesized particles" },
];

const SHADOW_SAMPLES = {
  "^Message (#.+)$": "Message #general",
  "^Message forwarded to (.+)$": "Message forwarded to #dev",
  "^Message scheduled for (.+)$": "Message scheduled for tomorrow",
  "^Message (.+)$": "Message Philo",
  "^([\\d,]+) repl(?:y|ies)$": "3 replies",
  "^Last reply (.+)$": "Last reply 5m ago",
};

const REQUIRED_UI_KEYS = [
  "heading",
  "subtitle",
  "displayLanguage",
  "activeLabel",
  "activeOriginal",
  "autoOption",
  "englishOption",
  "enableLabel",
  "statusEnabled",
  "statusDisabled",
  "turnOff",
  "turnOn",
  "contribTitle",
  "contribDesc",
  "copyMissing",
  "copiedMsg",
  "noneMissingMsg",
  "copyFailedMsg",
];

let errors = 0;
let warnings = 0;

function fail(file, msg) {
  errors += 1;
  console.error(`[FAIL] ${file}: ${msg}`);
}

function warn(file, msg) {
  warnings += 1;
  console.warn(`[WARN] ${file}: ${msg}`);
}

const files = fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith(".json")).sort();
const koPack = files.includes("ko.json")
  ? JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, "ko.json"), "utf8"))
  : null;
const canonicalKeyCount = koPack ? Object.keys(koPack.exact || {}).length : 0;

for (const file of files) {
  const full = path.join(LOCALES_DIR, file);
  const pack = JSON.parse(fs.readFileSync(full, "utf8"));
  const code = pack.meta?.code;

  if (!code || !pack.meta?.bcp47 || !pack.meta?.dir || !pack.meta?.nativeName || !pack.meta?.englishName) {
    fail(file, "Missing required meta fields (code, bcp47, dir, nativeName, englishName)");
    continue;
  }

  if (pack.ui) {
    for (const uk of REQUIRED_UI_KEYS) {
      if (typeof pack.ui[uk] !== "string" || !pack.ui[uk].trim()) {
        fail(file, `Missing ui.${uk}`);
      }
    }
  } else {
    warn(file, "Missing ui object for Settings panel localization");
  }

  const exactEntries = Object.entries(pack.exact || {});
  if (canonicalKeyCount > 0 && exactEntries.length < canonicalKeyCount * 0.9) {
    warn(file, `Low key coverage: ${exactEntries.length}/${canonicalKeyCount} (${((exactEntries.length / canonicalKeyCount) * 100).toFixed(1)}%)`);
  }

  for (const [k, v] of exactEntries) {
    if (typeof v !== "string" || !v.trim()) {
      fail(file, `Empty translation for "${k}"`);
      continue;
    }
    if (k.includes("&nbsp;") || v.includes("&nbsp;")) {
      fail(file, `HTML entity &nbsp; in "${k}"`);
    }
    if (/https?:\/\//.test(k) || /https?:\/\//.test(v)) {
      fail(file, `External URL literal violates SPEC.md undeclared-origin: "${k}"`);
    }
    if (code === "ko") {
      if (k === v) {
        fail(file, `Identity translation (k === v): "${k}"`);
      }
      for (const { re, msg } of KO_FORBIDDEN_TERMS) {
        if (re.test(v)) {
          fail(file, `Glossary violation (${msg}) in "${k}" -> "${v}"`);
        }
      }
    }
  }

  const compiled = [];
  const requiredPluralCats =
    typeof Intl !== "undefined" && typeof Intl.PluralRules === "function"
      ? new Intl.PluralRules(pack.meta.bcp47).resolvedOptions().pluralCategories
      : ["other"];

  for (let i = 0; i < (pack.patterns || []).length; i++) {
    const rule = pack.patterns[i];
    let re;
    try {
      re = new RegExp(rule.match);
    } catch (err) {
      fail(file, `Invalid regex at patterns[${i}]: ${rule.match} (${err.message})`);
      continue;
    }

    if (rule.forms) {
      for (const cat of requiredPluralCats) {
        if (typeof rule.forms[cat] !== "string" || !rule.forms[cat].trim()) {
          fail(file, `Missing CLDR plural form "${cat}" at patterns[${i}] (${rule.match})`);
        }
      }
    } else if (!rule.replace) {
      fail(file, `Pattern missing both replace and forms at patterns[${i}]`);
    }

    if (code === "ko") {
      const texts = [rule.replace, ...Object.values(rule.forms || {})].filter(Boolean);
      for (const t of texts) {
        for (const { re: bad, msg } of KO_FORBIDDEN_TERMS) {
          if (bad.test(t)) {
            fail(file, `Glossary violation in patterns[${i}] (${msg}): "${t}"`);
          }
        }
      }
    }

    const sample = SHADOW_SAMPLES[rule.match];
    if (sample) {
      for (let j = 0; j < compiled.length; j++) {
        if (compiled[j].re.test(sample)) {
          fail(
            file,
            `Pattern shadowing: patterns[${j}] (${compiled[j].match}) shadows patterns[${i}] (${rule.match}) on sample "${sample}"`,
          );
        }
      }
    }
    compiled.push({ match: rule.match, re });
  }
}

console.log(`Locale lint complete (${files.length} locale(s)): ${errors} error(s), ${warnings} warning(s).`);
if (errors > 0) process.exit(1);
