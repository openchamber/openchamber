import React from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { isDelimitedTableFile, isArchiveFile, isDataFile, isOfficePreviewFile } from '@/lib/toolHelpers';
import { MAX_OFFICE_PREVIEW_BYTES } from '@/lib/fileOpenLimits';
import { startFileDownload } from '@/lib/fileDownloadManager';
import { BinaryArtifact } from '../previews/BinaryArtifact';
import { ArchiveArtifact } from '../previews/ArchiveArtifact';
import { NotebookArtifact } from '../previews/NotebookArtifact';
import { PdfArtifact } from '../previews/PdfArtifact';
import { FontArtifact } from '../previews/FontArtifact';
import { ImageArtifact, type ImageArtifactProps } from '../previews/ImageArtifact';
import { MediaArtifact } from '../previews/MediaArtifact';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { ContentLoadingState, ContentState } from '@/components/ui/content-state';
import { Icon } from '@/components/icon/Icon';
import { type FileNode } from './fileViewTypes';
import { type useFileFreshness } from './useFileFreshness';
import { type useFileKinds } from './useFileKinds';
import { type useFileAssets } from './useFileAssets';
import { TableArtifact, DataFileArtifact, OfficeArtifact } from './LazyFileArtifacts';
import { type useFileDraft, type useFileSaving } from './useFileSaving';
import { type useFileDocument } from './useFileDocument';
import { type useFileImageNavigation } from './useFileImageNavigation';
import { type useFileImageFullscreen } from './useFileImageFullscreen';
import { type useFileLayout } from './useFileLayout';
import { type useFileTabs } from './useFileTabs';
import { type useFileViewModes } from './useFilePreviewModes';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { RAW_ASSET_READ_FAILED, RAW_ASSET_TOO_LARGE } from '../useRawAssetUrl';

