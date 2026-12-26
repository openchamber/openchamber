import { computed, View } from "nsh";
import type { JSX } from "nsh";

import type { useFileAssets } from "@/components/views/files/view/useFileAssets";
import type { useFileClipboard } from "@/components/views/files/view/useFileClipboard";
import type { useFileExternalActions } from "@/components/views/files/view/useFileExternalActions";
import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileDraft, useFileSaving } from "@/components/views/files/view/useFileSaving";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useFileCanvasState } from "@/components/views/files/view/useFileCanvas";
import type { useFileDiagram, useFilePreviewModes, useFileViewModes } from "@/components/views/files/view/useFilePreviewModes";

import { t } from "../lib/i18n";
import { ActionToolbar } from "./action-toolbar/action-toolbar";
import type { ToolbarAction, ToolbarGroup } from "./action-toolbar/action-toolbar";
import { GoToLineDialog } from "./go-to-line-dialog";
import { renderFileOpenInApps } from "./render-file-open-in-apps";
import { renderFileSaveStatus } from "./render-file-save-status";
import { renderFileToolbarPath } from "./render-file-toolbar-path";

type FileActions = (context: { copyPathLabel: string; openInAppMenuItems: JSX.Element; pathLabelCopies: boolean; exportDocument: (format: "docx" | "pdf" | "xlsx") => Promise<void> }) => ToolbarGroup;
type SaveButtons = { saveCanvas: () => Promise<void>; saveDiagram: () => Promise<void> };
type Clipboard = Pick<ReturnType<typeof useFileClipboard>, "copiedPath" | "copyPath">;

export type FileToolbarOptions = {
  fileAssets: Pick<ReturnType<typeof useFileAssets>, "annotateWhenLoadedRef" | "canAnnotateHtmlPreview" | "exportDocument" | "htmlPreviewAnnotation">;
  draft: Pick<ReturnType<typeof useFileDraft>, "autoSaveEnabled" | "autoSaveStatus" | "isSaving" | "setAutoSaveEnabled">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "canCopyPath" | "canEdit" | "displaySelectedPath" | "hasCanvas" | "isDrawio" | "isHtml" | "isTextFile">;
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, "canvasSaved">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "canvasViewMode" | "drawioViewMode">;
  diagram: Pick<ReturnType<typeof useFileDiagram>, "diagramSaved">;
  editor: {
    editorViewRef?: Parameters<typeof GoToLineDialog>[0]["viewRef"];
    handleToolbarDropdownOpenChange: (open: boolean) => void;
    isGoToLineOpen: boolean;
    setIsGoToLineOpen: (open: boolean) => void;
  };
  filePreviewModes: Pick<ReturnType<typeof useFilePreviewModes>, "saveHtmlViewMode">;
  externalActions: Pick<ReturnType<typeof useFileExternalActions>, "handleOpenInApp" | "loadOpenInApps" | "onThisComputer" | "openInApps" | "openInCacheStale">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "isDirty" | "saveDraft">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  fileComments: { wholeFileComment: { isOpen: boolean; toggle: () => void } };
  isMobile: boolean;
  runtime: { isVSCode?: boolean };
  t?: typeof t;
  modeActions?: { hasSourceEditor: boolean; modeAction: ToolbarAction | null };
  sourceActions?: {
    searchAction?: ToolbarAction | null;
    outlineAction?: ToolbarAction | null;
    goToLineAction?: ToolbarAction | null;
    symbolsAction?: ToolbarAction | null;
    wrapAction?: ToolbarAction | null;
    readAloudAction?: ToolbarAction | null;
  };
  fileActions?: FileActions;
  clipboard?: Clipboard;
  saveButtons?: SaveButtons;
  saveShortcut?: string;
  testID?: string;
};

const NO_CLIPBOARD: Clipboard = { copiedPath: false, copyPath: async () => {} };
const NO_SAVE_BUTTONS: SaveButtons = { saveCanvas: async () => {}, saveDiagram: async () => {} };

const NO_EDITOR = { current: null };

function GoToLineField(props: { editor: () => FileToolbarOptions["editor"] }) {
  return (
    <GoToLineDialog
      open={props.editor().isGoToLineOpen}
      onOpenChange={(open) => props.editor().setIsGoToLineOpen(open)}
      viewRef={props.editor().editorViewRef ?? NO_EDITOR}
      variant="inline"
    />
  );
}

