import React from 'react';
import { guestActionsWhere, type GuestActionEntry } from '@/lib/guests/actions';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuTrigger } from '@/components/ui/context-menu';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { machinePathOf } from '@/lib/locations/location';
import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { FileTreeChevron, FileTreeFileMarkers, FileTreeFolderBadge, FileTreeIndentGuides, FileTreeRowEnd } from '../FileTreeRowParts';
import { fileTreeRowMenuFillClassName, fileTreeRowPaddingLeft, fileTreeRowStateClassName, type FileTreeGitStatus } from '../fileTreeRow';
import type { FilesAPI } from '@/lib/api/types';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { FileTreeRowMenuItems } from '../FileTreeRowMenuItems';
import { Icon } from '@/components/icon/Icon';
import type { FileNode } from './fileViewTypes';

interface FileRowProps {
  node: FileNode;
  root: string;
  isExpanded: boolean;
  isActive: boolean;
  isMobile: boolean;
  isBrowserClient: boolean;
  alwaysShowActions: boolean;
  depth: number;
  isOpen: boolean;
  status?: FileTreeGitStatus | null;
  badge?: { modified: number; added: number } | null;
  permissions: {
    canRename: boolean;
    canCreateFile: boolean;
    canCreateFolder: boolean;
    canDelete: boolean;
    canReveal: boolean;
  };
  revealLabelKey: I18nKey;
  downloadFile?: FilesAPI['downloadFile'];
  contextMenuPath: string | null;
  setContextMenuPath: (path: string | null) => void;
  rightClickMenuPath: string | null;
  setRightClickMenuPath: (path: string | null) => void;
  onSelect: (node: FileNode) => void;
  onToggle: (path: string) => void;
  onRevealPath: (path: string) => void;
  onOpenDialog: (type: 'createFile' | 'createFolder' | 'rename' | 'delete', data: { path: string; name?: string; type?: 'file' | 'directory' }) => void;
  canUpload: boolean;
  onPickFiles: (directory: string) => void;
  guestActions: GuestActionEntry[];
}

