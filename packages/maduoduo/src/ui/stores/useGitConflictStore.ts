import { create } from 'zustand';

import type {
  QuickPushConflictFileDetail,
  QuickPushConflictFileEntry,
  QuickPushConflictState,
} from '@maduoduo/shared/quick-push';

interface GitConflictSession {
  directory: string;
  sessionId: string | null;
  state: QuickPushConflictState | null;
  files: QuickPushConflictFileEntry[];
  fileProgress: Record<string, { resolved: number; total: number }>;
  progressRound: string | null;
  resolvedPaths: string[];
  selectedPath: string | null;
  grouped: boolean;
  collapsedDirs: string[];
  loading: boolean;
  error: string | null;
  editorPath: string | null;
  editorDetail: QuickPushConflictFileDetail | null;
  editorLoading: boolean;
  editorError: string | null;
  resolvingPath: string | null;
}

interface GitConflictStore {
  open: boolean;
  activeDirectory: string | null;
  sessions: Record<string, GitConflictSession | undefined>;
  openManager: (options: { directory: string; sessionId?: string | null }) => void;
  closeManager: () => void;
  setSession: (directory: string, patch: Partial<GitConflictSession>) => void;
  setState: (directory: string, state: QuickPushConflictState) => void;
  setFileProgress: (directory: string, filePath: string, progress: { resolved: number; total: number } | null) => void;
  markResolved: (directory: string, filePath: string) => void;
  markPending: (directory: string, filePath: string) => void;
  selectFile: (directory: string, filePath: string) => void;
  toggleGrouped: (directory: string) => void;
  toggleCollapsedDir: (directory: string, folder: string) => void;
  openEditor: (directory: string, filePath: string) => void;
  closeEditor: (directory: string) => void;
}

const createEmptySession = (options: { directory: string; sessionId?: string | null }): GitConflictSession => ({
  directory: options.directory,
  sessionId: options.sessionId ?? null,
  state: null,
  files: [],
  fileProgress: {},
  progressRound: null,
  resolvedPaths: [],
  selectedPath: null,
  grouped: false,
  collapsedDirs: [],
  loading: false,
  error: null,
  editorPath: null,
  editorDetail: null,
  editorLoading: false,
  editorError: null,
  resolvingPath: null,
});

export const useGitConflictStore = create<GitConflictStore>((set) => ({
  open: false,
  activeDirectory: null,
  sessions: {},

  openManager: (options) => set((storeState) => {
    const existing = storeState.sessions[options.directory];
    const session = existing ?? createEmptySession(options);
    return {
      open: true,
      activeDirectory: options.directory,
      sessions: {
        ...storeState.sessions,
        [options.directory]: {
          ...session,
          sessionId: options.sessionId ?? session.sessionId,
        },
      },
    };
  }),

  closeManager: () => set((storeState) => {
    if (storeState.activeDirectory) {
      const session = storeState.sessions[storeState.activeDirectory];
      if (session && (session.editorPath || session.editorDetail)) {
        return {
          open: false,
          sessions: {
            ...storeState.sessions,
            [storeState.activeDirectory]: {
              ...session,
              editorPath: null,
              editorDetail: null,
              editorLoading: false,
              editorError: null,
            },
          },
        };
      }
    }
    return { open: false };
  }),

  setSession: (directory, patch) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: { ...session, ...patch },
      },
    };
  }),

  setState: (directory, nextState) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    const unmergedPaths = new Set(nextState.files.map((file) => file.path));
    const mergedFiles = nextState.files.map((file) => ({ ...file, resolved: false }));
    session.files.forEach((file) => {
      if (file.resolved && !unmergedPaths.has(file.path)) mergedFiles.push(file);
    });
    const resolvedPaths = session.resolvedPaths.filter((entry) => !unmergedPaths.has(entry));
    const selectedPath = mergedFiles.some((file) => file.path === session.selectedPath)
      ? session.selectedPath
      : mergedFiles.find((file) => !file.resolved)?.path ?? null;
    const progressRound = nextState.headInfo;
    const fileProgress = session.progressRound === progressRound ? session.fileProgress : {};
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: {
          ...session,
          state: nextState,
          files: mergedFiles,
          fileProgress,
          progressRound,
          resolvedPaths,
          selectedPath,
          loading: false,
          error: null,
        },
      },
    };
  }),

  setFileProgress: (directory, filePath, progress) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    if (progress) {
      return {
        sessions: {
          ...storeState.sessions,
          [directory]: {
            ...session,
            fileProgress: { ...session.fileProgress, [filePath]: progress },
          },
        },
      };
    }
    if (!(filePath in session.fileProgress)) return storeState;
    const nextProgress = { ...session.fileProgress };
    delete nextProgress[filePath];
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: { ...session, fileProgress: nextProgress },
      },
    };
  }),

  markResolved: (directory, filePath) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    const resolvedPaths = session.resolvedPaths.includes(filePath)
      ? session.resolvedPaths
      : [...session.resolvedPaths, filePath];
    const files = session.files.map((file) => (
      file.path === filePath ? { ...file, resolved: true } : file
    ));
    const currentProgress = session.fileProgress[filePath];
    const fileProgress = currentProgress
      ? { ...session.fileProgress, [filePath]: { ...currentProgress, resolved: currentProgress.total } }
      : session.fileProgress;
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: {
          ...session,
          files,
          fileProgress,
          resolvedPaths,
          selectedPath: session.selectedPath === filePath ? null : session.selectedPath,
          editorPath: null,
          editorDetail: null,
          editorLoading: false,
          editorError: null,
        },
      },
    };
  }),

  markPending: (directory, filePath) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    const files = session.files.map((file) => (
      file.path === filePath ? { ...file, resolved: false } : file
    ));
    const currentProgress = session.fileProgress[filePath];
    const fileProgress = currentProgress
      ? { ...session.fileProgress, [filePath]: { ...currentProgress, resolved: 0 } }
      : session.fileProgress;
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: {
          ...session,
          files,
          fileProgress,
          resolvedPaths: session.resolvedPaths.filter((entry) => entry !== filePath),
          selectedPath: filePath,
          editorPath: null,
          editorDetail: null,
          editorLoading: false,
          editorError: null,
        },
      },
    };
  }),

  selectFile: (directory, filePath) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: { ...session, selectedPath: filePath },
      },
    };
  }),

  toggleGrouped: (directory) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: { ...session, grouped: !session.grouped, collapsedDirs: [] },
      },
    };
  }),

  toggleCollapsedDir: (directory, folder) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    const collapsed = session.collapsedDirs.includes(folder)
      ? session.collapsedDirs.filter((entry) => entry !== folder)
      : [...session.collapsedDirs, folder];
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: { ...session, collapsedDirs: collapsed },
      },
    };
  }),

  openEditor: (directory, filePath) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: {
          ...session,
          selectedPath: filePath,
          editorPath: filePath,
          editorDetail: null,
          editorLoading: true,
          editorError: null,
        },
      },
    };
  }),

  closeEditor: (directory) => set((storeState) => {
    const session = storeState.sessions[directory];
    if (!session) return storeState;
    const editorPath = session.editorPath;
    const currentProgress = editorPath ? session.fileProgress[editorPath] : undefined;
    const fileProgress = editorPath && currentProgress
      ? { ...session.fileProgress, [editorPath]: { ...currentProgress, resolved: 0 } }
      : session.fileProgress;
    return {
      sessions: {
        ...storeState.sessions,
        [directory]: {
          ...session,
          fileProgress,
          editorPath: null,
          editorDetail: null,
          editorLoading: false,
          editorError: null,
        },
      },
    };
  }),
}));
