
import { app, BrowserWindow, nativeTheme, protocol, screen } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createShellEnvironmentLoader } from './shell-environment.mjs';
import { savedWindowBoundsAreNormal } from './window-state.mjs';
import { isSplashColor } from './remote-page-policy.mjs';
import { shouldUseLinuxTransparency } from './linux-window-transparency.mjs';
import { NO_WINDOW_BLUR, connectWindowBlur, linuxTransparencyPreference, resolveWindowBlurHelper } from './linux-window-blur.mjs';
import { clearWindowBlurStart, markWindowBlurStarted, reportWindowBlur, startWindowBlur } from './linux-window-blur-start.mjs';
import { supportsAcrylic } from './windows-acrylic.mjs';
import { macTrafficLightPosition, macosMajorVersion } from './macos-titlebar.mjs';
import { clearAppImageArgv0FromProcessEnv } from '@openchamber/web/server/lib/inherited-env.js';
import { WINDOWS_REGISTRY_PATH_KEYS, expandWindowsEnvReferences, parseWindowsRegistryPath, windowsRegistryPathQuery } from '@openchamber/web/server/lib/opencode/windows-registry-path.js';
import { parseJsonFileText } from '@openchamber/web/server/lib/shared/json-values.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const isDev = process.env.OPENCHAMBER_ELECTRON_DEV === '1' || !app.isPackaged;

export const DEEP_LINK_PROTOCOL = 'openchamber';
export const UI_PROTOCOL = 'openchamber-ui';
const PACKAGED_APP_USER_MODEL_ID = 'dev.openchamber.desktop';
const DEV_APP_USER_MODEL_ID = 'dev.openchamber.desktop.dev';
export const APP_USER_MODEL_ID = app.isPackaged ? PACKAGED_APP_USER_MODEL_ID : DEV_APP_USER_MODEL_ID;
export const BACKGROUND_START_ARG = '--background';

export const getLoginItemOptions = () => {
  if (process.platform === 'win32') {
    return {
      path: process.execPath,
      args: [BACKGROUND_START_ARG],
      name: APP_USER_MODEL_ID,
    };
  }
  return {};
};

export const readLoginItemSettings = () => {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return null;
  try {
    return app.getLoginItemSettings(getLoginItemOptions());
  } catch {
    return null;
  }
};

export const shouldStartInBackground = (loginItemSettings = readLoginItemSettings()) => {
  return (
    process.argv.includes(BACKGROUND_START_ARG) ||
    loginItemSettings?.wasOpenedAtLogin === true
  );
};

export const startupStartedAt = performance.now();

const pendingStartupMarks = [];
let startupMarkSink = null;
export const recordEarlyStartupMark = (phase, details = {}) => {
  const mark = {
    phase,
    at: Date.now(),
    totalDurationMs: Math.max(0, performance.now() - startupStartedAt),
    ...details,
  };
  if (startupMarkSink) startupMarkSink(mark);
  else pendingStartupMarks.push(mark);
};
export const installStartupMarkSink = (sink) => {
  startupMarkSink = sink;
  for (const mark of pendingStartupMarks.splice(0)) sink(mark);
};

export const MIN_WINDOW_WIDTH = 800;
export const MIN_WINDOW_HEIGHT = 520;
const MIN_RESTORE_WINDOW_WIDTH = 900;
const MIN_RESTORE_WINDOW_HEIGHT = 560;
const DEFAULT_WINDOW_WIDTH = 1280;
const DEFAULT_WINDOW_HEIGHT = 800;

export const settingsFilePath = () => {
  if (typeof process.env.OPENCHAMBER_DATA_DIR === 'string' && process.env.OPENCHAMBER_DATA_DIR.trim()) {
    return path.join(process.env.OPENCHAMBER_DATA_DIR.trim(), 'settings.json');
  }
  return path.join(os.homedir(), '.config', app.isPackaged ? 'openchamber' : 'openchamber-dev', 'settings.json');
};

