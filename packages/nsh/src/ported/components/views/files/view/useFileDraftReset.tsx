import React from "react";

import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileDraft } from "@/components/views/files/view/useFileSaving";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";

export function useFileDraftReset({ draft, fileDocument, tabs }: {
  draft: Pick<ReturnType<typeof useFileDraft>, "setDraftContent" | "setIsSaving">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "pendingPathMoveRef">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile">;
}) {
  const { setDraftContent, setIsSaving } = draft;
  const { pendingPathMoveRef } = fileDocument;
  const selectedPath = tabs.selectedFile?.path;
  React.useEffect(() => {
    if (pendingPathMoveRef.current?.to === selectedPath) return;
    setDraftContent("");
    setIsSaving(false);
  }, [selectedPath]);
}
