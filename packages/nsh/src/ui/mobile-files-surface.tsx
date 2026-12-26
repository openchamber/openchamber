import { Clipboard, Text, View, cleanup, computed, effect, signal, untracked } from "nsh";
import type { JSX } from "nsh";

import type { FileListEntry, FileSearchResult, FilesAPI } from "@/lib/api/types";
import type { FileTreeChangeBatch } from "@/components/views/files/useFileTreeChanges";
import type { GuestActionEntry } from "@/lib/guests/actions";
import type { runGuestAction as RunGuestAction } from "@/lib/guests/run-action";
import { normalizePath as normalizePathImpl } from "@/lib/pathNormalization";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { panelContentDirectory, type DraftSpaceTarget } from "@/lib/spaces/space-creation-requests";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useUIStore } from "@/stores/useUIStore";
import { mobileFilesList, type MobileFilesListedFor, type MobileFilesRoute } from "@/apps/mobileFilesList";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { ContextMenuItem, ContextMenuSeparator } from "./context-menu";
import { ErrorBoundary } from "./error-boundary/error-boundary";
import { FileTypeIcon } from "./file-type-icon";
import { GuestIcon } from "./guest-rail-icon";
import { Icon } from "./icon";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "./mobile-header/mobile-header";
import { MobileRowMenu } from "./mobile-row-menu";
import { MobileSheetSearch } from "./mobile-sheet-list/mobile-sheet-list";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SpacePreparing } from "./space-preparing";
import { toast } from "./toast";
import { useFileTreeUpload } from "./use-file-tree-upload";

const normalizePath = (value: string | null | undefined): string => normalizePathImpl(value) ?? "";

const getNameFromPath = (path: string): string => {
  const normalized = normalizePath(path);
  if (!normalized || normalized === "/") return normalized || "/";
  return normalized.split("/").filter(Boolean).at(-1) ?? normalized;
};

const getParentDirectory = (path: string): string | null => {
  const normalized = normalizePath(path);
  if (!normalized || normalized === "/") return null;
  const index = normalized.lastIndexOf("/");
  if (index <= 0) return normalized.startsWith("/") ? "/" : null;
  return normalized.slice(0, index);
};

const getRelativePath = (path: string, root: string): string => {
  const normalizedPath = normalizePath(path);
  const normalizedRoot = normalizePath(root);
  if (!normalizedRoot || normalizedPath === normalizedRoot) return getNameFromPath(normalizedPath);
  if (normalizedPath.startsWith(`${normalizedRoot}/`)) return normalizedPath.slice(normalizedRoot.length + 1);
  return normalizedPath;
};

const formatFileSize = (size?: number): string => {
  if (size === undefined || !Number.isFinite(size) || size < 0) return "";
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB", "GB"];
  let value = size / 1024;
  for (const unit of units) {
    if (value < 1024 || unit === units[units.length - 1]) return `${value.toFixed(value >= 10 ? 0 : 1)} ${unit}`;
    value /= 1024;
  }
  return "";
};

const AUTO_RELIST_MAX_ENTRIES = 1000;
const SEARCH_DELAY_MS = 250;

export type MobileFilesAPI = Pick<FilesAPI, "listDirectory" | "search" | "uploadFile">;
export type GuestActionContext = Parameters<typeof RunGuestAction>[1];
export type FileTreeChangesSubscription = (options: {
  root: string;
  active: boolean;
  whileInactive: "drop" | "hold";
  onChanges: (batch: FileTreeChangeBatch) => void;
}) => () => void;

type MobileFilesSurfaceProps = {
  onClose?: () => void;
  visible?: boolean;
  draftSpace?: DraftSpaceTarget | null;
  effectiveDirectory?: string | null;
  files?: MobileFilesAPI;
  showGitignored?: boolean;
  /** The file viewer of an opened file: the app's bound editor, which reads the file tab this surface selects. */
  renderEditor?: (editor: { directory: string; visible: boolean; onCloseFile: (path: string) => void; testID?: string }) => JSX.Element;
  subscribeFileTreeChanges?: FileTreeChangesSubscription;
  fileActions?: GuestActionEntry[];
  runGuestAction?: (entry: GuestActionEntry, context: GuestActionContext) => void;
  copyTextToClipboard?: (text: string) => Promise<{ ok: boolean }>;
  testID?: string;
};

export type { MobileFilesSurfaceProps };