const readJsonFile = (filePath) => {
  try {
    return parseJsonFileText(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error && error.code === 'ENOENT') return {};
    console.warn('[electron] failed to read JSON file', filePath, error);
    return {};
  }
};

export const readSettingsRoot = () => {
  const root = readJsonFile(settingsFilePath());
  return root && typeof root === 'object' && !Array.isArray(root) ? root : {};
};

const readPreferencesValues = () => {
  const root = readJsonFile(path.join(path.dirname(settingsFilePath()), 'preferences.json'));
  const fields = root && typeof root === 'object' && root.version === 1 && root.fields && typeof root.fields === 'object'
    ? root.fields
    : {};
  const values = {};
  for (const [key, entry] of Object.entries(fields)) {
    if (!entry || typeof entry !== 'object') continue;
    const own = entry.surfaces && typeof entry.surfaces === 'object' ? entry.surfaces.desktop : undefined;
    if (own && typeof own === 'object' && 'value' in own) {
      values[key] = own.value;
    } else if ('value' in entry) {
      values[key] = entry.value;
    }
  }
  return values;
};

export const readThemeSource = () => {
  const settings = { ...readSettingsRoot(), ...readPreferencesValues() };
  if (settings.themeMode === 'system' || settings.useSystemTheme === true) return 'system';
  if (settings.themeMode === 'light') return 'light';
  if (settings.themeMode === 'dark') return 'dark';
  if (settings.themeVariant === 'light') return 'light';
  if (settings.themeVariant === 'dark') return 'dark';
  return 'system';
};

export const readPreferredLocale = () => {
  const settings = { ...readSettingsRoot(), ...readPreferencesValues() };
  return typeof settings.locale === 'string' ? settings.locale : 'en';
};

export const getWindowIconPath = () => {
  if (process.platform !== 'win32' && process.platform !== 'linux') return undefined;
  const devWindowsIcon = isDev && process.platform === 'win32';
  const iconFileName = devWindowsIcon ? 'dev-icon.ico' : process.platform === 'linux' ? 'icon.png' : 'icon.ico';
  const iconPath = isDev
    ? path.join(__dirname, 'resources', 'icons', iconFileName)
    : path.join(process.resourcesPath, 'icons', iconFileName);
  return fs.existsSync(iconPath) ? iconPath : undefined;
};

const readWindowState = () => {
  const stateValue = readSettingsRoot().desktopWindowState;
  return stateValue && typeof stateValue === 'object' ? stateValue : null;
};

const clampWindowBoundsToVisibleWorkArea = (bounds, displayBounds = bounds) => {
  const width = Math.max(MIN_RESTORE_WINDOW_WIDTH, Math.round(Number(bounds?.width) || 0));
  const height = Math.max(MIN_RESTORE_WINDOW_HEIGHT, Math.round(Number(bounds?.height) || 0));
  const x = Math.round(Number(bounds?.x));
  const y = Math.round(Number(bounds?.y));

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { width, height };
  }

  try {
    const display = screen.getDisplayMatching(displayBounds === bounds ? { x, y, width, height } : {
      x,
      y,
      width: Math.max(1, Math.round(Number(displayBounds.width) || 0)),
      height: Math.max(1, Math.round(Number(displayBounds.height) || 0)),
    }) || screen.getPrimaryDisplay();
    const workArea = display.workArea;
    const clampedWidth = Math.min(width, Math.max(MIN_WINDOW_WIDTH, workArea.width));
    const clampedHeight = Math.min(height, Math.max(MIN_WINDOW_HEIGHT, workArea.height));
    const maxX = workArea.x + workArea.width - clampedWidth;
    const maxY = workArea.y + workArea.height - clampedHeight;

    return {
      x: clampedWidth >= workArea.width ? workArea.x : Math.min(Math.max(x, workArea.x), maxX),
      y: clampedHeight >= workArea.height ? workArea.y : Math.min(Math.max(y, workArea.y), maxY),
      width: clampedWidth,
      height: clampedHeight,
    };
  } catch {
    return { x, y, width, height };
  }
};

