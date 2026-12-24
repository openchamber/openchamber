import React from 'react';
import { toast } from '@/components/ui';
import { Icon } from '@/components/icon/Icon';
import { GuestIcon } from '@/components/layout/GuestRailIcon';
import { copyTextToClipboard } from '@/lib/clipboard';
import { isDesktopLocalOriginActive } from '@/lib/desktop';
import { startFileDownload } from '@/lib/fileDownloadManager';
import type { GuestActionEntry } from '@/lib/guests/actions';
import { runGuestAction } from '@/lib/guests/run-action';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { traitsOf } from '@/lib/locations/traits';
import type { FilesAPI } from '@/lib/api/types';

import { FileOpenInAppsMenuItems } from './FileOpenInAppsMenuItems';
import { getDisplayPath } from './view/fileViewPaths';
import type { FileNode } from './view/fileViewTypes';

export const FileTreeRowMenuItems: React.FC<{
  Item: React.ElementType;
  Separator: React.ElementType;
  submenu: (label: string, icon: React.ComponentProps<typeof Icon>['name'], items: React.ReactNode) => React.ReactNode;
  node: FileNode;
  root: string;
  isBrowserClient: boolean;
  permissions: { canRename: boolean; canCreateFile: boolean; canCreateFolder: boolean; canDelete: boolean; canReveal: boolean };
  revealLabelKey: I18nKey;
  downloadFile?: FilesAPI['downloadFile'];
  fileActions: GuestActionEntry[];
  canUploadHere: boolean;
  onOpenDialog: (type: 'createFile' | 'createFolder' | 'rename' | 'delete', data: { path: string; name?: string; type?: 'file' | 'directory' }) => void;
  onRevealPath: (path: string) => void;
  onPickFiles: (directory: string) => void;
  t: ReturnType<typeof useI18n>['t'];
}> = ({ Item, Separator, submenu, node, root, isBrowserClient, permissions, revealLabelKey, downloadFile, fileActions, canUploadHere, onOpenDialog, onRevealPath, onPickFiles, t }) => {
  const isDir = node.type === 'directory';
  const { canRename, canCreateFile, canCreateFolder, canDelete, canReveal } = permissions;
  const stop = (action: () => void) => (event: React.MouseEvent) => { event.stopPropagation(); action(); };
  const copy = (text: string, successMessage: I18nKey) => {
    void copyTextToClipboard(text).then((result) => {
      if (result.ok) {
        toast.success(t(successMessage));
        return;
      }
      toast.error(t('sidebarFilesTree.toast.copyFailed'));
    });
  };
  const canOpenInDesktopApp = !isDir && isDesktopLocalOriginActive() && !traitsOf(root).foreignDisk;
  return (
    <>
      {canRename && (
        <Item onClick={stop(() => onOpenDialog('rename', node))}>
          <Icon name="edit" className="me-2 size-4" /> {t('sidebarFilesTree.menu.rename')}
        </Item>
      )}
      <Item onClick={stop(() => copy(node.path, 'sidebarFilesTree.toast.pathCopied'))}>
        <Icon name="link" className="me-2 size-4" /> {t('sidebarFilesTree.menu.copyPath')}
      </Item>
      <Item onClick={stop(() => copy(getDisplayPath(root, node.path) || node.path, 'filesView.toast.relativePathCopied'))}>
        <Icon name="file-copy-2" className="me-2 size-4" /> {t('filesView.tree.menu.copyRelativePath')}
      </Item>
      {!isDir && downloadFile && (
        <Item onClick={stop(() => void startFileDownload(downloadFile, node.path, root ? { directory: root } : undefined, t))}>
          <Icon name="download" className="me-2 size-4" /> {t(isBrowserClient ? 'sidebarFilesTree.menu.download' : 'sidebarFilesTree.menu.save')}
        </Item>
      )}
      {canReveal && (
        <Item onClick={stop(() => onRevealPath(node.path))}>
          <Icon name="folder-received" className="me-2 size-4" /> {t(revealLabelKey)}
        </Item>
      )}
      {canOpenInDesktopApp && submenu(t('filesView.editor.openInDesktopApp'), 'external-link', (
        <FileOpenInAppsMenuItems Item={Item} Separator={Separator} path={node.path} iconClassName="me-2 size-4" />
      ))}
      {fileActions.length > 0 && <Separator />}
      {fileActions.map((entry) => (
        <Item
          key={`${entry.guest.id}:${entry.action.id}`}
          onClick={stop(() => void runGuestAction(entry, { kind: 'file', action: entry.action.id, directory: root || null, path: node.path, isDirectory: isDir }, t))}
        >
          <GuestIcon icon={entry.icon} iconSrc={entry.iconSrc} className="me-2 size-4" /> {entry.action.label}
        </Item>
      ))}
      {isDir && (canCreateFile || canCreateFolder || canUploadHere) && (
        <>
          <Separator />
          {canCreateFile && (
            <Item onClick={stop(() => onOpenDialog('createFile', node))}>
              <Icon name="file-add" className="me-2 size-4" /> {t('sidebarFilesTree.menu.newFile')}
            </Item>
          )}
          {canCreateFolder && (
            <Item onClick={stop(() => onOpenDialog('createFolder', node))}>
              <Icon name="folder-add" className="me-2 size-4" /> {t('sidebarFilesTree.menu.newFolder')}
            </Item>
          )}
          {canUploadHere && (
            <Item onClick={stop(() => onPickFiles(node.path))}>
              <Icon name="upload-2" className="me-2 size-4" /> {t('sidebarFilesTree.menu.uploadFiles')}
            </Item>
          )}
        </>
      )}
      {canDelete && (
        <>
          <Separator />
          <Item onClick={stop(() => onOpenDialog('delete', node))} className="text-destructive focus:text-destructive">
            <Icon name="delete-bin" className="me-2 size-4" /> {t('sidebarFilesTree.menu.delete')}
          </Item>
        </>
      )}
    </>
  );
};
