import React from "react";
import type { EditorPosition, EditorRef } from "nsh/base";

import { pendingFileNavigationStep } from "@/components/views/pendingFileNavigation";
import { normalizePath } from "@/components/views/files/view/fileViewPaths";
import type { useFileOpening } from "@/components/views/files/view/useFileOpening";
import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileDraft } from "@/components/views/files/view/useFileSaving";
import type { useFileEditor } from "@/components/views/files/view/useFileEditorExtensions";
import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useFileViewModes } from "@/components/views/files/view/useFilePreviewModes";
import { useUIStore } from "@/stores/useUIStore";

import type { useFileCloseState } from "./useFileClosing";

// React compares CodeMirror's document with the draft by length and by its
// first and last 128 characters. NSH's editor hands its text over
// asynchronously (`EditorRef.value()`, line breaks as `\n`, as CodeMirror
// counts them), and the same comparison runs on that text.
export const isEditorTextSyncedWithDraft = (text: string, expectedContent: string): boolean => {
  if (text.length !== expectedContent.length) {
    return false;
  }

  if (expectedContent.length === 0) {
    return true;
  }

  const sampleSize = Math.min(128, expectedContent.length);
  const startSample = text.slice(0, sampleSize);
  if (startSample !== expectedContent.slice(0, sampleSize)) {
    return false;
  }

  const endFrom = Math.max(0, expectedContent.length - sampleSize);
  const endSample = text.slice(endFrom, expectedContent.length);
  return endSample === expectedContent.slice(endFrom);
};

// React's target: the requested line clamped to the document's lines, the
// requested column (1-based, at least 1) clamped to the line's length. NSH's
// editor counts lines and columns from 0.
export const editorNavigationTarget = (text: string, line: number, column: number | undefined): EditorPosition => {
  const lines = text.split("\n");
  const targetLineNumber = Math.max(1, Math.min(line, lines.length));
  const targetColumn = Math.max(1, column || 1);
  const lineLength = Math.max(0, lines[targetLineNumber - 1]?.length ?? 0);
  return { line: targetLineNumber - 1, column: Math.min(lineLength, targetColumn - 1) };
};

// React's `dispatch({ selection: { anchor }, effects: scrollIntoView(pos, { y: 'center' }) })`
// and `focus()`.
const placeCaret = (view: EditorRef, position: EditorPosition) => {
  view.setSelections([{ anchor: position, head: position }]);
  view.revealPosition(position, true);
  view.focus();
};

type FileEditorView = { editorViewRef: React.RefObject<EditorRef | null> };

