import { ActionToolbar, type ToolbarAction } from '@/components/ui/action-toolbar';
import { GoToLineDialog } from '../../GoToLineDialog';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { type useFileComments } from './useFileComments';
import { type useFileSaving, type useFileDraft } from './useFileSaving';
import { type useFileKinds } from './useFileKinds';
import { type useFilePreviewModes, type useFileViewModes, type useFileDiagram } from './useFilePreviewModes';
import { type useFileAssets } from './useFileAssets';
import { useFileClipboard } from './useFileClipboard';
import { useFileReadAloud } from './useFileReadAloud';
import { useFileSaveButtons } from './useFileSaveButtons';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { FileOpenInAppsMenuItems } from '../FileOpenInAppsMenuItems';
import { buildFileModeActions } from './buildFileModeActions';
import { buildFileSourceActions } from './buildFileSourceActions';
import { renderFileSaveStatus } from './renderFileSaveStatus';
import { type useFileCanvasState } from './useFileCanvas';
import { type useFileEditor } from './useFileEditorExtensions';
import { type useFileDocument } from './useFileDocument';
import { type useFileExternalActions } from './useFileExternalActions';
import { type useFileOperations } from './useFileOperations';
import { type useFileMarkdownPreview } from './useFileMarkdownPreview';
import { type useFileTabs } from './useFileTabs';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { buildFileActions } from './buildFileActions';
import { renderFileToolbarPath } from './renderFileToolbarPath';

