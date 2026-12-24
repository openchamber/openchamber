import { host, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import type { ToolbarAction } from "../../src/ui/action-toolbar/action-toolbar";
import { useFileToolbar } from "../../src/ui/use-file-toolbar";
import type { FileToolbarOptions } from "../../src/ui/use-file-toolbar";
import { fileToolbarCases, fileToolbarColumns, fileToolbarStates } from "../../src/ui/use-file-toolbar.states";
import type { FileToolbarState } from "../../src/ui/use-file-toolbar.states";
import { probe } from "../probe";

function ToolbarFixtureLine({ state }: { state: FileToolbarState }) {
  const { id, kind } = state;
  const autosave = signal(Boolean(state.autosave));
  const annotating = signal(Boolean(state.annotating));
  const preview = signal(state.preview);
  const comments = signal(Boolean(state.commentOpen));
  const go = signal(Boolean(state.goToLine));
  const search = signal(false);
  const outline = signal(false);
  const wrap = signal(Boolean(state.wrap));
  const copied = signal(false);
  const annotateWhenLoadedRef: FileToolbarOptions["fileAssets"]["annotateWhenLoadedRef"] = { current: null };
  const source = kind !== "binary" && state.editable;
  const record = (action: string, value: string | boolean) => probe(`${id}:${action}:${value}`)();
  const toggleMode = () => {
    preview.set(!preview());
    record("preview", preview());
  };
  const toggleGo = (open: boolean) => {
    go.set(open);
    record("go-to-line", open);
  };
  const copyPath = async (announce: boolean) => {
    if (!announce) copied.set(true);
    record("copy-path", announce);
  };
  const action = (name: string, label: string, icon: ToolbarAction["icon"], onSelect: () => void, pressed?: boolean): ToolbarAction => (
    { id: name, label, icon, onSelect, pressed }
  );
  const fixture = useFileToolbar({
    fileAssets: {
      annotateWhenLoadedRef,
      canAnnotateHtmlPreview: Boolean(state.allowAnnotation),
      htmlPreviewAnnotation: {
        get isAnnotating() { return annotating(); },
        toggle: () => {
          annotating.set(!annotating());
          record("annotating", annotating());
        },
      },
    },
    draft: {
      get autoSaveEnabled() { return autosave(); },
      autoSaveStatus: state.saved ? "saved" : "idle",
      isSaving: Boolean(state.saving),
      setAutoSaveEnabled: (enabled) => {
        autosave.set(enabled);
        record("auto-save", enabled);
      },
    },
    fileKinds: {
      canCopyPath: state.copyPath, canEdit: state.editable, displaySelectedPath: state.path,
      hasCanvas: kind === "canvas", isDrawio: kind === "diagram", isHtml: kind === "html", isTextFile: kind !== "binary",
    },
    canvasState: { canvasSaved: Boolean(state.saved) },
    viewModes: {
      get canvasViewMode() { return preview() ? "preview" : "edit"; },
      get drawioViewMode() { return preview() ? "preview" : "edit"; },
    },
    diagram: { diagramSaved: Boolean(state.saved) },
    editor: {
      editorViewRef: { current: null },
      handleToolbarDropdownOpenChange: (open) => record("menu", open),
      get isGoToLineOpen() { return go(); },
      setIsGoToLineOpen: toggleGo,
    },
    filePreviewModes: {
      saveHtmlViewMode: (mode) => {
        preview.set(mode === "preview");
        record("annotate-on-load", annotateWhenLoadedRef.current ?? "");
      },
    },
    externalActions: {
      onThisComputer: Boolean(state.local),
      openInApps: [],
      openInCacheStale: Boolean(state.local),
      handleOpenInApp: async (app) => record("open-in-app", app.id),
      loadOpenInApps: async (force) => record("reload-apps", Boolean(force)),
    },
    fileSaving: { isDirty: Boolean(state.dirty), saveDraft: async () => { record("save", state.file?.path ?? ""); return true; } },
    tabs: { selectedFile: state.file },
    fileComments: {
      wholeFileComment: {
        get isOpen() { return comments(); },
        toggle: () => { comments.set(!comments()); record("comment", comments()); },
      },
    },
    isMobile: Boolean(state.mobile),
    runtime: { isVSCode: state.vscode },
    clipboard: { get copiedPath() { return copied(); }, copyPath },
    saveButtons: {
      saveCanvas: async () => record("save-canvas", state.file?.path ?? ""),
      saveDiagram: async () => record("save-diagram", state.file?.path ?? ""),
    },
    saveShortcut: "⌘S",
    get modeActions() {
      return {
        hasSourceEditor: source,
        modeAction: source ? {
          ...action("mode", t("documentToolbar.preview"), "eye", toggleMode, preview()),
          pinned: true,
        } : null,
      };
    },
    get sourceActions() {
      return {
        searchAction: source ? action("search", t("filesView.editor.findInFile"), "search", () => search.set(!search()), search()) : null,
        outlineAction: kind === "markdown" ? action("outline", t("filesView.preview.outline.label"), "list-unordered", () => outline.set(!outline()), outline()) : null,
        goToLineAction: source ? action("go-to-line", t("filesView.editor.goToLine"), "hashtag", () => toggleGo(!go()), go()) : null,
        symbolsAction: source && !state.mobile ? action("symbols", t("filesView.editor.symbols"), "braces", () => record("symbols", true)) : null,
        wrapAction: kind !== "binary" ? action("wrap", t("documentToolbar.wrapLines"), "text-wrap", () => wrap.set(!wrap()), wrap()) : null,
      };
    },
    fileActions: ({ copyPathLabel, openInAppMenuItems, pathLabelCopies }) => [
      state.local && { id: "open-in-app", label: t("filesView.editor.openInDesktopApp"), icon: "external-link", menu: () => openInAppMenuItems },
      source && action("copy-contents", t("filesView.editor.copyFileContents"), "file-copy", () => record("copy-contents", true)),
      state.copyPath && !pathLabelCopies && action("copy-path", copyPathLabel, "link", () => { void copyPath(true); }),
      state.download && action("download", t("filesView.editor.saveFile"), "download", () => record("download", state.file?.path ?? "")),
      kind === "markdown" && action("export-word", t("filesView.export.word"), "download", () => record("export", "docx")),
      kind === "markdown" && !state.mobile && action("export-pdf", t("filesView.export.pdf"), "download", () => record("export", "pdf")),
    ],
    testID: id,
  });
  return fixture.renderFileToolbar;
}

export function UseFileToolbarFixture() {
  const selected = fileToolbarStates.find(({ id }) => id === host.params.case);
  return (
    <View testID="fixture" class="self-start flex-row items-start bg-background text-foreground">
      {fileToolbarColumns(fileToolbarCases(selected?.id)).map((column) => (
        <View class="items-start">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
              <ToolbarFixtureLine state={state} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
