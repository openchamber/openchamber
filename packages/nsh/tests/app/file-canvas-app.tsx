import "../../src/host/install";

import { mount, signal, Storage, View } from "nsh";

import { bridgeI18n } from "../../src/state/i18n-bridge";
import { guestCanvasDocument, useFileCanvas, useFileCanvasState } from "../../src/ui/use-file-canvas";
import type { UseFileCanvasInput } from "../../src/ui/use-file-canvas";
import { translate } from "../../src/lib/i18n";
import { CANVAS_CALLS_KEY, FILE_A, FILE_B, TEXT_A, TEXT_B } from "./file-canvas-keys";

bridgeI18n();

const calls: string[] = [];
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem(CANVAS_CALLS_KEY, JSON.stringify(calls));
};

type Screen = { selected: string | null; loaded: string | null; draft: string };
const screen = signal<Screen>({ selected: null, loaded: null, draft: "" });
const node = (path: string) => ({ name: path.slice(path.lastIndexOf("/") + 1), path, type: "file" as const, extension: "drawing" });
const editor = { guestId: "ext.drawing", editor: { id: "drawing", title: "Drawing", match: ["*.drawing"], entry: "index.html" } };
const noop = () => undefined;

function CanvasApp() {
  const state = useFileCanvasState();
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
    get draft() { return { draftContent: screen().draft }; },
    fileAssets: { loadCanvasBytes: async () => new Uint8Array(new ArrayBuffer(0)) },
    get fileDocument() {
      const { selected, loaded } = screen();
      return { editorDocumentPath: selected, loadedFilePath: loaded };
    },
    get fileKinds() {
      const { selected } = screen();
      return { binaryCanvas: false, displaySelectedPath: selected ?? "", guestFileEditor: selected ? editor : null, hasUnknownEncoding: false };
    },
    filePreviewModes: { handleCanvasUnsupported: noop },
    filePreviewRendering: { get showCanvas() { return screen().selected !== null; } },
    fileSaving: { saveNow: async () => true },
    get tabs() {
      const { selected } = screen();
      return { selectedFile: selected ? node(selected) : null, selectedFileIsOutsideWorkspace: false, selectedFilePathRef: { current: selected ?? "" } };
    },
    viewModes: { canvasViewModeByPathRef: { current: {} }, setCanvasViewMode: noop },
    files: { writeFile: async (path: string) => ({ success: true, path }) },
    t: translate,
    testID: "canvas",
  };
  const canvas = useFileCanvas(input);
  const step = (id: string, next: Screen) => (
    <View testID={id} role="button" accessibilityLabel={id} class="h-6 w-6" onPress={() => screen.set(next)} />
  );
  return (
    <View class="h-[600px] w-[600px] bg-background">
      <View class="flex-row gap-2">
        {step("select-a", { selected: FILE_A, loaded: null, draft: "" })}
        {step("loaded-a", { selected: FILE_A, loaded: FILE_A, draft: TEXT_A })}
        {step("select-b", { selected: FILE_B, loaded: FILE_A, draft: TEXT_A })}
        {step("loaded-b", { selected: FILE_B, loaded: FILE_B, draft: TEXT_B })}
      </View>
      <View class="flex-1">{canvas.canvasElement}</View>
    </View>
  );
}

mount(() => <CanvasApp />);