const SPLASH_DEFAULTS = { bgLight: '#FFFCF0', fgLight: '#100F0F', bgDark: '#151313', fgDark: '#CECDC3' };

const readSplashColor = (settings, key, fallback) => {
  const owned = settings.desktopSplashColors && typeof settings.desktopSplashColors === 'object'
    ? settings.desktopSplashColors[key]
    : undefined;
  const legacy = settings[`splash${key.charAt(0).toUpperCase()}${key.slice(1)}`];
  const value = typeof owned === 'string' ? owned : legacy;
  return isSplashColor(value) ? value : fallback;
};

const buildStartupSplashHtml = () => {
  const settings = readSettingsRoot();
  const splashBgLight = readSplashColor(settings, 'bgLight', SPLASH_DEFAULTS.bgLight);
  const splashFgLight = readSplashColor(settings, 'fgLight', SPLASH_DEFAULTS.fgLight);
  const splashBgDark = readSplashColor(settings, 'bgDark', SPLASH_DEFAULTS.bgDark);
  const splashFgDark = readSplashColor(settings, 'fgDark', SPLASH_DEFAULTS.fgDark);

  return `<!doctype html>
  <html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <style>
      :root { color-scheme: light dark; }
      :root {
        --splash-background: ${splashBgLight};
        --splash-stroke: ${splashFgLight};
      }
      body {
        margin: 0;
        font-family: "SF Pro Text", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
        display: grid;
        place-items: center;
        height: 100vh;
        background: var(--splash-background);
        color: var(--splash-stroke);
      }
      @media (prefers-color-scheme: dark) {
        :root {
          --splash-background: ${splashBgDark};
          --splash-stroke: ${splashFgDark};
        }
      }
      .stack {
        display: grid;
        justify-items: center;
      }
    </style>
  </head>
  <body>
    <div class="stack"></div>
  </body>
  </html>`;
};


export const resolveRestoredWindowBounds = (saved) => {
  if (!saved || typeof saved.width !== 'number' || typeof saved.height !== 'number') return null;
  if (savedWindowBoundsAreNormal(saved)) return clampWindowBoundsToVisibleWorkArea(saved);

  const fallback = { width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT };
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    fallback.x = saved.x;
    fallback.y = saved.y;
  }
  return clampWindowBoundsToVisibleWorkArea(fallback, saved);
};

export const resolveMainWindowBounds = () => {
  const saved = readWindowState();
  return {
    bounds: resolveRestoredWindowBounds(saved),
    maximized: saved?.maximized === true,
  };
};

export const resolveSplashBackgroundColor = (themeSource = nativeTheme.themeSource) => {
  if (usesTransparentWindow()) return '#00000000';
  const settings = readSettingsRoot();
  const dark = themeSource === 'dark' || (themeSource !== 'light' && nativeTheme.shouldUseDarkColors);
  return dark
    ? readSplashColor(settings, 'bgDark', SPLASH_DEFAULTS.bgDark)
    : readSplashColor(settings, 'bgLight', SPLASH_DEFAULTS.bgLight);
};

export const isMacMenuBarEnabled = () => (
  process.platform !== 'darwin' || readSettingsRoot().desktopMacMenuBarEnabled !== false
);

export const resolvePreloadPath = () => (
  isDev ? path.join(__dirname, 'preload.cjs') : path.join(app.getAppPath(), 'preload.cjs')
);

export const resolveBrowserPanelPreloadPath = () => (
  isDev ? path.join(__dirname, 'browser-panel-preload.cjs') : path.join(app.getAppPath(), 'browser-panel-preload.cjs')
);

