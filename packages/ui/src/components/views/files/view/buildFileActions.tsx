import { type ToolbarGroup } from '@/components/ui/action-toolbar';
import { isDesktopLocalOriginActive } from '@/lib/desktop';
import { startFileDownload } from '@/lib/fileDownloadManager';
import { type useFileKinds } from './useFileKinds';
import { type useFileAssets } from './useFileAssets';
import { useFileClipboard } from './useFileClipboard';
import { type useFileOperations } from './useFileOperations';
import { type useFileTabs } from './useFileTabs';
import { type useFileExternalActions } from './useFileExternalActions';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import type React from 'react';

type FileActions = { byKind: ToolbarGroup; general: ToolbarGroup };

export function buildFileActions({ clipboard, fileAssets, fileKinds, tabs, files, isMobile, openInAppMenuItems, reveal, operations, t }: {
  clipboard: Pick<ReturnType<typeof useFileClipboard>, 'copiedContent' | 'copiedPath' | 'copyContents' | 'copyPath'>;
  fileAssets: Pick<ReturnType<typeof useFileAssets>, 'exportDocument'>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, 'canCopy' | 'canCopyPath' | 'isMarkdown' | 'isTable'>;
  tabs: Pick<ReturnType<typeof useFileTabs>, 'selectedFile' | 'selectedFileIsOutsideWorkspace' | 'selectedFileReadOptions'>;
  files: Pick<ReturnType<typeof useRuntimeAPIs>['files'], 'downloadFile'>;
  isMobile: boolean;
  openInAppMenuItems: React.ReactNode;
  reveal: Pick<ReturnType<typeof useFileExternalActions>, 'canReveal' | 'revealLabelKey' | 'handleRevealPath'>;
  operations: Pick<ReturnType<typeof useFileOperations>, 'canRename' | 'canDelete' | 'handleOpenDialog'>;
  t: ReturnType<typeof useI18n>['t'];
}): FileActions {
  const { copiedContent, copiedPath, copyContents, copyPath } = clipboard;
  const { exportDocument } = fileAssets;
  const { canCopy, canCopyPath, isMarkdown, isTable } = fileKinds;
  const { selectedFile, selectedFileIsOutsideWorkspace, selectedFileReadOptions } = tabs;
  if (!selectedFile) return { byKind: [], general: [] };
    const downloadSelectedFile = () => {
      const fn = files.downloadFile;
      if (fn) void startFileDownload(fn, selectedFile.path, selectedFileReadOptions, t);
    };

    const byKind: ToolbarGroup = [
      isMarkdown && {
        id: 'export-word',
        label: t('filesView.export.word'),
        icon: 'download',
        onSelect: () => void exportDocument('docx'),
      },
      isMarkdown && !isMobile && {
        id: 'export-pdf',
        label: t('filesView.export.pdf'),
        icon: 'download',
        onSelect: () => void exportDocument('pdf'),
      },
      isTable && {
        id: 'export-excel',
        label: t('filesView.export.excel'),
        icon: 'download',
        onSelect: () => void exportDocument('xlsx'),
      },
    ];

    const general: ToolbarGroup = [
      isDesktopLocalOriginActive() && openInAppMenuItems !== null && {
        id: 'open-in-app',
        label: t('filesView.editor.openInDesktopApp'),
        icon: 'external-link',
        menu: openInAppMenuItems,
      },
      reveal.canReveal && {
        id: 'reveal',
        label: t(reveal.revealLabelKey),
        icon: 'folder-received',
        onSelect: () => reveal.handleRevealPath(selectedFile.path),
      },
      canCopyPath && {
        id: 'copy-path',
        label: t('sidebarFilesTree.menu.copyPath'),
        icon: 'link',
        done: copiedPath,
        onMenuSelect: () => void copyPath(true, selectedFile.path),
      },
      canCopy && {
        id: 'copy-contents',
        label: t('filesView.editor.copyFileContents'),
        icon: 'file-copy',
        done: copiedContent,
        onSelect: () => void copyContents(false),
        onMenuSelect: () => void copyContents(true),
      },
      Boolean(files.downloadFile) && {
        id: 'download',
        label: t('filesView.editor.saveFile'),
        icon: 'download',
        onSelect: downloadSelectedFile,
      },
      !selectedFileIsOutsideWorkspace && operations.canRename && {
        id: 'rename',
        label: t('sidebarFilesTree.menu.rename'),
        icon: 'edit',
        onSelect: () => operations.handleOpenDialog('rename', selectedFile),
      },
      !selectedFileIsOutsideWorkspace && operations.canDelete && {
        id: 'delete',
        label: t('sidebarFilesTree.menu.delete'),
        icon: 'delete-bin',
        destructive: true,
        onSelect: () => operations.handleOpenDialog('delete', selectedFile),
      },
    ];

  return { byKind, general };
}
