import "../../src/host/install";

import React from "react";
import { mount, Storage, View } from "nsh";

import { createDeferredCanvasRemount } from "../../src/app/files/canvas-remount";
import { translate } from "../../src/lib/i18n";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { useHook } from "../../src/state/hooks/use-hook";
import { guestCanvasDocument, useFileCanvas, useFileCanvasState } from "../../src/ui/use-file-canvas";
import type { UseFileCanvasInput } from "../../src/ui/use-file-canvas";
import { CANVAS_CALLS_KEY, FILE_A, TEXT_A, TEXT_A_CHANGED } from "./file-canvas-keys";

bridgeI18n();

const calls: string[] = [];
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem(CANVAS_CALLS_KEY, JSON.stringify(calls));
};

const file = { name: "a.drawing", path: FILE_A, type: "file" as const, extension: "drawing" };
const editor = { guestId: "ext.drawing", editor: { id: "drawing", title: "Drawing", match: ["*.drawing"], entry: "index.html" } };
const noop = () => undefined;

function ExternalChangeApp() {
  const state = useFileCanvasState();
  const remount = createDeferredCanvasRemount(state);
  const hook = useHook(() => {
    remount.useCommittedRemounts();
    const [draftContent, setDraftContent] = React.useState(TEXT_A);
    const reloadFromDisk = () => {
      remount.hookCanvasState.setCanvasRemountNonce((nonce) => nonce + 1);
      setDraftContent(TEXT_A_CHANGED);
    };
    return { draftContent, reloadFromDisk };
  });
  const canvasState = {
    get canvasRemountNonce() { return state.canvasRemountNonce; },
    setCanvasRemountNonce: state.setCanvasRemountNonce,
    binaryCanvasRef: state.binaryCanvasRef,
    canvasWrapperRef: state.canvasWrapperRef,
    canvasLastEditAtRef: state.canvasLastEditAtRef,
    setCanvasDirty: state.setCanvasDirty,
    canvasEditorRef: {
      get current() { return state.canvasEditorRef.current; },
      set current(handle) {
        state.canvasEditorRef.current = handle;
        const opened = handle ? guestCanvasDocument(input) : null;
        if (opened) call(`open:${opened.path}:${opened.content}`);
      },
    },
  };
  const input: UseFileCanvasInput = {
    canvasState,
    get draft() { return { draftContent: hook().draftContent }; },
    fileAssets: { loadCanvasBytes: async () => new Uint8Array(new ArrayBuffer(0)) },
    fileDocument: { editorDocumentPath: FILE_A, loadedFilePath: FILE_A },
    fileKinds: { binaryCanvas: false, displaySelectedPath: FILE_A, guestFileEditor: editor, hasUnknownEncoding: false },
    filePreviewModes: { handleCanvasUnsupported: noop },
    filePreviewRendering: { showCanvas: true },
    fileSaving: { saveNow: async () => true },
    tabs: { selectedFile: file, selectedFileIsOutsideWorkspace: false, selectedFilePathRef: { current: FILE_A } },
    viewModes: { canvasViewModeByPathRef: { current: {} }, setCanvasViewMode: noop },
    files: { writeFile: async (path: string) => ({ success: true, path }) },
    t: translate,
    testID: "canvas",
  };
  const canvas = useFileCanvas(input);
  return (
    <View class="h-[600px] w-[600px] bg-background">
      <View testID="external-change" role="button" accessibilityLabel="external-change" class="h-6 w-6" onPress={() => hook().reloadFromDisk()} />
      <View class="flex-1">{canvas.canvasElement}</View>
    </View>
  );
}

mount(() => <ExternalChangeApp />);