const resolveDevUiOrigin = () => (
  isDev ? `http://127.0.0.1:${process.env.OPENCHAMBER_HMR_UI_PORT || '5173'}` : ''
);

export const buildRendererAdditionalArguments = ({
  localOrigin = '',
  devUiOrigin = resolveDevUiOrigin(),
  apiBaseUrl = '',
  clientToken = '',
  requestHeaders = {},
  bootOutcome = null,
  relayHostId = '',
  runtimeKey = '',
  explicitRuntime = false,
  trayEnabled = isMacMenuBarEnabled(),
  nativeFrame = usesLinuxNativeFrame(),
  transparentWindow = usesTransparentWindow(),
} = {}) => [
  `--openchamber-local-origin=${localOrigin}`,
  `--openchamber-dev-ui-origin=${devUiOrigin}`,
  `--openchamber-api-base-url=${apiBaseUrl}`,
  `--openchamber-client-token=${clientToken}`,
  `--openchamber-runtime-headers=${JSON.stringify(requestHeaders)}`,
  `--openchamber-home=${os.homedir() || ''}`,
  `--openchamber-macos-major=${String(macosMajorVersion())}`,
  `--openchamber-tray-enabled=${trayEnabled ? '1' : '0'}`,
  `--openchamber-boot-outcome=${JSON.stringify(bootOutcome)}`,
  `--openchamber-relay-host-id=${relayHostId}`,
  `--openchamber-runtime-key=${runtimeKey}`,
  `--openchamber-explicit-runtime=${explicitRuntime ? '1' : '0'}`,
  `--openchamber-native-frame=${nativeFrame ? '1' : '0'}`,
  `--openchamber-transparent-window=${transparentWindow ? '1' : '0'}`,
];

const usesLinuxNativeFrame = () => (
  process.platform === 'linux' && readSettingsRoot().desktopLinuxNativeFrame === true
);

const usesFramelessChrome = () => (
  process.platform === 'win32' || (process.platform === 'linux' && !usesLinuxNativeFrame())
);

const usesTransparentWindow = () => shouldUseLinuxTransparency({
  platform: process.platform,
  frameless: usesFramelessChrome(),
  requested: process.env.OPENCHAMBER_TRANSPARENT_WINDOW,
});

const prefersWindowTransparency = () => (process.platform === 'linux'
  ? linuxTransparencyPreference(app.getPath('userData')).read()
  : readSettingsRoot().desktopWindowTransparency !== false);

export { reclaimQuitSignals, takeOverQuitSignal } from './linux-window-blur-start.mjs';

let windowBlur = NO_WINDOW_BLUR;
export const linuxWindowBlur = () => windowBlur;

export const startLinuxWindowBlur = async (connect = connectWindowBlur) => {
  if (process.platform !== 'linux' || usesLinuxNativeFrame() || app.commandLine.getSwitchValue('ozone-platform') === 'x11') return;
  const { restore, ...state } = await startWindowBlur({
    userData: app.getPath('userData'),
    connect: (enabled) => connect({
      helper: resolveWindowBlurHelper({ packaged: app.isPackaged, resourcesPath: process.resourcesPath, mainDirectory: __dirname }),
      enabled,
      logFile: path.join(app.getPath('logs'), 'main.log'),
      report: reportWindowBlur,
    }),
  });
  windowBlur = state;
  if (state.active) app.once('quit', clearWindowBlurStart);
  void app.whenReady().then(() => {
    restore();
    if (shouldStartInBackground()) markWindowBlurStarted();
  });
};

export const buildWindowChromeOptions = () => {
  const usesCustomTitleBar = process.platform === 'darwin' || usesFramelessChrome();
  return {
    transparent: usesTransparentWindow(),
    frame: usesLinuxNativeFrame(),
    autoHideMenuBar: process.platform !== 'darwin',
    titleBarStyle: usesCustomTitleBar ? 'hidden' : 'default',
  };
};

