import { createRequire } from 'node:module';
import path from 'node:path';

const loadAddon = createRequire(import.meta.url);
const empty = new Int32Array();

export function setMacWindowAppearance(win, directory, source, log) {
  try {
    const addon = loadAddon(path.join(directory, 'mac-vibrancy.node'));
    addon.setAppearance(win.getNativeWindowHandle(), source === 'system' ? 0 : source === 'light' ? 1 : 2);
  } catch (error) {
    log.warn('[electron] Using system window appearance:', error.message);
  }
}

export function backdropStrips(layout, [width, height], zoom) {
  if (!Array.isArray(layout) || layout.length < 7 || layout.length > 22 || (layout.length - 2) % 5 ||
      !layout.every(Number.isFinite) || Math.abs(layout[0] * zoom - width) > 1 ||
      Math.abs(layout[1] * zoom - height) > 1) return null;
  const cards = [];
  const edges = new Set([0, width]);
  for (let i = 2; i < layout.length; i += 5) {
    const [x, y, right, bottom, radius] = layout.slice(i, i + 5).map(value => value * zoom);
    if (radius < 0) return null;
    const l = Math.max(0, Math.ceil(x));
    const r = Math.min(width, Math.floor(right));
    const t = Math.max(0, Math.ceil(y + radius));
    const b = Math.min(height, Math.floor(bottom - radius));
    if (l >= r || t >= b) continue;
    cards.push({ l, r, t, b });
    edges.add(l);
    edges.add(r);
  }
  if (!cards.length) return null;
  cards.sort((a, b) => a.t - b.t);
  const xs = [...edges].sort((a, b) => a - b);
  const strips = [];
  for (let i = 1; i < xs.length; i++) {
    const x = xs[i - 1];
    const end = xs[i];
    let y = 0;
    const gap = (bottom) => {
      if (bottom <= y) return;
      const prev = strips.find(s => s[0] + s[2] === x && s[1] === y && s[3] === bottom - y);
      if (prev) prev[2] += end - x;
      else strips.push([x, y, end - x, bottom - y]);
    };
    for (const card of cards) {
      if (card.l >= end || card.r <= x) continue;
      gap(card.t);
      y = Math.max(y, card.b);
    }
    gap(height);
  }
  return strips.length && strips.length <= 16 ? new Int32Array(strips.flat()) : null;
}

export function attachMacVibrancy(win, directory, isLocalSender, log, enabled = true) {
  if (process.platform !== 'darwin') return;
  return createMacVibrancy(win, () => loadAddon(path.join(directory, 'mac-vibrancy.node')), isLocalSender, log, enabled);
}

export function createMacVibrancy(win, load, isLocalSender, log, enabled = true) {
  const contents = win.webContents;
  let update;
  let split = false;
  let layout;
  let timer;
  let failed = false;
  const reset = () => {
    clearTimeout(timer);
    if (!split || win.isDestroyed()) return;
    if (enabled) win.setVibrancy('sidebar');
    update(win.getNativeWindowHandle(), empty);
    split = false;
  };
  const settle = () => {
    if (!layout || failed || win.isDestroyed() || !win.isVisible() || win.isMinimized() ||
        contents.isDestroyed() || !isLocalSender(contents)) return;
    const strips = backdropStrips(layout, win.getContentSize(), contents.getZoomFactor());
    if (!strips) return;
    try {
      update ??= load();
      if (!update(win.getNativeWindowHandle(), strips)) return;
      split = true;
      win.setVibrancy(null);
    } catch (error) {
      failed = true;
      reset();
      log.warn('[electron] Using full-window vibrancy:', error.message);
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
    layout = Array.isArray(next) && next.length <= 22 ? next : null;
    schedule();
  });
  contents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) invalidate();
  });
  contents.on('render-process-gone', invalidate);
  for (const event of ['hide', 'minimize', 'will-resize']) win.on(event, reset);
  for (const event of ['show', 'restore', 'resize', 'enter-full-screen', 'leave-full-screen']) win.on(event, schedule);
  win.once('closed', () => clearTimeout(timer));
  return (next) => {
    if (enabled === next) return;
    enabled = next;
    invalidate();
    if (enabled) win.setBackgroundColor('#00000000');
    win.setVibrancy(enabled ? 'sidebar' : null);
  };
}
