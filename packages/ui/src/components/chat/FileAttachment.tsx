import React, { memo } from 'react';
import { useInputStore } from '@/sync/input-store';
import { useUIStore } from '@/stores/useUIStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { toast } from '@/components/ui';
import { cn } from '@/lib/utils';
import { formatFileSize } from '@/lib/fileSize';
import { trackerPresentation } from '@/lib/trackers/presentation';
import { getIssueLinkKind, getRepositoryIssueLinkProvider, getTrackerItemLinkProvider, resolveAttachmentOpenTarget, type IssueLinkKind } from '@/lib/messages/attachmentPreview';
import { useVideoPoster } from '@/hooks/useVideoPreview';
import { ProviderIcon } from '@/components/sourceControl/ProviderIcon';
import { useSourceControlProvider } from '@/lib/source-control/providers/registry';
import { useOpenAttachment } from './message/useOpenAttachment';
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip';
import { StatusImage } from '@/components/ui/status-image';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { FileTypeIcon } from '@/components/icons/FileTypeIcon';
import { Icon } from "@/components/icon/Icon";
import { useI18n } from '@/lib/i18n';
import { attachmentDiagramPath, attachmentTileName, attachmentTilePopup } from './messageAttachmentGrid';

import type { PopupVideoSource, ShowToolPopup } from './message/types';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';


export const ActiveEditorFileSuggestion = memo(() => {
  const { t } = useI18n();
  const activeEditorFile = useInputStore((s) => s.activeEditorFile);
  const attachedFiles = useInputStore((s) => s.attachedFiles)
  const addVSCodeFileAttachment = useInputStore((s) => s.addVSCodeFileAttachment)
  const addVSCodeSelectionAttachment = useInputStore((s) => s.addVSCodeSelectionAttachment)
  const isVSCodeRuntime = useRuntimeAPIs().runtime.isVSCode;

  if (!isVSCodeRuntime || !activeEditorFile) return null;

  const { filePath, fileName, relativePath, selection, fileSize } = activeEditorFile;

  const isFileAttached = attachedFiles.some(
    (f) => f.source === 'vscode' && f.vscodeSource === 'file' && (f.vscodePath || '') === filePath
  )

  let selectionRange = ''
  if (selection) {
    selectionRange = selection.startLine === selection.endLine
      ? `${selection.startLine}`
      : `${selection.startLine}-${selection.endLine}`
  }
  const selectionLabel = selection ? `${relativePath}:${selectionRange}` : ''
  const isSelectionAttached = !!selectionLabel && attachedFiles.some(
    (f) => f.source === 'vscode' && f.vscodeSource === 'selection' && f.filename === selectionLabel && f.vscodePath === filePath
  )

  if (isFileAttached && (!selection || isSelectionAttached)) return null;

  const ext = fileName.split('.').pop() || '';
  const displayName = fileName;

  const handleAddFile = () => {
    try {
      addVSCodeFileAttachment(filePath, fileName, fileSize);
    } catch (error) {
      if (error instanceof Error) toast.error(error.message);
    }
  };

  const handlePinSelection = async () => {
    if (!selection) return;
    const blob = new Blob([selection.text], { type: 'text/plain' });
    const file = new File([blob], selectionLabel, { type: 'text/plain' });
    await addVSCodeSelectionAttachment(filePath, file);
  };

  const showSelectionPin = !!selection && !isSelectionAttached;
  const showFileAdd = !showSelectionPin && !isFileAttached;

  if (!showSelectionPin && !showFileAdd) return null;

  return (
    <div className="inline-flex items-center">
      {showSelectionPin && (
        <div
          className="inline-flex items-center gap-1 text-xs pe-1 rounded-sm italic text-muted-foreground border border-dashed bg-transparent"
          style={{ borderColor: 'var(--interactive-border)' }}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t('chat.fileAttachment.activeEditor.pinSelection')}
                onClick={() => { void handlePinSelection(); }}
                className="flex items-center justify-center h-5 w-5 flex-shrink-0 hover:bg-[var(--interactive-hover)] rounded-full transition-colors cursor-pointer"
              >
                <Icon name="pushpin-2" className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{t('chat.fileAttachment.activeEditor.pinSelection')}</TooltipContent>
          </Tooltip>
          <FileTypeIcon filePath={fileName} extension={ext} className="h-4 w-4 flex-shrink-0" />
          <span className="text-xs whitespace-nowrap" title={relativePath}>{`${displayName}:${selectionRange}`}</span>
        </div>
      )}
      {showFileAdd && (
        <div
          className="inline-flex items-center gap-1 text-xs pe-1 rounded-sm italic text-muted-foreground border border-dashed bg-transparent"
          style={{ borderColor: 'var(--interactive-border)' }}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t('chat.fileAttachment.activeEditor.addFile', { name: displayName })}
                onClick={handleAddFile}
                className="flex items-center justify-center h-5 w-5 flex-shrink-0 hover:bg-[var(--interactive-hover)] rounded-full transition-colors cursor-pointer"
              >
                <Icon name="add" className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>{t('chat.fileAttachment.activeEditor.addFile', { name: displayName })}</TooltipContent>
          </Tooltip>
          <FileTypeIcon filePath={fileName} extension={ext} className="h-4 w-4 flex-shrink-0" />
          <span className="text-xs truncate max-w-[220px]" title={relativePath}>{displayName}</span>
        </div>
      )}
    </div>
  );
});

