import type { JSX } from "nsh";

import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import type { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { isDesktopLocalOriginActive } from "@/lib/desktop";
import { startFileDownload } from "@/lib/fileDownloadManager";
import type { useI18n } from "@/lib/i18n";

import type { ToolbarGroup } from "../../../../../ui/action-toolbar/action-toolbar";
import type { useFileClipboard } from "./useFileClipboard";

type T = ReturnType<typeof useI18n>["t"];

export function buildFileActions({ clipboard, exportDocument, fileKinds, tabs, copyPathLabel, files, isMobile, openInAppMenuItems, pathLabelCopies, t }: {
  clipboard: Pick<ReturnType<typeof useFileClipboard>, "copiedContent" | "copiedPath" | "copyContents" | "copyPath">;
  exportDocument: (format: "docx" | "pdf" | "xlsx") => Promise<void>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "canCopy" | "canCopyPath" | "isMarkdown" | "isTable">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "selectedFile" | "selectedFileReadOptions">;
  copyPathLabel: string;
  files: ReturnType<typeof useRuntimeAPIs>["files"];
  isMobile: boolean;
  openInAppMenuItems: JSX.Element;
  pathLabelCopies: boolean;
  t: T;
}): ToolbarGroup {
  const { copiedContent, copiedPath, copyContents, copyPath } = clipboard;
  const { canCopy, canCopyPath, isMarkdown, isTable } = fileKinds;
  const { selectedFile, selectedFileReadOptions } = tabs;
  if (!selectedFile) return [];
  const downloadSelectedFile = () => {
    const download = files.downloadFile;
    if (download) void startFileDownload(download, selectedFile.path, selectedFileReadOptions, t);
  };
  return [
    isDesktopLocalOriginActive() && openInAppMenuItems !== null && openInAppMenuItems !== undefined && {
      id: "open-in-app",
      label: t("filesView.editor.openInDesktopApp"),
      icon: "external-link",
      menu: () => openInAppMenuItems,
    },
    canCopy && {
      id: "copy-contents",
      label: t("filesView.editor.copyFileContents"),
      icon: "file-copy",
      done: copiedContent,
      onSelect: () => void copyContents(false),
      onMenuSelect: () => void copyContents(true),
    },
    canCopyPath && !pathLabelCopies && {
      id: "copy-path",
      label: copyPathLabel,
      icon: "link",
      done: copiedPath,
      onSelect: () => void copyPath(false),
      onMenuSelect: () => void copyPath(true),
    },
    Boolean(files.downloadFile) && {
      id: "download",
      label: t("filesView.editor.saveFile"),
      icon: "download",
      onSelect: downloadSelectedFile,
    },
    isMarkdown && {
      id: "export-word",
      label: t("filesView.export.word"),
      icon: "download",
      onSelect: () => void exportDocument("docx"),
    },
    isMarkdown && !isMobile && {
      id: "export-pdf",
      label: t("filesView.export.pdf"),
      icon: "download",
      onSelect: () => void exportDocument("pdf"),
    },
    isTable && {
      id: "export-excel",
      label: t("filesView.export.excel"),
      icon: "download",
      onSelect: () => void exportDocument("xlsx"),
    },
  ];
}
