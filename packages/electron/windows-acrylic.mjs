import os from 'node:os';

export const supportsAcrylic = () => process.platform === 'win32' && Number(os.release().split('.')[2]) >= 22621;

export function chatBacking(layout, bounds, zoom) {
  if (!Array.isArray(layout) || layout.length !== 7 || !layout.every(Number.isFinite)) return null;
  const [width, height, left, top, right, bottom, radius] = layout.map(value => value * zoom);
  if (Math.abs(width - bounds.width) > 1 || Math.abs(height - bounds.height) > 1 ||
      left < 0 || top < 0 || right > width || bottom > height || radius < 0) return null;
  const x = Math.ceil(left) + 1;
  const y = Math.ceil(top + radius);
  const w = Math.floor(right) - 1 - x;
  const h = Math.floor(bottom - radius) - y;
  if (w <= 0 || h <= 0 || w * h < width * height / 2) return null;
  return { x: bounds.x + x, y: bounds.y + y, width: w, height: h };
}

export function attachWindowsAcrylic(win, { BaseWindow, isLocalSender, log }, enabled = true) {
  const contents = win.webContents;
  if (!supportsAcrylic()) return;
  let glass;
  let backing;
  let timer;
  let layout;
  let failed = false;
  const reset = () => {
    clearTimeout(timer);
    if (!glass) return;
    const layers = [backing, glass];
    glass = backing = undefined;
    if (enabled && !win.isDestroyed()) win.setBackgroundMaterial('acrylic');
    for (const layer of layers) if (layer && !layer.isDestroyed()) layer.destroy();
  };
  const settle = () => {
    if (failed || !layout || win.isDestroyed() || !win.isVisible() || !win.isFocused() ||
        win.isMinimized() || win.isFullScreen() || win.isAlwaysOnTop() ||
        contents.isDestroyed() || !isLocalSender(contents)) return;
    const bounds = win.getContentBounds();
    const card = chatBacking(layout, bounds, contents.getZoomFactor());
    if (!card) return;
    const options = { show: false, frame: false, thickFrame: false, hasShadow: false, focusable: false, skipTaskbar: true };
    try {
      glass = new BaseWindow({ ...options, backgroundMaterial: 'acrylic', backgroundColor: '#00000000' });
      backing = new BaseWindow({ ...options, roundedCorners: false, backgroundColor: '#000000' });
      glass.setBounds(bounds);
      backing.setContentBounds(card);
      glass.showInactive();
      backing.showInactive();
      backing.moveAbove(glass.getMediaSourceId());
      win.moveAbove(backing.getMediaSourceId());
      win.setBackgroundMaterial('none');
      win.setBackgroundColor('#00000000');
    } catch (error) {
      failed = true;
      reset();
      log.warn('[electron] Using full-window Acrylic:', error.message);
    }
  };
  const schedule = () => {
    reset();
    if (enabled && layout && !failed) timer = setTimeout(settle, 100);
  };
  const invalidate = () => {
    layout = null;
    reset();
  };
  contents.ipc.on('openchamber:backdrop-layout', (event, next) => {
    if (!enabled || failed || event.senderFrame !== contents.mainFrame || !isLocalSender(contents)) return;
    layout = Array.isArray(next) && next.length === 7 ? next : null;
    schedule();
  });
  contents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) invalidate();
  });
  contents.on('render-process-gone', invalidate);
  for (const event of ['blur', 'hide', 'minimize', 'will-move', 'will-resize', 'enter-full-screen']) win.on(event, reset);
  for (const event of ['focus', 'show', 'restore', 'move', 'resize', 'always-on-top-changed', 'leave-full-screen']) win.on(event, schedule);
  win.once('closed', invalidate);
  return (next) => {
    if (enabled === next) return;
    enabled = next;
    invalidate();
    win.setBackgroundMaterial(enabled ? 'acrylic' : 'none');
    if (enabled) win.setBackgroundColor('#00000000');
  };
}
