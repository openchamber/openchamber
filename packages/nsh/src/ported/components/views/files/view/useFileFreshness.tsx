import { lifecycle, untracked } from "nsh";
import React from "react";

import { createFileContentPoller } from "@/components/views/fileContentPoller";
import { hasFileStatChanged, openFilePollStep } from "@/components/views/fileStatChange";
import type * as FileViewPaths from "@/components/views/files/view/fileViewPaths";
import type { useFileDiagram } from "@/components/views/files/view/useFilePreviewModes";
import { isFileMissingError } from "@/lib/api/files-errors";
import type { FileTextEncoding } from "@/lib/api/types";
import { subscribeToFileContentInvalidation } from "@/lib/fileContentInvalidation";
import type * as FilePathMoves from "@/lib/filePathMoves";
import type { useI18n } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { isBinaryFile, isDrawioFile, isImageFile, looksLikeBinaryText } from "@/lib/toolHelpers";
import type * as WatchedFiles from "@/lib/watchedFiles";

import type { useFileDocument } from "./useFileDocument";
import type { useFileDraft, useFileSaving } from "./useFileSaving";
import type { useFileScope } from "./useFileScope";
import type { useFileTabs } from "./useFileTabs";

const MAX_CONTENT_POLL_BYTES = 200_000;
const WATCHED_FILE_POLL_MS = 30_000;

export type FileFreshnessModules =
  & Pick<typeof FilePathMoves, "isFilePathMoveInFlight">
  & Pick<typeof WatchedFiles, "watchFileOnScreen">
  & Pick<typeof FileViewPaths, "normalizePath">;

const isAppHidden = () => untracked(lifecycle) === "background";

