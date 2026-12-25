import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileMarkdownPreview } from "@/components/views/files/view/useFileMarkdownPreview";
import type { useFileViewModes } from "@/components/views/files/view/useFilePreviewModes";
import type { useFileDraft } from "@/components/views/files/view/useFileSaving";
import type { useI18n } from "@/lib/i18n";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";

import type { ToolbarAction } from "../../../../../ui/action-toolbar/action-toolbar";
import type { buildFileModeActions } from "./buildFileModeActions";
import type { useFileEditor } from "./useFileEditorExtensions";

type T = ReturnType<typeof useI18n>["t"];

const shortcut = (id: Parameters<typeof getEffectiveShortcutCombo>[0], overrides: Parameters<typeof getEffectiveShortcutCombo>[1]) => {
  const combo = getEffectiveShortcutCombo(id, overrides);
  return combo ? formatShortcutForDisplay(combo) : undefined;
};

export function buildFileSourceActions({ draft, editor, fileKinds, markdownPreview, modeActions, viewModes, isMobile, t }: {
  draft: Pick<ReturnType<typeof useFileDraft>, "shortcutOverrides">;
  editor: Pick<ReturnType<typeof useFileEditor>, "isGoToLineOpen" | "isSearchOpen" | "isSymbolsOpen" | "setIsGoToLineOpen" | "setIsSearchOpen" | "setIsSymbolsOpen" | "setWrapLines" | "symbolsToggleRef" | "wrapLines">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "isMarkdown" | "isTable" | "isTextFile" | "sourceEditorShown">;
  markdownPreview: Pick<ReturnType<typeof useFileMarkdownPreview>, "mdPreviewFindOpen" | "mdPreviewOutlineOpen" | "setMdPreviewFindFocusNonce" | "setMdPreviewFindOpen" | "setMdPreviewOutlineOpen">;
  modeActions: Pick<ReturnType<typeof buildFileModeActions>, "hasSourceEditor" | "mdPreview" | "openSourceEditor">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "tableViewMode">;
  isMobile: boolean;
  t: T;
}) {
  const { shortcutOverrides } = draft;
  const { isGoToLineOpen, isSearchOpen, isSymbolsOpen, setIsGoToLineOpen, setIsSearchOpen, setIsSymbolsOpen, setWrapLines, symbolsToggleRef, wrapLines } = editor;
  const { isMarkdown, isTable, isTextFile, sourceEditorShown } = fileKinds;
  const { mdPreviewFindOpen, mdPreviewOutlineOpen, setMdPreviewFindFocusNonce, setMdPreviewFindOpen, setMdPreviewOutlineOpen } = markdownPreview;
  const { hasSourceEditor, mdPreview, openSourceEditor } = modeActions;
  const searchOpen = mdPreview ? mdPreviewFindOpen : (sourceEditorShown && isSearchOpen);
  const searchAction: ToolbarAction | null = hasSourceEditor && !(isTable && viewModes.tableViewMode === "table") ? {
    id: "search",
    label: t("filesView.editor.findInFile"),
    icon: "search",
    shortcut: shortcut("find_in_file", shortcutOverrides),
    pressed: searchOpen,
    onSelect: () => {
      if (mdPreview) {
        if (mdPreviewFindOpen) {
          setMdPreviewFindOpen(false);
          return;
        }
        setMdPreviewFindOpen(true);
        setMdPreviewFindFocusNonce((value) => value + 1);
        return;
      }
      openSourceEditor();
      setIsSearchOpen(!searchOpen);
    },
  } : null;

  const outlineAction: ToolbarAction | null = isMarkdown && isTextFile ? {
    id: "outline",
    label: t("filesView.preview.outline.label"),
    icon: "list-unordered",
    pressed: mdPreview ? mdPreviewOutlineOpen : sourceEditorShown && isSymbolsOpen,
    buttonRef: (node) => { symbolsToggleRef.current = node; },
    onSelect: () => {
      if (mdPreview) {
        setMdPreviewOutlineOpen(!mdPreviewOutlineOpen);
        return;
      }
      openSourceEditor();
      setIsSymbolsOpen((open) => !sourceEditorShown || !open);
    },
  } : null;

  const goToLineAction: ToolbarAction | null = hasSourceEditor ? {
    id: "go-to-line",
    label: t("filesView.editor.goToLine"),
    icon: "hashtag",
    shortcut: shortcut("open_go_to_line", shortcutOverrides),
    pressed: isGoToLineOpen,
    onSelect: () => {
      openSourceEditor();
      setIsGoToLineOpen((open) => !sourceEditorShown || !open);
    },
  } : null;

  const symbolsAction: ToolbarAction | null = hasSourceEditor && !isMobile ? {
    id: "symbols",
    label: t("filesView.editor.symbols"),
    icon: "braces",
    shortcut: shortcut("open_document_symbols", shortcutOverrides),
    pressed: isSymbolsOpen,
    onSelect: () => {
      openSourceEditor();
      setIsSymbolsOpen((open) => !sourceEditorShown || !open);
    },
  } : null;

  const wrapAction: ToolbarAction | null = isTextFile ? {
    id: "wrap",
    label: t("documentToolbar.wrapLines"),
    icon: "text-wrap",
    pressed: wrapLines,
    onSelect: () => setWrapLines(!wrapLines),
  } : null;

  return { searchAction, outlineAction, goToLineAction, symbolsAction, wrapAction, readAloudAction: null };
}
