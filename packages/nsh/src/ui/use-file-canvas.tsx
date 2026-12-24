import { View, computed, effect, signal, untracked } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { FileCanvasHandle } from "@/components/views/files/fileCanvas";
import type { useFileAssets } from "@/components/views/files/view/useFileAssets";
import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFilePreviewModes, useFileViewModes } from "@/components/views/files/view/useFilePreviewModes";
import type { useFilePreviewRendering } from "@/components/views/files/view/useFilePreviewRendering";
import type { useFileDraft, useFileSaving } from "@/components/views/files/view/useFileSaving";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { FilesAPI } from "@/lib/api/types";
import { useUIStore } from "@/stores/useUIStore";

import type { t as Translate } from "../lib/i18n";
import { GuestFileEditor } from "./guest-file-editor";
import { toast } from "./toast";

type Ref<T> = { current: T };
type SetState<T> = (next: T | ((current: T) => T)) => void;

const stateOf = <T,>(initial: T): [() => T, SetState<T>] => {
  const value = signal(initial);
  const set: SetState<T> = (next) => value.set(next instanceof Function ? next(untracked(value)) : next);
  return [() => value(), set];
};

export function useFileCanvasState() {
  const [canvasRemountNonce, setCanvasRemountNonce] = stateOf(0);
  const canvasEditorRef: Ref<FileCanvasHandle | null> = { current: null };
  const [canvasDirty, setCanvasDirtyValue] = stateOf(false);
  const canvasDirtyRef: Ref<boolean> = { current: false };
  const setCanvasDirty: SetState<boolean> = (next) => {
    setCanvasDirtyValue(next);
    canvasDirtyRef.current = untracked(canvasDirty);
  };
  const binaryCanvasRef: Ref<boolean> = { current: false };
  const [canvasSaved, setCanvasSaved] = stateOf(false);
  const canvasWrapperRef: Ref<ViewRef | null> = { current: null };
  const canvasLastEditAtRef: Ref<number> = { current: 0 };

  return {
    get canvasRemountNonce() { return canvasRemountNonce(); },
    setCanvasRemountNonce,
    canvasEditorRef,
    get canvasDirty() { return canvasDirty(); },
    setCanvasDirty,
    canvasDirtyRef,
    binaryCanvasRef,
    get canvasSaved() { return canvasSaved(); },
    setCanvasSaved,
    canvasWrapperRef,
    canvasLastEditAtRef,
  };
}

export type UseFileCanvasInput = {
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, "binaryCanvasRef" | "canvasEditorRef" | "canvasLastEditAtRef" | "canvasRemountNonce" | "canvasWrapperRef" | "setCanvasDirty" | "setCanvasRemountNonce">;
  draft: Pick<ReturnType<typeof useFileDraft>, "draftContent">;
  fileAssets: Pick<ReturnType<typeof useFileAssets>, "loadCanvasBytes">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "editorDocumentPath" | "loadedFilePath">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "binaryCanvas" | "displaySelectedPath" | "guestFileEditor" | "hasUnknownEncoding">;
  filePreviewModes: Pick<ReturnType<typeof useFilePreviewModes>, "handleCanvasUnsupported">;
  filePreviewRendering: Pick<ReturnType<typeof useFilePreviewRendering>, "showCanvas">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "saveNow">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile" | "selectedFileIsOutsideWorkspace" | "selectedFilePathRef">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "canvasViewModeByPathRef" | "setCanvasViewMode">;
  files: Pick<FilesAPI, "writeFile" | "uploadFile">;
  t: typeof Translate;
  focusProps?: { onFocusIn: () => void; onFocusOut: () => void };
  testID?: string;
};

export type FileCanvas = { canvasElement: JSX.Element; openExcalidrawExtensionCard: () => void };

export type GuestCanvasDocumentInput = Pick<UseFileCanvasInput, "draft" | "fileDocument" | "fileKinds" | "tabs"> & {
  canvasState: Pick<UseFileCanvasInput["canvasState"], "canvasRemountNonce">;
};