export function useFileFreshness({ diagram, draft, fileDocument, fileSaving, scope, tabs, t, visible, modules }: {
  diagram: Pick<ReturnType<typeof useFileDiagram>, "diagramSavedXmlRef" | "diagramXmlRef">;
  draft: Pick<ReturnType<typeof useFileDraft>, "setDraftContent">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "activeFileLoadIdRef" | "contentDetectedBinary" | "failedFilePath" | "lastLoadedFileContentRef" | "lastLoadedFileRevisionRef" | "lastLoadedFileStatRef" | "loadedFilePath" | "loadingFilePathRef" | "missingSeenPathRef" | "pendingPathMoveRef" | "setDesktopImageSrc" | "setFailedFilePath" | "setFileContent" | "setFileContentRevision" | "setFileError" | "setLoadedFileEncoding" | "setLoadedFilePath">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "applyLoadedTextContent" | "isDirty" | "readFile" | "readFileStat">;
  scope: Pick<ReturnType<typeof useFileScope>, "fileScopeRef" | "root">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  t: ReturnType<typeof useI18n>["t"];
  visible: boolean;
  modules: FileFreshnessModules;
}) {
  const { diagramSavedXmlRef, diagramXmlRef } = diagram;
  const { setDraftContent } = draft;
  const { activeFileLoadIdRef, contentDetectedBinary, failedFilePath, lastLoadedFileContentRef, lastLoadedFileRevisionRef, lastLoadedFileStatRef, loadedFilePath, loadingFilePathRef, missingSeenPathRef, pendingPathMoveRef, setDesktopImageSrc, setFailedFilePath, setFileContent, setFileContentRevision, setFileError, setLoadedFileEncoding, setLoadedFilePath } = fileDocument;
  const { applyLoadedTextContent, isDirty, readFile, readFileStat } = fileSaving;
  const { fileScopeRef, root } = scope;
  const { selectedFile } = tabs;
  const { isFilePathMoveInFlight, watchFileOnScreen, normalizePath } = modules;

  const isDirtyRef = React.useRef(isDirty);
  isDirtyRef.current = isDirty;

  const reloadSelectedFile = React.useCallback(() => {
    activeFileLoadIdRef.current += 1;
    loadingFilePathRef.current = null;
    lastLoadedFileStatRef.current = null;
    setDesktopImageSrc("");
    setFileError(null);
    setLoadedFilePath(null);
    setFileContentRevision((revision) => revision + 1);
  }, []);

  React.useEffect(() => subscribeToFileContentInvalidation(({ runtimeKey, paths }) => {
    const selectedPath = selectedFile?.path;
    if (
      runtimeKey !== getRuntimeKey()
      || !selectedPath
      || isDirtyRef.current
      || !paths.includes(normalizePath(selectedPath))
    ) {
      return;
    }

    reloadSelectedFile();
  }), [normalizePath, reloadSelectedFile, selectedFile?.path]);

  const pollOnScreenRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    if (!visible || !selectedFile?.path || (loadedFilePath !== selectedFile.path && failedFilePath !== selectedFile.path)) {
      return;
    }

    const selectedPath = selectedFile.path;
    const showsFailure = failedFilePath === selectedPath;
    const requestRuntime = getRuntimeKey();
    const requestScope = fileScopeRef.current;
    const hasUnsavedChanges = () => isDirtyRef.current || (
      isDrawioFile(selectedPath) && diagramXmlRef.current !== diagramSavedXmlRef.current
    );
    let readEncoding: FileTextEncoding | undefined;
    const contentPoller = !isBinaryFile(selectedPath) && !isImageFile(selectedPath) && !contentDetectedBinary
      ? createFileContentPoller({
          readContent: async () => {
            const text = await readFile(selectedPath, { fresh: true });
            readEncoding = text.encoding;
            return text.content;
          },
          getLoadedContent: () => lastLoadedFileContentRef.current,
          getLoadedRevision: () => lastLoadedFileRevisionRef.current,
          isDirty: hasUnsavedChanges,
          applyContent: (content) => {
            if (cancelled || getRuntimeKey() !== requestRuntime || fileScopeRef.current !== requestScope) return;
            if (looksLikeBinaryText(content)) {
              setLoadedFilePath(null);
              return;
            }
            applyLoadedTextContent(content);
            setLoadedFileEncoding(readEncoding);
          },
        })
      : null;

    let cancelled = false;
    let polling = false;
    let pollAgain = false;
    const poll = () => {
      if (isAppHidden()) {
        return;
      }
      if (polling) {
        pollAgain = true;
        return;
      }

      polling = true;
      void readFileStat(selectedPath)
        .then(async (latestStat) => {
          if (cancelled || getRuntimeKey() !== requestRuntime || fileScopeRef.current !== requestScope || !latestStat) {
            return;
          }

          const sawMissing = missingSeenPathRef.current === selectedPath;
          const step = openFilePollStep({ stat: "found", showsFailure, sawMissing, hasUnsavedChanges: hasUnsavedChanges(), moving: false });
          if (step === "reload") {
            lastLoadedFileStatRef.current = null;
            setLoadedFilePath(null);
            setFileContentRevision((revision) => revision + 1);
            return;
          }
          if (step !== "check-changes") {
            return;
          }

          const previousStat = lastLoadedFileStatRef.current;
          if (!previousStat || previousStat.path !== selectedPath) {
            lastLoadedFileStatRef.current = latestStat;
            return;
          }

          if (!hasFileStatChanged(previousStat, latestStat)) {
            return;
          }

          if (contentPoller && latestStat.size <= MAX_CONTENT_POLL_BYTES) {
            const observed = await contentPoller.poll();
            if (observed && !cancelled) {
              lastLoadedFileStatRef.current = latestStat;
            }
            return;
          }

          if (isDirtyRef.current) {
            return;
          }

          lastLoadedFileStatRef.current = latestStat;
          setLoadedFilePath(null);
          setFileContentRevision((revision) => revision + 1);
        })
        .catch((error) => {
          if (cancelled || getRuntimeKey() !== requestRuntime || fileScopeRef.current !== requestScope) return;
          const stat = isFileMissingError(error) ? "missing" : "failed";
          const sawMissing = missingSeenPathRef.current === selectedPath;
          const moving = isFilePathMoveInFlight(selectedPath) || pendingPathMoveRef.current !== null;
          if (openFilePollStep({ stat, showsFailure, sawMissing, hasUnsavedChanges: hasUnsavedChanges(), moving }) !== "show-missing") {
            return;
          }
          missingSeenPathRef.current = selectedPath;
          lastLoadedFileStatRef.current = null;
          setFileContent("");
          setDraftContent("");
          setFileError(error instanceof Error ? error.message : t("filesView.error.readFileFailed"));
          setFailedFilePath(selectedPath);
        })
        .finally(() => {
          polling = false;
          if (pollAgain && !cancelled) {
            pollAgain = false;
            poll();
          }
        });
    };
    poll();
    let interval = setInterval(poll, 2000);
    const watch = root ? watchFileOnScreen(root, selectedPath, poll) : null;
    void watch?.watching.then((watching) => {
      if (!watching || cancelled) return;
      clearInterval(interval);
      interval = setInterval(poll, WATCHED_FILE_POLL_MS);
    });
    pollOnScreenRef.current = poll;

    return () => {
      cancelled = true;
      contentPoller?.dispose();
      clearInterval(interval);
      watch?.stop();
      if (pollOnScreenRef.current === poll) pollOnScreenRef.current = null;
    };
  }, [applyLoadedTextContent, contentDetectedBinary, failedFilePath, isFilePathMoveInFlight, loadedFilePath, readFile, readFileStat, root, selectedFile?.path, t, visible, watchFileOnScreen]);

  const appHidden = lifecycle() === "background";
  const appWasHiddenRef = React.useRef(appHidden);
  React.useEffect(() => {
    const shown = appWasHiddenRef.current && !appHidden;
    appWasHiddenRef.current = appHidden;
    if (shown) pollOnScreenRef.current?.();
  }, [appHidden]);

  return {
    reloadSelectedFile,
  };
}