export function useFileToolbar({ fileAssets, draft, fileKinds, canvasState, viewModes, diagram, editor, fileDocument, filePreviewModes, externalActions, fileSaving, markdownPreview, tabs, fileComments, files, isMobile, operations, runtime, t }: {
  fileAssets: Pick<ReturnType<typeof useFileAssets>, 'annotateWhenLoadedRef' | 'canAnnotateHtmlPreview' | 'exportDocument' | 'htmlPreviewAnnotation'>;
  draft: Pick<ReturnType<typeof useFileDraft>, 'autoSaveEnabled' | 'autoSaveStatus' | 'isSaving' | 'setAutoSaveEnabled' | 'shortcutOverrides'>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, 'binaryCanvas' | 'canCopy' | 'canCopyPath' | 'canEdit' | 'canUseShikiFileView' | 'displaySelectedPath' | 'hasCanvas' | 'isDrawio' | 'isHtml' | 'isJson' | 'isMarkdown' | 'isMermaid' | 'isNotebook' | 'isSelectedSvg' | 'isTable' | 'isTableView' | 'isTextFile' | 'sourceEditorShown'>;
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, 'canvasSaved' | 'setCanvasSaved'>;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, 'canvasViewMode' | 'drawioViewMode' | 'jsonViewMode' | 'mermaidViewMode' | 'svgViewMode' | 'tableViewMode' | 'textViewMode'>;
  diagram: Pick<ReturnType<typeof useFileDiagram>, 'diagramAutoSaveTimerRef' | 'diagramEditorRef' | 'diagramSaved' | 'setDiagramSaved'>;
  editor: Pick<ReturnType<typeof useFileEditor>, 'editorViewRef' | 'handleToolbarDropdownOpenChange' | 'isGoToLineOpen' | 'isSearchOpen' | 'isSymbolsOpen' | 'setIsGoToLineOpen' | 'setIsSearchOpen' | 'setIsSymbolsOpen' | 'setWrapLines' | 'wrapLines'>;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, 'fileContent'>;
  filePreviewModes: Pick<ReturnType<typeof useFilePreviewModes>, 'getHtmlViewMode' | 'getMdViewMode' | 'saveCanvasViewMode' | 'saveDiagramXml' | 'saveDrawioViewMode' | 'saveHtmlViewMode' | 'saveJsonViewMode' | 'saveMdViewMode' | 'saveMermaidViewMode' | 'saveSvgViewMode' | 'saveTableViewMode' | 'saveTextViewMode'>;
  externalActions: Pick<ReturnType<typeof useFileExternalActions>, 'onThisComputer' | 'canReveal' | 'revealLabelKey' | 'handleRevealPath'>;
  operations: Pick<ReturnType<typeof useFileOperations>, 'canRename' | 'canDelete' | 'handleOpenDialog'>;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, 'isDirty' | 'saveDraft'>;
  markdownPreview: Pick<ReturnType<typeof useFileMarkdownPreview>, 'mdPreviewFindOpen' | 'mdPreviewOutlineOpen' | 'setMdPreviewFindFocusNonce' | 'setMdPreviewFindOpen' | 'setMdPreviewOutlineOpen'>;
  tabs: Pick<ReturnType<typeof useFileTabs>, 'selectedFile' | 'selectedFileIsOutsideWorkspace' | 'selectedFileReadOptions'>;
  fileComments: Pick<ReturnType<typeof useFileComments>, 'wholeFileComment'>;
  files: Pick<ReturnType<typeof useRuntimeAPIs>['files'], 'downloadFile'>;
  isMobile: boolean;
  runtime: Pick<ReturnType<typeof useRuntimeAPIs>['runtime'], 'isVSCode'>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { annotateWhenLoadedRef, canAnnotateHtmlPreview, htmlPreviewAnnotation } = fileAssets;
  const { autoSaveEnabled, setAutoSaveEnabled, shortcutOverrides } = draft;
  const { canCopyPath, canEdit, displaySelectedPath, isHtml, isTextFile } = fileKinds;

  const { editorViewRef, handleToolbarDropdownOpenChange, isGoToLineOpen, setIsGoToLineOpen } = editor;

  const { saveHtmlViewMode } = filePreviewModes;

  const { selectedFile } = tabs;
  const { wholeFileComment } = fileComments;
  const saveButtons = useFileSaveButtons({ canvasState, diagram, filePreviewModes, fileSaving, tabs });

  const readAloud = useFileReadAloud({ fileDocument });

  const clipboard = useFileClipboard({ fileDocument, fileKinds, t });


  const renderFileToolbar = () => {
    if (!selectedFile) {
      return null;
    }

    const openInAppMenuItems = externalActions.onThisComputer ? <FileOpenInAppsMenuItems Item={DropdownMenuItem} Separator={DropdownMenuSeparator} path={selectedFile.path} /> : null;
    const modeActions = buildFileModeActions({ fileKinds, filePreviewModes, viewModes, t });
    const { hasSourceEditor, modeAction } = modeActions;
    const sourceActions = buildFileSourceActions({ draft, editor, fileKinds, markdownPreview, modeActions, readAloud, viewModes, isMobile, t });
    const { searchAction, outlineAction, goToLineAction, symbolsAction, wrapAction, readAloudAction } = sourceActions;
    const saveShortcut = formatShortcutForDisplay(getEffectiveShortcutCombo('save_file', shortcutOverrides));

    const annotateAction: ToolbarAction | null = isHtml && !isMobile && !runtime.isVSCode ? {
      id: 'annotate',
      label: t('contextPanel.browser.annotate.toggle'),
      icon: 'markup',
      pressed: htmlPreviewAnnotation.isAnnotating,
      onSelect: () => {
        if (canAnnotateHtmlPreview) {
          htmlPreviewAnnotation.toggle();
          return;
        }
        annotateWhenLoadedRef.current = selectedFile.path;
        saveHtmlViewMode('preview');
      },
      pinned: true,
    } : null;

    const copyPathLabel = t('filesView.editor.copyFilePathTitle', { path: displaySelectedPath });
    const showsPathLabel = Boolean(displaySelectedPath) && !isMobile;
    const pathLabelCopies = showsPathLabel && canCopyPath;
    const commentAction: ToolbarAction = {
      id: 'comment-on-file',
      label: t('inlineComment.actions.commentOnFile'),
      icon: 'chat-1',
      pressed: wholeFileComment.isOpen,
      onSelect: wholeFileComment.toggle,
    };
    const { byKind: fileKindActions, general: fileActions } = buildFileActions({
      clipboard, fileAssets, fileKinds, tabs, files, isMobile, openInAppMenuItems, reveal: externalActions, operations, t,
    });

    const autoSaveAction: ToolbarAction | null = canEdit && isTextFile ? {
      id: 'auto-save',
      label: t('documentToolbar.autoSave'),
      icon: 'save-3',
      pressed: autoSaveEnabled,
      onSelect: () => setAutoSaveEnabled(!autoSaveEnabled),
    } : null;

    const { status } = renderFileSaveStatus({ canvasState, diagram, draft, fileKinds, fileSaving, saveButtons, viewModes, saveShortcut, t });
    return (
      <ActionToolbar
        className="flex-1"
        start={renderFileToolbarPath({ clipboard, fileKinds, copyPathLabel, pathLabelCopies, showsPathLabel })}
        status={status}
        inline={hasSourceEditor ? (
          <GoToLineDialog
            open={isGoToLineOpen}
            onOpenChange={setIsGoToLineOpen}
            viewRef={editorViewRef}
            variant="inline"
          />
        ) : null}
        groups={[
          [modeAction, annotateAction],
          [searchAction, outlineAction, commentAction],
        ]}
        menuGroups={[[goToLineAction, symbolsAction, wrapAction, readAloudAction, ...fileKindActions, autoSaveAction], fileActions]}
        fold
        onMenuOpenChange={handleToolbarDropdownOpenChange}
      />
    );
  };
  return {
  renderFileToolbar,
  };
}