export const buildMainWindowOptions = ({ bounds, backgroundColor, additionalArguments }) => {
  const acrylic = supportsAcrylic();
  const { supported: supportsLinuxBlur, active: linuxBlur } = linuxWindowBlur();
  const supportsGlass = process.platform === 'darwin' || acrylic || supportsLinuxBlur;
  const glass = supportsGlass && (!supportsLinuxBlur || linuxBlur) && prefersWindowTransparency();
  const options = {
    title: 'OpenChamber',
    width: bounds?.width ?? DEFAULT_WINDOW_WIDTH,
    height: bounds?.height ?? DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    icon: getWindowIconPath(),
    show: false,
    ...(process.platform === 'darwin' && { visualEffectState: 'active' }),
    ...(glass && process.platform === 'darwin' && { vibrancy: 'sidebar' }),
    ...(glass && acrylic && { backgroundMaterial: 'acrylic' }),
    backgroundColor: glass ? '#00000000' : backgroundColor,
    ...buildWindowChromeOptions(),
    ...(linuxBlur && { transparent: true }),
    titleBarOverlay: false,
    trafficLightPosition: process.platform === 'darwin' ? macTrafficLightPosition() : undefined,
    acceptFirstMouse: true,
    webPreferences: {
      additionalArguments: [
        ...additionalArguments,
        ...(acrylic || linuxBlur ? ['--openchamber-acrylic=1'] : []),
        ...(supportsGlass ? [`--openchamber-window-transparency=${glass ? '1' : '0'}`] : []),
      ],
      preload: resolvePreloadPath(),
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      sandbox: true,
    },
  };
  if (Number.isFinite(bounds?.x) && Number.isFinite(bounds?.y)) {
    options.x = bounds.x;
    options.y = bounds.y;
  }
  return options;
};

export const shouldUsePackagedUi = () => {
  if (process.env.OPENCHAMBER_ELECTRON_LOAD_SERVER_UI === '1') return false;
  if (process.env.OPENCHAMBER_ELECTRON_USE_BUNDLED_UI === '1') return true;
  return app.isPackaged;
};

const SPLASH_PATHNAME = '/__splash';
let packagedUiRequestHandler = null;
let packagedUiSchemeRegistered = false;