ActiveEditorFileSuggestion.displayName = 'ActiveEditorFileSuggestion';

interface FilePart {
  id?: string;
  inlineImage?: Blob;
  type: string;
  mime?: string;
  url?: string;
  filename?: string;
  size?: number;
  source?: object;
}

function VideoTile({ video, file, name, open, fallback }: {
  video: PopupVideoSource;
  file: FilePart;
  name: string;
  open?: React.MouseEventHandler<HTMLButtonElement>;
  fallback: React.ReactNode;
}) {
  const { button, poster } = useVideoPoster(video, file);
  if (poster === null) return fallback;
  return (
    <button type="button" ref={button} aria-label={name} title={name} data-attachment-tile-part={file.id}
      className="oc-tile relative grid h-16 aspect-[16/10] flex-none snap-start place-items-center overflow-hidden rounded-lg enabled:cursor-pointer"
      onClick={open} disabled={!open}>
      {poster ? <>
        <img src={poster.thumbnail} alt="" className="absolute inset-0 size-full object-cover" />
        <span className="relative grid size-6 place-items-center rounded-full bg-foreground/80 text-background dark:bg-background/80 dark:text-foreground">
          <Icon name="play" className="size-4" />
        </span>
        <span className="absolute bottom-1 inset-e-1 rounded bg-foreground/90 px-1 typography-micro tabular-nums text-background dark:bg-background/90 dark:text-foreground">
          <bdi dir="ltr">{poster.duration}</bdi>
        </span>
      </> : <Icon name="file-video" className="size-5 text-muted-foreground" />}
    </button>
  );
}

const issueLinkIcon = (kind: Exclude<IssueLinkKind, 'repository-issue' | 'tracker-item'>): 'git-pull-request' | 'attachment-2' => (
  kind === 'guest-issue' ? 'attachment-2' : 'git-pull-request'
);

const IssueLinkIcon: React.FC<{ file: { mime?: string }; kind: IssueLinkKind; className?: string }> = ({ file, kind, className }) => {
  const provider = useSourceControlProvider(getRepositoryIssueLinkProvider(file));
  if (kind === 'repository-issue') return <ProviderIcon descriptor={provider} className={className} />;
  if (kind === 'tracker-item') return <Icon name={trackerPresentation(getTrackerItemLinkProvider(file)).icon} className={className} />;
  return <Icon name={issueLinkIcon(kind)} className={className} />;
};

interface MessageFilesDisplayProps {
  files: FilePart[];
  onShowPopup?: ShowToolPopup;
  compact?: boolean;
  compactTilesOnly?: boolean;
  className?: string;
}

