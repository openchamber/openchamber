const requests = new WeakMap();

const windowVisibilityChangedByApp = Symbol('windowVisibilityChangedByApp');

export const isWindowHidePending = (browserWindow) => requests.get(browserWindow)?.hidden === true;

export const hideWindow = (browserWindow, platform = process.platform, { restoreFullScreen = true } = {}) => {
  if (!browserWindow || browserWindow.isDestroyed()) return;
  if (platform !== 'darwin') {
    browserWindow.hide();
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
  const hide = () => {
    browserWindow.hide();
    browserWindow.emit(windowVisibilityChangedByApp, false);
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
      hide();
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
  else hide();
};

export const showWindow = (browserWindow) => {
  if (!browserWindow || browserWindow.isDestroyed()) return;
  const request = requests.get(browserWindow);
  const wasHiddenByApp = request?.hidden === true;
  const restoreFullScreen = request?.show();
  browserWindow.show();
  if (wasHiddenByApp) browserWindow.emit(windowVisibilityChangedByApp, true);
  if (restoreFullScreen) browserWindow.setFullScreen(true);
};

export const followWindowVisibility = (owner, panel, platform = process.platform) => {
  const isMac = platform === 'darwin';
  const hide = () => {
    if (!panel.isDestroyed() && (!isMac || panel.isVisible())) panel.hide();
  };
  const show = () => {
    if (isMac && (owner.isMinimized() || isWindowHidePending(owner))) return;
    if (!panel.isDestroyed() && !panel.isVisible()) panel.showInactive();
  };
  const onHide = () => {
    if (isMac && owner.isVisible() && !isWindowHidePending(owner)) return;
    hide();
  };
  const onAppVisibilityChange = (visible) => {
    if (visible) show();
    else hide();
  };
  const events = [['hide', onHide], ['show', show]];
  if (isMac) events.push(['minimize', hide], ['restore', show], [windowVisibilityChangedByApp, onAppVisibilityChange]);
  for (const [event, listener] of events) owner.on(event, listener);

  return () => {
    for (const [event, listener] of events) owner.removeListener(event, listener);
  };
};