export function useFileNavigation({ closeState, draft, editor, fileDocument, fileKinds, fileOpening, navigationRequests, scope, tabs, viewModes }: {
  closeState: Pick<ReturnType<typeof useFileCloseState>, "confirmDiscardOpen">;
  draft: Pick<ReturnType<typeof useFileDraft>, "draftContent">;
  editor: Pick<ReturnType<typeof useFileEditor>, "editorViewReadyNonce" | "setEditorViewReadyNonce"> & FileEditorView;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "failedFilePath" | "fileError" | "fileLoading" | "loadedFilePath">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "canEdit" | "isSelectedImage" | "isSelectedPdf" | "isUnsupportedBinary">;
  fileOpening: Pick<ReturnType<typeof useFileOpening>, "handleSelectFile">;
  navigationRequests: Pick<ReturnType<typeof useFileNavigationRequests>, "pendingFileFocusPath" | "pendingFileNavigation" | "pendingNavigationCycleRef" | "pendingNavigationRafRef" | "setPendingFileFocusPath" | "setPendingFileNavigation">;
  scope: Pick<ReturnType<typeof useFileScope>, "root" | "zoneInteractive">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile" | "toFileNode">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "setTextViewMode" | "textViewMode">;
}) {
  const { confirmDiscardOpen } = closeState;
  const { draftContent } = draft;
  const { editorViewReadyNonce, editorViewRef, setEditorViewReadyNonce } = editor;
  const { failedFilePath, fileError, fileLoading, loadedFilePath } = fileDocument;
  const { canEdit, isSelectedImage, isSelectedPdf, isUnsupportedBinary } = fileKinds;
  const { handleSelectFile } = fileOpening;
  const { pendingFileFocusPath, pendingFileNavigation, pendingNavigationCycleRef, pendingNavigationRafRef, setPendingFileFocusPath, setPendingFileNavigation } = navigationRequests;
  const { root, zoneInteractive } = scope;
  const { selectedFile, toFileNode } = tabs;
  const { setTextViewMode, textViewMode } = viewModes;

  React.useEffect(() => {
    if (!pendingFileNavigation || !root) {
      return;
    }

    const scheduleNavigationRetry = () => {
      if (typeof window === "undefined") {
        return;
      }
      if (pendingNavigationRafRef.current !== null) {
        return;
      }

      pendingNavigationRafRef.current = window.requestAnimationFrame(() => {
        pendingNavigationRafRef.current = null;
        setEditorViewReadyNonce((value) => value + 1);
      });
    };

    const targetPath = normalizePath(pendingFileNavigation.path);
    if (!targetPath) {
      setPendingFileNavigation(null);
      pendingNavigationCycleRef.current = { key: "", attempts: 0, targetShown: false };
      return;
    }

    const navigationKey = `${targetPath}:${pendingFileNavigation.line}:${pendingFileNavigation.column ?? 1}`;
    if (pendingNavigationCycleRef.current.key !== navigationKey) {
      pendingNavigationCycleRef.current = { key: navigationKey, attempts: 0, targetShown: false };
    }
    const selectedPath = selectedFile?.path ?? null;
    if (selectedPath === targetPath) {
      pendingNavigationCycleRef.current.targetShown = true;
    }

    const step = pendingFileNavigationStep({
      selectedPath,
      targetPath,
      targetShown: pendingNavigationCycleRef.current.targetShown,
      targetSettled: !fileLoading && (loadedFilePath === targetPath || failedFilePath === targetPath),
      showsText: failedFilePath !== targetPath && !fileError && !isSelectedImage && !isSelectedPdf && !isUnsupportedBinary,
      canEdit,
      textViewMode,
    });

    if (step === "select-target") {
      if (!confirmDiscardOpen) {
        void handleSelectFile(toFileNode(targetPath));
      }
      return;
    }

    if (step === "wait") {
      return;
    }

    if (step === "end") {
      setPendingFileNavigation(null);
      pendingNavigationCycleRef.current = { key: "", attempts: 0, targetShown: false };
      return;
    }

    if (step === "show-editor") {
      setTextViewMode("edit");
      return;
    }

    if (!zoneInteractive) {
      return;
    }

    const view = editorViewRef.current;
    if (!view) {
      scheduleNavigationRetry();
      return;
    }

    // React reads CodeMirror's state synchronously. NSH's editor answers its
    // text and selections asynchronously, so the rest of this run waits for
    // them and is dropped when the effect has run again or the editor changed
    // meanwhile, the same as a React run that a newer one replaced.
    let stale = false;
    const navigation = pendingFileNavigation;
    void Promise.all([view.value(), view.selections()]).then(([text, selections]) => {
      if (stale || editorViewRef.current !== view) {
        return;
      }

      if (!isEditorTextSyncedWithDraft(text, draftContent)) {
        scheduleNavigationRetry();
        return;
      }

      const targetPosition = editorNavigationTarget(text, navigation.line, navigation.column);
      const head = selections.at(-1)?.head;
      const isAtTarget = head?.line === targetPosition.line && head.column === targetPosition.column;
      const shouldDispatch = !isAtTarget || pendingNavigationCycleRef.current.attempts === 0;

      if (shouldDispatch) {
        pendingNavigationCycleRef.current.attempts += 1;
        placeCaret(view, targetPosition);
        scheduleNavigationRetry();
        return;
      }

      if (typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          const syncedView = editorViewRef.current;
          if (!syncedView) {
            return;
          }

          placeCaret(syncedView, targetPosition);
        });
      }

      setPendingFileNavigation(null);
      pendingNavigationCycleRef.current = { key: "", attempts: 0, targetShown: false };
    }, () => {
      // The editor went away while it answered: try again on the next frame,
      // as React does while there is no view.
      if (!stale) scheduleNavigationRetry();
    });
    return () => {
      stale = true;
    };
  }, [
    canEdit,
    confirmDiscardOpen,
    draftContent,
    editorViewReadyNonce,
    failedFilePath,
    fileError,
    fileLoading,
    isSelectedImage,
    isSelectedPdf,
    isUnsupportedBinary,
    loadedFilePath,
    handleSelectFile,
    pendingFileNavigation,
    root,
    selectedFile?.path,
    setPendingFileNavigation,
    textViewMode,
    toFileNode,
    zoneInteractive,
  ]);

  React.useEffect(() => {
    if (!pendingFileFocusPath || !root || !zoneInteractive) {
      return;
    }

    const targetPath = normalizePath(pendingFileFocusPath);
    if (!targetPath) {
      setPendingFileFocusPath(null);
      return;
    }

    if (selectedFile?.path !== targetPath) {
      return;
    }

    if (fileLoading || (loadedFilePath !== targetPath && failedFilePath !== targetPath)) {
      return;
    }

    if (failedFilePath !== targetPath && !fileError && !isSelectedImage && !isSelectedPdf && !isUnsupportedBinary && canEdit && textViewMode === "edit") {
      const view = editorViewRef.current;
      if (!view) return;
      let stale = false;
      void view.value().then(() => {
        if (stale || editorViewRef.current !== view) return;
        view.focus();
        setPendingFileFocusPath(null);
      }, () => {
        if (!stale) setEditorViewReadyNonce((value) => value + 1);
      });
      return () => {
        stale = true;
      };
    }

    setPendingFileFocusPath(null);
  }, [
    canEdit,
    editorViewReadyNonce,
    editorViewRef,
    failedFilePath,
    fileError,
    fileLoading,
    isSelectedImage,
    isSelectedPdf,
    isUnsupportedBinary,
    loadedFilePath,
    pendingFileFocusPath,
    root,
    selectedFile?.path,
    setEditorViewReadyNonce,
    setPendingFileFocusPath,
    textViewMode,
    zoneInteractive,
  ]);

  return {
  };
}

