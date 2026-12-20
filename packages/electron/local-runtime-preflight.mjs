import { createHash } from 'node:crypto';

export const desktopManagedProcessRegistryId = (app) => {
  const installation = process.platform === 'linux' && app.isPackaged ? process.env.APPIMAGE || process.execPath : process.execPath;
  return createHash('sha256').update(JSON.stringify([installation, app.getPath('userData')])).digest('hex');
};

export const createLocalRuntimePreflight = ({ getWebRequest, issueToken, isPortFree, pickUnusedPort, defaultPort, ipcMain = null, isMainWindowSender = () => false }) => {
  let token = null;
  let owned = false;
  let portProbe = Promise.resolve();
  let releaseRequests = null;
  let endHold = () => {};
  let heldOrigin = null;
  let closed = false;
  let contentReady = () => {};
  const contentShown = new Promise((resolve) => {
    contentReady = resolve;
  });
  ipcMain?.on('openchamber:startup-content-ready', (event) => {
    if (isMainWindowSender(event.sender)) contentReady();
  });

  const ownToken = () => {
    token ??= issueToken();
    return token;
  };

  const choosePort = async (storedPort, bindHost) => {
    await portProbe;
    for (const candidate of [storedPort, defaultPort]) {
      if (Number.isFinite(candidate) && candidate > 0 && await isPortFree(candidate, bindHost)) return candidate;
    }
    return pickUnusedPort(bindHost);
  };

  const holdRequests = (origin) => {
    if (closed) return;
    heldOrigin = origin;
    const webRequest = getWebRequest();
    let settle = () => {};
    const verdict = new Promise((resolve) => {
      settle = resolve;
    });
    webRequest.onBeforeRequest({ urls: [`${origin}/*`, `${origin.replace(/^http/, 'ws')}/*`] }, (_details, callback) => {
      void verdict.then((allow) => callback(allow ? {} : { cancel: true }));
    });
    endHold = () => {
      endHold = () => {};
      void verdict.then(() => webRequest.onBeforeRequest(null));
    };
    releaseRequests = (allow) => {
      settle(allow);
      if (allow) endHold();
    };
  };

  return {
    ownToken,
    afterStartupContent: (loaded, { afterLoadMs, capMs }) => {
      if (!loaded) return Promise.resolve();
      const timers = [];
      const after = (ms) => new Promise((resolve) => {
        timers.push(setTimeout(resolve, ms));
      });
      const settledLoad = loaded.catch(() => {});
      return Promise.race([contentShown, settledLoad.then(() => after(afterLoadMs)), after(capMs)])
        .finally(() => timers.forEach(clearTimeout));
    },
    markServerOwned: () => {
      owned = true;
    },
    tokenFor: (storedToken) => (owned ? ownToken() : storedToken),
    choosePort,
    predictOrigin: (storedPort, bindHost, buildUrl, { storedPortServedByUs = false } = {}) => {
      const ours = storedPortServedByUs && Number.isFinite(storedPort) && storedPort > 0;
      const probe = ours ? Promise.resolve(storedPort) : choosePort(storedPort, bindHost);
      portProbe = probe.then(() => {}, () => {});
      return probe.then((port) => {
        const origin = new URL(buildUrl(port)).origin;
        holdRequests(origin);
        return origin;
      });
    },
    endHold: () => endHold(),
    releaseRequests: (serverOrigin) => {
      closed = true;
      releaseRequests?.(serverOrigin !== null && serverOrigin === heldOrigin);
      releaseRequests = null;
    },
  };
};
