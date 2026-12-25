import React from "react";
import { z } from "zod";

import { prepareFileEditorContent, serializeEditorContent } from "@/components/views/fileEditorContent";
import { fileStatSnapshotForRequestedPath } from "@/components/views/fileStatChange";
import type { FileStatSnapshot } from "@/components/views/fileStatChange";
import { EMPTY_CANVAS_READ } from "@/components/views/files/fileCanvas";
import type * as FileEncodingSaveError from "@/components/views/files/view/fileEncodingSaveError";
import type * as FileViewKinds from "@/components/views/files/view/fileViewKinds";
import type * as FileViewPaths from "@/components/views/files/view/fileViewPaths";
import type { useFileDiagram } from "@/components/views/files/view/useFilePreviewModes";
import type * as UseFileDraftAutoSaver from "@/hooks/useFileDraftAutoSaver";
import type { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { parseFileTextEncoding } from "@/lib/api/files-api";
import type { FileTextEncoding } from "@/lib/api/files-api";
import { isFileMissingError } from "@/lib/api/files-errors";
import { shouldAllowFileDraftSave, shouldScheduleFileAutosave } from "@/lib/fileEditorAutosave";
import type * as FileDrafts from "@/lib/fileDrafts";
import type { FileDraft } from "@/lib/fileDrafts";
import type * as FilePathMoves from "@/lib/filePathMoves";
import type { useI18n } from "@/lib/i18n";
import type * as RuntimeFetch from "@/lib/runtime-fetch";
import type * as ScheduledTasksApi from "@/lib/scheduledTasksApi";
import type * as SessionEvents from "@/lib/sessionEvents";
import { isBinaryFile, isDrawioFile } from "@/lib/toolHelpers";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { toast } from "../../../../../ui/toast";
import type { useFileCanvasState } from "../../../../../ui/use-file-canvas";
import type { useFileDocument } from "./useFileDocument";
import type { useFileScope } from "./useFileScope";
import type { useFileTabs } from "./useFileTabs";

export function useFileDraft() {
  const [draftContent, setDraftContent] = React.useState("");
  const [isSaving, setIsSaving] = React.useState(false);
  const autoSaveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = React.useState<"idle" | "saved">("idle");
  const autoSaveEnabled = useUIStore((state) => state.autoSaveEnabled);
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const setAutoSaveEnabled = useUIStore((state) => state.setAutoSaveEnabled);

  return { draftContent, setDraftContent, isSaving, setIsSaving, autoSaveTimerRef, autoSaveStatus, setAutoSaveStatus, autoSaveEnabled, shortcutOverrides, setAutoSaveEnabled };
}

const ReadErrorBody = z.object({ error: z.string().optional() });

export type FileSavingModules =
  & Pick<typeof FileViewPaths, "normalizePath" | "isPathWithinRoot" | "getDisplayPath">
  & Pick<typeof FileViewKinds, "opensInFileCanvas">
  & Pick<typeof FileEncodingSaveError, "fileEncodingSaveErrorMessage" | "fileEncodingToastId">
  & Pick<typeof RuntimeFetch, "runtimeFetch">
  & Pick<typeof FilePathMoves, "isFilePathMoveInFlight">
  & Pick<typeof SessionEvents, "sessionEvents">
  & Pick<typeof ScheduledTasksApi, "syncScheduledTaskLoops">
  & Pick<typeof FileDrafts, "discardFileDrafts" | "fileDraftKey" | "keepFileDraft" | "listFileDrafts" | "queueFileWrite" | "readFileDraft">
  & Pick<typeof UseFileDraftAutoSaver, "useFileDraftAutoSaver">;

export function useFileSaving({ canvasState, diagram, draft, fileDocument, scope, tabs, files, t, modules }: {
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, "binaryCanvasRef" | "canvasDirty" | "canvasEditorRef" | "canvasLastEditAtRef" | "setCanvasDirty" | "setCanvasRemountNonce">;
  diagram: Pick<ReturnType<typeof useFileDiagram>, "diagramSavedXmlRef" | "diagramXmlRef">;
  draft: Pick<ReturnType<typeof useFileDraft>, "autoSaveEnabled" | "autoSaveTimerRef" | "draftContent" | "isSaving" | "setAutoSaveStatus" | "setDraftContent" | "setIsSaving">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "activeFileLoadIdRef" | "contentDetectedBinary" | "fileContent" | "fileLoading" | "lastLoadedFileContentRef" | "lastLoadedFileRevisionRef" | "lastLoadedFileStatRef" | "loadedFileEncoding" | "loadedFileLineEnding" | "loadedFilePath" | "pendingPathMoveRef" | "setFileContent" | "setFileContentRevision" | "setLoadedFileLineEnding">;
  scope: Pick<ReturnType<typeof useFileScope>, "root">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "openPaths" | "removeUnselectedOpenPath" | "resolveFileReadOptions" | "selectedFile" | "selectedFilePathRef">;
  files: ReturnType<typeof useRuntimeAPIs>["files"];
  t: ReturnType<typeof useI18n>["t"];
  modules: FileSavingModules;
}) {
  const { binaryCanvasRef, canvasDirty, canvasEditorRef, canvasLastEditAtRef, setCanvasDirty, setCanvasRemountNonce } = canvasState;
  const { diagramSavedXmlRef, diagramXmlRef } = diagram;
  const { autoSaveEnabled, autoSaveTimerRef, draftContent, isSaving, setAutoSaveStatus, setDraftContent, setIsSaving } = draft;
  const { activeFileLoadIdRef, contentDetectedBinary, fileContent, fileLoading, lastLoadedFileContentRef, lastLoadedFileRevisionRef, lastLoadedFileStatRef, loadedFileEncoding, loadedFileLineEnding, loadedFilePath, pendingPathMoveRef, setFileContent, setFileContentRevision, setLoadedFileLineEnding } = fileDocument;
  const { root } = scope;
  const { openPaths, removeUnselectedOpenPath, resolveFileReadOptions, selectedFile, selectedFilePathRef } = tabs;
  const { normalizePath, isPathWithinRoot, getDisplayPath, opensInFileCanvas, fileEncodingSaveErrorMessage, fileEncodingToastId, runtimeFetch, isFilePathMoveInFlight, sessionEvents, syncScheduledTaskLoops, discardFileDrafts, fileDraftKey, keepFileDraft, listFileDrafts, queueFileWrite, readFileDraft, useFileDraftAutoSaver } = modules;

  const readFile = React.useCallback(async (path: string, cacheOptions?: { fresh?: boolean }): Promise<{ content: string; encoding?: FileTextEncoding }> => {
    const options = resolveFileReadOptions(path);
    if (files.readFile) {
      const result = await files.readFile(path, {
        ...options,
        directory: root || undefined,
        ...cacheOptions,
      });
      return { content: result.content ?? "", encoding: result.encoding };
    }

    const params = new URLSearchParams({ path });
    if (options.allowOutsideWorkspace) {
      params.set("allowOutsideWorkspace", "true");
    }
    if (root) {
      params.set("directory", root);
    }
    const response = await runtimeFetch(
      `/api/fs/read?${params.toString()}`,
      { cache: cacheOptions?.fresh ? "no-store" : "default", signal: AbortSignal.timeout(30_000) },
    );
    if (!response.ok) {
      const error = ReadErrorBody.safeParse(await response.json().catch(() => ({ error: response.statusText })));
      throw new Error((error.success ? error.data.error : undefined) || t("filesView.error.readFileFailed"));
    }
    return { content: await response.text(), encoding: parseFileTextEncoding(response.headers.get("x-file-encoding")) };
  }, [files, resolveFileReadOptions, root, runtimeFetch, t]);

  const readFileStat = React.useCallback(async (path: string): Promise<FileStatSnapshot | null> => {
    if (files.statFile) {
      const options = resolveFileReadOptions(path);
      const result = await files.statFile(path, { ...options, directory: root || undefined });
      return fileStatSnapshotForRequestedPath(normalizePath(path), result);
    }
    return null;
  }, [files, normalizePath, resolveFileReadOptions, root]);

  React.useEffect(() => {
    if (!root || !files.statFile || openPaths.length === 0) {
      return;
    }

    let cancelled = false;
    const paths = [...openPaths];

    void Promise.all(paths.map(async (path) => {
      try {
        const options = resolveFileReadOptions(path);
        const stat = await files.statFile?.(path, { ...options, directory: root || undefined });
        if (!cancelled && stat && !stat.isFile) {
          removeUnselectedOpenPath(root, path);
        }
      } catch (error) {
        if (!cancelled && isFileMissingError(error)) {
          removeUnselectedOpenPath(root, path);
        }
      }
    }));

    return () => {
      cancelled = true;
    };
  }, [files, openPaths, removeUnselectedOpenPath, resolveFileReadOptions, root]);

  const isDirty = draftContent !== fileContent || canvasDirty;

  const applyLoadedTextContent = React.useCallback((content: string, remountCanvas = true) => {
    const { content: editorContent, lineEnding } = prepareFileEditorContent(content);
    if (remountCanvas && opensInFileCanvas(selectedFilePathRef.current)) {
      setCanvasRemountNonce((nonce) => nonce + 1);
    }
    lastLoadedFileContentRef.current = content;
    lastLoadedFileRevisionRef.current += 1;
    setFileContentRevision((revision) => revision + 1);
    setLoadedFileLineEnding(lineEnding);
    setFileContent(editorContent);
    diagramXmlRef.current = editorContent;
    diagramSavedXmlRef.current = editorContent;
    setDraftContent(editorContent);
    return editorContent;
  }, []);

  const editDraft = React.useCallback((next: string) => {
    if (fileLoading || !loadedFilePath || loadedFilePath !== selectedFile?.path) return;
    setDraftContent(next);
    if (next === fileContent) discardFileDrafts([loadedFilePath]);
    else keepFileDraft(loadedFilePath, { draft: next, lineEnding: loadedFileLineEnding, encoding: loadedFileEncoding });
  }, [discardFileDrafts, fileContent, fileLoading, keepFileDraft, loadedFileEncoding, loadedFileLineEnding, loadedFilePath, selectedFile?.path]);

  const afterFileWritten = React.useCallback(async (path: string) => {
    if (root && isPathWithinRoot(path, root)) {
      const relativePath = getDisplayPath(root, path);
      if (relativePath) {
        sessionEvents.requestGitRefresh({ directory: root, paths: [relativePath] });
      }
    }
    if (root && /(?:^|\/)\.agents\/loops\/[^/]+\.md$/i.test(normalizePath(path))) {
      const project = useProjectsStore.getState().projects.find((entry) => normalizePath(entry.path) === normalizePath(root));
      if (project) {
        try {
          await syncScheduledTaskLoops(project.id);
        } catch {
          toast.error(t("sessions.scheduledTasks.dialog.toast.updateFailed"));
        }
      }
    }
  }, [getDisplayPath, isPathWithinRoot, normalizePath, root, sessionEvents, syncScheduledTaskLoops, t]);

  const saveKeptDraft = React.useCallback((path: string): Promise<boolean> => {
    const writeFile = files.writeFile;
    if (!readFileDraft(path)) return Promise.resolve(true);
    if (!writeFile) {
      toast.error(t("filesView.toast.savingNotSupported"));
      return Promise.resolve(false);
    }
    if (isFilePathMoveInFlight(path)) return Promise.resolve(false);
    return queueFileWrite(path, async () => {
      const kept = readFileDraft(path);
      if (!kept) return true;
      const result = await writeFile(path, serializeEditorContent(kept.draft, kept.lineEnding), { encoding: kept.encoding });
      if (!result?.success) {
        toast.error(t("filesView.toast.writeFileFailed"));
        return false;
      }
      discardFileDrafts([path], kept);
      await afterFileWritten(path);
      return true;
    }).catch((error) => {
      const encodingMessage = fileEncodingSaveErrorMessage(error, t);
      if (encodingMessage) toast.error(encodingMessage, { id: fileEncodingToastId(path) });
      else toast.error(error instanceof Error ? error.message : t("filesView.toast.saveFailed"));
      return false;
    });
  }, [afterFileWritten, discardFileDrafts, fileEncodingSaveErrorMessage, fileEncodingToastId, files, isFilePathMoveInFlight, queueFileWrite, readFileDraft, t]);

  useFileDraftAutoSaver(autoSaveEnabled ? saveKeptDraft : null);

  const autoSavedDraftsRef = React.useRef(new WeakSet<FileDraft>());
  const saveDraftsLeftBehind = React.useCallback((shownPath: string) => {
    if (!autoSaveEnabled) return;
    const shownKey = fileDraftKey(shownPath);
    for (const kept of listFileDrafts()) {
      if (fileDraftKey(kept.path) === shownKey || autoSavedDraftsRef.current.has(kept)) continue;
      autoSavedDraftsRef.current.add(kept);
      void saveKeptDraft(kept.path);
    }
  }, [autoSaveEnabled, fileDraftKey, listFileDrafts, saveKeptDraft]);

  const recordWrittenStat = React.useCallback(async (path: string, isLoaded: () => boolean) => {
    const stat = await readFileStat(path).catch(() => null);
    if (stat && isLoaded()) lastLoadedFileStatRef.current = stat;
  }, [readFileStat]);

  const saveDraft = React.useCallback(async () => {
    if (!selectedFile || !files.writeFile) {
      toast.error(t("filesView.toast.savingNotSupported"));
      return false;
    }

    const selectedIsBinary = (isBinaryFile(selectedFile.path) || contentDetectedBinary) && !binaryCanvasRef.current;
    if (!shouldAllowFileDraftSave({
      selectedFilePath: selectedFile.path,
      loadedFilePath,
      fileLoading,
      isDirty,
      draftContent,
      fileContent,
      isNonEditableBinary: selectedIsBinary,
    })) {
      if (selectedIsBinary) {
        console.warn(`[saveDraft] refusing to save binary file "${selectedFile.path}".`);
      } else if (draftContent === "" && fileContent !== "" && loadedFilePath !== selectedFile.path) {
        console.warn(
          `[saveDraft] refusing to save empty draft for "${selectedFile.path}" (${fileContent.length} bytes were expected). ` +
          "The file may have been read during a concurrent write (O_TRUNC race). " +
          "Try again after content finishes loading if the save was intentional.",
        );
      }
      return false;
    }

    if (!isDirty) {
      return true;
    }

    if (pendingPathMoveRef.current || isFilePathMoveInFlight(selectedFile.path)) {
      return false;
    }

    const loadId = activeFileLoadIdRef.current;
    const isLoaded = () => activeFileLoadIdRef.current === loadId
      || (selectedFilePathRef.current === selectedFile.path && readFileDraft(selectedFile.path)?.draft === draftContent);
    setIsSaving(true);

    try {
      const canvas = canvasDirty ? canvasEditorRef.current : null;
      if (canvasDirty && !canvas) setCanvasDirty(false);
      const canvasRead = canvas ? await canvas.getContent("save") : EMPTY_CANVAS_READ;
      if (!canvasRead.ok) {
        toast.error(canvasRead.message);
        return false;
      }
      const canvasSnapshot = canvasRead.snapshot;
      if (canvasSnapshot && "bytes" in canvasSnapshot) {
        if (!files.uploadFile) {
          toast.error(t("filesView.toast.savingNotSupported"));
          return false;
        }
        lastLoadedFileStatRef.current = null;
        const uploadFile = files.uploadFile;
        const written = await queueFileWrite(selectedFile.path, () => uploadFile(selectedFile.path, new Blob([canvasSnapshot.bytes]), { overwrite: true }));
        if (!written?.success) {
          toast.error(t("filesView.toast.writeFileFailed"));
          return false;
        }
        await recordWrittenStat(selectedFile.path, isLoaded);
        if (isLoaded()) canvasEditorRef.current?.markSaved(canvasSnapshot.signature);
      } else {
        const contentToWrite = serializeEditorContent(canvasSnapshot ? canvasSnapshot.content : draftContent, loadedFileLineEnding);
        const writeFile = files.writeFile;
        const result = await queueFileWrite(selectedFile.path, () => writeFile(selectedFile.path, contentToWrite, { encoding: loadedFileEncoding }));
        if (!result?.success) {
          toast.error(t("filesView.toast.writeFileFailed"));
          return false;
        }
        await recordWrittenStat(selectedFile.path, isLoaded);
        if (isLoaded() && canvasSnapshot) {
          applyLoadedTextContent(contentToWrite, false);
          canvasEditorRef.current?.markSaved(canvasSnapshot.signature);
        } else if (isLoaded()) {
          setFileContent(draftContent);
          lastLoadedFileContentRef.current = contentToWrite;
          lastLoadedFileRevisionRef.current += 1;
        }
      }
      if (isLoaded() && isDrawioFile(selectedFile.path)) {
        diagramXmlRef.current = draftContent;
        diagramSavedXmlRef.current = draftContent;
      }
      const savedDraft = readFileDraft(selectedFile.path);
      if (savedDraft?.draft === draftContent) discardFileDrafts([selectedFile.path], savedDraft);
      await afterFileWritten(selectedFile.path);
      return true;
    } catch (error) {
      const encodingMessage = fileEncodingSaveErrorMessage(error, t);
      if (encodingMessage) {
        toast.error(encodingMessage, { id: fileEncodingToastId(selectedFile.path) });
      } else {
        toast.error(error instanceof Error ? error.message : t("filesView.toast.saveFailed"));
      }
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [afterFileWritten, applyLoadedTextContent, contentDetectedBinary, draftContent, canvasDirty, discardFileDrafts, fileContent, fileEncodingSaveErrorMessage, fileEncodingToastId, fileLoading, files, isDirty, isFilePathMoveInFlight, loadedFileEncoding, loadedFileLineEnding, loadedFilePath, queueFileWrite, readFileDraft, recordWrittenStat, root, selectedFile, t]);

  React.useEffect(() => {
    if (autoSaveEnabled) {
      return;
    }

    setAutoSaveStatus("idle");
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
  }, [autoSaveEnabled]);

  const AUTO_SAVE_DELAY = 1500;

  React.useEffect(() => {
    const canWrite = Boolean(selectedFile && files.writeFile);
    const selectedIsBinary = Boolean(selectedFile?.path && (isBinaryFile(selectedFile.path) || contentDetectedBinary)) && !binaryCanvasRef.current;
    if (!shouldScheduleFileAutosave({
      autoSaveEnabled,
      isDirty,
      canWrite,
      isSaving,
      fileLoading,
      selectedFilePath: selectedFile?.path,
      loadedFilePath,
      isNonEditableBinary: selectedIsBinary,
    })) {
      return;
    }

    const schedule = (delay: number) => {
      autoSaveTimerRef.current = setTimeout(() => {
        const quietFor = Date.now() - canvasLastEditAtRef.current;
        if (quietFor < AUTO_SAVE_DELAY) {
          schedule(AUTO_SAVE_DELAY - quietFor);
          return;
        }
        void saveDraft().then((saved) => {
          if (!saved) return;
          setAutoSaveStatus("saved");
          setTimeout(() => setAutoSaveStatus("idle"), 2000);
        });
      }, delay);
    };
    schedule(AUTO_SAVE_DELAY);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [autoSaveEnabled, contentDetectedBinary, draftContent, fileContent, fileLoading, isDirty, loadedFilePath, selectedFile, files.writeFile, isSaving, saveDraft]);

  React.useEffect(() => {
    setAutoSaveStatus("idle");
  }, [selectedFile?.path]);

  const saveNow = React.useCallback(() => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (!isSaving) {
      void saveDraft().then((saved) => {
        if (!saved) return;
        setAutoSaveStatus("saved");
        setTimeout(() => setAutoSaveStatus("idle"), 2000);
      });
    }
  }, [isSaving, saveDraft]);

  return {
    readFile, readFileStat, isDirty, applyLoadedTextContent, editDraft, saveDraft, saveKeptDraft, saveDraftsLeftBehind, AUTO_SAVE_DELAY, saveNow,
  };
}
