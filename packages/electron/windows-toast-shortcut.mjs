import path from 'node:path';

export const TOAST_ACTIVATOR_CLSID = '{1AE2E9B7-83AB-4C8D-904B-E8187E5544E9}';

export const startMenuShortcutPath = (appDataDir, productName) => path.win32.join(
  appDataDir, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${productName}.lnk`,
);

export const ensureToastActivatorShortcut = ({ shell, shortcutPath, appUserModelId, log }) => {
  let details;
  try {
    details = shell.readShortcutLink(shortcutPath);
  } catch {
    return false;
  }
  if (details.toastActivatorClsid?.toUpperCase() === TOAST_ACTIVATOR_CLSID) return false;
  const written = shell.writeShortcutLink(shortcutPath, 'update', { toastActivatorClsid: TOAST_ACTIVATOR_CLSID, appUserModelId });
  if (!written) log.warn('[electron] could not mark the Start menu shortcut for notifications that stay in Action Center');
  return written;
};
