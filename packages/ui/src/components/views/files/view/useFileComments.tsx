import React from 'react';
import { getLanguageFromExtension } from '@/lib/toolHelpers';
import { textLineSource } from '@/lib/commentAnchor';
import { fileCommentStore, type FileCommentPlace } from '@/lib/unfinishedComments';
import { isWholeFileComment, normalizeLineRange, useCodeSelectionComment, useInlineCommentController, useLineNumberDragSelection, useWholeFileComment } from '@/components/comments';
import { type SelectedLineRange } from './fileViewTypes';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { type useFileDraft } from './useFileSaving';
import { type useFileEditor } from './useFileEditorExtensions';
import { type useFileDocument } from './useFileDocument';
import { type useFileScope } from './useFileScope';
import { type useFileTabs } from './useFileTabs';

type CommentController = ReturnType<typeof useInlineCommentController<SelectedLineRange>>;
type FileComments = Pick<CommentController, 'commentText' | 'commentImages' | 'setCommentText' | 'editingDraftId' | 'cancel' | 'startEdit' | 'deleteDraft'>
  & Pick<ReturnType<typeof useLineNumberDragSelection>, 'isDragging' | 'lineNumbersConfig'>
  & {
    lineSelection: CommentController['selection'];
    setLineSelection: CommentController['setSelection'];
    wholeFileCommentPanel: React.ReactNode;
    anchoredSource: ReturnType<typeof textLineSource> | null;
    markdownPreviewRef: React.RefObject<HTMLDivElement | null>;
    filesLineDrafts: CommentController['drafts'];
    wholeFileComment: ReturnType<typeof useWholeFileComment>;
    codeSelectionComment: ReturnType<typeof useCodeSelectionComment>;
    handleSaveComment: CommentController['saveComment'];
  };