export function MobileFilesSurface(props: MobileFilesSurfaceProps) {
  const root = () => normalizePath(panelContentDirectory(props.draftSpace ?? null, props.effectiveDirectory));
  return (
    <If
      when={props.draftSpace?.kind === "preparing"}
      else={(
        <Each of={[root()]} key={(value) => value}>
          {(current: () => string) => <MobileFilesSurfaceForRoot {...props} root={current()} visible={props.visible ?? true} />}
        </Each>
      )}
    >
      <SpacePreparing testID={props.testID} />
    </If>
  );
}

type MobileFileActions = { root: string; entries: GuestActionEntry[] };

const FILES_ACTION_CLASS = "-my-1 size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground active:bg-interactive-hover disabled:opacity-50";
const ROW_CLASS = "min-h-11 w-full flex-row items-center gap-2.5 rounded-md px-2 active:bg-interactive-hover";

function MobileFilesSurfaceForRoot(props: MobileFilesSurfaceProps & { root: string; visible: boolean }) {
  const root = props.root;
  const route = signal<MobileFilesRoute>({ type: "browser", directory: root });
  const entries = signal<FileListEntry[]>([]);
  const entriesDirectory = signal<string | null>(null);
  const isLoadingDirectory = signal(false);
  const directoryError = signal<string | null>(null);
  const query = signal("");
  const searchResults = signal<FileSearchResult[]>([]);
  const searchResultsFor = signal<MobileFilesListedFor | null>(null);
  const isSearching = signal(false);
  let directoryLoadRequestId = 0;
  cleanup(() => { directoryLoadRequestId += 1; });
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const currentDirectory = () => {
    const current = route();
    return current.type === "browser" ? current.directory : current.returnDirectory;
  };

  const loadDirectory = async (directory: string, options?: { background?: boolean }) => {
    const files = props.files;
    if (!directory || !files) return;
    const respectGitignore = !props.showGitignored;
    const requestId = directoryLoadRequestId + 1;
    directoryLoadRequestId = requestId;
    isLoadingDirectory.set(true);
    if (!options?.background) directoryError.set(null);
    try {
      const result = await files.listDirectory(directory, { respectGitignore });
      if (directoryLoadRequestId !== requestId) return;
      directoryError.set(null);
      entries.set(result.entries.slice().sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name);
      }));
      entriesDirectory.set(directory);
    } catch (error) {
      if (directoryLoadRequestId !== requestId) return;
      if (options?.background) return;
      entries.set([]);
      entriesDirectory.set(directory);
      directoryError.set(error instanceof Error ? error.message : t("mobile.files.error.listFailed"));
    } finally {
      if (directoryLoadRequestId === requestId) {
        isLoadingDirectory.set(false);
      }
    }
  };

  effect(() => {
    const current = route();
    void props.files;
    void props.showGitignored;
    if (current.type !== "browser") return;
    untracked(() => void loadDirectory(current.directory));
  });

  effect(() => {
    const subscribe = props.subscribeFileTreeChanges;
    if (!subscribe) return;
    const active = props.visible;
    return untracked(() => subscribe({
      root,
      active,
      whileInactive: "hold",
      onChanges: ({ directories }) => {
        const current = untracked(route);
        if (current.type !== "browser") return;
        if (directories && !directories.some((directory) => normalizePath(directory) === normalizePath(current.directory))) return;
        if (untracked(entries).length > AUTO_RELIST_MAX_ENTRIES) return;
        void loadDirectory(current.directory, { background: true });
      },
    }));
  });

  const upload = useFileTreeUpload({
    root,
    get uploadFile() { return props.files?.uploadFile; },
    refreshDirectory: async (directory: string) => {
      if (normalizePath(directory) !== normalizePath(untracked(currentDirectory))) return;
      await loadDirectory(untracked(currentDirectory));
    },
  });
  const isUploading = () => upload.uploadingDirectory !== null;
  const fileActions = computed<MobileFileActions>(() => ({ root, entries: props.fileActions ?? [] }));

  effect(() => {
    const current = route();
    const normalizedQuery = query().trim();
    const files = props.files;
    if (current.type !== "browser") return;
    if (!normalizedQuery) {
      searchResults.set([]);
      searchResultsFor.set(null);
      isSearching.set(false);
      return;
    }
    let cancelled = false;
    const directory = current.directory;
    const timeoutId = setTimeout(() => {
      if (!files) return;
      isSearching.set(true);
      void files.search({ directory, query: normalizedQuery, maxResults: 40 })
        .then((results) => {
          if (!cancelled) {
            searchResults.set(results);
            searchResultsFor.set({ directory, query: normalizedQuery });
          }
        })
        .catch(() => {
          if (!cancelled) {
            searchResults.set([]);
            searchResultsFor.set(null);
          }
        })
        .finally(() => {
          if (!cancelled) isSearching.set(false);
        });
    }, SEARCH_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  });

  const openDirectory = (directory: string) => {
    query.set("");
    route.set({ type: "browser", directory });
  };

  const openFile = (path: string) => {
    useFilesViewTabsStore.getState().setSelectedPath(root, path);
    route.set({ type: "file", path, returnDirectory: untracked(currentDirectory) || root });
  };

  const backToBrowser = () => {
    const current = untracked(route);
    if (current.type === "file") route.set({ type: "browser", directory: current.returnDirectory });
  };

  // A true close (the viewer's own close, after any discard prompt), unlike Back, which leaves the tab open.
  const closeFile = (path: string) => {
    useFilesViewTabsStore.getState().removeOpenPath(root, path);
    backToBrowser();
  };

  const pendingFileFocusPath = computed(() => useUIStore((state) => state.pendingFileFocusPath));
  const pendingFileNavigation = computed(() => useUIStore((state) => state.pendingFileNavigation));
  effect(() => {
    const focusPath = pendingFileFocusPath();
    const target = normalizePath(pendingFileNavigation()?.path ?? focusPath ?? "");
    if (!target || !root) return;
    untracked(() => {
      useFilesViewTabsStore.getState().setSelectedPath(root, target, { allowOutsideRoot: true });
      const current = route();
      route.set({ type: "file", path: target, returnDirectory: current.type === "file" ? current.returnDirectory : root });
      if (focusPath) useUIStore.getState().setPendingFileFocusPath(null);
    });
  });

  const list = computed(() => mobileFilesList({
    runtimeKey: getRuntimeKey(),
    route: route(),
    query: query(),
    entriesDirectory: entriesDirectory(),
    directoryError: directoryError(),
    searchResultsFor: searchResultsFor(),
    isSearching: isSearching(),
  }));

  const browserDirectory = () => {
    const current = route();
    return current.type === "browser" ? current.directory : root;
  };
  const directoryLabel = () => (browserDirectory() === root ? t("mobile.files.rootDirectory") : getNameFromPath(browserDirectory()));
  const parentDirectory = () => {
    const directory = browserDirectory();
    const rawParent = getParentDirectory(directory);
    const withinRoot = directory !== root && rawParent !== null && (rawParent === root || rawParent.startsWith(`${root}/`));
    return withinRoot ? rawParent : null;
  };
  const canGoBack = () => parentDirectory() !== null && !query().trim();
  const filePath = () => {
    const current = route();
    return current.type === "file" ? current.path : "";
  };

  if (!root) {
    return <MobileFilesState testID={props.testID} message={t("mobile.files.empty.noDirectory")} />;
  }

  const isFile = computed(() => route().type === "file");
  const listMode = computed(() => (directoryError() ? "error" : query().trim() ? "search" : "entries"));

  const browser = () => (
        <View testID={props.testID} class="h-full flex-col overflow-hidden bg-background text-foreground">
          {upload.uploadElements}
          <View class="shrink-0 px-2 pt-1">
            <MobileSheetSearch
              testID={id("search")}
              inputTestID={id("search-input")}
              value={query()}
              onChange={(value: string) => query.set(value)}
              placeholder={t("mobile.files.search.placeholder")}
              actions={(
                <>
                  <View
                    testID={id("refresh")}
                    role="button"
                    accessibilityLabel={t("mobile.files.refreshAria")}
                    class={FILES_ACTION_CLASS}
                    onPress={() => void loadDirectory(untracked(browserDirectory))}
                  >
                    <Icon name="refresh" class={cx("size-4", isLoadingDirectory() && "animate-spin")} />
                  </View>
                  {upload.canUpload ? (
                    <View
                      testID={id("upload")}
                      role="button"
                      accessibilityLabel={t("sidebarFilesTree.actions.uploadFilesTitle")}
                      accessibilityState={{ disabled: isUploading() }}
                      disabled={isUploading()}
                      class={FILES_ACTION_CLASS}
                      onPress={() => upload.pickFiles(untracked(browserDirectory))}
                    >
                      <Icon name={isUploading() ? "loader-4" : "upload-2"} class={cx("size-4", isUploading() && "animate-spin")} />
                    </View>
                  ) : null}
                  {props.onClose ? (
                    <View
                      testID={id("close")}
                      role="button"
                      accessibilityLabel={t("mobile.surface.closeAria")}
                      class={FILES_ACTION_CLASS}
                      onPress={() => props.onClose?.()}
                    >
                      <Icon name="close" class="size-4" />
                    </View>
                  ) : null}
                </>
              )}
            />
            {canGoBack() && parentDirectory() ? (
              <View
                testID={id("back")}
                role="button"
                accessibilityLabel={t("mobile.files.backToParentAria", { name: getNameFromPath(parentDirectory() ?? "") })}
                class={ROW_CLASS}
                onPress={() => {
                  const parent = untracked(parentDirectory);
                  if (parent) openDirectory(parent);
                }}
              >
                <Icon name="arrow-left" class="size-4 shrink-0 text-muted-foreground" />
                <Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-muted-foreground">{directoryLabel()}</Text>
              </View>
            ) : null}
          </View>

          <ScrollableOverlay
            testID={id("list")}
            memoryKey={list().key}
            memoryReady={list().ready}
            outerClass="min-h-0 flex-1"
            class="px-2 pb-3 pt-1"
            useScrollShadow
            disableHorizontal
          >
            {listMode() === "error" ? (
              <MobileFilesState testID={id("state")} message={directoryError() ?? ""} />
            ) : listMode() === "search" ? (
              <MobileSearchResults
                testID={id("result")}
                stateTestID={id("state")}
                root={root}
                results={searchResults()}
                isSearching={list().searchLoading}
                actions={fileActions()}
                onOpenFile={openFile}
                onCopied={props.copyTextToClipboard}
                runGuestAction={props.runGuestAction}
              />
            ) : (
              <View>
                {entries().length === 0 && !isLoadingDirectory() ? (
                  <Text testID={id("empty")} class="px-4 py-8 text-center text-[13.5px] leading-[20px] text-muted-foreground">{t("mobile.files.empty.directory")}</Text>
                ) : null}
                <Each of={entries()}>
                  {(item: () => FileListEntry, index: () => number) => (
                    <MobileFileRow
                      testID={id(`row-${index()}`)}
                      name={item().name}
                      path={item().path}
                      directory={item().isDirectory}
                      meta={item().isDirectory ? undefined : formatFileSize(item().size)}
                      actions={fileActions()}
                      onClick={() => {
                        const entry = item();
                        if (entry.isDirectory) openDirectory(entry.path);
                        else openFile(entry.path);
                      }}
                      copyTextToClipboard={props.copyTextToClipboard}
                      runGuestAction={props.runGuestAction}
                    />
                  )}
                </Each>
              </View>
            )}
          </ScrollableOverlay>
        </View>
  );

  return (
    <If when={isFile()} else={browser()}>
        <View testID={props.testID} class="h-full flex-col overflow-hidden bg-background text-foreground">
          <View testID={id("file-header")} class={cx(MOBILE_HEADER_CLASS, "border-b border-edge text-foreground")}>
            <View
              testID={id("file-back")}
              role="button"
              accessibilityLabel={t("header.actions.backAria")}
              class={MOBILE_HEADER_BUTTON_CLASS}
              onPress={backToBrowser}
            >
              <Icon name="arrow-left" class="size-5" />
            </View>
            <View class="min-w-0 flex-1">
              <Text testID={id("file-title")} class={cx("truncate", MOBILE_HEADER_TITLE_CLASS)}>{getNameFromPath(filePath())}</Text>
            </View>
          </View>
          <View class="min-h-0 flex-1 overflow-hidden">
            <ErrorBoundary>
              {props.renderEditor?.({ directory: props.effectiveDirectory ?? "", visible: props.visible, onCloseFile: closeFile, testID: id("editor") })}
            </ErrorBoundary>
          </View>
        </View>
    </If>
  );
}

