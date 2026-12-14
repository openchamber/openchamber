import React from "react";
import { signal } from "nsh";
import type { TextStyle, ViewRef } from "nsh";
import type { EditorProps, EditorRef } from "nsh/base";

import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import { useUIStore } from "@/stores/useUIStore";

import type { createFileEditorSupport } from "../../../../../ui/code-mirror-editor/file-editor-support";
import type { EditorCodeMetrics } from "../../../../../ui/use-file-preview-rendering";

import type { useFileKinds } from "./useFileKinds";
import type { useFileLanguage } from "./useFileLanguage";
import type { FocusContainer } from "./useFileMarkdownPreview";

export type FileEditorSupport = Pick<ReturnType<typeof createFileEditorSupport>, "decorations" | "diagnostics" | "onDefinitionRequest" | "onUserEdit">;

export type FileEditorExtensions = Pick<EditorProps, "autoClose" | "decorations" | "diagnostics" | "folding" | "fontSize" | "indentGuides" | "language" | "onDefinitionRequest" | "softWrap"> & {
  onUserEdit?: () => void;
};

export const fileEditorExtensionsOf = ({ path, language, wrapLines, fontSize, isMobile, support }: {
  path: string | null | undefined;
  language: string | null;
  wrapLines: boolean;
  fontSize: number;
  isMobile: boolean;
  support: (Omit<FileEditorSupport, "decorations" | "diagnostics"> & Pick<FileEditorExtensions, "decorations" | "diagnostics">) | null;
}): FileEditorExtensions => {
  if (!path) {
    return { fontSize };
  }
  const extensions: FileEditorExtensions = {
    fontSize,
    language,
    softWrap: wrapLines,
    autoClose: true,
    indentGuides: true,
    folding: !isMobile,
  };
  if (support) {
    extensions.decorations = support.decorations;
    extensions.diagnostics = support.diagnostics;
    extensions.onDefinitionRequest = support.onDefinitionRequest;
    extensions.onUserEdit = support.onUserEdit;
  }
  return extensions;
};

export function useFileEditor() {
  const wrapLines = useUIStore((state) => state.fileEditorWrapLines);
  const setWrapLines = useUIStore((state) => state.setFileEditorWrapLines);
  const [isSearchOpen, setIsSearchOpen] = React.useState(false);
  const toolbarDropdownOpenCountRef = React.useRef(0);

  const handleToolbarDropdownOpenChange = React.useCallback((open: boolean) => {
    toolbarDropdownOpenCountRef.current = Math.max(
      0,
      toolbarDropdownOpenCountRef.current + (open ? 1 : -1),
    );
  }, []);
  const editorViewRef = React.useRef<EditorRef | null>(null);
  const editorWrapperRef = React.useRef<ViewRef | null>(null);
  const [focusWithin] = React.useState(() => signal(false));
  const editorFocusRef = React.useRef<FocusContainer>({ containsFocus: () => focusWithin() });
  const editorFocusProps = React.useMemo(() => ({
    onFocusIn: () => focusWithin.set(true),
    onFocusOut: () => focusWithin.set(false),
  }), [focusWithin]);
  const [editorViewReadyNonce, setEditorViewReadyNonce] = React.useState(0);
  const [isGoToLineOpen, setIsGoToLineOpen] = React.useState(false);
  const [isSymbolsOpen, setIsSymbolsOpen] = React.useState(false);
  const fileEditorKeymap = useUIStore((state) => state.fileEditorKeymap);

  return { wrapLines, setWrapLines, isSearchOpen, setIsSearchOpen, handleToolbarDropdownOpenChange, editorViewRef, editorWrapperRef, editorFocusRef, editorFocusProps, editorViewReadyNonce, setEditorViewReadyNonce, isGoToLineOpen, setIsGoToLineOpen, isSymbolsOpen, setIsSymbolsOpen, fileEditorKeymap };
}

export function useFileEditorExtensions({ editor, fileLanguage, tabs, editorSupport, editorCode, isMobile }: {
  editor: Pick<ReturnType<typeof useFileEditor>, "wrapLines">;
  fileLanguage: Pick<ReturnType<typeof useFileLanguage>, "dynamicLanguageExtension" | "staticLanguageExtension">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  editorSupport: FileEditorSupport | null;
  editorCode: EditorCodeMetrics | null;
  isMobile: boolean;
}) {
  const { wrapLines } = editor;
  const { dynamicLanguageExtension, staticLanguageExtension } = fileLanguage;
  const { selectedFile } = tabs;

  const editorFontSize = useUIStore((state) => state.editorFontSize);
  const previewFontStyle = React.useMemo((): TextStyle => ({ fontSize: editorFontSize + 2 }), [editorFontSize]);

  const applyGitBaseline = React.useCallback((_view: EditorRef | null): void => undefined, []);

  const decorations = editorSupport?.decorations();
  const diagnostics = editorSupport?.diagnostics();
  const onDefinitionRequest = editorSupport?.onDefinitionRequest;
  const onUserEdit = editorSupport?.onUserEdit;
  const selectedPath = selectedFile?.path;
  const language = staticLanguageExtension ?? dynamicLanguageExtension;
  const editorExtensions = React.useMemo(() => fileEditorExtensionsOf({
    path: selectedPath,
    language,
    wrapLines,
    fontSize: editorFontSize,
    isMobile,
    support: onDefinitionRequest && onUserEdit ? { decorations, diagnostics, onDefinitionRequest, onUserEdit } : null,
  }), [decorations, diagnostics, editorFontSize, isMobile, language, onDefinitionRequest, onUserEdit, selectedPath, wrapLines]);

  return {
    previewFontStyle, editorCode, applyGitBaseline, editorExtensions,
  };
}

export function useFileEditorPanels({ editor, fileKinds }: {
  editor: Pick<ReturnType<typeof useFileEditor>, "setIsGoToLineOpen" | "setIsSymbolsOpen">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "sourceEditorShown">;
  isMobile: boolean;
}) {
  const { setIsGoToLineOpen, setIsSymbolsOpen } = editor;
  const { sourceEditorShown } = fileKinds;

  React.useEffect(() => {
    if (sourceEditorShown) return;
    setIsGoToLineOpen(false);
    setIsSymbolsOpen(false);
  }, [sourceEditorShown]);

  return {};
}