export const MessageFilesDisplay = memo(({ files, onShowPopup, compact = false, compactTilesOnly = false, className }: MessageFilesDisplayProps) => {
  const { t } = useI18n();
  const openAttachment = useOpenAttachment(onShowPopup);

  const fileItems = files.filter(f => f.type === 'file' && (f.mime || f.url));

  const resolveOpenTarget = (file: FilePart) => {
    const target = resolveAttachmentOpenTarget(file, fileItems);
    return target?.kind === 'popup' && !onShowPopup ? null : target;
  };

  const showFilePopup = React.useCallback((file: FilePart, fileName: string, trigger: HTMLElement) => {
    if (!onShowPopup) return;
    const popup = attachmentTilePopup(file, fileName);
    if (popup) onShowPopup(popup, trigger);
  }, [onShowPopup]);

  if (fileItems.length === 0) return null;

  if (compact) {
    const tileClass = 'relative flex-none snap-start h-16 rounded-lg overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-ring';
    const tiles = fileItems.map((file, index) => {
      const fileName = attachmentTileName(file) || 'File';
      const openTarget = resolveOpenTarget(file);
      const issueLinkKind = getIssueLinkKind(file);
      const isImage = Boolean(file.mime?.startsWith('image/') && file.url) && !issueLinkKind;
      const sizeText = formatFileSize(file.size);
      const ext = fileName.includes('.') ? fileName.split('.').pop() ?? '' : '';
      const kindText = [issueLinkKind ? null : ext.toUpperCase() || null, sizeText || null].filter(Boolean).join(' · ');
      const open = openTarget
        ? (event: React.MouseEvent<HTMLButtonElement>) => openAttachment(openTarget, issueLinkKind ? event : undefined, event.currentTarget)
        : undefined;
      const fallback = (
        <Tooltip key={file.id ? `file-part-${file.id}` : `attachment-${index}`}>
          <TooltipTrigger asChild>
            <button
              type="button"
              data-attachment-tile-part={file.id}
              onClick={open}
              disabled={!open}
              aria-label={fileName}
              className={cn(tileClass, isImage
                ? 'w-16 bg-muted/10 cursor-zoom-in'
                : 'oc-tile flex w-36 flex-col justify-between px-2 py-1 text-start enabled:hover:text-foreground disabled:cursor-default')}
            >
              {isImage && file.url ? (
                <StatusImage
                  src={file.url}
                  blob={file.inlineImage}
                  alt={fileName}
                  variant="thumbnail"
                  className="absolute inset-0 h-full w-full"
                  imgClassName="h-full w-full object-cover"
                  lazy
                />
              ) : (
                <>
                  <span dir="auto" className="oc-ui-start-align line-clamp-2 [overflow-wrap:anywhere] text-[length:var(--text-meta)] leading-tight text-foreground">{fileName}</span>
                  <span className="flex min-w-0 shrink-0 items-center gap-1">
                    {issueLinkKind ? (
                      <IssueLinkIcon file={file} kind={issueLinkKind} className="h-3 w-3 shrink-0 text-muted-foreground" />
                    ) : (
                      <FileTypeIcon filePath={fileName} extension={ext} className="h-3 w-3 shrink-0" />
                    )}
                    {kindText ? <span dir="auto" className="min-w-0 truncate text-[length:var(--text-micro)] leading-tight text-muted-foreground">{kindText}</span> : null}
                  </span>
                </>
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6} className="typography-meta px-2 py-1">
            {fileName}{sizeText ? ` (${sizeText})` : ''}
          </TooltipContent>
        </Tooltip>
      );
      const video = openTarget?.kind === 'popup' && openTarget.popup.video;
      return video
        ? <VideoTile key={file.id ?? index} file={file} video={video} name={fileName} open={open} fallback={fallback} />
        : fallback;
    });
    if (compactTilesOnly) return <>{tiles}</>;
    return (
      <ScrollableOverlay outerClassName={cn('overlay-scrollbar-wrapper--no-gutter -mx-1 w-auto', className ?? 'mt-1.5')} className="px-1 py-0.5" fillContainer={false}>
        <div className="flex snap-x snap-mandatory gap-1.5">{tiles}</div>
      </ScrollableOverlay>
    );
  }

  return (
    <div className={cn(
      "grid gap-2",
      compact ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
    )}>
      {fileItems.map((file, index) => {
        const fileName = attachmentTileName(file);
        const isImage = file.mime?.startsWith('image/');
        const sizeText = formatFileSize(file.size);
        const issueLinkKind = getIssueLinkKind(file);

        if (isImage && file.url) {
          return (
            <div
              key={`attachment-${index}`}
              className="relative aspect-video rounded-lg border border-edge-muted bg-muted/10 overflow-hidden group"
            >
              <StatusImage
                src={file.url}
                blob={file.inlineImage}
                alt={fileName}
                variant="thumbnail"
                className="h-full w-full"
                imgClassName="h-full w-full object-cover"
                lazy
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="absolute bottom-0 inset-s-0 inset-e-0 p-2 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                <p className="text-xs font-medium truncate">{fileName}</p>
                {sizeText && <p className="text-xs opacity-80">{sizeText}</p>}
              </div>
            </div>
          );
        }

        if (issueLinkKind && file.url) {
          const issueUrl = file.url;
          return (
            <Tooltip key={`attachment-${index}`}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={(event) => openAttachment({ kind: 'external', url: issueUrl }, event)}
                  className={cn(
                    "flex items-center gap-2 p-2 rounded-lg oc-tile oc-tile-hover text-start",
                    compact ? "text-xs" : "text-sm"
                  )}
                >
                  <div className="flex-shrink-0">
                    <IssueLinkIcon file={file} kind={issueLinkKind} className={cn("text-muted-foreground", compact ? "h-3.5 w-3.5" : "h-4 w-4")} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{fileName}</p>
                    {sizeText && <p className="text-xs text-muted-foreground">{sizeText}</p>}
                  </div>
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>{fileName}{sizeText ? ` (${sizeText})` : ''}</p>
              </TooltipContent>
            </Tooltip>
          );
        }

        const filePath = attachmentDiagramPath(file);
        if (filePath) {
          return (
            <Tooltip key={`attachment-${index}`}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => {
                    const directory = useDirectoryStore.getState().currentDirectory;
                    if (directory) {
                      useUIStore.getState().openContextFile(directory, filePath);
                    }
                  }}
                  className={cn(
                    "flex items-center gap-2 p-2 rounded-lg oc-tile oc-tile-hover text-start cursor-pointer",
                    compact ? "text-xs" : "text-sm"
                  )}
                >
                  <Icon name="file" className={cn("text-muted-foreground shrink-0", compact ? "h-3.5 w-3.5" : "h-4 w-4")} />
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{fileName}</p>
                    <p className="text-xs text-status-info">{t('chat.fileAttachment.openInDiagram')}</p>
                  </div>
                  <Icon name="external-link" className={cn("text-muted-foreground shrink-0", compact ? "h-3 w-3" : "h-3.5 w-3.5")} />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                <p>{t('chat.fileAttachment.openInDiagram')}</p>
              </TooltipContent>
            </Tooltip>
          );
        }

        return (
          <Tooltip key={`attachment-${index}`}>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={(event) => {
                  showFilePopup(file, fileName, event.currentTarget);
                }}
                className={cn(
                  "flex items-center gap-2 p-2 rounded-lg oc-tile oc-tile-hover text-start",
                  compact ? "text-xs" : "text-sm"
                )}
              >
                <div className="flex-shrink-0">
                  {file.mime?.startsWith('image/') ? (
                    <Icon name="file-image" className={cn("text-muted-foreground", compact ? "h-3.5 w-3.5" : "h-4 w-4")} />
                  ) : file.mime?.includes('pdf') ? (
                    <Icon name="file-pdf" className={cn("text-muted-foreground", compact ? "h-3.5 w-3.5" : "h-4 w-4")} />
                  ) : (
                    <Icon name="file" className={cn("text-muted-foreground", compact ? "h-3.5 w-3.5" : "h-4 w-4")} />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate">{fileName}</p>
                  {sizeText && <p className="text-xs text-muted-foreground">{sizeText}</p>}
                </div>
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <p>{fileName}{sizeText ? ` (${sizeText})` : ''}</p>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
});

MessageFilesDisplay.displayName = 'MessageFilesDisplay';
