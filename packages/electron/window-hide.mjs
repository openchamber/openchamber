const requests = new WeakMap();
const visibilityListeners = new WeakMap();

const notifyVisibility = (browserWindow, event) => {
  const listeners = visibilityListeners.get(browserWindow);
  if (!listeners) return;
  for (const listener of [...listeners]) {
    listener(event);
  }
};

export const onWindowVisibility = (browserWindow, listener) => {
  if (!browserWindow || typeof listener !== 'function') return () => {};
  let listeners = visibilityListeners.get(browserWindow);
  if (!listeners) {
    listeners = new Set();
    visibilityListeners.set(browserWindow, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) visibilityListeners.delete(browserWindow);
  };
};

export const isWindowHidePending = (browserWindow) => requests.get(browserWindow)?.hidden === true;

export const hideWindow = (browserWindow, platform = process.platform, { restoreFullScreen = true } = {}) => {
  if (!browserWindow || browserWindow.isDestroyed()) return;
  if (platform !== 'darwin') {
    browserWindow.hide();
    notifyVisibility(browserWindow, 'hide');
    return;
  }
  const previous = requests.get(browserWindow);
  if (previous) {
    previous.hidden = true;
    previous.restoreFullScreen &&= restoreFullScreen;
    return;
  }
  const request = {
    hidden: true,
    restoreFullScreen,
    wasFullScreen: browserWindow.isFullScreen(),
    exiting: false,
  };
  const cleanup = () => {
    browserWindow.removeListener('enter-full-screen', onEnter);
    browserWindow.removeListener('leave-full-screen', onLeave);
    browserWindow.removeListener('closed', cleanup);
    requests.delete(browserWindow);
  };
  const exitFullScreen = () => {
    request.wasFullScreen = true;
    request.exiting = true;
    browserWindow.setFullScreen(false);
  };
  const onEnter = () => {
    if (browserWindow.isDestroyed()) cleanup();
    else if (request.hidden) exitFullScreen();
    else if (!request.exiting) cleanup();
  };
  const onLeave = () => {
    request.exiting = false;
    if (browserWindow.isDestroyed()) {
      cleanup();
    } else if (request.hidden) {
      browserWindow.hide();
      notifyVisibility(browserWindow, 'hide');
    } else {
      cleanup();
      if (request.restoreFullScreen && request.wasFullScreen) browserWindow.setFullScreen(true);
    }
  };
  request.show = () => {
    request.hidden = false;
    if (!request.exiting) {
      cleanup();
      return request.restoreFullScreen && request.wasFullScreen && !browserWindow.isFullScreen();
    }
    return false;
  };
  requests.set(browserWindow, request);
  browserWindow.on('enter-full-screen', onEnter);
  browserWindow.on('leave-full-screen', onLeave);
  browserWindow.once('closed', cleanup);
  if (request.wasFullScreen) exitFullScreen();
  else {
    browserWindow.hide();
    notifyVisibility(browserWindow, 'hide');
  }
};

export const showWindow = (browserWindow) => {
  if (!browserWindow || browserWindow.isDestroyed()) return;
  const restoreFullScreen = requests.get(browserWindow)?.show();
  browserWindow.show();
  notifyVisibility(browserWindow, 'show');
  if (restoreFullScreen) browserWindow.setFullScreen(true);
};
