import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { opencodeClient } from '@/lib/opencode/client';
import { getNormalizedParentDirectory, normalizePath } from '@/lib/pathNormalization';
import { getDesktopHomeDirectory, isVSCodeRuntime } from '@/lib/desktop';
import { getVSCodeBootstrapConfig, isVSCodeWithoutWorkspace } from '@/lib/vscodeBootstrap';
import { getRuntimeKey, isBundledAppPage, isTransientRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { isLastDirectoryOwnedBy, writeLastDirectory } from '@/lib/lastDirectory';
import { updateDesktopSettings } from '@/lib/persistence';
import { getChatsRoot, resolveChatsRootDirectory } from '@/lib/chatDirectories';
import { useFileSearchStore } from '@/stores/useFileSearchStore';
import { streamDebugEnabled } from '@/stores/utils/streamDebug';
import { getDeferredSafeStorage } from './utils/safeStorage';

interface DirectoryStore {

  currentDirectory: string;
  directoryHistory: string[];
  historyIndex: number;
  homeDirectory: string;
  hasPersistedDirectory: boolean;
  isHomeReady: boolean;
  isSwitchingDirectory: boolean;

  setDirectory: (path: string, options?: { showOverlay?: boolean }) => void;
  goBack: () => void;
  goForward: () => void;
  goToParent: () => void;
  goToNoProjectDirectory: () => Promise<void>;
  synchronizeHomeDirectory: (path: string, chatsRoot?: string | null) => void;
  resetForRuntimeSwitch: () => void;
}

export const isDirectoryUnknown = (state: Pick<DirectoryStore, 'currentDirectory' | 'isHomeReady'>): boolean =>
  !state.isHomeReady && (state.currentDirectory === '/' || state.currentDirectory === '');

const noProjectDirectory = (home: string, chatsRoot: string | null | undefined): string =>
  isVSCodeWithoutWorkspace() ? chatsRoot || '' : (!isVSCodeRuntime() && chatsRoot) || home;

const resolveChatsRoot = async (): Promise<string | null> => {
  if (isVSCodeRuntime() && !isVSCodeWithoutWorkspace()) return null;
  const runtimeKey = getRuntimeKey();
  try {
    const root = await resolveChatsRootDirectory();
    if (getRuntimeKey() !== runtimeKey) return null;
    if (isVSCodeWithoutWorkspace()) await opencodeClient.createDirectory(root);
    return root;
  } catch {
    return null;
  }
};

let cachedHomeDirectory: string | null = null;
let homeResolveGeneration = 0;
let bootHomeFallbacksApply = true;
const safeStorage = getDeferredSafeStorage();
const persistedLastDirectory = safeStorage.getItem('lastDirectory');
const initialHasPersistedDirectory =
  typeof persistedLastDirectory === 'string' && persistedLastDirectory.length > 0;


export const isDirectoryOfAnotherRuntime = (previousKey: string, key: string): boolean => {
  if (previousKey === key) return false;
  if (!isTransientRuntimeKey(previousKey)) return true;
  return isBundledAppPage() && !isTransientRuntimeKey(key) && !isLastDirectoryOwnedBy(safeStorage, key);
};

const invalidateFileSearchCache = (scope?: string | null) => {
  try {
    useFileSearchStore.getState().invalidateDirectory(scope);
  } catch (error) {
    console.warn('Failed to invalidate file search cache:', error);
  }
};

const normalizeDirectoryPath = (value: string): string => normalizePath(value) ?? '';

const resolveTildePath = (path: string, homeDir?: string | null): string => {
  const trimmed = path.trim();
  if (!trimmed.startsWith('~')) {
    return trimmed;
  }
  if (trimmed === '~') {
    return homeDir || trimmed;
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return homeDir ? `${homeDir}${trimmed.slice(1)}` : trimmed;
  }
  return trimmed;
};

const resolveDirectoryPath = (path: string, homeDir?: string | null): string => {
  const expanded = resolveTildePath(path, homeDir);
  return normalizeDirectoryPath(expanded);
};

const getStoredHomeDirectory = (): string | null => {
  const raw = safeStorage.getItem('homeDirectory');
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  const normalized = normalizeDirectoryPath(raw);
  return normalized.length > 0 ? normalized : null;
};

const getStoredLastDirectory = (): string | null => {
  const raw = safeStorage.getItem('lastDirectory');
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  const normalized = normalizeDirectoryPath(raw);
  return normalized.length > 0 ? normalized : null;
};

const getProcessHomeDirectory = (): string | null => {
  if (typeof process === 'undefined') {
    return null;
  }

  const env = process?.env;
  const nodeHome = env?.HOME || env?.USERPROFILE || ((env?.HOMEDRIVE && env?.HOMEPATH) ? `${env.HOMEDRIVE}${env.HOMEPATH}` : undefined);
  if (typeof nodeHome === 'string' && nodeHome.trim().length > 0) {
    const normalized = normalizeDirectoryPath(nodeHome);
    return normalized.length > 0 ? normalized : null;
  }

  const cwd = process?.cwd?.();
  if (typeof cwd === 'string' && cwd.trim().length > 0) {
    const normalized = normalizeDirectoryPath(cwd);
    return normalized.length > 0 ? normalized : null;
  }

  return null;
};

const getHomeDirectory = () => {

  if (typeof window !== 'undefined') {
    if (cachedHomeDirectory) return cachedHomeDirectory;

    const desktopHome =
      (typeof window.__OPENCHAMBER_HOME__ === 'string' && window.__OPENCHAMBER_HOME__.length > 0
        ? window.__OPENCHAMBER_HOME__
        : null);

    if (desktopHome && desktopHome.length > 0) {
      cachedHomeDirectory = desktopHome;
      safeStorage.setItem('homeDirectory', desktopHome);
      return desktopHome;
    }

    const storedHome = getStoredHomeDirectory();
    if (storedHome && !isVSCodeRuntime()) {
      cachedHomeDirectory = storedHome;
      return storedHome;
    }
  }

  const processHome = getProcessHomeDirectory();
  if (processHome) {
    return processHome;
  }
  return '/';
};


const normalizeHomeCandidate = (value?: string | null) => {
  const normalized = normalizePath(value);
  return normalized && normalized !== '/' ? normalized : null;
};

const initializeHomeDirectory = async () => {
  try {
    const fsHome = await opencodeClient.getFilesystemHome();
    const resolved = normalizeHomeCandidate(fsHome);
    if (resolved) {
      return resolved;
    }
  } catch (filesystemError) {
    console.warn('Failed to obtain filesystem home directory:', filesystemError);
  }

  if (!bootHomeFallbacksApply) {
    return '/';
  }

  try {
    const info = await opencodeClient.getSystemInfo();
    const resolved = normalizeHomeCandidate(info?.homeDirectory);
    if (resolved) {
      return resolved;
    }
  } catch (error) {
    console.warn('Failed to get home directory from system info:', error);
  }

  try {
    const desktopHome = await getDesktopHomeDirectory();
    const resolved = normalizeHomeCandidate(desktopHome);
    if (resolved) {
      return resolved;
    }
  } catch (desktopError) {
    console.warn('Failed to obtain desktop-integrated home directory:', desktopError);
  }

  const fallback = getHomeDirectory();
  const resolvedFallback = normalizeHomeCandidate(fallback);
  if (resolvedFallback) {
    return resolvedFallback;
  }

  return fallback;
};

const getVsCodeWorkspaceFolder = (): string | null => {
  if (!isVSCodeRuntime()) {
    return null;
  }
  const workspaceFolder = getVSCodeBootstrapConfig()?.workspaceFolder;
  if (typeof workspaceFolder !== 'string' || workspaceFolder.trim().length === 0) {
    return null;
  }
  const normalized = normalizeDirectoryPath(workspaceFolder);
  return normalized.length > 0 ? normalized : null;
};

const initialHomeDirectory = getVsCodeWorkspaceFolder() || getHomeDirectory();
const initialCurrentDirectory = (() => {
  const persisted = getStoredLastDirectory();
  if (persisted && !isVSCodeRuntime()) {
    return resolveDirectoryPath(persisted, initialHomeDirectory);
  }
  return isVSCodeRuntime() && !isVSCodeWithoutWorkspace() ? initialHomeDirectory : '';
})();

if (initialCurrentDirectory) {
  opencodeClient.setDirectory(initialCurrentDirectory);
}
const initialIsHomeReady = Boolean(initialHomeDirectory && initialHomeDirectory !== '/' && initialCurrentDirectory);

export const useDirectoryStore = create<DirectoryStore>()(
  devtools(
    (set, get) => ({

      currentDirectory: initialCurrentDirectory,
      directoryHistory: [initialCurrentDirectory],
      historyIndex: 0,
      homeDirectory: initialHomeDirectory,
      hasPersistedDirectory: initialHasPersistedDirectory,
      isHomeReady: initialIsHomeReady,
      isSwitchingDirectory: false,

      setDirectory: (path: string, options?: { showOverlay?: boolean }) => {
        void options;
        const homeDir = cachedHomeDirectory || get().homeDirectory || safeStorage.getItem('homeDirectory');
        const resolvedPath = resolveDirectoryPath(path, homeDir);
        if (streamDebugEnabled()) {
          console.log('[DirectoryStore] setDirectory called with path:', resolvedPath);
        }

        opencodeClient.setDirectory(resolvedPath);
        invalidateFileSearchCache();

        set((state) => {
          const alreadyCurrent = state.directoryHistory[state.historyIndex] === resolvedPath;
          const newHistory = alreadyCurrent ? state.directoryHistory : [...state.directoryHistory.slice(0, state.historyIndex + 1), resolvedPath];

          writeLastDirectory(safeStorage, resolvedPath);
          void updateDesktopSettings({ lastDirectory: resolvedPath });

          return {
            currentDirectory: resolvedPath,
            directoryHistory: newHistory,
            historyIndex: alreadyCurrent ? state.historyIndex : newHistory.length - 1,
            hasPersistedDirectory: true,
            isHomeReady: true,
            isSwitchingDirectory: false,
          };
        });
      },

      goBack: () => {
        const state = get();
        if (state.historyIndex > 0) {
          const newIndex = state.historyIndex - 1;
          const newDirectory = state.directoryHistory[newIndex];

          opencodeClient.setDirectory(newDirectory);
          invalidateFileSearchCache();

          writeLastDirectory(safeStorage, newDirectory);

          void updateDesktopSettings({ lastDirectory: newDirectory });

          set({
            currentDirectory: newDirectory,
            historyIndex: newIndex,
            hasPersistedDirectory: true,
            isHomeReady: true,
            isSwitchingDirectory: false,
          });
        }
      },

      goForward: () => {
        const state = get();
        if (state.historyIndex < state.directoryHistory.length - 1) {
          const newIndex = state.historyIndex + 1;
          const newDirectory = state.directoryHistory[newIndex];

          opencodeClient.setDirectory(newDirectory);
          invalidateFileSearchCache();

          writeLastDirectory(safeStorage, newDirectory);

          void updateDesktopSettings({ lastDirectory: newDirectory });

          set({
            currentDirectory: newDirectory,
            historyIndex: newIndex,
            hasPersistedDirectory: true,
            isHomeReady: true,
            isSwitchingDirectory: false,
          });
        }
      },

      goToParent: () => {
        const { currentDirectory, setDirectory } = get();
        const homeDir = cachedHomeDirectory || get().homeDirectory || getHomeDirectory();

        if (currentDirectory === homeDir) {
          return;
        }
        const parent = getNormalizedParentDirectory(currentDirectory);
        if (parent) setDirectory(parent);
      },

      goToNoProjectDirectory: async () => {
        const runtimeKey = getRuntimeKey();
        const leaving = get().currentDirectory;
        const [homeDir, chatsRoot] = await Promise.all([
          cachedHomeDirectory || get().homeDirectory || initializeHomeDirectory(),
          resolveChatsRoot(),
        ]);
        if (getRuntimeKey() !== runtimeKey || get().currentDirectory !== leaving) return;
        const directory = noProjectDirectory(homeDir, chatsRoot);
        opencodeClient.setDirectory(directory);
        invalidateFileSearchCache();
        writeLastDirectory(safeStorage, null);
        void updateDesktopSettings({ lastDirectory: '' });
        set((state) => {
          const alreadyCurrent = state.directoryHistory[state.historyIndex] === directory;
          const newHistory = alreadyCurrent ? state.directoryHistory : [...state.directoryHistory.slice(0, state.historyIndex + 1), directory];
          return {
            currentDirectory: directory,
            directoryHistory: newHistory,
            historyIndex: alreadyCurrent ? state.historyIndex : newHistory.length - 1,
            hasPersistedDirectory: false,
            isHomeReady: true,
            isSwitchingDirectory: false,
          };
        });
      },

      synchronizeHomeDirectory: (homePath: string, chatsRoot?: string | null) => {
        const state = get();
        const resolvedHome = homePath;
        cachedHomeDirectory = resolvedHome;
        const needsUpdate = state.homeDirectory !== resolvedHome;
        const savedLastDirectory = safeStorage.getItem('lastDirectory');
        const hasSavedLastDirectory = typeof savedLastDirectory === 'string' && savedLastDirectory.length > 0;
        const fallbackDirectory = noProjectDirectory(resolvedHome, chatsRoot);
        const shouldReplaceCurrent =
          isDirectoryUnknown(state) ||
          (!hasSavedLastDirectory &&
          (
            state.currentDirectory === '/' ||
            state.currentDirectory === state.homeDirectory ||
            state.currentDirectory === getChatsRoot() ||
            !state.currentDirectory
          ));

        if (!needsUpdate && !shouldReplaceCurrent) {
          if (!state.isHomeReady) {
            set({ isHomeReady: true });
          }
          return;
        }

        const resolvedReady = typeof resolvedHome === 'string' && resolvedHome !== '' && resolvedHome !== '/';

        const resolvedCurrent = state.currentDirectory
          ? resolveDirectoryPath(state.currentDirectory, resolvedHome)
          : state.currentDirectory;
        const resolvedHistory = state.directoryHistory.map((entry) => resolveDirectoryPath(entry, resolvedHome));
        const historyChanged = resolvedHistory.some((entry, index) => entry !== state.directoryHistory[index]);
        const currentChanged = Boolean(resolvedCurrent && resolvedCurrent !== state.currentDirectory);

        const awaitingChatsRoot = shouldReplaceCurrent && (!isVSCodeRuntime() || isVSCodeWithoutWorkspace()) && !chatsRoot;
        const updates: Partial<DirectoryStore> = {
          homeDirectory: resolvedHome,
          hasPersistedDirectory: hasSavedLastDirectory,
          isHomeReady: resolvedReady && !awaitingChatsRoot,
        };

        if (shouldReplaceCurrent) {
          updates.currentDirectory = fallbackDirectory;
          updates.directoryHistory = [fallbackDirectory];
          updates.historyIndex = 0;
          updates.isSwitchingDirectory = false;
        } else if (currentChanged || historyChanged) {
          updates.currentDirectory = resolvedCurrent as string;
          updates.directoryHistory = resolvedHistory;
          updates.historyIndex = Math.min(state.historyIndex, resolvedHistory.length - 1);
          updates.isSwitchingDirectory = false;
        }

        set(() => updates as Partial<DirectoryStore>);

        if ((shouldReplaceCurrent || currentChanged) && resolvedReady && !awaitingChatsRoot) {
          const nextDirectory = shouldReplaceCurrent ? fallbackDirectory : (resolvedCurrent as string);
          opencodeClient.setDirectory(nextDirectory);
          invalidateFileSearchCache();
          if (!shouldReplaceCurrent) {
            writeLastDirectory(safeStorage, nextDirectory);
            void updateDesktopSettings({ lastDirectory: nextDirectory });
          }
        }

        void updateDesktopSettings({ homeDirectory: resolvedHome });
      },

      resetForRuntimeSwitch: () => {
        opencodeClient.setDirectory(undefined);
        invalidateFileSearchCache();
        set({
          currentDirectory: '/',
          directoryHistory: ['/'],
          historyIndex: 0,
          homeDirectory: '/',
          hasPersistedDirectory: false,
          isHomeReady: false,
          isSwitchingDirectory: false,
        });
      }
    }),
    {
      name: 'directory-store'
    }
  )
);

let pendingHomeResolution: Promise<void> | null = null;

const resolveHomeDirectory = (): Promise<void> => {
  const generation = ++homeResolveGeneration;
  const resolution: Promise<void> = Promise.all([initializeHomeDirectory(), resolveChatsRoot()])
    .then(([home, chatsRoot]) => {
      if (generation !== homeResolveGeneration) return;
      const resolvedHome = normalizeHomeCandidate(home);
      if (resolvedHome) safeStorage.setItem('homeDirectory', resolvedHome);
      useDirectoryStore.getState().synchronizeHomeDirectory(home, chatsRoot);
    })
    .finally(() => {
      if (pendingHomeResolution === resolution) pendingHomeResolution = null;
    });
  pendingHomeResolution = resolution;
  return resolution;
};

export const ensureHomeDirectoryResolved = async (): Promise<void> => {
  if (pendingHomeResolution) await pendingHomeResolution;
  if (useDirectoryStore.getState().isHomeReady) return;
  await resolveHomeDirectory();
};

const leaveDirectoryIfMissing = async (): Promise<void> => {
  const runtimeKey = getRuntimeKey();
  const directory = useDirectoryStore.getState().currentDirectory;
  if (!directory || isVSCodeRuntime()) return;
  if (isBundledAppPage() && directory === getChatsRoot()) return;
  const availability = await opencodeClient.getLocationAvailability(directory);
  if (availability !== 'missing'
    || getRuntimeKey() !== runtimeKey
    || useDirectoryStore.getState().currentDirectory !== directory) return;
  await useDirectoryStore.getState().goToNoProjectDirectory();
};

if (typeof window !== 'undefined') {
  void resolveHomeDirectory();

  subscribeRuntimeEndpointChanged((detail) => {
    if (detail.runtimeKey !== detail.previousRuntimeKey) bootHomeFallbacksApply = false;
    cachedHomeDirectory = null;
    homeResolveGeneration += 1;
    queueMicrotask(() => void resolveHomeDirectory().then(leaveDirectoryIfMissing));
  });
}
