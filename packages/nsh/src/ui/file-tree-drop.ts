import { cleanup, effect, platform, signal, untracked } from "nsh";
import type { Signal } from "nsh";
import { DroppedReads } from "openchamber-native";

import type { FileTreeEntry } from "@/components/layout/fileTreeMoveDrag";
import { isFilePathWithinDirectory, normalizeFilePath } from "@/lib/path-utils";

import { captureRuntimeInstance, getRuntimeKey } from "../state/runtime-switch";
import { t } from "../lib/i18n";
import { toast } from "./toast";

type Scope = { directory: string; panelDirectory: string };
type Move = { source: FileTreeEntry; targetDirectory: string };
type MoveResult = "moved" | "conflict" | "failed";
// What `FileDropZone` (openchamber-native) reads from one drop: owned bytes, the
// names it could not read, and the folders among them.
export type FileTreeDroppedFiles = {
  items: readonly { filename: string; mime: string; bytes: Uint8Array }[];
  rejected: readonly string[];
  folders?: readonly string[];
  /** The id `onReading` announced for a background read; 0 for one read at once. */
  id?: number;
  lost?: boolean;
};
const FILE_TREE_DROP_MAX_BYTES = 512 * 1024 * 1024;
type Options = {
  scope: () => Scope;
  canUpload: () => boolean;
  isUploading: () => boolean;
  hasTouchOnlyPointer: () => boolean;
  confirmMove: () => boolean;
  movePath?: (scope: Scope, from: string, to: string) => Promise<MoveResult>;
  uploadFiles: (directory: string, files: File[]) => Promise<void>;
  expandPath: (directory: string, path: string) => void;
  refreshDirectory: (directory: string) => Promise<void>;
  reportMoveFailure: (result: Exclude<MoveResult, "moved">, to: string, directory: string) => void;
};

