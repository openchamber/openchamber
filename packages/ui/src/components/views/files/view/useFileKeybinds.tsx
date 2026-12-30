import type React from 'react';
import { openSearchPanel, searchPanelOpen } from '@codemirror/search';
import { isEditableEventTarget } from '@/hooks/keyboard-shortcut-dom';
import { useKeybinds, useKeybind } from '@/hooks/useKeybind';
import { type useFileSaving } from './useFileSaving';
import { type useFileCanvasState } from './useFileCanvas';
import { type useFileEditor } from './useFileEditorExtensions';
import { type useFileMarkdownPreview } from './useFileMarkdownPreview';
import { type useFileKinds } from './useFileKinds';
import { type useFileViewModes } from './useFilePreviewModes';

export function useFileKeybinds({ canvasState, editor, fileSaving, markdownPreview, isMarkdownPreview, isMobile, hasFile, rootRef, visible }: {
  canvasState: Pick<ReturnType<typeof useFileCanvasState>, 'canvasWrapperRef'>;
  editor: Pick<ReturnType<typeof useFileEditor>, 'editorViewRef' | 'editorWrapperRef' | 'setIsSearchOpen'>;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, 'saveNow'>;
  markdownPreview: Pick<ReturnType<typeof useFileMarkdownPreview>, 'mdPreviewContainerRef' | 'setMdPreviewFindFocusNonce' | 'setMdPreviewFindOpen'>;
  isMarkdownPreview: () => boolean;
  isMobile: boolean;
  hasFile: boolean;
  rootRef: React.RefObject<HTMLDivElement | null>;
  visible: boolean;
}) {
  const { canvasWrapperRef } = canvasState;
  const { editorViewRef, editorWrapperRef, setIsSearchOpen } = editor;
  const { saveNow } = fileSaving;
  const { mdPreviewContainerRef, setMdPreviewFindFocusNonce, setMdPreviewFindOpen } = markdownPreview;

  useKeybinds({
    save_file: (event) => {
      if (!(event.target instanceof Node)) return false;
      if (!editorWrapperRef.current?.contains(event.target) && !canvasWrapperRef.current?.contains(event.target)) return false;
      saveNow();
    },
    find_in_file: (event) => {
      if (!(event.target instanceof Node)) return false;
      const target = event.target;
      const inPreview = Boolean(mdPreviewContainerRef.current?.contains(target));
      const inEditor = Boolean(editorWrapperRef.current?.contains(target));
      const panel = rootRef.current?.closest('[data-context-panel]');
      const inFilePanel = visible && hasFile && Boolean(panel?.contains(target)) && !isEditableEventTarget(target);
      if (!inPreview && !inEditor && !inFilePanel) return false;

      if (isMarkdownPreview()) {
        if (isMobile) return false;
        if (!inPreview && !mdPreviewContainerRef.current) return false;
        setMdPreviewFindOpen(true);
        setMdPreviewFindFocusNonce((value) => value + 1);
        return;
      }

      if (!inEditor && !editorWrapperRef.current) return false;
      setIsSearchOpen(true);
      const view = editorViewRef.current;
      if (view && searchPanelOpen(view.state)) openSearchPanel(view);
    },
  });
}

export function useFileEditorKeybinds({ editor, fileKinds, viewModes, isMobile }: {
  editor: Pick<ReturnType<typeof useFileEditor>, 'editorWrapperRef' | 'setIsGoToLineOpen' | 'setIsSymbolsOpen'>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, 'canEdit'>;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, 'textViewMode'>;
  isMobile: boolean;
}) {
  const { editorWrapperRef, setIsGoToLineOpen, setIsSymbolsOpen } = editor;
  const { canEdit } = fileKinds;
  const { textViewMode } = viewModes;
  useKeybind('open_go_to_line', (event) => {
    if (!canEdit || textViewMode !== 'edit' || isMobile) {
      return false;
    }

    const target = event.target as Element | null;
    if (target?.closest('[role="dialog"]')) return false;
    if (!(target instanceof Node) || !editorWrapperRef.current?.contains(target)) return false;

    const isEditorTarget = Boolean(target?.closest('.cm-editor'));
    const isTypingTarget = Boolean(target?.closest('input, textarea, [contenteditable="true"], [role="textbox"]'));
    if (isTypingTarget && !isEditorTarget) return false;

    setIsGoToLineOpen(true);
  });

  useKeybind('open_document_symbols', (event) => {
    if (!canEdit || textViewMode !== 'edit' || isMobile) {
      return false;
    }
    const target = event.target as Element | null;
    if (target?.closest('[role="dialog"]')) return false;
    if (!(target instanceof Node) || !editorWrapperRef.current?.contains(target)) return false;
    setIsSymbolsOpen(true);
  });

  return {  };
}