const writeToClipboard = async (text: string): Promise<{ ok: boolean }> => ({ ok: (await Clipboard.writeText(text)) !== "failed" });

function MobileFileRow(props: {
  name: string;
  path: string;
  directory: boolean;
  meta?: string;
  actions: MobileFileActions;
  onClick: () => void;
  copyTextToClipboard?: (text: string) => Promise<{ ok: boolean }>;
  runGuestAction?: (entry: GuestActionEntry, context: GuestActionContext) => void;
  testID?: string;
}) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const copyPath = async () => {
    const result = await (props.copyTextToClipboard ?? writeToClipboard)(props.path).catch(() => ({ ok: false }));
    if (result.ok) toast.success(t("sidebarFilesTree.toast.pathCopied"));
    else toast.error(t("sidebarFilesTree.toast.copyFailed"));
  };
  return (
    <MobileRowMenu
      menu={(
        <>
          <ContextMenuItem testID={id("copy-path")} onSelect={() => { void copyPath(); }}>
            <Icon name="link" class="me-1 size-4" />
            <Text>{t("sidebarFilesTree.menu.copyPath")}</Text>
          </ContextMenuItem>
          {props.actions.entries.length > 0 ? <ContextMenuSeparator /> : null}
          <Each of={props.actions.entries}>
            {(item: () => GuestActionEntry) => (
              <ContextMenuItem
                onSelect={() => {
                  const entry = item();
                  props.runGuestAction?.(entry, {
                    kind: "file",
                    action: entry.action.id,
                    directory: props.actions.root || null,
                    path: props.path,
                    isDirectory: props.directory,
                  });
                }}
              >
                <GuestIcon icon={item().icon} iconSrc={item().iconSrc} class={cx("me-1 size-4", !item().iconSrc && "text-muted-foreground")} />
                <Text>{item().action.label}</Text>
              </ContextMenuItem>
            )}
          </Each>
        </>
      )}
    >
      <View testID={props.testID} role="button" accessibilityLabel={props.meta ? `${props.name} ${props.meta}` : props.name} class={ROW_CLASS} onPress={props.onClick}>
        {props.directory ? (
          <Icon name="folder-3-fill" class="size-4 shrink-0 text-primary/80" />
        ) : (
          <FileTypeIcon filePath={props.path} class="size-4 shrink-0" />
        )}
        <Text testID={id("name")} class="min-w-0 flex-1 truncate text-base leading-[23px] text-foreground">{props.name}</Text>
        {props.meta ? <Text testID={id("meta")} class="min-w-0 max-w-[55%] shrink truncate text-[12px] leading-[17px] text-muted-foreground">{props.meta}</Text> : null}
        {props.directory ? <Icon name="arrow-right-s" class="size-4 shrink-0 text-muted-foreground" /> : null}
      </View>
    </MobileRowMenu>
  );
}

