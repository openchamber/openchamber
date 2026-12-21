import { pluginPanelI18n } from '../ui/src/lib/i18n/messages/plugin-panel.i18n.ts';

const MAX_TITLE_LENGTH = 120;

const isUnsafeTitleCode = (code) => (
  code <= 0x1f
  || (code >= 0x7f && code <= 0x9f)
  || code === 0x061c
  || code === 0x200e
  || code === 0x200f
  || (code >= 0x202a && code <= 0x202e)
  || (code >= 0x2066 && code <= 0x2069)
);

export const sanitizeUnsavedPageTitle = (value) => {
  if (!value || String(value) !== value) return 'OpenChamber';
  let scrubbed = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    scrubbed += isUnsafeTitleCode(code) ? ' ' : value[index];
  }
  const cleaned = scrubbed
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TITLE_LENGTH)
    .trim();
  return cleaned || 'OpenChamber';
};

const getUnsavedPageDialogStrings = (locale) => {
  const dict = Object.hasOwn(pluginPanelI18n, locale) ? pluginPanelI18n[locale] : pluginPanelI18n.en;
  return {
    title: dict['guestPage.unsaved.title'],
    description: (name) => dict['guestPage.unsaved.description'].replace('{name}', () => name),
    stay: dict['guestPage.unsaved.stay'],
    leave: dict['guestPage.unsaved.leave'],
  };
};

export const createUnsavedPageGuard = ({
  getLocale = () => 'en',
  getWindows = () => [],
  showMessageBoxSync,
  showMessageBox,
  revealWindow,
  log,
}) => {
  const guards = new Map();
  const watched = new WeakSet();

  const pruneDestroyed = () => {
    for (const contents of guards.keys()) {
      if (contents?.isDestroyed?.()) guards.delete(contents);
    }
  };

  const set = (contents, args) => {
    if (!contents || contents.isDestroyed?.()) return;
    if (args?.dirty === true) {
      const title = sanitizeUnsavedPageTitle(args.title);
      const existing = guards.get(contents);
      if (existing && existing.title === title) return;
      guards.set(contents, { title, token: Symbol() });
      if (!watched.has(contents)) {
        watched.add(contents);
        const forget = () => { guards.delete(contents); };
        contents.on?.('did-navigate', forget);
        contents.on?.('render-process-gone', forget);
        contents.on?.('destroyed', forget);
      }
      return;
    }
    guards.delete(contents);
  };

  const clear = (contents) => {
    if (contents) guards.delete(contents);
  };

  const has = (contents) => {
    pruneDestroyed();
    return Boolean(contents && !contents.isDestroyed?.() && guards.has(contents));
  };

  const listDirtyEntries = () => {
    pruneDestroyed();
    const entries = [];
    for (const window of getWindows()) {
      if (!window || window.isDestroyed?.()) continue;
      const contents = window.webContents;
      const guard = contents ? guards.get(contents) : null;
      if (guard) {
        entries.push({ window, contents, title: guard.title, token: guard.token });
      }
    }
    return entries;
  };

  const hasAny = () => listDirtyEntries().length > 0;

  const handleWillPreventUnload = (event, browserWindow, { forceBypass = false } = {}) => {
    if (forceBypass) {
      event.preventDefault();
      return true;
    }
    const contents = !browserWindow || browserWindow.isDestroyed?.() ? null : browserWindow.webContents;
    if (!has(contents)) {
      return false;
    }
    const guard = guards.get(contents);
    const strings = getUnsavedPageDialogStrings(getLocale());
    const response = showMessageBoxSync(browserWindow, {
      type: 'warning',
      title: strings.title,
      message: strings.title,
      detail: strings.description(guard.title),
      buttons: [strings.leave, strings.stay],
      defaultId: 1,
      cancelId: 1,
    });
    if (response === 0) {
      event.preventDefault();
      return true;
    }
    return false;
  };

  const formatQuitPrompt = ({ quitRiskDetail = null, entries = listDirtyEntries() } = {}) => {
    const strings = getUnsavedPageDialogStrings(getLocale());
    const uniqueTitles = [...new Set(entries.map((entry) => entry.title))];
    const names = uniqueTitles.join(', ');
    const unsavedDetail = uniqueTitles.length > 0 ? strings.description(names) : null;
    if (!unsavedDetail) return null;
    return {
      title: strings.title,
      message: strings.title,
      detail: quitRiskDetail ? `${unsavedDetail}\n\n${quitRiskDetail}` : unsavedDetail,
      confirmLabel: strings.leave,
      cancelLabel: strings.stay,
      dirtyWindows: entries.map((entry) => entry.window),
    };
  };

  const confirmUserExit = async ({ state, quitRisk, shouldCheckRisk, isCurrent = () => true }) => {
    if (state.quitConfirmationPending || state.quitInProgress) return false;
    state.quitConfirmationPending = true;
    try {
      if (shouldCheckRisk) await quitRisk.refresh();
      let riskRequired = shouldCheckRisk && quitRisk.requiresConfirmation();
      const confirmedTokens = new Set();

      while (true) {
        const unconfirmed = listDirtyEntries().filter((entry) => !confirmedTokens.has(entry.token));
        const dirtyPrompt = unconfirmed.length > 0
          ? formatQuitPrompt({ quitRiskDetail: riskRequired ? quitRisk.message() : null, entries: unconfirmed })
          : null;
        if (!riskRequired && !dirtyPrompt) {
          if (!isCurrent()) return false;
          for (const [contents, entry] of guards.entries()) {
            if (confirmedTokens.has(entry.token)) guards.delete(contents);
          }
          return true;
        }

        const windows = getWindows().filter((window) => !window.isDestroyed?.());
        const targetWindow = dirtyPrompt?.dirtyWindows?.find((window) => !window.isDestroyed?.() && window.isVisible?.())
          ?? dirtyPrompt?.dirtyWindows?.find((window) => !window.isDestroyed?.())
          ?? windows.find((window) => window.isVisible?.())
          ?? windows.find((window) => !window.isVisible?.());
        if (targetWindow && !targetWindow.isVisible?.()) revealWindow?.(targetWindow);

        const options = dirtyPrompt
          ? { type: 'warning', title: dirtyPrompt.title, message: dirtyPrompt.message, detail: dirtyPrompt.detail, buttons: [dirtyPrompt.confirmLabel, dirtyPrompt.cancelLabel], defaultId: 1, cancelId: 1 }
          : { type: 'warning', title: 'Quit OpenChamber?', message: 'Quit OpenChamber?', detail: quitRisk.message(), buttons: ['Quit', 'Cancel'], defaultId: 1, cancelId: 1 };
        const result = await showMessageBox(targetWindow && !targetWindow.isDestroyed?.() ? targetWindow : null, options);
        if (result.response !== 0) return false;

        riskRequired = false;
        for (const entry of unconfirmed) confirmedTokens.add(entry.token);
      }
    } catch (error) {
      log?.warn?.('[electron] quit confirmation dialog failed:', error);
      return false;
    } finally {
      state.quitConfirmationPending = false;
    }
  };

  return {
    set,
    clear,
    has,
    hasAny,
    listDirtyEntries,
    handleWillPreventUnload,
    formatQuitPrompt,
    confirmUserExit,
  };
};
