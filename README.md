# Buzz Languages (`replex.buzz-i18n`)

Multilingual UI localization plugin for [Buzz Desktop](https://github.com/block/buzz-app), built on BCP 47 locale resolution, CLDR `Intl.PluralRules`, RTL Bidi isolation, and a zero-permission, reversible DOM translation engine.

## Highlights
- **Full Buzz v1.0.x UI coverage** (5,690+ UI strings + 78 parameterized dynamic patterns across channels, messages, threads, agents, settings, plugins, workflows, huddles, canvas, docs, and bundled plugins)
- **Strict safe-zone protection**: Only translates Buzz UI chrome (navigation, settings, buttons, menus, tooltips, placeholders, timestamps). Never alters chat message bodies, usernames, channel names, read-only Canvas/Docs, or code blocks.
- **Instant & reversible**: Switch languages or return to original English anytime under **Settings → Buzz → Language**.
- **Zero host permissions (`tier: low`)**: No network calls, no filesystem access, no external processes.
- **Currently included**: Korean (`ko-KR`, v0.3.1), with Japanese (`ja`), Simplified Chinese (`zh-Hans`), Traditional Chinese (`zh-Hant`), Spanish (`es`), French (`fr`), German (`de`), and Arabic (`ar`, RTL + 6-form CLDR plurals) rolling out next.

## Install in Buzz Desktop
1. Open **Settings** (`⌘,`) → **Plugins** → **Manage plugins**
2. Click **Add** → **Add from Git**
3. Enter `https://github.com/replex-me/buzz-i18n` → **Find plugins** → **Install plugin**
4. Switch languages anytime under **Settings → Buzz → Language**

## Contributing a Language
1. Copy `src/locales/ko.json` to `src/locales/<bcp47-code>.json`
2. Translate `ui`, `exact`, and `patterns` (with all required CLDR plural forms for your locale)
3. Run `npm run check` (`lint` + `build` + `test`) and open a PR!

## License
Apache-2.0
