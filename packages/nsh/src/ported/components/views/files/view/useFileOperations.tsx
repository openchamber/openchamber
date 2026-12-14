import React from "react";
import type { InputRef } from "nsh";

import type { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import type { useI18n } from "@/lib/i18n";
import { normalizePath, getDisplayPath, getParentDirectoryPath } from "@/components/views/files/view/fileViewPaths";
import { createWorkspaceFile } from "@/components/views/files/createWorkspaceFile";
import { moveWorkspacePath } from "@/components/views/files/moveWorkspacePath";
import type { useFileDirectory } from "@/components/views/files/view/useFileDirectory";
import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileLayout } from "@/components/views/files/view/useFileLayout";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import { discardFileDraftsUnder } from "@/lib/fileDrafts";

// packages/ui's `toast` (sonner) is NSH's toast queue here, with the same
// `success` and `error` calls.
import { toast } from "../../../../../ui/toast";

// React's form submit event; NSH's dialog submits without one. Only its
// `preventDefault` was used.
type DialogSubmitEvent = { preventDefault?: () => void };

export function useFileOperations({ fileDirectory, fileDocument, layout, scope, tabs, files, isMobile, t }: {
  fileDirectory: Pick<ReturnType<typeof useFileDirectory>, "refreshDirectory">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "setDesktopImageSrc" | "setFileContent" | "setFileError" | "setLoadedFilePath">;
  layout: Pick<ReturnType<typeof useFileLayout>, "setShowMobilePageContent">;
  scope: Pick<ReturnType<typeof useFileScope>, "panelRoot" | "root">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "removeOpenPathsByPrefix" | "selectedFile" | "setSelectedPath">;
  files: ReturnType<typeof useRuntimeAPIs>["files"];
  isMobile: boolean;
  t: ReturnType<typeof useI18n>["t"];
}) {
  const { refreshDirectory } = fileDirectory;
  const { setDesktopImageSrc, setFileContent, setFileError, setLoadedFilePath } = fileDocument;
  const { setShowMobilePageContent } = layout;
  const { panelRoot, root } = scope;
  const { removeOpenPathsByPrefix, selectedFile, setSelectedPath } = tabs;
  // The dialog's name field: the dialog unit sets it from its `Input`'s `ref`.
  const dialogInputRef = React.useRef<InputRef | null>(null);
  const [activeDialog, setActiveDialog] = React.useState<"createFile" | "createFolder" | "rename" | "delete" | null>(null);
  const [dialogData, setDialogData] = React.useState<{ path: string; name?: string; type?: "file" | "directory" } | null>(null);
  const [dialogInputValue, setDialogInputValue] = React.useState("");
  const [isDialogSubmitting, setIsDialogSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const canCreateFile = Boolean(files.writeFile);
  const canCreateFolder = Boolean(files.createDirectory);
  const canRename = Boolean(files.rename);
  const canDelete = Boolean(files.delete);
  const handleOpenDialog = React.useCallback((type: "createFile" | "createFolder" | "rename" | "delete", data: { path: string; name?: string; type?: "file" | "directory" }) => {
    setActiveDialog(type);
    setDialogData(data);
    setDialogInputValue(type === "rename" ? data.name || "" : "");
    setIsDialogSubmitting(false);
  }, []);
  const handleCloseDialog = React.useCallback(() => setActiveDialog(null), []);
  const handleDialogSubmit = React.useCallback(async (e?: DialogSubmitEvent) => {
    e?.preventDefault?.();
    if (!dialogData || !activeDialog || submittingRef.current) return;

    submittingRef.current = true;
    setIsDialogSubmitting(true);
    const finishDialogOperation = () => {
      setActiveDialog(null);
    };

    const failDialogOperation = (message: string) => {
      toast.error(message);
    };

    const done = () => {
      submittingRef.current = false;
      setIsDialogSubmitting(false);
    };

    if (activeDialog === "createFile") {
      if (!dialogInputValue.trim()) {
        failDialogOperation(t("sidebarFilesTree.toast.filenameRequired"));
        done();
        return;
      }
      if (!files.writeFile) {
        failDialogOperation(t("sidebarFilesTree.toast.writeNotSupported"));
        done();
        return;
      }

      const parentPath = dialogData.path;
      const prefix = parentPath ? `${parentPath}/` : "";
      const newPath = normalizePath(`${prefix}${dialogInputValue.trim()}`);
      const newName = newPath.slice(newPath.lastIndexOf("/") + 1);

      try {
        const result = await createWorkspaceFile(files, newPath);
        if (result === "created") {
          toast.success(t("sidebarFilesTree.toast.fileCreated"));
          await refreshDirectory(parentPath);
          finishDialogOperation();
        } else if (result === "conflict") {
          failDialogOperation(t("sidebarFilesTree.toast.nameTaken", {
            name: newName,
            folder: getDisplayPath(root, getParentDirectoryPath(newPath)) || t("sidebarFilesTree.dialog.rootFallback"),
          }));
        } else if (result === "unsupported") {
          failDialogOperation(t("sidebarFilesTree.toast.createNotSupported"));
        } else {
          failDialogOperation(t("sidebarFilesTree.toast.operationFailed"));
        }
      } catch {
        failDialogOperation(t("sidebarFilesTree.toast.operationFailed"));
      } finally {
        done();
      }
      return;
    }

    if (activeDialog === "createFolder") {
      if (!dialogInputValue.trim()) {
        failDialogOperation(t("sidebarFilesTree.toast.folderNameRequired"));
        done();
        return;
      }

      const parentPath = dialogData.path;
      const prefix = parentPath ? `${parentPath}/` : "";
      const newPath = normalizePath(`${prefix}${dialogInputValue.trim()}`);
      await files.createDirectory(newPath)
        .then(async (result) => {
          if (result.success) {
            toast.success(t("sidebarFilesTree.toast.folderCreated"));
            await refreshDirectory(parentPath);
          }
          finishDialogOperation();
        })
        .catch(() => failDialogOperation(t("sidebarFilesTree.toast.operationFailed")))
        .finally(done);
      return;
    }

    if (activeDialog === "rename") {
      if (!dialogInputValue.trim()) {
        failDialogOperation(t("sidebarFilesTree.toast.nameRequired"));
        done();
        return;
      }

      if (!files.rename) {
        failDialogOperation(t("sidebarFilesTree.toast.renameNotSupported"));
        done();
        return;
      }

      const oldPath = dialogData.path;
      const parentDir = oldPath.split("/").slice(0, -1).join("/");
      const prefix = parentDir ? `${parentDir}/` : "";
      const newName = dialogInputValue.trim();
      const newPath = normalizePath(`${prefix}${newName}`);

      try {
        const result = await moveWorkspacePath(files, { tabs: panelRoot, files: root }, oldPath, newPath);
        if (result === "moved") {
          toast.success(t("sidebarFilesTree.toast.renamedSuccessfully"));
          await refreshDirectory(parentDir);
          finishDialogOperation();
        } else if (result === "conflict") {
          failDialogOperation(t("sidebarFilesTree.toast.nameTaken", {
            name: newName,
            folder: getDisplayPath(root, parentDir) || t("sidebarFilesTree.dialog.rootFallback"),
          }));
        } else {
          failDialogOperation(t("sidebarFilesTree.toast.operationFailed"));
        }
      } catch {
        failDialogOperation(t("sidebarFilesTree.toast.operationFailed"));
      } finally {
        done();
      }
      return;
    }

    if (activeDialog === "delete") {
      if (!files.delete) {
        failDialogOperation(t("sidebarFilesTree.toast.deleteNotSupported"));
        done();
        return;
      }

      const deletedPath = dialogData.path;
      const parentDir = deletedPath.split("/").slice(0, -1).join("/");
      await files.delete(deletedPath)
        .then(async (result) => {
          if (result.success) {
            toast.success(t("sidebarFilesTree.toast.deletedSuccessfully"));
            await refreshDirectory(parentDir);
            if (root) {
              removeOpenPathsByPrefix(root, deletedPath);
              discardFileDraftsUnder(deletedPath);
            }
            if (selectedFile?.path === deletedPath || selectedFile?.path.startsWith(`${deletedPath}/`)) {
              if (root) {
                setSelectedPath(root, null);
              }
              setFileContent("");
              setFileError(null);
              setDesktopImageSrc("");
              setLoadedFilePath(null);
              if (isMobile) {
                setShowMobilePageContent(false);
              }
            }
          }
          finishDialogOperation();
        })
        .catch(() => failDialogOperation(t("sidebarFilesTree.toast.operationFailed")))
        .finally(done);
      return;
    }

    done();
  }, [activeDialog, dialogData, dialogInputValue, files, panelRoot, refreshDirectory, isMobile, removeOpenPathsByPrefix, root, selectedFile?.path, setSelectedPath, t]);

  return { dialogInputRef, activeDialog, dialogData, dialogInputValue, setDialogInputValue, isDialogSubmitting, canCreateFile, canCreateFolder, canRename, canDelete, handleOpenDialog, handleCloseDialog, handleDialogSubmit };
}