const registerPackagedUiScheme = () => {
  if (packagedUiSchemeRegistered) return;
  packagedUiSchemeRegistered = true;
  protocol.handle(UI_PROTOCOL, (request) => {
    if (new URL(request.url).pathname === SPLASH_PATHNAME) {
      return new Response(buildStartupSplashHtml(), {
        headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    if (!packagedUiRequestHandler) return new Response('', { status: 503 });
    return packagedUiRequestHandler(request);
  });
};

export const installPackagedUiRequestHandler = (handler) => {
  packagedUiRequestHandler = handler;
  registerPackagedUiScheme();
};

export const buildStartupSplashUrl = () => (
  shouldUsePackagedUi()
    ? `${UI_PROTOCOL}://app${SPLASH_PATHNAME}`
    : `data:text/html;charset=utf-8,${encodeURIComponent(buildStartupSplashHtml())}`
);

export const isStartupSplashUrl = (url) => url.startsWith('data:') || url.endsWith(SPLASH_PATHNAME);

const EARLY_WINDOW_SHOW_WAIT_MS = 500;
let pendingEarlyWindow = null;
let earlyWindowClosed = false;

export const wasEarlyWindowClosed = () => earlyWindowClosed;

export const createEarlyWindow = () => {
  nativeTheme.themeSource = readThemeSource();
  if (shouldUsePackagedUi()) registerPackagedUiScheme();
  const { bounds, maximized } = resolveMainWindowBounds();
  const browserWindow = new BrowserWindow(buildMainWindowOptions({
    bounds,
    backgroundColor: resolveSplashBackgroundColor(),
    additionalArguments: buildRendererAdditionalArguments(),
  }));
  recordEarlyStartupMark('electron.window.created');
  if (maximized) browserWindow.maximize();
  browserWindow.show();
  browserWindow.focus();
  let markShown;
  const early = {
    browserWindow,
    maximized,
    whenShown: new Promise((resolve) => {
      const timer = setTimeout(resolve, EARLY_WINDOW_SHOW_WAIT_MS);
      markShown = () => {
        clearTimeout(timer);
        resolve();
      };
    }),
  };
  browserWindow.once('ready-to-show', () => {
    recordEarlyStartupMark('electron.window.ready-to-show', { documentClass: 'splash' });
    markWindowBlurStarted();
    markShown();
  });
  browserWindow.once('closed', () => {
    if (pendingEarlyWindow !== early) return;
    pendingEarlyWindow = null;
    earlyWindowClosed = true;
    app.quit();
  });
  recordEarlyStartupMark('electron.navigation.start', { documentClass: 'splash' });
  browserWindow.loadURL(buildStartupSplashUrl()).then(() => {
    recordEarlyStartupMark('electron.navigation.ready', { documentClass: 'splash' });
  }).catch(() => {
    // The main module navigates the window to the application as soon as the
    // backend resolves, which aborts a splash still loading.
  });
  pendingEarlyWindow = early;
  return early;
};

export const takeEarlyWindow = () => {
  const early = pendingEarlyWindow;
  pendingEarlyWindow = null;
  return early && !early.browserWindow.isDestroyed() ? early : null;
};

const deferredAppEvents = [];
const onEarlyOpenUrl = (event, url) => {
  event.preventDefault();
  deferredAppEvents.push({ type: 'open-url', url });
};
const onEarlySecondInstance = (_event, argv) => {
  deferredAppEvents.push({ type: 'second-instance', argv });
};

export const deferAppEventsUntilMainLoads = () => {
  app.on('open-url', onEarlyOpenUrl);
  app.on('second-instance', onEarlySecondInstance);
};

export const takeDeferredAppEvents = () => {
  app.off('open-url', onEarlyOpenUrl);
  app.off('second-instance', onEarlySecondInstance);
  return deferredAppEvents.splice(0);
};

const execFileAsync = promisify(execFile);

const readWindowsRegistryPath = async (key) => {
  const { command, args } = windowsRegistryPathQuery(key);
  try {
    const { stdout } = await execFileAsync(command, args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10_000,
      signal: shellEnvironmentAbort.signal,
    });
    return parseWindowsRegistryPath(stdout).value;
  } catch {
    return '';
  }
};

const loadWindowsEnv = async () => {
  const registryPaths = await Promise.all(WINDOWS_REGISTRY_PATH_KEYS.map(readWindowsRegistryPath));
  const homeDir = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(homeDir, 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
  const commonPaths = [
    path.join(homeDir, '.opencode', 'bin'),
    path.join(homeDir, '.bun', 'bin'),
    path.join(homeDir, '.local', 'bin'),
    path.join(localAppData, 'Programs', 'Microsoft VS Code', 'bin'),
    path.join(localAppData, 'Programs', 'Cursor', 'resources', 'app', 'bin'),
    path.join(appData, 'npm'),
  ];
  return {
    PATH: [...registryPaths, process.env.PATH, ...commonPaths]
      .filter(Boolean)
      .map(expandWindowsEnvReferences)
      .join(path.delimiter),
  };
};

export const shellEnvironmentAbort = new AbortController();
const loadShellEnv = createShellEnvironmentLoader({ loadWindowsEnv, signal: shellEnvironmentAbort.signal });

export const shellEnvironmentProbeDelaysWindow = process.platform === 'win32';

// external: #2588 Clear AppImage ARGV0 before shell discovery because zsh applies it to child argv[0].
export const startShellEnvironmentProbe = () => {
  clearAppImageArgv0FromProcessEnv();
  return loadShellEnv();
};