function parentPath(path: string): string {
  const separator = path.lastIndexOf("/");
  if (separator === 0 || /^[A-Za-z]:\//.test(path) && separator === 2) return path.slice(0, separator + 1);
  return separator < 0 ? "" : path.slice(0, separator);
}

const within = (path: string, directory: string) => isFilePathWithinDirectory(path, directory, { preserveWhitespace: true });
const samePath = (a: string, b: string): boolean => within(a, b) && within(b, a);
const isUpdater = <T>(next: T | ((value: T) => T)): next is (value: T) => T => typeof next === "function";
const hasDotSegments = (path: string): boolean => path.split(/[\\/]/).some((part) => part === "." || part === "..");

function stateSetter<T>(state: Signal<T>) {
  return (next: T | ((value: T) => T)) => {
    if (isUpdater<T>(next)) state.update(next);
    else state.set(next);
  };
}

type DropZone = {
  onDropStart?: (id: number, directory: string) => void;
  onDropFiles?: (directory: string, dropped: FileTreeDroppedFiles) => void;
};

export function fileTreeDropZone(drop: DropZone, directory: () => string) {
  const taking = new Map<number, DropZone["onDropFiles"]>();
  return {
    maxBytes: FILE_TREE_DROP_MAX_BYTES,
    readInBackground: true,
    holdRead: true,
    onReading: ({ id }: { id: number }) => {
      const over = untracked(directory), take = untracked(() => drop.onDropFiles);
      drop.onDropStart?.(id, over);
      if (platform.os === "web") {
        taking.set(id, take);
        return;
      }
      const lost = { id, items: [], rejected: [], lost: true };
      void DroppedReads.read(id).then((read) => take?.(over, read ?? lost), () => take?.(over, lost));
    },
    onFiles: ({ files }: { files: FileTreeDroppedFiles }) => {
      const take = files.id ? taking.get(files.id) : undefined;
      if (files.id) taking.delete(files.id);
      (take ?? drop.onDropFiles)?.(take ? "" : directory(), files);
    },
  };
}

// Translate dropped files and in-tree pointer gestures into workspace operations.
// Files from outside the app reach `onDropFiles` already read: the rows and the
// root wrap themselves in the native `FileDropZone`, which reads a desktop drop's
// `file:` URLs (and a web drop's files) into owned bytes, up to 512 MiB a file,
// off the engine thread (`fileTreeDropZone`).
// NSH 0.9.0's `onFileDrop` gives desktops only URLs, which TSX cannot read.
export function createFileTreeDrop(options: Options) {
  const dropTarget = signal<string | null>(null);
  const moveSource = signal<FileTreeEntry | null>(null);
  const moveDropTarget = signal<string | null>(null);
  const pendingMove = signal<Move | null>(null);
  // React accepts a drop at drop time and refuses drops while an upload runs. A
  // zone reports `onReading` at drop time, which reserves the tree (it counts as
  // uploading) until the read's result, the tree's unmount or a scope change. The
  // files go where the drop was made or nowhere, also when its row is gone. A
  // second drop meanwhile is refused quietly, as React does.
  const reading = signal<{ id: number; directory: string; isCurrent: () => boolean } | null>(null);
  let generation = 0;
  let pendingIsCurrent: (() => boolean) | null = null;

  const failRead = () => {
    if (!untracked(reading)) return;
    reading.set(null);
    toast.error(t("sidebarFilesTree.toast.uploadFailed"));
  };
  const captureScope = () => {
    const started = { ...untracked(options.scope) };
    const sameRuntime = captureRuntimeInstance();
    return () => {
      const next = untracked(options.scope);
      return sameRuntime() && next.directory === started.directory && next.panelDirectory === started.panelDirectory;
    };
  };

  const clear = () => {
    generation += 1;
    dropTarget.set(null);
    moveSource.set(null);
    moveDropTarget.set(null);
    pendingMove.set(null);
    pendingIsCurrent = null;
    failRead();
  };
  let scope = { ...untracked(options.scope) };
  let runtime = untracked(getRuntimeKey);
  effect(() => {
    const next = options.scope();
    const key = getRuntimeKey();
    if (scope.directory === next.directory && scope.panelDirectory === next.panelDirectory && key === runtime) return;
    scope = { ...next };
    runtime = key;
    clear();
  });
  cleanup(clear);

  const canMove = () => Boolean(options.scope().directory && options.movePath && !options.hasTouchOnlyPointer());
  const inside = (path: string) => !hasDotSegments(path) && within(path, options.scope().directory);

  function destination(source: FileTreeEntry, directory: string) {
    const from = normalizeFilePath(source.path, { preserveWhitespace: true });
    const target = normalizeFilePath(directory, { preserveWhitespace: true });
    const parent = parentPath(from);
    if (!parent || !inside(from) || !inside(parent) || !inside(target) || samePath(parent, target)) return null;
    if (source.type === "directory" && within(target, from)) return null;
    const name = from.slice(from.lastIndexOf("/") + 1);
    const to = `${target}${target.endsWith("/") ? "" : "/"}${name}`;
    return { to, parent };
  }

  async function move({ source, targetDirectory }: Move) {
    const operation = options.movePath;
    const target = destination(source, targetDirectory);
    if (!operation || !target || !canMove()) return;
    const scope = { ...options.scope() };
    const version = generation;
    const sameRuntime = captureRuntimeInstance();
    const result = await operation(scope, source.path, target.to).catch(() => "failed" as const);
    const next = options.scope();
    if (version !== generation || !sameRuntime() || next.directory !== scope.directory || next.panelDirectory !== scope.panelDirectory) return;
    if (result !== "moved") {
      options.reportMoveFailure(result, target.to, targetDirectory);
      return;
    }
    if (!samePath(targetDirectory, scope.directory)) options.expandPath(scope.directory, targetDirectory);
    await Promise.allSettled([options.refreshDirectory(target.parent), options.refreshDirectory(targetDirectory)]);
  }

  // Where a move over `over` lands: into a folder, beside a file, or into the root outside any row.
  const moveTargetFor = (source: FileTreeEntry, over: FileTreeEntry | null): string | null => {
    const directory = over === null ? options.scope().directory : over.type === "directory" ? over.path : parentPath(over.path);
    return directory && destination(source, directory) ? directory : null;
  };

  const onMoveDragChange = (source: FileTreeEntry | null) => {
    const valid = source !== null && canMove() && inside(source.path);
    moveSource.set(valid ? source : null);
    if (!valid) moveDropTarget.set(null);
  };
  const onMoveDrop = (source: FileTreeEntry, targetDirectory: string) => {
    const dragged = untracked(moveSource);
    moveDropTarget.set(null);
    if (!dragged || dragged.type !== source.type || !samePath(dragged.path, source.path) || !canMove() || !destination(source, targetDirectory)) return;
    moveSource.set(null);
    const requested = { source, targetDirectory };
    if (options.confirmMove()) {
      pendingIsCurrent = captureScope();
      pendingMove.set(requested);
    } else {
      void move(requested);
    }
  };
  const handleConfirmMove = () => {
    const requested = untracked(pendingMove);
    const valid = pendingIsCurrent?.() === true;
    pendingMove.set(null);
    pendingIsCurrent = null;
    if (requested && valid) void move(requested);
  };
  const onDropStart = (id: number, directory: string) => {
    dropTarget.set(null);
    if (untracked(reading) !== null || !inside(directory) || !options.canUpload() || options.isUploading()) return;
    reading.set({ id, directory, isCurrent: captureScope() });
  };
  const onDropFiles = (over: string, dropped: FileTreeDroppedFiles) => {
    dropTarget.set(null);
    let directory = over;
    if (dropped.id) {
      const reserved = untracked(reading);
      if (reserved?.id !== dropped.id) return;
      if (dropped.lost || !reserved.isCurrent()) return failRead();
      reading.set(null);
      directory = reserved.directory;
    }
    if (!inside(directory) || !options.canUpload() || options.isUploading()) return;
    const files = dropped.items.map((item) => new File([item.bytes], item.filename, { type: item.mime }));
    if (files.length > 0) void options.uploadFiles(directory, files);
    // Folders are skipped quietly, as React's drop skips directory entries. A file
    // the zone could not read (gone, unreadable, past the limit, or a platform
    // whose drop names nothing readable) is reported instead of dropped silently.
    const folders = new Set(dropped.folders ?? []);
    const unread = dropped.rejected.filter((name) => !folders.has(name));
    if (unread.length === 1) toast.error(`${unread[0]} could not be read; use Upload in the folder menu`);
    else if (unread.length > 1) toast.error(`${unread.length} dropped files could not be read; use Upload in the folder menu`);
  };

  return {
    get canMove() { return canMove(); },
    get dropTarget() { return dropTarget(); },
    get moveDragPath() { return moveSource()?.path ?? null; },
    get moveDropTarget() { return moveDropTarget(); },
    get pendingMove() { return pendingMove(); },
    get readingDirectory() { return reading()?.directory ?? null; },
    setPendingMove: stateSetter(pendingMove),
    setDropTarget: stateSetter(dropTarget),
    setMoveDropTarget: stateSetter(moveDropTarget),
    onDropFiles,
    onDropStart,
    onDropAbandon: failRead,
    onMoveDragChange,
    onMoveDrop,
    moveTargetFor,
    handleConfirmMove,
  };
}
