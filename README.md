# Buzz Languages (`replex.buzz-i18n`)

Worldwide multilingual UI localization plugin for [Buzz Desktop](https://github.com/block/buzz-app) — **38 languages** (37 localized packs + original English), **7,646 UI strings** + **86 dynamic CLDR patterns** per language (**282,902+ audited translations**).

## Highlights
- **Zero-blindspot TypeScript AST coverage**: Every UI label, menu, dialog, toast, error, settings paragraph, bundled plugin manifest, and bundled plugin intro across Buzz Desktop `v1.0.19`.
- **Global SW i18n standards**:
  - BCP 47 locale matching with `Intl.Locale.maximize()` (`zh-TW` → `zh-Hant`, `zh-CN` → `zh-Hans`, etc.)
  - Full CLDR `Intl.PluralRules` support (including 6-form Arabic, 4-form Russian/Ukrainian/Polish/Czech, 3-form Hebrew/Romanian, and Korean automatic particle/josa resolution)
  - Full **RTL (`dir="rtl"`) + Unicode Bidi isolation** for Arabic, Hebrew, Persian, and Urdu
- **Strict safe-zone & React/IME protection**: Never modifies chat message payloads (`[data-message-payload]`), usernames, channel names, read-only Canvas/Docs (`.ProseMirror`), code blocks, or active IME compositions. Uses `WeakRef` tracking for zero memory leaks over 24/7 sessions and restores original English cleanly on disable.
- **Fast hybrid delivery**: `plugin.js` stays compact (~780 KiB, well under `block/buzz-plugins`'s 3 MiB limit). Additional language packs download on demand from `raw.githubusercontent.com` on first selection and cache locally for instant offline startup.

## Supported Languages (38 total)
| Region | Languages (BCP 47) |
| --- | --- |
| **Base** | English (`en`) |
| **East Asia** | 한국어 (`ko-KR`), 日本語 (`ja-JP`), 简体中文 (`zh-CN`), 繁體中文 (`zh-TW`) |
| **Southeast Asia** | Tiếng Việt (`vi-VN`), ไทย (`th-TH`), Bahasa Indonesia (`id-ID`), Bahasa Melayu (`ms-MY`), Filipino (`fil-PH`) |
| **South Asia** | हिन्दी (`hi-IN`), বাংলা (`bn-BD`), தமிழ் (`ta-IN`), اردو (`ur-PK`, **RTL**) |
| **Middle East (RTL)** | العربية (`ar-SA`, **RTL** · 6-form CLDR), עברית (`he-IL`, **RTL**), فارسی (`fa-IR`, **RTL**) |
| **Western & Southern Europe / Americas** | Español (`es-ES`), Español Latinoamérica (`es-419`), Français (`fr-FR`), Deutsch (`de-DE`), Português Brasil (`pt-BR`), Português Portugal (`pt-PT`), Italiano (`it-IT`), Nederlands (`nl-NL`), Català (`ca-ES`) |
| **Nordic** | Svenska (`sv-SE`), Dansk (`da-DK`), Norsk Bokmål (`nb-NO`), Suomi (`fi-FI`) |
| **Central & Eastern Europe** | Русский (`ru-RU`), Українська (`uk-UA`), Polski (`pl-PL`), Türkçe (`tr-TR`), Čeština (`cs-CZ`), Magyar (`hu-HU`), Română (`ro-RO`), Ελληνικά (`el-GR`) |

## Install in Buzz Desktop

### Option 1: Community Marketplace (Recommended)
1. Open **Settings** (`⌘,`) → **Plugins** → **Community Marketplace**
2. Search for **Buzz Languages** and click **Install**
3. Choose any language under **Settings → Buzz → Language** (or leave on **Auto-detect**)

### Option 2: Install from Git
1. Open **Settings** (`⌘,`) → **Plugins** → **Manage plugins**
2. Click **Add** → **Add from Git**
3. Enter `https://github.com/replex-me/buzz-i18n` → **Find plugins** → **Install plugin**
4. Choose any language under **Settings → Buzz → Language** (or leave on **Auto-detect**)

## Development & Verification
```sh
npm run check   # Runs lint-locales.mjs + build.mjs + full test suite
```

## License
Apache-2.0
