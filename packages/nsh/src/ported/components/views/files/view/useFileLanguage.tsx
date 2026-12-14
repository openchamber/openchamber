import React from "react";

import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import { getLanguageFromExtension } from "@/lib/toolHelpers";

export type FileEditorLanguage = string;

export const editorLanguageOf = (path: string): FileEditorLanguage | null => {
  const name = path.split("/").pop() ?? "";
  return getLanguageFromExtension(path) || name || null;
};

export function useFileLanguage({ tabs }: {
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile" | "selectedFilePath">;
}) {
  const { selectedFilePath } = tabs;

  const staticLanguageExtension = React.useMemo(
    () => (selectedFilePath ? editorLanguageOf(selectedFilePath) : null),
    [selectedFilePath],
  );
  const dynamicLanguageExtension: FileEditorLanguage | null = null;

  return {
    staticLanguageExtension, dynamicLanguageExtension,
  };
}