export function useFileComments({ draft, editor, fileDocument, scope, tabs, isMobile, visible }: {
  draft: Pick<ReturnType<typeof useFileDraft>, 'setDraftContent' | 'setIsSaving'>;
  editor: Pick<ReturnType<typeof useFileEditor>, 'editorViewRef'>;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, 'fileContent' | 'fileLoading' | 'loadedFilePath' | 'pendingPathMoveRef'>;
  scope: Pick<ReturnType<typeof useFileScope>, 'runtimeKey'>;
  tabs: Pick<ReturnType<typeof useFileTabs>, 'selectedFile'>;
  isMobile: boolean;
  visible: boolean;
}): FileComments {
  const { setDraftContent, setIsSaving } = draft;
  const { editorViewRef } = editor;
  const { fileContent, fileLoading, loadedFilePath, pendingPathMoveRef } = fileDocument;
  const { runtimeKey } = scope;
  const { selectedFile } = tabs;
  const keptAs = (kind: FileCommentPlace['kind']) => (
    selectedFile ? { store: fileCommentStore, place: { runtimeKey, path: selectedFile.path, kind } } : undefined
  );

  const extractSelectedCode = React.useCallback((content: string, range: SelectedLineRange): string => {
    const lines = content.split('\n');
    const startLine = Math.max(1, range.start);
    const endLine = Math.min(lines.length, range.end);
    if (startLine > endLine) return '';
    return lines.slice(startLine - 1, endLine).join('\n');
  }, []);

  const markdownPreviewRef = React.useRef<HTMLDivElement | null>(null);

  const commentLineSource = React.useMemo(
    () => (fileContent && !fileLoading && loadedFilePath === selectedFile?.path ? textLineSource(fileContent) : null),
    [fileContent, fileLoading, loadedFilePath, selectedFile?.path],
  );
  const fileCommentController = useInlineCommentController<SelectedLineRange>({
    source: 'file',
    fileLabel: selectedFile?.path ?? null,
    language: selectedFile?.path ? getLanguageFromExtension(selectedFile.path) || 'text' : 'text',
    kept: keptAs('line'),
    getCodeForRange: (range) => extractSelectedCode(fileContent, normalizeLineRange(range)),
    toStoreRange: (range) => ({ startLine: range.start, endLine: range.end }),
    fromDraftRange: (draft) => ({ start: draft.startLine, end: draft.endLine }),
    lineSource: () => commentLineSource,
    contentVersion: commentLineSource,
  });
  const anchoredSource = React.useDeferredValue(commentLineSource);

  const {
    drafts: filesFileDrafts,
    selection: lineSelection,
    setSelection: setLineSelection,
    commentText,
    commentImages,
    setCommentText,
    editingDraftId,
    saveComment,
    cancel,
    startEdit,
    deleteDraft,
  } = fileCommentController;

  const filesLineDrafts = React.useMemo(() => filesFileDrafts.filter((draft) => !isWholeFileComment(draft)), [filesFileDrafts]);
  const wholeFileComment = useWholeFileComment({ fileLabel: selectedFile?.path ?? '', source: 'file', kept: keptAs('whole-file') });

  const { isDragging, lineNumbersConfig, isDragReleaseClick } = useLineNumberDragSelection({
    lineSelection,
    setLineSelection,
    onClear: cancel,
    isMobile,
  });

  React.useEffect(() => {
    if (pendingPathMoveRef.current?.to === selectedFile?.path) return;
    setDraftContent('');
    setIsSaving(false);
  }, [selectedFile?.path, setDraftContent, setIsSaving]);

  React.useEffect(() => {
    if (!lineSelection && !editingDraftId) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (isDragReleaseClick()) return;
      const target = e.target as HTMLElement;

      if (target.closest('[data-comment-input="true"]') || target.closest('[data-comment-card="true"]')) return;
      if (target.closest('.cm-gutterElement')) return;
      if (target.closest('[data-sonner-toast]') || target.closest('[data-sonner-toaster]')) return;

      if (!editingDraftId && !commentText.trim()) {
        cancel();
      }
    };

    const timeoutId = setTimeout(() => {
      document.addEventListener('click', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('click', handleClickOutside);
    };
  }, [cancel, commentText, editingDraftId, isDragReleaseClick, lineSelection]);

  React.useEffect(() => {
    if (!isMobile || !lineSelection) return;
    const view = editorViewRef.current;
    if (!view) return;

    const main = view.state.selection.main;
    if (!main.empty) {
      view.dispatch({ selection: { anchor: main.head } });
    }

    const domSelection = document.getSelection();
    if (domSelection && !domSelection.isCollapsed && domSelection.anchorNode && view.contentDOM.contains(domSelection.anchorNode)) {
      domSelection.removeAllRanges();
    }
  }, [isMobile, lineSelection]);

  const handleSaveComment = React.useCallback((text: string, range?: { start: number; end: number }) => {
    const finalRange = range ?? lineSelection ?? undefined;
    if (range) {
      setLineSelection(range);
    }
    return saveComment(text, finalRange);
  }, [lineSelection, saveComment, setLineSelection]);
  const wholeFileCommentPanel = wholeFileComment.editor || wholeFileComment.cards ? (
    <ScrollableOverlay outerClassName="max-h-[50%] shrink-0 border-b border-edge-muted" disableHorizontal>
      {wholeFileComment.editor}
      {wholeFileComment.cards}
    </ScrollableOverlay>
  ) : null;
  const codeSelectionComment = useCodeSelectionComment({ filePath: visible ? selectedFile?.path ?? null : null, scope: String(visible) });
  return {
  lineSelection, setLineSelection, wholeFileCommentPanel, anchoredSource,
  markdownPreviewRef, commentText, commentImages, setCommentText, editingDraftId, cancel, startEdit, deleteDraft, filesLineDrafts,
  wholeFileComment, codeSelectionComment, isDragging, lineNumbersConfig, handleSaveComment,
  };
}
