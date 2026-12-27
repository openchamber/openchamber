import React from "react";
import type { ViewRef } from "nsh";
import type { EditorProps, EditorRef } from "nsh/base";

import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import { useDeviceInfo } from "@/lib/device";
import { editorCodeLineHeight } from "@/lib/editorCodeMetrics";
import { useUIStore } from "@/stores/useUIStore";

import type { GitHunks } from "../../../../../ui/code-mirror-editor/file-editor-support";
import type { EditorCodeMetrics } from "../../../../../ui/use-file-preview-rendering";

import type { useFileKinds } from "./useFileKinds";
import type { useFileLanguage } from "./useFileLanguage";
import { createFocusContainer } from "./focus-container";
import type { FocusContainer } from "./focus-container";

export type FileEditorExtensions = Pick<EditorProps, "autoClose" | "decorations" | "diagnostics" | "folding" | "fontSize" | "indentGuides" | "language" | "onDefinitionRequest" | "softWrap"> & {
  onUserEdit?: () => void;
  gitHunks?: GitHunks;
};

export const fileEditorExtensionsOf = ({ path, language, wrapLines, fontSize, isMobile }: {
  path: string | null | undefined;
  language: string | null;
  wrapLines: boolean;
  fontSize: number;
  isMobile: boolean;
}): FileEditorExtensions => {
  if (!path) {
    return { fontSize };
  }
  return {
    fontSize,
    language,
    softWrap: wrapLines,
    autoClose: true,
    indentGuides: true,
    folding: !isMobile,
  };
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
  const [{ container, focusProps: editorFocusProps }] = React.useState(createFocusContainer);
  const editorFocusRef = React.useRef<FocusContainer>(container);
  const [editorViewReadyNonce, setEditorViewReadyNonce] = React.useState(0);
  const [isGoToLineOpen, setIsGoToLineOpen] = React.useState(false);
  const [isSymbolsOpen, setIsSymbolsOpen] = React.useState(false);
  const symbolsToggleRef = React.useRef<ViewRef | null>(null);
  const fileEditorKeymap = useUIStore((state) => state.fileEditorKeymap);

  return { wrapLines, setWrapLines, isSearchOpen, setIsSearchOpen, handleToolbarDropdownOpenChange, editorViewRef, editorWrapperRef, editorFocusRef, editorFocusProps, editorViewReadyNonce, setEditorViewReadyNonce, isGoToLineOpen, setIsGoToLineOpen, isSymbolsOpen, setIsSymbolsOpen, symbolsToggleRef, fileEditorKeymap };
}

export function useFileEditorExtensions({ editor, fileLanguage, tabs, isMobile }: {
  editor: Pick<ReturnType<typeof useFileEditor>, "wrapLines">;
  fileLanguage: Pick<ReturnType<typeof useFileLanguage>, "dynamicLanguageExtension" | "staticLanguageExtension">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
  isMobile: boolean;
}) {
  const { wrapLines } = editor;
  const { dynamicLanguageExtension, staticLanguageExtension } = fileLanguage;
  const { selectedFile } = tabs;

  const editorFontSize = useUIStore((state) => state.editorFontSize);
  const previewFontStyle = React.useMemo(() => ({ fontSize: editorFontSize + 2 }), [editorFontSize]);

  const { isTablet } = useDeviceInfo();
  const touchLayout = isMobile || isTablet;
  const editorCode = React.useMemo((): EditorCodeMetrics | null => touchLayout ? null : {
    lineHeight: editorCodeLineHeight(editorFontSize),
    style: { "--text-code": `${editorFontSize}px` },
  }, [editorFontSize, touchLayout]);

  const applyGitBaseline = React.useCallback((_view: EditorRef | null): void => undefined, []);

  const selectedPath = selectedFile?.path;
  const language = staticLanguageExtension ?? dynamicLanguageExtension;
  const editorExtensions = React.useMemo(() => fileEditorExtensionsOf({
    path: selectedPath,
    language,
    wrapLines,
    fontSize: editorFontSize,
    isMobile,
  }), [editorFontSize, isMobile, language, selectedPath, wrapLines]);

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