export function useArtifactPreview({ draft, fileSaving, fileAssets, fileDocument, fileFreshness, fileKinds, imageFullscreen, imageNavigation, layout, tabs, viewModes, files, t }: {
  draft: Pick<ReturnType<typeof useFileDraft>, 'draftContent'>;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, 'editDraft'>;
  fileAssets: Pick<ReturnType<typeof useFileAssets>, 'binaryFileActions' | 'downloadButton' | 'imageSrc' | 'isPdfAssetAuthLoading' | 'loadDataBytes' | 'loadOfficeBytes' | 'maxDataBytes' | 'pdfPositionKey' | 'pdfSrc' | 'pdfUpdateAvailable' | 'rawAsset' | 'reloadPdfAsset' | 'saveOfficeBytes' | 'tableDelimiter'>;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, 'artifactSize' | 'fileContent' | 'fileContentRevision' | 'fileError' | 'fileLoading'>;
  fileFreshness: Pick<ReturnType<typeof useFileFreshness>, 'reloadSelectedFile'>;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, 'canEdit' | 'isMermaid' | 'isNotebook' | 'isSelectedFont' | 'isSelectedImage' | 'isSelectedMedia' | 'isSelectedPdf' | 'isSelectedVideo' | 'isSvgSource' | 'isTable' | 'isUnsupportedBinary'>;
  imageFullscreen: Pick<ReturnType<typeof useFileImageFullscreen>, 'available' | 'setOpen'>;
  imageNavigation: Pick<ReturnType<typeof useFileImageNavigation>, 'imageNeighbors'>;
  layout: Pick<ReturnType<typeof useFileLayout>, 'suppressFileLoadingIndicator'>;
  tabs: Pick<ReturnType<typeof useFileTabs>, 'selectedFile' | 'selectedFileIsOutsideWorkspace' | 'selectedFileReadOptions'>;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, 'mermaidViewMode' | 'tableViewMode'>;
  files: ReturnType<typeof useRuntimeAPIs>['files'];
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { draftContent } = draft;
  const { editDraft } = fileSaving;
  const { binaryFileActions, downloadButton, imageSrc, isPdfAssetAuthLoading, loadDataBytes, loadOfficeBytes, maxDataBytes, pdfPositionKey, pdfSrc, pdfUpdateAvailable, rawAsset, reloadPdfAsset, saveOfficeBytes, tableDelimiter } = fileAssets;
  const { artifactSize, fileContent, fileContentRevision, fileError, fileLoading } = fileDocument;
  const { reloadSelectedFile } = fileFreshness;
  const { canEdit, isMermaid, isNotebook, isSelectedFont, isSelectedImage, isSelectedMedia, isSelectedPdf, isSelectedVideo, isSvgSource, isTable, isUnsupportedBinary } = fileKinds;
  const { imageNeighbors } = imageNavigation;
  const { suppressFileLoadingIndicator } = layout;
  const { selectedFile, selectedFileIsOutsideWorkspace } = tabs;
  const { mermaidViewMode, tableViewMode } = viewModes;

  const previewBoundary = (key: string, preview: React.ReactNode) => (
    <ErrorBoundary key={key} fallback={<ContentState title={t('filesView.error.previewUnavailable')} />}>
      <React.Suspense fallback={<ContentLoadingState label={t('filesView.artifact.state.loading')} />}>
        {preview}
      </React.Suspense>
    </ErrorBoundary>
  );

  const renderImageArtifact = (file: FileNode, chrome: Pick<ImageArtifactProps, 'barClassName' | 'fullscreen' | 'lead'>) => (
    <ImageArtifact
      src={imageSrc}
      name={file.name}
      sizeBytes={artifactSize}
      neighbors={imageNeighbors}
      onRetry={reloadSelectedFile}
      download={downloadButton}
      {...chrome}
    />
  );

  const renderArtifactPreview = (file: FileNode): React.ReactNode => {
    if (isSelectedImage && !isSvgSource) {
      return renderImageArtifact(file, {
        fullscreen: imageFullscreen.available ? { active: false, toggle: () => imageFullscreen.setOpen(true) } : undefined,
      });
    }
    if (isSelectedPdf) {
      return (
        <PdfArtifact
          src={pdfSrc}
          name={file.name}
          sizeBytes={artifactSize}
          download={downloadButton}
          positionKey={pdfPositionKey}
          updateAvailable={pdfUpdateAvailable}
          onReload={reloadPdfAsset}
        />
      );
    }
    if (isSelectedMedia) {
      return (
        <MediaArtifact
          key={file.path}
          kind={isSelectedVideo ? 'video' : 'audio'}
          src={pdfSrc}
          renewSrc={rawAsset.renew}
          tooLarge={rawAsset.tooLarge}
          name={file.name}
          sizeBytes={artifactSize}
          download={rawAsset.tooLarge && files.downloadFile ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void startFileDownload(files.downloadFile, file.path, tabs.selectedFileReadOptions, t)}>
              <Icon name="download" className="me-2 size-4" />
              {t('sidebarFilesTree.menu.download')}
            </Button>
          ) : downloadButton}
        />
      );
    }
    if (isSelectedFont) {
      return <FontArtifact src={pdfSrc} name={file.name} sizeBytes={artifactSize} />;
    }
    if (isUnsupportedBinary) {
      const officeTooLarge = artifactSize !== null && artifactSize > MAX_OFFICE_PREVIEW_BYTES;
      if (isArchiveFile(file.path) && !officeTooLarge) {
        return <ArchiveArtifact key={`${file.path}:${fileContentRevision}`} name={file.name} path={file.path} sizeBytes={artifactSize} loadBytes={loadOfficeBytes} actions={binaryFileActions} />;
      }
      if ((isDataFile(file.path) || isDelimitedTableFile(file.path)) && !(artifactSize !== null && artifactSize > maxDataBytes)) {
        return previewBoundary(
          `${file.path}:${fileContentRevision}`,
          <DataFileArtifact name={file.name} path={file.path} sizeBytes={artifactSize} loadBytes={loadDataBytes} actions={binaryFileActions} />,
        );
      }
      if (isOfficePreviewFile(file.path) && !officeTooLarge) {
        return previewBoundary(
          `${file.path}:${fileContentRevision}`,
          <OfficeArtifact
            name={file.name}
            path={file.path}
            sizeBytes={artifactSize}
            loadBytes={loadOfficeBytes}
            actions={binaryFileActions}
            onSave={files.uploadFile && !selectedFileIsOutsideWorkspace ? saveOfficeBytes : undefined}
          />,
        );
      }
      return (
        <BinaryArtifact
          name={file.name}
          path={file.path}
          sizeBytes={artifactSize}
          download={binaryFileActions}
          description={isOfficePreviewFile(file.path) || isArchiveFile(file.path) || isDataFile(file.path) || isDelimitedTableFile(file.path) ? t('filesView.artifact.office.tooLarge') : undefined}
        />
      );
    }
    if (isNotebook && tableViewMode === 'table') {
      return <NotebookArtifact content={fileContent} sizeBytes={artifactSize} />;
    }
    if (isTable && tableViewMode === 'table') {
      return previewBoundary(
        file.path,
        <TableArtifact
          path={file.path}
          content={canEdit ? draftContent : fileContent}
          delimiter={tableDelimiter}
          sizeBytes={artifactSize}
          onContentChange={canEdit ? editDraft : undefined}
        />,
      );
    }
    if (isMermaid && mermaidViewMode === 'preview') {
      return (
        <div className="h-full min-h-0 overflow-hidden">
          <ErrorBoundary
            fallback={
              <div className="m-3 rounded-md bg-destructive/10 px-3 py-2">
                <div className="mb-1 font-medium text-destructive">{t('filesView.error.previewUnavailable')}</div>
                <div className="text-sm text-muted-foreground">{t('filesView.error.switchToEditMode')}</div>
              </div>
            }
          >
            <SimpleMarkdownRenderer
              content={`\`\`\`mermaid\n${fileContent}\n\`\`\``}
              className="markdown-mermaid-fullscreen h-full"
              enableFileReferences={false}
            />
          </ErrorBoundary>
        </div>
      );
    }
    return null;
  };
  const artifactPreview = selectedFile && !fileLoading && !isPdfAssetAuthLoading && !fileError
    ? renderArtifactPreview(selectedFile)
    : null;

  const fileLoadingState = suppressFileLoadingIndicator
    ? <div className="h-full" />
    : <ContentLoadingState label={t('filesView.artifact.state.loading')} />;
  const renderFileErrorState = (file: FileNode) => fileError === RAW_ASSET_TOO_LARGE && rawAsset.tooLarge && isSelectedMedia ? renderArtifactPreview(file) : (
    <ContentState
      icon={<Icon name="error-warning" className="size-10 text-[color:var(--status-error)]" />}
      title={t('filesView.artifact.state.readFailed', { name: file.name })}
      description={fileError && fileError !== RAW_ASSET_READ_FAILED && fileError !== RAW_ASSET_TOO_LARGE && fileError !== t('filesView.error.readFileFailed') ? fileError : undefined}
      actions={(
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="outline" size="sm" onClick={reloadSelectedFile}>
              <Icon name="refresh" className="me-2 size-4" />
              {t('filesView.artifact.state.retry')}
            </Button>
          </TooltipTrigger>
          <TooltipContent sideOffset={6}>{t('contextTooltips.files.retryFile')}</TooltipContent>
        </Tooltip>
      )}
    />
  );
  return {
  artifactPreview, fileLoadingState, renderFileErrorState, renderImageArtifact,
  };
}
