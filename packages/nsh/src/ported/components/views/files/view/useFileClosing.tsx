import React from "react";
import type { ViewRef } from "nsh";

import type { FileNode, FilesViewProps } from "@/components/views/files/view/fileViewTypes";
import type { useFileSaving, useFileDraft } from "@/components/views/files/view/useFileSaving";
import type { useFileOpening } from "@/components/views/files/view/useFileOpening";
import type { useFileCanvasState } from "@/components/views/files/view/useFileCanvas";
import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileLayout } from "@/components/views/files/view/useFileLayout";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import { registerCloseTabTarget } from "@/lib/closeTabTarget";
import { closeFilesKeepingDrafts, discardFileDrafts, readFileDraft, settlePendingDraftClose, useFileDraftsStore } from "@/lib/fileDrafts";

// registerCloseTabTarget ranks targets of one priority by the last pointer or
// focus inside their DOM area (`closest`, `contains`). NSH delivers neither
// event to `window` and its views are no DOM elements, so the area is empty
// and the newest registration wins among equals.
const NO_DOM_AREA: { current: null } = { current: null };

export function useFileCloseState() {
  const [confirmDiscardOpen, setConfirmDiscardOpen] = React.useState(false);
  const pendingSelectFileRef = React.useRef<FileNode | null>(null);
  const pendingCloseRef = React.useRef<{ path: string; close: () => void } | null>(null);
  const skipDirtyOnceRef = React.useRef(false);

  return { confirmDiscardOpen, setConfirmDiscardOpen, pendingSelectFileRef, pendingCloseRef, skipDirtyOnceRef };
}