export function useFileNavigationMask({ fileDocument, fileKinds, navigationRequests, tabs }: {
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "fileError" | "fileLoading">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "isSelectedNonText">;
  navigationRequests: Pick<ReturnType<typeof useFileNavigationRequests>, "pendingFileNavigation">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFilePath">;
}) {
  const { fileError, fileLoading } = fileDocument;
  const { isSelectedNonText } = fileKinds;
  const { pendingFileNavigation } = navigationRequests;
  const { selectedFilePath } = tabs;
  const pendingNavigationTargetPath = React.useMemo(
    () => normalizePath(pendingFileNavigation?.path ?? ""),
    [pendingFileNavigation?.path],
  );
  const shouldMaskEditorForPendingNavigation = Boolean(
    pendingFileNavigation
      && pendingNavigationTargetPath
      && selectedFilePath
      && selectedFilePath === pendingNavigationTargetPath
      && !fileLoading
      && !fileError
      && !isSelectedNonText,
  );

  return { shouldMaskEditorForPendingNavigation };
}

export function useFileNavigationRequests() {
  const pendingNavigationRafRef = React.useRef<number | null>(null);
  const pendingNavigationCycleRef = React.useRef<{ key: string; attempts: number; targetShown: boolean }>({ key: "", attempts: 0, targetShown: false });

  React.useEffect(() => {
    return () => {
      if (pendingNavigationRafRef.current !== null && typeof window !== "undefined") {
        window.cancelAnimationFrame(pendingNavigationRafRef.current);
        pendingNavigationRafRef.current = null;
      }
    };
  }, []);
  const pendingFileNavigation = useUIStore((state) => state.pendingFileNavigation);
  const setPendingFileNavigation = useUIStore((state) => state.setPendingFileNavigation);
  const pendingFileFocusPath = useUIStore((state) => state.pendingFileFocusPath);
  const setPendingFileFocusPath = useUIStore((state) => state.setPendingFileFocusPath);

  return { pendingNavigationRafRef, pendingNavigationCycleRef, pendingFileNavigation, setPendingFileNavigation, pendingFileFocusPath, setPendingFileFocusPath };
}