export const FileRow: React.FC<FileRowProps> = ({
  guestActions,
  node,
  root,
  isExpanded,
  isActive,
  isMobile,
  isBrowserClient,
  alwaysShowActions,
  depth,
  isOpen,
  status,
  badge,
  permissions,
  revealLabelKey,
  downloadFile,
  contextMenuPath,
  setContextMenuPath,
  rightClickMenuPath,
  setRightClickMenuPath,
  onSelect,
  onToggle,
  onRevealPath,
  onOpenDialog,
  canUpload,
  onPickFiles,
}) => {
  const { t } = useI18n();
  const isDir = node.type === 'directory';
  const { canRename, canCreateFile, canCreateFolder, canDelete, canReveal } = permissions;
  const canDownload = !isDir && Boolean(downloadFile);
  const canUploadHere = isDir && canUpload;
  const hasMenuActions = canRename || canCreateFile || canCreateFolder || canUploadHere || canDelete || canDownload || canReveal;

  const handleContextMenu = React.useCallback((event?: React.MouseEvent) => {
    if (!hasMenuActions) {
      return;
    }
    event?.preventDefault();
    setRightClickMenuPath(node.path);
  }, [hasMenuActions, node.path, setRightClickMenuPath]);

  const handleInteraction = React.useCallback(() => {
    if (isDir) {
      onToggle(node.path);
    } else {
      onSelect(node);
    }
  }, [isDir, node, onSelect, onToggle]);

  const handleMenuButtonClick = React.useCallback((event: React.MouseEvent) => {
    event.stopPropagation();
    setRightClickMenuPath(null);
    setContextMenuPath(node.path);
  }, [node.path, setContextMenuPath, setRightClickMenuPath]);

  const fileActions = guestActionsWhere(guestActions, 'file');

  const renderMenuItems = ({
    Item,
    Separator,
    submenu,
  }: {
    Item: React.ElementType;
    Separator: React.ElementType;
    submenu: (label: string, icon: React.ComponentProps<typeof Icon>['name'], items: React.ReactNode) => React.ReactNode;
  }) => (
    <FileTreeRowMenuItems
      Item={Item}
      Separator={Separator}
      submenu={submenu}
      node={node}
      root={root}
      isBrowserClient={isBrowserClient}
      permissions={{ canRename, canCreateFile, canCreateFolder, canDelete, canReveal }}
      revealLabelKey={revealLabelKey}
      downloadFile={downloadFile}
      fileActions={fileActions}
      canUploadHere={canUploadHere}
      onOpenDialog={onOpenDialog}
      onRevealPath={onRevealPath}
      onPickFiles={onPickFiles}
      t={t}
    />
  );

  return (
    <ContextMenu open={rightClickMenuPath === node.path} onOpenChange={(open) => setRightClickMenuPath(open ? node.path : null)}>
      <ContextMenuTrigger render={<div className="group relative flex items-center" data-tree-disclosure-path={node.path} onContextMenu={!isMobile ? handleContextMenu : undefined} />}>
      <FileTreeIndentGuides depth={depth} />
      <button
        type="button"
        onClick={handleInteraction}
        onContextMenu={!isMobile ? handleContextMenu : undefined}
        className={cn(
          'oc-file-tree-row flex w-full items-center gap-1.5 rounded-md py-1 text-start select-none',
          fileTreeRowStateClassName(isActive)
        )}
        style={{ paddingLeft: fileTreeRowPaddingLeft(depth) }}
      >
        {isDir ? (
          <FileTreeChevron expanded={isExpanded} />
        ) : (
          <FileTypeIcon filePath={node.path} extension={node.extension} className="ms-0.5 size-3.5" />
        )}
        <span
          className="oc-file-tree-row-name typography-meta"
          title={machinePathOf(node.path)}
        >
          {node.name}
        </span>
        <FileTreeRowEnd className="pe-2">
          {!isDir && <FileTreeFileMarkers isOpen={isOpen} status={status} />}
          {isDir && badge && <FileTreeFolderBadge badge={badge} />}
        </FileTreeRowEnd>
      </button>
      {hasMenuActions && (
        <div className={cn(
          "oc-file-tree-row-end -ms-7 w-7 pe-1 transition-opacity pointer-fine:hidden",
          fileTreeRowMenuFillClassName(isActive),
          alwaysShowActions ? "opacity-100" : "opacity-0 has-[:focus-visible]:opacity-100 group-hover:opacity-100"
        )}>
          <DropdownMenu
            open={contextMenuPath === node.path}
            onOpenChange={(open) => setContextMenuPath(open ? node.path : null)}
          >
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                onClick={handleMenuButtonClick}
                aria-label={t('diffView.actions.moreActions')}
                data-row-tooltip={t('diffView.actions.moreActions')}
              >
                <Icon name="more-2-fill" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="bottom">
              {renderMenuItems({
                Item: DropdownMenuItem,
                Separator: DropdownMenuSeparator,
                submenu: (label, icon, items) => (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="flex items-center gap-2">
                      <Icon name={icon} className="me-2 size-4" />
                      <span className="typography-ui-label text-foreground">{label}</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>{items}</DropdownMenuSubContent>
                  </DropdownMenuSub>
                ),
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-[180px]">
        {renderMenuItems({
          Item: ContextMenuItem,
          Separator: ContextMenuSeparator,
          submenu: (label, icon, items) => (
            <ContextMenuSub>
              <ContextMenuSubTrigger className="flex items-center gap-2">
                <Icon name={icon} className="me-2 size-4" />
                <span className="typography-ui-label text-foreground">{label}</span>
              </ContextMenuSubTrigger>
              <ContextMenuSubContent>{items}</ContextMenuSubContent>
            </ContextMenuSub>
          ),
        })}
      </ContextMenuContent>
    </ContextMenu>
  );
};
