import type { RuntimeAPIs } from '@openchamber/ui/lib/api/types';
import { createDesktopClipboardAPI, createDesktopThemeFileAPI } from '@openchamber/ui/lib/desktop';
import {
  createRuntimeUrlResolver,
  getRuntimeUrlResolver,
  setRuntimeUrlResolver,
  type RuntimeUrlResolver,
} from '@openchamber/ui/lib/runtime-url';
import { useDirectoryStore } from '@openchamber/ui/stores/useDirectoryStore';
import { createWebTerminalAPI } from './terminal';
import { createWebGitAPI } from './git';
import { createRuntimeFilesAPI, type SaveFileDownload } from './runtime-files';
import { downloadRuntimeFile, type BrowserFileDownloadDelivery } from './file-download';
import { createWebSettingsAPI } from './settings';
import { createWebPermissionsAPI } from './permissions';
import { createWebNotificationsAPI } from './notifications';
import { createWebPushAPI } from './push';
import { createWebTrackerAPI } from './trackers';
import { createWebClientAuthAPI } from './clientAuth';
import { createWebSourceControlAPI } from './source-control';

export interface WebAPIsOptions {
  urls?: RuntimeUrlResolver;
  saveFileDownload?: SaveFileDownload;
  browserFileDownload?: BrowserFileDownloadDelivery;
}

const createActiveRuntimeUrlResolver = (): RuntimeUrlResolver => ({
  api: (...args) => getRuntimeUrlResolver().api(...args),
  authenticatedAsset: (...args) => getRuntimeUrlResolver().authenticatedAsset(...args),
  assetWithUrlToken: (...args) => getRuntimeUrlResolver().assetWithUrlToken(...args),
  auth: (...args) => getRuntimeUrlResolver().auth(...args),
  health: (...args) => getRuntimeUrlResolver().health(...args),
  rawFile: (...args) => getRuntimeUrlResolver().rawFile(...args),
  sse: (...args) => getRuntimeUrlResolver().sse(...args),
  websocket: (...args) => getRuntimeUrlResolver().websocket(...args),
});

export const createWebAPIs = (options: WebAPIsOptions = {}, createFilesAPI = createRuntimeFilesAPI): RuntimeAPIs => {
  const urls = options.urls ?? createRuntimeUrlResolver();
  setRuntimeUrlResolver(urls);
  const activeUrls = createActiveRuntimeUrlResolver();

  return {
    clipboard: createDesktopClipboardAPI(),
    themeFiles: createDesktopThemeFileAPI(),
  runtime: { platform: 'web', isDesktop: false, isVSCode: false, label: 'web' },
  terminal: createWebTerminalAPI(),
  git: createWebGitAPI(),
  files: createFilesAPI({
    urls: activeUrls,
    getDirectory: () => useDirectoryStore.getState().currentDirectory,
    saveFileDownload: options.saveFileDownload,
    downloadRuntimeFile: options.browserFileDownload
      ? (target, readOptions, transfer, deps) => downloadRuntimeFile(target, readOptions, transfer, deps, options.browserFileDownload)
      : undefined,
  }),
  settings: createWebSettingsAPI(),
  permissions: createWebPermissionsAPI(),
  notifications: createWebNotificationsAPI(),
  sourceControl: createWebSourceControlAPI(),
  trackers: createWebTrackerAPI(),
  push: createWebPushAPI(),
  clientAuth: createWebClientAuthAPI(),
  };
};