export function useFileClosing({ canvasState, closeState, draft, fileDocument, fileOpening, fileSaving, layout, scope, tabs, isMobile, onCloseFile, visible }: {
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, "canvasDirtyRef" | "setCanvasDirty" | "setCanvasRemountNonce">;
  closeState: Pick<ReturnType<typeof useFileCloseState>, "pendingCloseRef" | "pendingSelectFileRef" | "setConfirmDiscardOpen" | "skipDirtyOnceRef">;
  draft: Pick<ReturnType<typeof useFileDraft>, "setDraftContent">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "fileContent" | "setDesktopImageSrc" | "setFileContent" | "setFileError" | "setLoadedFilePath">;
  fileOpening: Pick<ReturnType<typeof useFileOpening>, "getNextOpenFile" | "handleSelectFile">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "saveDraft" | "saveKeptDraft">;
  layout: Pick<ReturnType<typeof useFileLayout>, "setShowMobilePageContent">;
  scope: Pick<ReturnType<typeof useFileScope>, "root">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "openFiles" | "removeOpenPath" | "selectedFile" | "setSelectedPath">;
  isMobile: boolean;
  onCloseFile: FilesViewProps["onCloseFile"];
  visible: boolean;
}) {
  const { canvasDirtyRef, setCanvasDirty, setCanvasRemountNonce } = canvasState;
  const { pendingCloseRef, pendingSelectFileRef, setConfirmDiscardOpen, skipDirtyOnceRef } = closeState;
  const { setDraftContent } = draft;
  const { fileContent, setDesktopImageSrc, setFileContent, setFileError, setLoadedFilePath } = fileDocument;
  const { getNextOpenFile, handleSelectFile } = fileOpening;
  const { saveDraft, saveKeptDraft } = fileSaving;
  const { setShowMobilePageContent } = layout;
  const { root } = scope;
  const { openFiles, removeOpenPath, selectedFile, setSelectedPath } = tabs;

  const closeOpenFile = React.useCallback((path: string, nextFile: FileNode | null) => {
    if (onCloseFile) {
      onCloseFile(path);
      return;
    }

    if (root) {
      removeOpenPath(root, path);
    }

    if (selectedFile?.path !== path) {
      return;
    }

    if (nextFile) {
      skipDirtyOnceRef.current = true;
      void handleSelectFile(nextFile);
      return;
    }

    if (root) {
      setSelectedPath(root, null);
    }
    setFileContent("");
    setFileError(null);
    setDesktopImageSrc("");
    setLoadedFilePath(null);
    if (isMobile) {
      setShowMobilePageContent(false);
    }
  }, [handleSelectFile, isMobile, onCloseFile, removeOpenPath, root, selectedFile?.path, setSelectedPath, skipDirtyOnceRef]);

  const cancelCanvasAction = React.useCallback(() => {
    pendingSelectFileRef.current = null;
    pendingCloseRef.current = null;
    setConfirmDiscardOpen(false);
  }, [pendingCloseRef, pendingSelectFileRef, setConfirmDiscardOpen]);

  const continueCanvasAction = React.useCallback(() => {
    const nextFile = pendingSelectFileRef.current;
    const pending = pendingCloseRef.current;
    cancelCanvasAction();
    if (pending) pending.close();
    else if (nextFile) {
      skipDirtyOnceRef.current = true;
      return handleSelectFile(nextFile);
    }
  }, [cancelCanvasAction, handleSelectFile, pendingCloseRef, pendingSelectFileRef, skipDirtyOnceRef]);

  const discardAndContinue = React.useCallback(() => {
    setCanvasDirty(false);
    setCanvasRemountNonce((nonce) => nonce + 1);
    setDraftContent(fileContent);
    const discardedPath = pendingCloseRef.current?.path ?? selectedFile?.path;
    if (discardedPath) discardFileDrafts([discardedPath]);
    void continueCanvasAction();
  }, [continueCanvasAction, fileContent, pendingCloseRef, selectedFile?.path, setCanvasDirty, setCanvasRemountNonce, setDraftContent]);

  const saveAndContinue = React.useCallback(async () => {
    if (await saveDraft()) await continueCanvasAction();
  }, [continueCanvasAction, saveDraft]);

  const closeFiles = React.useCallback((paths: readonly string[], close: () => void) => {
    const path = selectedFile?.path;
    const guardedClose = () => closeFilesKeepingDrafts(paths, close);
    if (path && canvasDirtyRef.current && paths.includes(path)) {
      pendingSelectFileRef.current = null;
      pendingCloseRef.current = { path, close: guardedClose };
      setConfirmDiscardOpen(true);
      return;
    }
    guardedClose();
  }, [canvasDirtyRef, pendingCloseRef, pendingSelectFileRef, selectedFile?.path, setConfirmDiscardOpen]);

  const handleCloseFile = React.useCallback((path: string) => {
    closeFiles([path], () => closeOpenFile(path, getNextOpenFile(path, openFiles)));
  }, [closeFiles, closeOpenFile, getNextOpenFile, openFiles]);

  const askedDraftClose = useFileDraftsStore((state) => state.pendingClose);
  const [savingDrafts, setSavingDrafts] = React.useState(false);
  const discardDraftsAndClose = React.useCallback(() => {
    const pending = useFileDraftsStore.getState().pendingClose;
    if (!pending) return;
    settlePendingDraftClose();
    discardFileDrafts(pending.paths);
    pending.close();
  }, []);
  const saveDraftsAndClose = React.useCallback(async () => {
    const pending = useFileDraftsStore.getState().pendingClose;
    if (!pending) return;
    setSavingDrafts(true);
    const saved = await Promise.all(pending.paths.map(saveKeptDraft)).finally(() => setSavingDrafts(false));
    if (!saved.every(Boolean) || pending.paths.some(readFileDraft) || useFileDraftsStore.getState().pendingClose !== pending) return;
    settlePendingDraftClose();
    pending.close();
  }, [saveKeptDraft]);

  const handleCloseFileRef = React.useRef(handleCloseFile);
  React.useEffect(() => {
    handleCloseFileRef.current = handleCloseFile;
  }, [handleCloseFile]);
  const closeTargetPath = selectedFile?.path ?? null;
  // The Files view's root view: the unit sets it from the root View's `ref`.
  const rootRef = React.useRef<ViewRef | null>(null);
  React.useEffect(() => {
    if (!visible || !closeTargetPath) return;
    return registerCloseTabTarget(() => handleCloseFileRef.current(closeTargetPath), NO_DOM_AREA);
  }, [closeTargetPath, visible]);
  return {
    closeFiles, cancelCanvasAction, discardAndContinue, saveAndContinue, rootRef, askedDraftClose, savingDrafts, discardDraftsAndClose, saveDraftsAndClose,
  };
}