export function useFileToolbar(options: FileToolbarOptions) {
  const id = (part: string) => options.testID ? `${options.testID}-${part}` : part;
  const parts = computed(() => {
    const { fileAssets, draft, fileKinds, canvasState, viewModes, diagram, editor, fileSaving, tabs, fileComments, isMobile, runtime } = options;
    const { selectedFile } = tabs;
    if (!selectedFile) return null;
    const tr = options.t ?? t;
    const saveButtons = options.saveButtons ?? NO_SAVE_BUTTONS;
    const clipboard = options.clipboard ?? NO_CLIPBOARD;
    const openInAppMenuItems = options.externalActions.onThisComputer
      ? renderFileOpenInApps({ externalActions: options.externalActions, tabs, t: tr }).openInAppMenuItems
      : null;
    const annotateAction: ToolbarAction | null = fileKinds.isHtml && !isMobile && !runtime.isVSCode ? {
      id: "annotate",
      label: tr("contextPanel.browser.annotate.toggle"),
      icon: "markup",
      pressed: fileAssets.htmlPreviewAnnotation.isAnnotating,
      pinned: true,
      onSelect: () => {
        if (fileAssets.canAnnotateHtmlPreview) {
          fileAssets.htmlPreviewAnnotation.toggle();
        } else {
          fileAssets.annotateWhenLoadedRef.current = selectedFile.path;
          options.filePreviewModes.saveHtmlViewMode("preview");
        }
      },
    } : null;
    const copyPathLabel = tr("filesView.editor.copyFilePathTitle", { path: fileKinds.displaySelectedPath });
    const showsPathLabel = Boolean(fileKinds.displaySelectedPath) && !isMobile;
    const pathLabelCopies = showsPathLabel && fileKinds.canCopyPath;
    const commentAction: ToolbarAction = {
      id: "comment-on-file",
      label: tr("inlineComment.actions.commentOnFile"),
      icon: "chat-1",
      pressed: fileComments.wholeFileComment.isOpen,
      onSelect: fileComments.wholeFileComment.toggle,
    };
    const fileActions = options.fileActions?.({ copyPathLabel, openInAppMenuItems, pathLabelCopies, exportDocument: fileAssets.exportDocument }) ?? [];
    const autoSaveAction: ToolbarAction | null = fileKinds.canEdit && fileKinds.isTextFile ? {
      id: "auto-save",
      label: tr("documentToolbar.autoSave"),
      icon: "save-3",
      pressed: draft.autoSaveEnabled,
      onSelect: () => draft.setAutoSaveEnabled(!draft.autoSaveEnabled),
    } : null;
    const { status } = renderFileSaveStatus({ canvasState, diagram, draft, fileKinds, fileSaving, saveButtons, viewModes, saveShortcut: options.saveShortcut ?? "" });
    const { modeAction, hasSourceEditor } = options.modeActions ?? {};
    const { searchAction, outlineAction, goToLineAction, symbolsAction, wrapAction, readAloudAction } = options.sourceActions ?? {};
    const named = (action: ToolbarAction | null | false | undefined) =>
      action && options.testID ? { ...action, id: id(action.id) } : action;
    return {
      moreLabel: tr("documentToolbar.moreActions"),
      start: () => renderFileToolbarPath({ clipboard, fileKinds, copyPathLabel, pathLabelCopies, showsPathLabel }) ?? <View class="min-w-0 flex-1" />,
      status,
      groups: [[named(modeAction), named(annotateAction)], [named(searchAction), named(outlineAction), named(commentAction)]],
      menuOnly: [named(goToLineAction), named(symbolsAction), named(wrapAction), named(readAloudAction), ...fileActions.map(named), named(autoSaveAction)],
      goToLineEditor: hasSourceEditor ? editor.editorViewRef : undefined,
    };
  });
  const hasFile = computed(() => parts() !== null);
  const goToLineEditor = computed(() => parts()?.goToLineEditor);
  const renderFileToolbar = (): JSX.Element => {
    if (!hasFile()) return null;
    const editor = () => options.editor;
    return (
      <View testID={options.testID} class="min-w-0 flex-1 flex-row">
        <ActionToolbar
          class="flex-1"
          moreLabel={parts()?.moreLabel ?? ""}
          start={parts()?.start()}
          status={parts()?.status}
          inline={goToLineEditor() ? <GoToLineField editor={editor} /> : null}
          inlineOpen={editor().isGoToLineOpen}
          groups={parts()?.groups ?? []}
          menuOnly={parts()?.menuOnly ?? []}
          fold
          onMenuOpenChange={(open) => editor().handleToolbarDropdownOpenChange(open)}
        />
      </View>
    );
  };
  return { renderFileToolbar };
}
