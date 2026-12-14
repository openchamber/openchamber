import React from "react";
import { z } from "zod";

import { EMPTY_CANVAS_READ } from "@/components/views/files/fileCanvas";
import type { fileEncodingSaveErrorMessage, fileEncodingToastId } from "@/components/views/files/view/fileEncodingSaveError";
import type { isHtmlFile, isMarkdownFile, opensInFileCanvas } from "@/components/views/files/view/fileViewKinds";
import type { PreviewViewMode, TextViewMode } from "@/components/views/files/view/fileViewTypes";
import type { useFileCanvasState } from "@/components/views/files/view/useFileCanvas";
import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileDraft, useFileSaving } from "@/components/views/files/view/useFileSaving";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type { discardFileDrafts, queueFileWrite, readFileDraft } from "@/lib/fileDrafts";
import type { isFilePathMoveInFlight } from "@/lib/filePathMoves";
import type { useI18n } from "@/lib/i18n";
import { isDrawioFile } from "@/lib/toolHelpers";
import { useConfigStore } from "@/stores/useConfigStore";
import type { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";

import { toast } from "../../../../../ui/toast";

import type { useFileKinds } from "./useFileKinds";
import type { useFileMarkdownPreview } from "./useFileMarkdownPreview";

export type DiagramEditorHandle = { getXml: () => string };

type DiagramEditorRef = React.RefObject<DiagramEditorHandle | null>;

export type FilePreviewModesModules = {
  isMarkdownFile: typeof isMarkdownFile;
  isHtmlFile: typeof isHtmlFile;
  opensInFileCanvas: typeof opensInFileCanvas;
  useFilesViewTabsStore: Pick<typeof useFilesViewTabsStore, "getState">;
  isFilePathMoveInFlight: typeof isFilePathMoveInFlight;
  fileEncodingSaveErrorMessage: typeof fileEncodingSaveErrorMessage;
  fileEncodingToastId: typeof fileEncodingToastId;
  discardFileDrafts: typeof discardFileDrafts;
  queueFileWrite: typeof queueFileWrite;
  readFileDraft: typeof readFileDraft;
};

const FileViewerModeDetail = z.object({ enabled: z.unknown().optional() });

export const MD_VIEWER_MODE_KEY = "openchamber:files:md-viewer-mode";
export const HTML_VIEWER_MODE_KEY = "openchamber:files:html-viewer-mode";
export const JSON_VIEWER_MODE_KEY = "openchamber:files:json-viewer-mode";

const readStored = <T extends string>(key: string, allowed: readonly T[]): T | null => {
  try {
    const stored = localStorage.getItem(key);
    return allowed.find((mode) => mode === stored) ?? null;
  } catch {
    return null;
  }
};

const writeStored = (entries: readonly (readonly [string, string])[]) => {
  try {
    for (const [key, value] of entries) localStorage.setItem(key, value);
  } catch {
    return;
  }
};

export const storedPreviewMode = (key: string, fallback: PreviewViewMode): PreviewViewMode =>
  readStored<PreviewViewMode>(key, ["preview", "edit"]) ?? fallback;

export const storedJsonMode = (fallback: "tree" | "text"): "tree" | "text" =>
  readStored<"tree" | "text">(JSON_VIEWER_MODE_KEY, ["tree", "text"]) ?? fallback;

export function useFileViewModes() {
  const [textViewMode, setTextViewMode] = React.useState<TextViewMode>("edit");
  const [mdViewMode, setMdViewMode] = React.useState<PreviewViewMode>("edit");
  const [jsonViewMode, setJsonViewMode] = React.useState<"tree" | "text">("tree");
  const [htmlViewMode, setHtmlViewMode] = React.useState<PreviewViewMode>("edit");
  const [drawioViewMode, setDrawioViewMode] = React.useState<PreviewViewMode>("preview");
  const [canvasViewMode, setCanvasViewMode] = React.useState<PreviewViewMode>("preview");
  const [svgViewMode, setSvgViewMode] = React.useState<PreviewViewMode>("preview");
  const [mermaidViewMode, setMermaidViewMode] = React.useState<PreviewViewMode>("preview");
  const [tableViewMode, setTableViewMode] = React.useState<"table" | "text">("table");
  const textViewModeByPathRef = React.useRef<Record<string, TextViewMode>>({});
  const mdViewModeByPathRef = React.useRef<Record<string, PreviewViewMode>>({});
  const htmlViewModeByPathRef = React.useRef<Record<string, PreviewViewMode>>({});
  const svgViewModeByPathRef = React.useRef<Record<string, PreviewViewMode>>({});
  const mermaidViewModeByPathRef = React.useRef<Record<string, PreviewViewMode>>({});
  const tableViewModeByPathRef = React.useRef<Record<string, "table" | "text">>({});
  const drawioViewModeByPathRef = React.useRef<Record<string, PreviewViewMode>>({});
  const canvasViewModeByPathRef = React.useRef<Record<string, PreviewViewMode>>({});
  const settingsDefaultFileViewerPreview = useConfigStore((state) => state.settingsDefaultFileViewerPreview);

  return { textViewMode, setTextViewMode, mdViewMode, setMdViewMode, jsonViewMode, setJsonViewMode, htmlViewMode, setHtmlViewMode, drawioViewMode, setDrawioViewMode, canvasViewMode, setCanvasViewMode, svgViewMode, setSvgViewMode, mermaidViewMode, setMermaidViewMode, tableViewMode, setTableViewMode, textViewModeByPathRef, mdViewModeByPathRef, htmlViewModeByPathRef, svgViewModeByPathRef, mermaidViewModeByPathRef, tableViewModeByPathRef, drawioViewModeByPathRef, canvasViewModeByPathRef, settingsDefaultFileViewerPreview };
}

export function useFileDiagram() {
  const [drawioRemountNonce, setDrawioRemountNonce] = React.useState(0);
  const diagramAutoSaveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const diagramXmlRef = React.useRef("");
  const diagramSavedXmlRef = React.useRef("");
  const pendingDrawioPreviewFrameRef = React.useRef<number | null>(null);
  const pendingCanvasPreviewFrameRef = React.useRef<number | null>(null);
  const diagramEditorRef: DiagramEditorRef = React.useRef<DiagramEditorHandle>(null);
  const [diagramSaved, setDiagramSaved] = React.useState(false);

  return { drawioRemountNonce, setDrawioRemountNonce, diagramAutoSaveTimerRef, diagramXmlRef, diagramSavedXmlRef, pendingDrawioPreviewFrameRef, pendingCanvasPreviewFrameRef, diagramEditorRef, diagramSaved, setDiagramSaved };
}

export function useFilePreviewModes({ canvasState, diagram, draft, fileDocument, fileKinds, fileSaving, markdownPreview, scope, tabs, viewModes, files, isMobile, t, modules }: {
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, "canvasDirtyRef" | "canvasEditorRef" | "setCanvasDirty" | "setCanvasRemountNonce">;
  diagram: Pick<ReturnType<typeof useFileDiagram>, "diagramAutoSaveTimerRef" | "diagramSavedXmlRef" | "diagramXmlRef" | "pendingCanvasPreviewFrameRef" | "pendingDrawioPreviewFrameRef" | "setDiagramSaved" | "setDrawioRemountNonce">;
  draft: Pick<ReturnType<typeof useFileDraft>, "autoSaveEnabled" | "draftContent">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "fileContent" | "fileContentRevision" | "fileLoading" | "lastLoadedFileStatRef" | "loadedFileEncoding" | "loadedFilePath" | "pendingPathMoveRef" | "setArtifactSize">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "canEdit" | "canMountCanvas" | "guestFileEditor" | "isDrawio" | "isMarkdown">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "AUTO_SAVE_DELAY" | "applyLoadedTextContent" | "editDraft" | "readFileStat">;
  markdownPreview: Pick<ReturnType<typeof useFileMarkdownPreview>, "focusMdPreviewContainer">;
  scope: Pick<ReturnType<typeof useFileScope>, "root">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "openPaths" | "selectedFile" | "selectedFilePathRef">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "canvasViewMode" | "canvasViewModeByPathRef" | "drawioViewMode" | "drawioViewModeByPathRef" | "htmlViewMode" | "htmlViewModeByPathRef" | "mdViewMode" | "mdViewModeByPathRef" | "mermaidViewModeByPathRef" | "setCanvasViewMode" | "setDrawioViewMode" | "setHtmlViewMode" | "setJsonViewMode" | "setMdViewMode" | "setMermaidViewMode" | "setSvgViewMode" | "setTableViewMode" | "setTextViewMode" | "settingsDefaultFileViewerPreview" | "svgViewModeByPathRef" | "tableViewModeByPathRef" | "textViewMode" | "textViewModeByPathRef">;
  files: ReturnType<typeof useRuntimeAPIs>["files"];
  isMobile: boolean;
  t: ReturnType<typeof useI18n>["t"];
  modules: FilePreviewModesModules;
}) {
  const { canvasDirtyRef, canvasEditorRef, setCanvasDirty, setCanvasRemountNonce } = canvasState;
  const { diagramAutoSaveTimerRef, diagramSavedXmlRef, diagramXmlRef, pendingCanvasPreviewFrameRef, pendingDrawioPreviewFrameRef, setDiagramSaved, setDrawioRemountNonce } = diagram;
  const { autoSaveEnabled, draftContent } = draft;
  const { fileContent, fileContentRevision, fileLoading, lastLoadedFileStatRef, loadedFileEncoding, loadedFilePath, pendingPathMoveRef, setArtifactSize } = fileDocument;
  const { canEdit, canMountCanvas, guestFileEditor, isDrawio, isMarkdown } = fileKinds;
  const { AUTO_SAVE_DELAY, applyLoadedTextContent, editDraft, readFileStat } = fileSaving;
  const { focusMdPreviewContainer } = markdownPreview;
  const { root } = scope;
  const { openPaths, selectedFile, selectedFilePathRef } = tabs;
  const { canvasViewMode, canvasViewModeByPathRef, drawioViewMode, drawioViewModeByPathRef, htmlViewMode, htmlViewModeByPathRef, mdViewMode, mdViewModeByPathRef, mermaidViewModeByPathRef, setCanvasViewMode, setDrawioViewMode, setHtmlViewMode, setJsonViewMode, setMdViewMode, setMermaidViewMode, setSvgViewMode, setTableViewMode, setTextViewMode, settingsDefaultFileViewerPreview, svgViewModeByPathRef, tableViewModeByPathRef, textViewMode, textViewModeByPathRef } = viewModes;
  const { discardFileDrafts, fileEncodingSaveErrorMessage, fileEncodingToastId, isFilePathMoveInFlight, isHtmlFile, isMarkdownFile, opensInFileCanvas, queueFileWrite, readFileDraft, useFilesViewTabsStore } = modules;

  React.useEffect(() => {
    if (!canEdit && textViewMode === "edit") {
      setTextViewMode("view");
    }
  }, [canEdit, textViewMode]);

  React.useEffect(() => {
    const selectedPath = selectedFile?.path;
    if (!selectedPath) {
      return;
    }

    setTextViewMode(textViewModeByPathRef.current[selectedPath] ?? "edit");
    const previewDefault: PreviewViewMode = settingsDefaultFileViewerPreview ? "preview" : "edit";
    setMdViewMode(mdViewModeByPathRef.current[selectedPath] ?? storedPreviewMode(MD_VIEWER_MODE_KEY, previewDefault));
    setHtmlViewMode(htmlViewModeByPathRef.current[selectedPath] ?? storedPreviewMode(HTML_VIEWER_MODE_KEY, previewDefault));
    setDrawioViewMode(drawioViewModeByPathRef.current[selectedPath] ?? previewDefault);
    setCanvasViewMode(canvasViewModeByPathRef.current[selectedPath] ?? "preview");
    setSvgViewMode(svgViewModeByPathRef.current[selectedPath] ?? "preview");
    setMermaidViewMode(mermaidViewModeByPathRef.current[selectedPath] ?? "preview");
    setTableViewMode(tableViewModeByPathRef.current[selectedPath] ?? "table");
    setJsonViewMode(storedJsonMode(settingsDefaultFileViewerPreview ? "tree" : "text"));
  }, [selectedFile?.path, settingsDefaultFileViewerPreview]);

  const saveTextViewMode = React.useCallback((mode: TextViewMode) => {
    const selectedPath = selectedFile?.path;
    if (selectedPath) {
      textViewModeByPathRef.current[selectedPath] = mode;
    }
    setTextViewMode(mode);
  }, [selectedFile?.path]);

  const saveMdViewMode = React.useCallback((mode: PreviewViewMode) => {
    const selectedPath = selectedFile?.path;
    if (selectedPath) {
      mdViewModeByPathRef.current[selectedPath] = mode;
    }
    setMdViewMode(mode);
    writeStored([[MD_VIEWER_MODE_KEY, mode]]);
  }, [selectedFile?.path]);

  const getMdViewMode = React.useCallback((): PreviewViewMode => {
    return mdViewMode;
  }, [mdViewMode]);

  const saveSvgViewMode = React.useCallback((mode: PreviewViewMode) => {
    const selectedPath = selectedFile?.path;
    if (selectedPath) svgViewModeByPathRef.current[selectedPath] = mode;
    setSvgViewMode(mode);
  }, [selectedFile?.path]);

  const saveMermaidViewMode = React.useCallback((mode: PreviewViewMode) => {
    const selectedPath = selectedFile?.path;
    if (selectedPath) mermaidViewModeByPathRef.current[selectedPath] = mode;
    setMermaidViewMode(mode);
  }, [selectedFile?.path]);

  const saveTableViewMode = React.useCallback((mode: "table" | "text") => {
    const selectedPath = selectedFile?.path;
    if (selectedPath) tableViewModeByPathRef.current[selectedPath] = mode;
    setTableViewMode(mode);
  }, [selectedFile?.path]);

  React.useEffect(() => {
    const selectedPath = selectedFile?.path;
    setArtifactSize(null);
    if (!selectedPath || loadedFilePath !== selectedPath) return;
    let cancelled = false;
    void readFileStat(selectedPath)
      .then((stat) => {
        if (!cancelled && stat) setArtifactSize(stat.size);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [fileContentRevision, loadedFilePath, readFileStat, selectedFile?.path]);

  const mdPreviewFocusTargetPath = selectedFile && isMarkdown && getMdViewMode() === "preview" && !fileLoading
    ? selectedFile.path
    : null;
  React.useEffect(() => {
    if (!mdPreviewFocusTargetPath || isMobile) return;
    focusMdPreviewContainer();
  }, [focusMdPreviewContainer, isMobile, mdPreviewFocusTargetPath]);

  const saveJsonViewMode = React.useCallback((mode: "tree" | "text") => {
    setJsonViewMode(mode);
    writeStored([[JSON_VIEWER_MODE_KEY, mode]]);
  }, []);

  const saveHtmlViewMode = React.useCallback((mode: PreviewViewMode) => {
    const selectedPath = selectedFile?.path;
    if (selectedPath) {
      htmlViewModeByPathRef.current[selectedPath] = mode;
    }
    setHtmlViewMode(mode);
    writeStored([[HTML_VIEWER_MODE_KEY, mode]]);
  }, [selectedFile?.path]);

  const saveDrawioViewMode = React.useCallback((mode: PreviewViewMode) => {
    const selectedPath = selectedFile?.path;
    if (selectedPath) {
      drawioViewModeByPathRef.current[selectedPath] = mode;
    }
    if (diagramAutoSaveTimerRef.current) {
      clearTimeout(diagramAutoSaveTimerRef.current);
      diagramAutoSaveTimerRef.current = null;
    }
    if (pendingDrawioPreviewFrameRef.current !== null) {
      cancelAnimationFrame(pendingDrawioPreviewFrameRef.current);
      pendingDrawioPreviewFrameRef.current = null;
    }
    if (mode === "edit") {
      editDraft(diagramXmlRef.current || fileContent);
      setDrawioViewMode(mode);
    } else {
      diagramXmlRef.current = draftContent;
      const pathAtToggle = selectedPath;
      setDrawioViewMode("edit");
      pendingDrawioPreviewFrameRef.current = requestAnimationFrame(() => {
        pendingDrawioPreviewFrameRef.current = requestAnimationFrame(() => {
          pendingDrawioPreviewFrameRef.current = null;
          if (root && pathAtToggle && useFilesViewTabsStore.getState().byRoot[root]?.selectedPath !== pathAtToggle) {
            return;
          }
          setDrawioRemountNonce((value) => value + 1);
          setDrawioViewMode("preview");
        });
      });
    }
  }, [draftContent, fileContent, root, selectedFile?.path]);

  const saveCanvasViewMode = React.useCallback((mode: PreviewViewMode) => {
    const selectedPath = selectedFile?.path;
    const rememberMode = () => {
      if (selectedPath) canvasViewModeByPathRef.current[selectedPath] = mode;
    };
    if (mode === "edit") {
      if (!canvasDirtyRef.current) {
        rememberMode();
        setCanvasDirty(false);
        setCanvasViewMode(mode);
        return;
      }
      void Promise.resolve(canvasEditorRef.current?.getContent("handoff") ?? EMPTY_CANVAS_READ).then((read) => {
        if (selectedFilePathRef.current !== selectedPath) return;
        if (!read.ok) {
          toast.error(read.message);
          return;
        }
        rememberMode();
        editDraft(read.snapshot && "content" in read.snapshot ? read.snapshot.content : fileContent);
        setCanvasDirty(false);
        setCanvasViewMode(mode);
      });
      return;
    }
    if (!canMountCanvas) {
      if (guestFileEditor) toast.error(t("filesView.fileEditor.tooLarge", { editor: guestFileEditor.editor.title }));
      return;
    }
    rememberMode();
    setCanvasDirty(false);
    const pathAtToggle = selectedPath;
    if (pendingCanvasPreviewFrameRef.current !== null) {
      cancelAnimationFrame(pendingCanvasPreviewFrameRef.current);
    }
    pendingCanvasPreviewFrameRef.current = requestAnimationFrame(() => {
      pendingCanvasPreviewFrameRef.current = null;
      if (root && pathAtToggle && useFilesViewTabsStore.getState().byRoot[root]?.selectedPath !== pathAtToggle) {
        return;
      }
      setCanvasRemountNonce((value) => value + 1);
      setCanvasViewMode("preview");
    });
  }, [canMountCanvas, fileContent, guestFileEditor, root, selectedFile?.path, t]);

  const saveDiagramXml = React.useCallback(async (path: string, xml: string) => {
    if (!files.writeFile || xml === diagramSavedXmlRef.current) {
      return false;
    }
    if (pendingPathMoveRef.current || isFilePathMoveInFlight(path)) {
      return false;
    }

    const keptBeforeWrite = readFileDraft(path);
    let result: Awaited<ReturnType<NonNullable<typeof files.writeFile>>>;
    try {
      const writeFile = files.writeFile;
      result = await queueFileWrite(path, () => writeFile(path, xml, { encoding: loadedFileEncoding }));
    } catch (error) {
      const encodingMessage = fileEncodingSaveErrorMessage(error, t);
      if (!encodingMessage) throw error;
      toast.error(encodingMessage, { id: fileEncodingToastId(path) });
      return false;
    }
    if (!result?.success) {
      toast.error(t("filesView.toast.writeFileFailed"));
      return false;
    }

    applyLoadedTextContent(xml);
    if (keptBeforeWrite) discardFileDrafts([path], keptBeforeWrite);
    const stat = await readFileStat(path).catch(() => null);
    if (stat) {
      lastLoadedFileStatRef.current = stat;
    }
    return true;
  }, [applyLoadedTextContent, files, loadedFileEncoding, readFileStat, t]);

  React.useEffect(() => {
    return () => {
      if (diagramAutoSaveTimerRef.current) {
        clearTimeout(diagramAutoSaveTimerRef.current);
        diagramAutoSaveTimerRef.current = null;
      }
      if (pendingDrawioPreviewFrameRef.current !== null) {
        cancelAnimationFrame(pendingDrawioPreviewFrameRef.current);
        pendingDrawioPreviewFrameRef.current = null;
      }
    };
  }, [drawioViewMode, selectedFile?.path]);

  const handleDiagramChange = React.useCallback((xml: string) => {
    diagramXmlRef.current = xml;
    if (!autoSaveEnabled || !selectedFile?.path || drawioViewMode !== "preview" || !files.writeFile) {
      return;
    }

    if (diagramAutoSaveTimerRef.current) {
      clearTimeout(diagramAutoSaveTimerRef.current);
    }

    const path = selectedFile.path;
    diagramAutoSaveTimerRef.current = setTimeout(() => {
      diagramAutoSaveTimerRef.current = null;
      void saveDiagramXml(path, xml).then((saved) => {
        if (!saved) return;
        setDiagramSaved(true);
        setTimeout(() => setDiagramSaved(false), 1500);
      }).catch((error) => {
        toast.error(error instanceof Error ? error.message : t("filesView.toast.saveFailed"));
      });
    }, AUTO_SAVE_DELAY);
  }, [autoSaveEnabled, drawioViewMode, files.writeFile, saveDiagramXml, selectedFile?.path, t]);

  const diagramEditorXml = React.useMemo(() => {
    if (!isDrawio) {
      return fileContent;
    }
    return diagramXmlRef.current || draftContent || fileContent;
  }, [draftContent, fileContent, isDrawio]);

  const handleCanvasUnsupported = React.useCallback(() => {
    const path = selectedFilePathRef.current;
    if (path) {
      canvasViewModeByPathRef.current[path] = "edit";
    }
    setCanvasDirty(false);
    setCanvasViewMode("edit");
    if (guestFileEditor) toast.error(t("filesView.fileEditor.unsupported", { editor: guestFileEditor.editor.title }));
  }, [guestFileEditor, t]);

  React.useEffect(() => {
    return () => {
      if (pendingCanvasPreviewFrameRef.current !== null) {
        cancelAnimationFrame(pendingCanvasPreviewFrameRef.current);
        pendingCanvasPreviewFrameRef.current = null;
      }
    };
  }, [canvasViewMode, selectedFile?.path]);

  const getHtmlViewMode = React.useCallback((): PreviewViewMode => {
    return htmlViewMode;
  }, [htmlViewMode]);

  React.useEffect(() => {
    const applyDefaultFileViewerMode = (enabled: boolean) => {
      const previewMode: PreviewViewMode = enabled ? "preview" : "edit";
      const nextJsonMode: "tree" | "text" = enabled ? "tree" : "text";

      for (const path of openPaths) {
        textViewModeByPathRef.current[path] = "edit";
        if (isMarkdownFile(path)) {
          mdViewModeByPathRef.current[path] = previewMode;
        }
        if (isHtmlFile(path)) {
          htmlViewModeByPathRef.current[path] = previewMode;
        }
        if (isDrawioFile(path)) {
          drawioViewModeByPathRef.current[path] = previewMode;
        }
        if (opensInFileCanvas(path)) {
          canvasViewModeByPathRef.current[path] = previewMode;
        }
      }

      setTextViewMode("edit");
      setMdViewMode(previewMode);
      setHtmlViewMode(previewMode);
      setDrawioViewMode(previewMode);
      setCanvasViewMode(previewMode);
      setJsonViewMode(nextJsonMode);
      writeStored([[MD_VIEWER_MODE_KEY, previewMode], [HTML_VIEWER_MODE_KEY, previewMode], [JSON_VIEWER_MODE_KEY, nextJsonMode]]);
    };

    const handleFileViewerModeChanged = (event: Event) => {
      const detail = FileViewerModeDetail.safeParse(event instanceof CustomEvent ? event.detail : null);
      applyDefaultFileViewerMode(Boolean(detail.success && detail.data.enabled));
    };

    window.addEventListener("openchamber:file-viewer-preview-mode-changed", handleFileViewerModeChanged);
    return () => {
      window.removeEventListener("openchamber:file-viewer-preview-mode-changed", handleFileViewerModeChanged);
    };
  }, [openPaths]);
  return {
    saveTextViewMode, saveMdViewMode, getMdViewMode, saveSvgViewMode, saveMermaidViewMode, saveTableViewMode,
    saveJsonViewMode, saveHtmlViewMode, saveDrawioViewMode, saveCanvasViewMode, saveDiagramXml, handleDiagramChange,
    diagramEditorXml, handleCanvasUnsupported, getHtmlViewMode,
  };
}
