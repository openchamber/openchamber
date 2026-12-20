import os from 'node:os';

export const supportsAcrylic = () => process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621;

export function attachWindowsAcrylic(win, enabled = true) {
  return (next) => {
    if (enabled === next || win.isDestroyed()) return;
    enabled = next;
    win.setBackgroundMaterial(enabled ? 'acrylic' : 'none');
    if (enabled) win.setBackgroundColor('#00000000');
  };
}
