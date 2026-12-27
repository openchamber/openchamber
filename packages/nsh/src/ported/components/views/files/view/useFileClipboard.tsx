import React from "react";
import { Clipboard } from "nsh";

import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useI18n } from "@/lib/i18n";

import { toast } from "../../../../../ui/toast";

const COPIED_MS = 1200;

const copyTextToClipboard = (text: string) => Clipboard.writeText(text).then((status) => ({ ok: status !== "failed" }), () => ({ ok: false }));

export function useFileClipboard({ fileDocument, fileKinds, t }: {
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "fileContent">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "displaySelectedPath">;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const { fileContent } = fileDocument;
  const { displaySelectedPath } = fileKinds;
  const copiedContentTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const copiedPathTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copiedContent, setCopiedContent] = React.useState(false);
  const [copiedPath, setCopiedPath] = React.useState(false);
  React.useEffect(() => () => {
    if (copiedContentTimeoutRef.current !== null) clearTimeout(copiedContentTimeoutRef.current);
    if (copiedPathTimeoutRef.current !== null) clearTimeout(copiedPathTimeoutRef.current);
  }, []);

  const copyContents = async (announce: boolean) => {
    const result = await copyTextToClipboard(fileContent);
    if (!result.ok) {
      toast.error(t("filesView.toast.copyFailed"));
      return;
    }
    if (announce) {
      toast.success(t("filesView.editor.toast.contentsCopied"));
      return;
    }
    setCopiedContent(true);
    if (copiedContentTimeoutRef.current !== null) clearTimeout(copiedContentTimeoutRef.current);
    copiedContentTimeoutRef.current = setTimeout(() => setCopiedContent(false), COPIED_MS);
  };

  const copyPath = async (announce: boolean) => {
    const result = await copyTextToClipboard(displaySelectedPath);
    if (!result.ok) {
      toast.error(t("filesView.toast.copyFailed"));
      return;
    }
    if (announce) {
      toast.success(t("sidebarFilesTree.toast.pathCopied"));
      return;
    }
    setCopiedPath(true);
    if (copiedPathTimeoutRef.current !== null) clearTimeout(copiedPathTimeoutRef.current);
    copiedPathTimeoutRef.current = setTimeout(() => setCopiedPath(false), COPIED_MS);
  };

  return { copiedContent, copiedPath, copyContents, copyPath };
}