function MobileSearchResults(props: {
  root: string;
  results: FileSearchResult[];
  isSearching: boolean;
  actions: MobileFileActions;
  onOpenFile: (path: string) => void;
  onCopied?: (text: string) => Promise<{ ok: boolean }>;
  runGuestAction?: (entry: GuestActionEntry, context: GuestActionContext) => void;
  testID?: string;
  stateTestID?: string;
}) {
  return (
    <>
      {props.isSearching ? (
        <MobileFilesState testID={props.stateTestID} loading message={t("common.loading")} />
      ) : props.results.length === 0 ? (
        <MobileFilesState testID={props.stateTestID} message={t("mobile.files.search.empty")} />
      ) : (
        <View>
          <Each of={props.results}>
            {(item: () => FileSearchResult, index: () => number) => (
              <MobileFileRow
                testID={props.testID ? `${props.testID}-${index()}` : undefined}
                name={getNameFromPath(item().path)}
                path={item().path}
                directory={false}
                meta={getRelativePath(item().path, props.root)}
                actions={props.actions}
                onClick={() => props.onOpenFile(item().path)}
                copyTextToClipboard={props.onCopied}
                runGuestAction={props.runGuestAction}
              />
            )}
          </Each>
        </View>
      )}
    </>
  );
}

function MobileFilesState(props: { message: string; loading?: boolean; testID?: string }) {
  return (
    <View testID={props.testID} class="h-full items-center justify-center px-6">
      <View class="max-w-sm flex-col items-center gap-2">
        {props.loading ? (
          <Icon name="loader-4" class="size-5 animate-spin text-muted-foreground" />
        ) : (
          <Icon name="folder-open-fill" class="size-6 text-muted-foreground" />
        )}
        <Text class="text-center text-[13.5px] leading-[20px] font-semibold text-foreground">{props.message}</Text>
      </View>
    </View>
  );
}
