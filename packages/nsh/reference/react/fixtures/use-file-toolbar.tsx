import { useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";

import { useFileToolbar } from "@/components/views/files/view/useFileToolbar";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { createWebAPIs } from "../../../../web/src/api/index";
import { fileToolbarCases, fileToolbarColumns, fileToolbarText } from "../../../src/ui/use-file-toolbar.states";
import type { FileToolbarState } from "../../../src/ui/use-file-toolbar.states";
import { Tag, Tagger } from "./tag";

const cases = () => fileToolbarCases(new URLSearchParams(location.search).get("case") ?? undefined);
const web = createWebAPIs();

function FixtureLine({ state }: { state: FileToolbarState }) {
  const { t } = useI18n();
  const { kind } = state;
  const [preview, setPreview] = useState(state.preview);
  const [autosave, setAutoSaveEnabled] = useState(Boolean(state.autosave));
  const [annotating, setAnnotating] = useState(Boolean(state.annotating));
  const [comment, setComment] = useState(Boolean(state.commentOpen));
  const [isGoToLineOpen, setIsGoToLineOpen] = useState(Boolean(state.goToLine));
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isSymbolsOpen, setIsSymbolsOpen] = useState(false);
  const [wrapLines, setWrapLines] = useState(Boolean(state.wrap));
  const [mdPreviewFindOpen, setMdPreviewFindOpen] = useState(false);
  const [mdPreviewOutlineOpen, setMdPreviewOutlineOpen] = useState(false);
  const [canvasSaved, setCanvasSaved] = useState(Boolean(state.saved));
  const [diagramSaved, setDiagramSaved] = useState(Boolean(state.saved));
  const [, setMdPreviewFindFocusNonce] = useState(0);
  const editorViewRef = useRef<EditorView | null>(null);
  const annotateWhenLoadedRef = useRef<string | null>(null);
  const diagramAutoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const diagramEditorRef = useRef({ getXml: () => "<mxGraphModel/>" });
  const mode = preview ? "preview" : "edit";
  const saveMode = (value: "preview" | "edit") => setPreview(value === "preview");
  const source = state.editable && kind !== "binary";
  const { renderFileToolbar } = useFileToolbar({
    fileAssets: {
      annotateWhenLoadedRef,
      canAnnotateHtmlPreview: Boolean(state.allowAnnotation),
      exportDocument: async () => {},
      htmlPreviewAnnotation: { isAnnotating: annotating, toggle: () => setAnnotating((value) => !value) },
    },
    draft: {
      autoSaveEnabled: autosave,
      autoSaveStatus: state.saved ? "saved" : "idle",
      isSaving: Boolean(state.saving),
      setAutoSaveEnabled,
      shortcutOverrides: {},
    },
    fileKinds: {
      binaryCanvas: false, canCopy: source, canCopyPath: state.copyPath, canEdit: state.editable, canUseShikiFileView: kind === "text",
      displaySelectedPath: state.path, hasCanvas: kind === "canvas", isDrawio: kind === "diagram", isHtml: kind === "html",
      isJson: false, isMarkdown: kind === "markdown", isMermaid: false, isNotebook: false, isSelectedSvg: false,
      isTable: false, isTableView: false, isTextFile: kind !== "binary", sourceEditorShown: source && !preview,
    },
    canvasState: { canvasSaved, setCanvasSaved },
    viewModes: {
      canvasViewMode: mode, drawioViewMode: mode, jsonViewMode: "text", mermaidViewMode: "edit",
      svgViewMode: "edit", tableViewMode: "text", textViewMode: preview ? "view" : "edit",
    },
    diagram: { diagramAutoSaveTimerRef, diagramEditorRef, diagramSaved, setDiagramSaved },
    editor: {
      editorViewRef, handleToolbarDropdownOpenChange: () => {}, isGoToLineOpen, isSearchOpen, isSymbolsOpen,
      setIsGoToLineOpen, setIsSearchOpen, setIsSymbolsOpen, setWrapLines, wrapLines,
    },
    fileDocument: { fileContent: fileToolbarText },
    filePreviewModes: {
      getHtmlViewMode: () => mode,
      getMdViewMode: () => mode,
      saveCanvasViewMode: saveMode,
      saveDiagramXml: async () => true,
      saveDrawioViewMode: saveMode,
      saveHtmlViewMode: saveMode,
      saveJsonViewMode: () => {},
      saveMdViewMode: saveMode,
      saveMermaidViewMode: saveMode,
      saveSvgViewMode: saveMode,
      saveTableViewMode: () => {},
      saveTextViewMode: (value) => setPreview(value === "view"),
    },
    externalActions: {
      onThisComputer: Boolean(state.local), openInCacheStale: Boolean(state.local), openInApps: [],
      handleOpenInApp: async () => {}, loadOpenInApps: async () => {},
    },
    fileSaving: { isDirty: Boolean(state.dirty), saveDraft: async () => true },
    markdownPreview: { mdPreviewFindOpen, mdPreviewOutlineOpen, setMdPreviewFindFocusNonce, setMdPreviewFindOpen, setMdPreviewOutlineOpen },
    tabs: { selectedFile: state.file, selectedFileReadOptions: { allowOutsideWorkspace: false, directory: "/workspace" } },
    fileComments: { wholeFileComment: { isOpen: comment, toggle: () => setComment((value) => !value), editor: null, cards: null } },
    files: { ...web.files, downloadFile: state.download ? async () => {} : undefined },
    isMobile: Boolean(state.mobile),
    runtime: { platform: state.vscode ? "vscode" : state.local ? "desktop" : "web", isDesktop: Boolean(state.local), isVSCode: Boolean(state.vscode) },
    t,
  });
  return <Tag id={state.id}>{renderFileToolbar()}</Tag>;
}

function TagActions() {
  const { t } = useI18n();
  return <Tagger apply={(root) => {
    for (const { id, path } of cases()) {
      const line = root.querySelector(`[data-testid="${id}"]`);
      const labels = [
        ["mode", t("documentToolbar.preview")],
        ["annotate", t("contextPanel.browser.annotate.toggle")],
        ["search", t("filesView.editor.findInFile")],
        ["outline", t("filesView.preview.outline.label")],
        ["comment-on-file", t("inlineComment.actions.commentOnFile")],
        ["path", t("filesView.editor.copyFilePathTitle", { path })],
      ];
      const buttons = [...(line?.querySelectorAll("button") ?? [])];
      for (const [part, label] of labels) {
        buttons.find((button) => button.getAttribute("aria-label") === label)?.setAttribute("data-testid", `${id}-${part}`);
      }
      line?.querySelector("[data-toolbar-more] button")?.setAttribute("data-testid", "toolbar-more");
      line?.querySelector("input[type=number]")?.setAttribute("data-testid", `${id}-line-input`);
    }
  }} />;
}

export function UseFileToolbarFixture() {
  const [states] = useState(() => {
    const next = cases();
    if (next.some(({ local }) => local)) {
      window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" };
    }
    return next;
  });
  return (
    <I18nProvider>
      <TagActions />
      <div className="flex items-start bg-background text-foreground">
        {fileToolbarColumns(states).map((column, index) => (
          <div key={index}>
            {column.map((state) => (
              <div key={state.id} data-testid={`${state.id}-frame`} style={{ width: state.width }} dir={state.direction}>
                <FixtureLine state={state} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
