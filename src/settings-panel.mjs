// Native Buzz Settings -> Buzz -> Language card (classic React.createElement, self-localized).

const DEFAULT_UI = {
  heading: "Buzz Languages",
  subtitle: "Translates Buzz UI chrome in real time while leaving chat messages, usernames, channel names, and code untouched.",
  displayLanguage: "Display language",
  activeLabel: "Active: {name} ({code})",
  activeOriginal: "Active: English (Original)",
  autoOption: "Auto-detect (System)",
  englishOption: "English (Original)",
  enableLabel: "Enable translation",
  statusEnabled: "Enabled · {count} UI elements translated on this view",
  statusDisabled: "Disabled · Restored to original English",
  turnOff: "Turn off",
  turnOn: "Turn on",
  contribTitle: "Translator helper",
  contribDesc: "Extract untranslated English UI strings from the current view as JSON.",
  copyMissing: "Copy missing strings",
  copiedMsg: "Copied {count} untranslated strings to clipboard.",
  noneMissingMsg: "No untranslated UI strings detected on this view.",
  copyFailedMsg: "Found {count} untranslated strings (clipboard unavailable).",
};

function fmt(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : ""));
}

export function createSettingsPanel(React, controller) {
  return function LanguageSettingsPanel() {
    const [state, setState] = React.useState(() => controller.getState());
    const [copiedNote, setCopiedNote] = React.useState("");

    React.useEffect(() => controller.subscribe(() => setState(controller.getState())), []);

    const locales = controller.listLocales();
    const activeMeta = controller.getActiveMeta();
    const ui = { ...DEFAULT_UI, ...(controller.getActiveUi() || {}) };

    const formatCount = (n) => {
      try {
        return new Intl.NumberFormat(activeMeta?.bcp47 || "en").format(n);
      } catch {
        return String(n);
      }
    };

    const handleLocaleChange = (e) => {
      setCopiedNote("");
      controller.setSelection(e.target.value);
    };

    const handleToggle = () => {
      setCopiedNote("");
      controller.setEnabled(!state.enabled);
    };

    const handleCopyMissing = async () => {
      const missing = controller.collectUntranslated();
      if (missing.length === 0) {
        setCopiedNote(ui.noneMissingMsg);
        return;
      }
      const skeleton = Object.fromEntries(missing.map((s) => [s, ""]));
      const text = JSON.stringify(skeleton, null, 2);
      const ok = await controller.copyText(text);
      setCopiedNote(
        fmt(ok ? ui.copiedMsg : ui.copyFailedMsg, { count: formatCount(missing.length) }),
      );
    };

    const cardStyle = {
      display: "flex",
      flexDirection: "column",
      gap: "16px",
      padding: "16px",
      maxWidth: "560px",
    };

    const rowStyle = {
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: "12px",
      padding: "12px",
      borderRadius: "8px",
      border: "1px solid var(--border-subtle, rgba(128,128,128,0.25))",
    };

    const selectStyle = {
      padding: "6px 10px",
      borderRadius: "6px",
      border: "1px solid var(--border-default, rgba(128,128,128,0.35))",
      background: "var(--surface-primary, transparent)",
      color: "inherit",
      fontSize: "14px",
    };

    const btnStyle = {
      padding: "6px 12px",
      borderRadius: "6px",
      border: "1px solid var(--border-default, rgba(128,128,128,0.35))",
      background: "transparent",
      color: "inherit",
      cursor: "pointer",
      fontSize: "13px",
    };

    return React.createElement(
      "section",
      { style: cardStyle, "data-buzz-i18n-ignore": "true" },
      React.createElement(
        "div",
        null,
        React.createElement("h2", { style: { margin: "0 0 4px 0", fontSize: "18px" } }, ui.heading),
        React.createElement(
          "p",
          { style: { margin: 0, opacity: 0.75, fontSize: "13px" } },
          ui.subtitle,
        ),
      ),
      React.createElement(
        "div",
        { style: rowStyle },
        React.createElement(
          "div",
          null,
          React.createElement("div", { style: { fontWeight: 600, fontSize: "14px" } }, ui.displayLanguage),
          React.createElement(
            "div",
            { style: { opacity: 0.7, fontSize: "12px", marginTop: "2px" } },
            state.loadingCode
              ? `Downloading ${state.loadingCode}…`
              : state.loadError
                ? `Failed to load language pack (${state.loadError})`
                : activeMeta
                  ? fmt(ui.activeLabel, { name: activeMeta.nativeName, code: activeMeta.bcp47 })
                  : ui.activeOriginal,
          ),
        ),
        React.createElement(
          "select",
          {
            value: state.selection,
            onChange: handleLocaleChange,
            style: selectStyle,
            "aria-label": ui.displayLanguage,
          },
          React.createElement("option", { value: "auto" }, ui.autoOption),
          React.createElement("option", { value: "en" }, ui.englishOption),
          ...locales.map((loc) =>
            React.createElement(
              "option",
              { key: loc.code, value: loc.code },
              `${loc.nativeName} (${loc.englishName})`,
            ),
          ),
        ),
      ),
      React.createElement(
        "div",
        { style: rowStyle },
        React.createElement(
          "div",
          null,
          React.createElement("div", { style: { fontWeight: 600, fontSize: "14px" } }, ui.enableLabel),
          React.createElement(
            "div",
            { style: { opacity: 0.7, fontSize: "12px", marginTop: "2px" } },
            state.enabled
              ? fmt(ui.statusEnabled, { count: formatCount(state.translatedCount) })
              : ui.statusDisabled,
          ),
        ),
        React.createElement(
          "button",
          { type: "button", onClick: handleToggle, style: btnStyle },
          state.enabled ? ui.turnOff : ui.turnOn,
        ),
      ),
      React.createElement(
        "div",
        { style: rowStyle },
        React.createElement(
          "div",
          null,
          React.createElement("div", { style: { fontWeight: 600, fontSize: "14px" } }, ui.contribTitle),
          React.createElement(
            "div",
            { style: { opacity: 0.7, fontSize: "12px", marginTop: "2px" } },
            copiedNote || ui.contribDesc,
          ),
        ),
        React.createElement(
          "button",
          { type: "button", onClick: handleCopyMissing, style: btnStyle },
          ui.copyMissing,
        ),
      ),
    );
  };
}