export function guestCanvasDocument(input: GuestCanvasDocumentInput) {
  const selectedFile = input.tabs.selectedFile;
  const editor = input.fileKinds.guestFileEditor;
  if (!selectedFile || !editor) return null;
  const binary = input.fileKinds.binaryCanvas;
  if (!binary && input.fileDocument.loadedFilePath !== selectedFile.path) return null;
  return {
    key: `${input.fileDocument.editorDocumentPath ?? selectedFile.path}:${input.canvasState.canvasRemountNonce}:${editor.guestId}:${editor.editor.id}`,
    editor,
    contentKind: binary ? "binary" as const : "text" as const,
    path: input.fileKinds.displaySelectedPath || selectedFile.path,
    content: input.draft.draftContent,
  };
}

export function useFileCanvas(input: UseFileCanvasInput): FileCanvas {
  const { canvasState, t } = input;

  let lastLoadedPath: string | null = null;
  effect(() => {
    const loadedFilePath = input.fileDocument.loadedFilePath;
    if (!loadedFilePath) return;
    untracked(() => {
      if (canvasState.binaryCanvasRef.current && lastLoadedPath === loadedFilePath) canvasState.setCanvasRemountNonce((nonce: number) => nonce + 1);
      lastLoadedPath = loadedFilePath;
    });
  });

  const handleCanvasLoadProblem = (message: string) => {
    const path = input.tabs.selectedFilePathRef.current;
    if (path) input.viewModes.canvasViewModeByPathRef.current[path] = "edit";
    canvasState.setCanvasDirty(false);
    input.viewModes.setCanvasViewMode("edit");
    toast.error(message);
  };

  const openedKey = computed(() => (input.filePreviewRendering.showCanvas ? guestCanvasDocument(input)?.key ?? null : null));
  const canvasElement: JSX.Element = () => {
    const key = openedKey();
    return key !== null ? (
      <Each of={[key]}>
        {() => {
          const mounted = untracked(() => guestCanvasDocument(input));
          if (!mounted) return null;
          const { editor } = mounted;
          return (
            <View
              testID={input.testID}
              ref={(node: ViewRef | null) => { canvasState.canvasWrapperRef.current = node; }}
              {...input.focusProps}
              class="h-full overflow-hidden"
              style={{ minHeight: 400 }}
            >
              <GuestFileEditor
                ref={(handle: FileCanvasHandle | null) => { canvasState.canvasEditorRef.current = handle; }}
                guestId={editor.guestId}
                editorId={editor.editor.id}
                title={editor.editor.title}
                contentKind={mounted.contentKind}
                path={mounted.path}
                content={mounted.content}
                loadBytes={() => input.fileAssets.loadCanvasBytes()}
                readOnly={input.tabs.selectedFileIsOutsideWorkspace || input.fileKinds.hasUnknownEncoding || !input.files.writeFile || (input.fileKinds.binaryCanvas && !input.files.uploadFile)}
                onDirtyChange={canvasState.setCanvasDirty}
                onEdit={() => { canvasState.canvasLastEditAtRef.current = Date.now(); }}
                onSaveRequest={() => { void input.fileSaving.saveNow(); }}
                onUnsupported={() => input.filePreviewModes.handleCanvasUnsupported()}
                onTooLarge={() => handleCanvasLoadProblem(t("filesView.fileEditor.tooLarge", { editor: editor.editor.title }))}
                onLoadFailed={() => handleCanvasLoadProblem(t("filesView.error.readFileFailed"))}
              />
            </View>
          );
        }}
      </Each>
    ) : null;
  };

  const openExcalidrawExtensionCard = () => {
    useUIStore.getState().openSettingsAt("integrations", "integrations.extensions.excalidraw");
  };

  const canvas: FileCanvas = { canvasElement, openExcalidrawExtensionCard };
  return canvas;
}
