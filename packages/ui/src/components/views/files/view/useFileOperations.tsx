import React from 'react';
import { toast } from '@/components/ui';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { normalizePath, getDisplayPath, getParentDirectoryPath } from './fileViewPaths';
import { createWorkspaceFile } from '../createWorkspaceFile';
import { moveWorkspacePath } from '../moveWorkspacePath';
import { closeDeletedPath, isPathAtOrUnder } from '../closeDeletedPath';
import { type useFileDirectory } from './useFileDirectory';
import { type useFileDocument } from './useFileDocument';
import { type useFileLayout } from './useFileLayout';
import { type useFileScope } from './useFileScope';
import { type useFileTabs } from './useFileTabs';
import { type FilesViewProps } from './fileViewTypes';
import { notifyFileTreeChanged } from '@/lib/fileTreeChanges';
import { useFilesViewTabsStore } from '@/stores/useFilesViewTabsStore';

export function useFileOperations({ fileDirectory, fileDocument, layout, scope, tabs, files, isMobile, onFileDeleted, t }: {
  fileDirectory: Pick<ReturnType<typeof useFileDirectory>, 'refreshDirectory'>;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, 'setDesktopImageSrc' | 'setFileContent' | 'setFileError' | 'setLoadedFilePath'>;
  layout: Pick<ReturnType<typeof useFileLayout>, 'setShowMobilePageContent'>;
  scope: Pick<ReturnType<typeof useFileScope>, 'panelRoot' | 'root'>;
  tabs: Pick<ReturnType<typeof useFileTabs>, 'selectedFile'>;
  files: ReturnType<typeof useRuntimeAPIs>['files'];
  isMobile: boolean;
  onFileDeleted: FilesViewProps['onFileDeleted'];
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { refreshDirectory } = fileDirectory;
  const { setDesktopImageSrc, setFileContent, setFileError, setLoadedFilePath } = fileDocument;
  const { setShowMobilePageContent } = layout;
  const { panelRoot, root } = scope;
  const { selectedFile } = tabs;
  const dialogInputRef = React.useRef<HTMLInputElement>(null);
  const [activeDialog, setActiveDialog] = React.useState<'createFile' | 'createFolder' | 'rename' | 'delete' | null>(null);
  const [dialogData, setDialogData] = React.useState<{ path: string; name?: string; type?: 'file' | 'directory' } | null>(null);
  const [dialogInputValue, setDialogInputValue] = React.useState('');
  const [isDialogSubmitting, setIsDialogSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const canCreateFile = Boolean(files.writeFile);
  const canCreateFolder = Boolean(files.createDirectory);
  const canRename = Boolean(files.rename);
  const canDelete = Boolean(files.delete);
  const handleOpenDialog = React.useCallback((type: 'createFile' | 'createFolder' | 'rename' | 'delete', data: { path: string; name?: string; type?: 'file' | 'directory' }) => {
    setActiveDialog(type);
    setDialogData(data);
    setDialogInputValue(type === 'rename' ? data.name || '' : '');
    setIsDialogSubmitting(false);
  }, []);
  const handleCloseDialog = React.useCallback(() => setActiveDialog(null), []);
  const handleDialogSubmit = React.useCallback(async (e?: React.FormEvent) => {
    e?.preventDefault();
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

    if (activeDialog === 'createFile') {
      if (!dialogInputValue.trim()) {
        failDialogOperation(t('sidebarFilesTree.toast.filenameRequired'));
        done();
        return;
      }
      if (!files.writeFile) {
        failDialogOperation(t('sidebarFilesTree.toast.writeNotSupported'));
        done();
        return;
      }

      const parentPath = dialogData.path;
      const prefix = parentPath ? `${parentPath}/` : '';
      const newPath = normalizePath(`${prefix}${dialogInputValue.trim()}`);
      const newName = newPath.slice(newPath.lastIndexOf('/') + 1);

      try {
        const result = await createWorkspaceFile(files, newPath);
        if (result === 'created') {
          toast.success(t('sidebarFilesTree.toast.fileCreated'));
          await refreshDirectory(parentPath);
          finishDialogOperation();
        } else if (result === 'conflict') {
          failDialogOperation(t('sidebarFilesTree.toast.nameTaken', {
            name: newName,
            folder: getDisplayPath(root, getParentDirectoryPath(newPath)) || t('sidebarFilesTree.dialog.rootFallback'),
          }));
        } else if (result === 'unsupported') {
          failDialogOperation(t('sidebarFilesTree.toast.createNotSupported'));
        } else {
          failDialogOperation(t('sidebarFilesTree.toast.operationFailed'));
        }
      } catch {
        failDialogOperation(t('sidebarFilesTree.toast.operationFailed'));
      } finally {
        done();
      }
      return;
    }

    if (activeDialog === 'createFolder') {
      if (!dialogInputValue.trim()) {
        failDialogOperation(t('sidebarFilesTree.toast.folderNameRequired'));
        done();
        return;
      }

      const parentPath = dialogData.path;
      const prefix = parentPath ? `${parentPath}/` : '';
      const newPath = normalizePath(`${prefix}${dialogInputValue.trim()}`);
      await files.createDirectory(newPath)
        .then(async (result) => {
          if (result.success) {
            toast.success(t('sidebarFilesTree.toast.folderCreated'));
            await refreshDirectory(parentPath);
          }
          finishDialogOperation();
        })
        .catch(() => failDialogOperation(t('sidebarFilesTree.toast.operationFailed')))
        .finally(done);
      return;
    }

    if (activeDialog === 'rename') {
      if (!dialogInputValue.trim()) {
        failDialogOperation(t('sidebarFilesTree.toast.nameRequired'));
        done();
        return;
      }

      if (!files.rename) {
        failDialogOperation(t('sidebarFilesTree.toast.renameNotSupported'));
        done();
        return;
      }

      const oldPath = dialogData.path;
      const parentDir = oldPath.split('/').slice(0, -1).join('/');
      const prefix = parentDir ? `${parentDir}/` : '';
      const newName = dialogInputValue.trim();
      const newPath = normalizePath(`${prefix}${newName}`);

      try {
        const result = await moveWorkspacePath(files, { tabs: panelRoot, files: root }, oldPath, newPath);
        if (result === 'moved') {
          toast.success(t('sidebarFilesTree.toast.renamedSuccessfully'));
          notifyFileTreeChanged({ directory: root, paths: [oldPath, newPath], byUser: true });
          await refreshDirectory(parentDir);
          finishDialogOperation();
        } else if (result === 'conflict') {
          failDialogOperation(t('sidebarFilesTree.toast.nameTaken', {
            name: newName,
            folder: getDisplayPath(root, parentDir) || t('sidebarFilesTree.dialog.rootFallback'),
          }));
        } else {
          failDialogOperation(t('sidebarFilesTree.toast.operationFailed'));
        }
      } catch {
        failDialogOperation(t('sidebarFilesTree.toast.operationFailed'));
      } finally {
        done();
      }
      return;
    }

    if (activeDialog === 'delete') {
      if (!files.delete) {
        failDialogOperation(t('sidebarFilesTree.toast.deleteNotSupported'));
        done();
        return;
      }

      const deletedPath = dialogData.path;
      const parentDir = deletedPath.split('/').slice(0, -1).join('/');
      await files.delete(deletedPath)
        .then(async (result) => {
          if (result.success) {
            toast.success(t('sidebarFilesTree.toast.deletedSuccessfully'));
            closeDeletedPath({ tabs: panelRoot, files: root }, deletedPath);
            if (selectedFile && isPathAtOrUnder(selectedFile.path, deletedPath)) {
              setFileContent('');
              setFileError(null);
              setDesktopImageSrc('');
              setLoadedFilePath(null);
              if (isMobile && !useFilesViewTabsStore.getState().byRoot[root]?.selectedPath) {
                setShowMobilePageContent(false);
              }
              onFileDeleted?.();
            }
            notifyFileTreeChanged({ directory: root, paths: [deletedPath], byUser: true });
            await refreshDirectory(parentDir);
          }
          finishDialogOperation();
        })
        .catch(() => failDialogOperation(t('sidebarFilesTree.toast.operationFailed')))
        .finally(done);
      return;
    }

    done();
  }, [activeDialog, dialogData, dialogInputValue, files, panelRoot, refreshDirectory, isMobile, onFileDeleted, root, selectedFile?.path, t]);

  return { dialogInputRef, activeDialog, dialogData, dialogInputValue, setDialogInputValue, isDialogSubmitting, canCreateFile, canCreateFolder, canRename, canDelete, handleOpenDialog, handleCloseDialog, handleDialogSubmit };
}
