const { contextBridge } = require('electron');

contextBridge.executeInMainWorld({
  func: () => {
    try {
      if (!window.chrome || !(window.chrome instanceof Object)) {
        Object.defineProperty(window, 'chrome', {
          value: { app: { isInstalled: false } },
          configurable: true,
        });
      } else if (!window.chrome.app) {
        window.chrome.app = { isInstalled: false };
      }
    } catch {
      // external: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/defineProperty A page can make window.chrome non-extensible or non-configurable.
    }
  },
});
