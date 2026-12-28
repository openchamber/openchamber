import { Text } from "nsh";
import React from "react";

import type { useHtmlPreviewAnnotation } from "@/components/views/files/useHtmlPreviewAnnotation";
import type { useHtmlPreviewUrl } from "@/components/views/files/useHtmlPreviewUrl";
import type { useRawAssetUrl } from "@/components/views/files/useRawAssetUrl";
import type { useFileDocument } from "@/components/views/files/view/useFileDocument";
import type { useFileKinds } from "@/components/views/files/view/useFileKinds";
import type { useFileViewModes } from "@/components/views/files/view/useFilePreviewModes";
import type { useFileDraft, useFileSaving } from "@/components/views/files/view/useFileSaving";
import type { useFileScope } from "@/components/views/files/view/useFileScope";
import type { useFileTabs } from "@/components/views/files/view/useFileTabs";
import { parseDelimitedText } from "@/components/views/files/previews/delimitedText";
import type { TableDelimiter } from "@/components/views/files/previews/tableDelimiter";
import type { RuntimeAPIs } from "@/lib/api/types";
import { startFileDownload } from "@/lib/fileDownloadManager";
import { MAX_DATA_PREVIEW_BYTES, MAX_OFFICE_PREVIEW_BYTES, MAX_OPEN_FILE_BYTES } from "@/lib/fileOpenLimits";
import { getImageMimeType } from "@/lib/toolHelpers";

import { translate as translateKey, type t as translate } from "../lib/i18n";
import { Button } from "./button";
import type { ReadPieces } from "./data-file-artifact";
import { Icon } from "./icon";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type HtmlPreviewState = ReturnType<typeof useHtmlPreviewUrl>;
type HtmlPreviewAnnotation = ReturnType<typeof useHtmlPreviewAnnotation>;
type RawAsset = ReturnType<typeof useRawAssetUrl>;

export type RawFetchInit = {
  signal: AbortSignal;
  cache: "no-store";
  query: Record<string, string | undefined>;
};

export type DocumentExport = {
  markdownToDocx: (markdown: string) => Promise<Uint8Array<ArrayBuffer>>;
  markdownToPrintableHtml: (markdown: string, title: string) => string;
  printHtml: (html: string) => void;
  rowsToXlsx: (name: string, rows: string[][]) => Promise<Uint8Array<ArrayBuffer>>;
};

export type HtmlPreviewRequest = Parameters<typeof useHtmlPreviewUrl>[0];
export type RawAssetRequest = Parameters<typeof useRawAssetUrl>[0];

export type FileAssetsHost = {
  useTableDelimiter?: (path: string | null, source: string, sourceRevision: number) => TableDelimiter;
  isRelayModeActive?: () => boolean;
  runtimeAssetsNeedFetch?: () => boolean;
  useHtmlPreviewUrl?: (request: HtmlPreviewRequest, errorFallback: string) => HtmlPreviewState;
  useHtmlPreviewAnnotation?: (args: { frameRef: { current: unknown }; directory: string; pageKey: string; filePath?: string }) => HtmlPreviewAnnotation;
  useRawAssetUrl?: (request: RawAssetRequest, reportError: (message: string | null) => void) => RawAsset;
  runtimeFetch?: (path: string, init: RawFetchInit) => Promise<Response>;
  readAssetBlob?: (response: Response, maxBytes: number, signal: AbortSignal) => Promise<Blob>;
  desktopLocalOriginActive?: boolean;
  openDesktopPath?: (path: string) => Promise<boolean>;
  isPathWithinRoot?: (path: string, root: string) => boolean;
  getDisplayPath?: (root: string, path: string) => string;
  requestGitRefresh?: (request: { directory: string; paths: string[] }) => void;
  loadDocumentExport?: () => Promise<DocumentExport>;
  saveDownload?: (name: string, blob: Blob) => void;
};

export type UseFileAssetsArgs = {
  draft: Pick<ReturnType<typeof useFileDraft>, "draftContent">;
  fileDocument: Pick<ReturnType<typeof useFileDocument>, "desktopImageSrc" | "fileContent" | "fileContentRevision" | "lastLoadedFileStatRef" | "setFileError">;
  fileKinds: Pick<ReturnType<typeof useFileKinds>, "isHtml" | "isSelectedFont" | "isSelectedImage" | "isSelectedMedia" | "isSelectedPdf" | "isSelectedSvg" | "isTable">;
  fileSaving: Pick<ReturnType<typeof useFileSaving>, "readFileStat">;
  scope: Pick<ReturnType<typeof useFileScope>, "root" | "runtimeKey">;
  tabs: Pick<ReturnType<typeof useFileTabs>, "resolveFileReadOptions" | "selectedFile" | "selectedFilePathRef" | "selectedFileReadOptions">;
  viewModes: Pick<ReturnType<typeof useFileViewModes>, "htmlViewMode">;
  files: RuntimeAPIs["files"];
  isMobile: boolean;
  runtime: RuntimeAPIs["runtime"];
  t: typeof translate;
  host?: FileAssetsHost;
};

const IDLE_PREVIEW: HtmlPreviewState = { status: "idle" };
const NO_ANNOTATION: HtmlPreviewAnnotation = { isAnnotating: false, toggle: () => undefined };
const NO_HOST: FileAssetsHost = {};
const NO_RAW_ASSET: RawAsset = { src: "", loading: false, renew: () => Promise.resolve("") };

const timeoutSignal = (cancel: AbortSignal | null, ms: number): AbortSignal => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("timeout")), ms);
  const stop = () => {
    clearTimeout(timer);
    controller.abort(cancel?.reason);
  };
  if (cancel?.aborted) stop();
  else cancel?.addEventListener("abort", stop, { once: true });
  return controller.signal;
};

export function useFileAssets({ draft, fileDocument, fileKinds, fileSaving, scope, tabs, viewModes, files, isMobile, runtime, t, host = NO_HOST }: UseFileAssetsArgs) {
  const { draftContent } = draft;
  const { desktopImageSrc, fileContent, fileContentRevision, lastLoadedFileStatRef, setFileError } = fileDocument;
  const { isHtml, isSelectedFont, isSelectedImage, isSelectedMedia, isSelectedPdf, isSelectedSvg, isTable } = fileKinds;
  const { readFileStat } = fileSaving;
  const { root, runtimeKey } = scope;
  const { resolveFileReadOptions, selectedFile, selectedFilePathRef, selectedFileReadOptions } = tabs;
  const { htmlViewMode } = viewModes;
  const tablePath = isTable && selectedFile ? selectedFile.path : null;
  const tableDelimiter: TableDelimiter = host.useTableDelimiter ? host.useTableDelimiter(tablePath, fileContent, fileContentRevision) : ",";

  const usesRawAssetUrl = isSelectedPdf || isSelectedMedia || isSelectedFont;
  const rawAssetRequest = React.useMemo(
    () => (selectedFile?.path && usesRawAssetUrl
      ? {
        runtime: runtimeKey,
        path: selectedFile.path,
        directory: root || "",
        revision: String(fileContentRevision),
        outsideWorkspace: selectedFileReadOptions.allowOutsideWorkspace,
      }
      : null),
    [runtimeKey, selectedFile?.path, usesRawAssetUrl, root, fileContentRevision, selectedFileReadOptions.allowOutsideWorkspace],
  );

  const relayActive = host.isRelayModeActive?.() ?? false;
  const inlineHtmlPreview = host.runtimeAssetsNeedFetch?.() ?? false;
  const htmlPreviewRequest = React.useMemo(
    () => (selectedFile?.path && isHtml && htmlViewMode === "preview" && !runtime.isVSCode
      ? {
        runtime: runtimeKey,
        relayActive,
        path: selectedFile.path,
        directory: root || "",
        revision: String(fileContentRevision),
        outsideWorkspace: selectedFileReadOptions.allowOutsideWorkspace,
        inlineDocument: inlineHtmlPreview,
      }
      : null),
    [runtimeKey, relayActive, selectedFile?.path, isHtml, htmlViewMode, runtime.isVSCode, inlineHtmlPreview, root, fileContentRevision, selectedFileReadOptions.allowOutsideWorkspace],
  );

  const assetAuthErrorFallback = t("filesView.error.readFileFailed");
  const htmlPreview = host.useHtmlPreviewUrl ? host.useHtmlPreviewUrl(htmlPreviewRequest, assetAuthErrorFallback) : IDLE_PREVIEW;
  const htmlPreviewFrameRef = React.useRef<unknown>(null);
  const annotationArgs = {
    frameRef: htmlPreviewFrameRef,
    directory: root,
    pageKey: htmlPreview.status === "ready" ? htmlPreview.pageKey : "",
    filePath: selectedFile?.path ?? "",
  };
  const htmlPreviewAnnotation = host.useHtmlPreviewAnnotation ? host.useHtmlPreviewAnnotation(annotationArgs) : NO_ANNOTATION;
  const canAnnotateHtmlPreview = !isMobile && htmlPreview.status === "ready";
  const annotateWhenLoadedRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (htmlViewMode !== "preview" || annotateWhenLoadedRef.current !== selectedFile?.path) {
      annotateWhenLoadedRef.current = null;
    }
  }, [htmlViewMode, selectedFile?.path]);
  const reportRawAssetError = React.useCallback(
    (message: string | null) => setFileError(message === "filesView.error.readFileFailed" ? assetAuthErrorFallback : message),
    [assetAuthErrorFallback, setFileError],
  );
  const rawAsset: RawAsset = host.useRawAssetUrl ? host.useRawAssetUrl(rawAssetRequest, reportRawAssetError) : NO_RAW_ASSET;
  const isPdfAssetAuthLoading = rawAsset.loading;

  const pdfSrc = rawAsset.src;

  const downloadButton = selectedFile && files.downloadFile ? (
    <Tooltip content={<Text>{t("contextTooltips.files.downloadCopy")}</Text>} sideOffset={6}>
      <Button
        variant="outline"
        size="sm"
        onPress={() => {
          const fn = files.downloadFile;
          if (!fn || !selectedFile) return;
          void startFileDownload(fn, selectedFile.path, selectedFileReadOptions, translateKey);
        }}
      >
        <Icon name="download" class="me-2 size-4" />
        <Text>{t("filesView.editor.saveFile")}</Text>
      </Button>
    </Tooltip>
  ) : null;

  const fetchRawFile = React.useCallback(async (path: string, signal: AbortSignal, streamed = false): Promise<Response> => {
    const readOptions = resolveFileReadOptions(path);
    if (!host.runtimeFetch) throw new Error(t("filesView.error.readFileFailed"));
    const response = await host.runtimeFetch("/api/fs/raw", {
      signal,
      cache: "no-store",
      query: {
        path,
        allowOutsideWorkspace: readOptions.allowOutsideWorkspace ? "true" : undefined,
        directory: root || undefined,
        download: streamed ? "true" : undefined,
      },
    });
    if (!response.ok) throw new Error(t("filesView.error.readFileFailed"));
    return response;
  }, [resolveFileReadOptions, root, t, host.runtimeFetch]);

  const readBlob = React.useCallback(async (response: Response, maxBytes: number, signal: AbortSignal): Promise<Blob> => (
    host.readAssetBlob ? host.readAssetBlob(response, maxBytes, signal) : response.blob()
  ), [host.readAssetBlob]);

  const rasterPath = isSelectedImage && !isSelectedSvg && !desktopImageSrc ? selectedFile?.path : undefined;
  const rasterKey = rasterPath ? JSON.stringify([runtimeKey, root, rasterPath, fileContentRevision, selectedFileReadOptions.allowOutsideWorkspace]) : "";
  const [raster, setRaster] = React.useState<{ key: string; src: string } | null>(null);
  React.useEffect(() => {
    if (!rasterPath) return;
    const controller = new AbortController();
    const signal = timeoutSignal(controller.signal, 30_000);
    const reader = new FileReader();
    const showError = () => {
      if (!controller.signal.aborted) setFileError(assetAuthErrorFallback);
    };
    reader.onload = () => {
      if (!controller.signal.aborted && typeof reader.result === "string") {
        setRaster({ key: rasterKey, src: reader.result });
      }
    };
    reader.onerror = showError;
    void fetchRawFile(rasterPath, signal)
      .then((response) => readBlob(response, MAX_OPEN_FILE_BYTES, signal))
      .then((blob) => {
        if (!controller.signal.aborted) reader.readAsDataURL(blob);
      })
      .catch(showError);
    return () => {
      controller.abort();
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [assetAuthErrorFallback, fetchRawFile, rasterKey, rasterPath, readBlob, setFileError]);

  const imageSrc = selectedFile?.path && isSelectedImage
    ? (isSelectedSvg
      ? `data:${getImageMimeType(selectedFile.path)};utf8,${encodeURIComponent(fileContent)}`
      : desktopImageSrc || (raster?.key === rasterKey ? raster.src : ""))
    : "";

  const loadCanvasBytes = React.useCallback(async (): Promise<Uint8Array<ArrayBuffer>> => {
    const path = selectedFilePathRef.current;
    if (!path) throw new Error("No file is open.");
    const response = await fetchRawFile(path, timeoutSignal(null, 60_000));
    return new Uint8Array(await response.arrayBuffer());
  }, [fetchRawFile, selectedFilePathRef]);

  const maxDataBytes = isMobile ? MAX_OFFICE_PREVIEW_BYTES : MAX_DATA_PREVIEW_BYTES;
  const loadOfficeBytes = React.useCallback(async (path: string, cancel: AbortSignal): Promise<Uint8Array<ArrayBuffer>> => {
    const signal = timeoutSignal(cancel, 60_000);
    const response = await fetchRawFile(path, signal);
    const blob = await readBlob(response, MAX_OFFICE_PREVIEW_BYTES, signal);
    return new Uint8Array(await blob.arrayBuffer());
  }, [fetchRawFile, readBlob]);

  const loadDataBytes = React.useCallback(async (path: string, cancel: AbortSignal): Promise<Uint8Array<ArrayBuffer>> => {
    const signal = timeoutSignal(cancel, 300_000);
    const response = await fetchRawFile(path, signal);
    const blob = await readBlob(response, maxDataBytes, signal);
    return new Uint8Array(await blob.arrayBuffer());
  }, [fetchRawFile, readBlob, maxDataBytes]);

  const readDataPieces = React.useCallback<ReadPieces>(async (path, cancel, onPiece) => {
    const signal = timeoutSignal(cancel, 300_000);
    const response = await fetchRawFile(path, signal, true);
    const reader = response.body?.getReader();
    if (!reader) return;
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        total += value.byteLength;
        if (total > maxDataBytes) throw new Error(assetAuthErrorFallback);
        await onPiece(new Uint8Array(value));
        if (signal.aborted) throw signal.reason;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }, [assetAuthErrorFallback, fetchRawFile, maxDataBytes]);

  const exportDocument = async (format: "docx" | "pdf" | "xlsx") => {
    if (!selectedFile || !host.loadDocumentExport) return;
    const { markdownToDocx, markdownToPrintableHtml, printHtml, rowsToXlsx } = await host.loadDocumentExport();
    if (format === "pdf") {
      printHtml(markdownToPrintableHtml(draftContent, selectedFile.name));
      return;
    }
    const table = isTable ? parseDelimitedText(draftContent, tableDelimiter, Number.MAX_SAFE_INTEGER) : null;
    const bytes = table ? await rowsToXlsx(selectedFile.name, [table.header, ...table.rows]) : await markdownToDocx(draftContent);
    const stem = selectedFile.path.replace(/\.[^./\\]+$/, "");
    let target = `${stem}.${format}`;
    for (let suffix = 2; suffix < 1000 && await readFileStat(target).catch(() => null); suffix += 1) {
      target = `${stem} ${suffix}.${format}`;
    }
    const name = target.split(/[/\\]/).pop() ?? target;
    if (!files.uploadFile) {
      host.saveDownload?.(name, new Blob([bytes]));
      return;
    }
    try {
      const written = await files.uploadFile(target, new Blob([bytes]), { overwrite: false });
      if (!written?.success) throw new Error("write failed");
      toast.success(t("filesView.export.saved", { name }));
    } catch {
      toast.error(t("filesView.toast.writeFileFailed"));
    }
  };

  const saveOfficeBytes = React.useCallback(async (path: string, bytes: Uint8Array<ArrayBuffer>): Promise<boolean> => {
    if (!files.uploadFile) return false;
    if (selectedFilePathRef.current === path) lastLoadedFileStatRef.current = null;
    const written = await files.uploadFile(path, new Blob([bytes]), { overwrite: true });
    if (!written?.success) return false;
    if (root && host.isPathWithinRoot?.(path, root)) {
      const relativePath = host.getDisplayPath?.(root, path);
      if (relativePath) host.requestGitRefresh?.({ directory: root, paths: [relativePath] });
    }
    return true;
  }, [files, root, selectedFilePathRef, lastLoadedFileStatRef, host.isPathWithinRoot, host.getDisplayPath, host.requestGitRefresh]);

  const openDesktopPath = host.openDesktopPath;
  const openInDefaultAppButton = selectedFile && host.desktopLocalOriginActive && openDesktopPath ? (
    <Tooltip content={<Text>{t("contextTooltips.files.openOutside")}</Text>} sideOffset={6}>
      <Button
        variant="outline"
        size="sm"
        onPress={() => {
          void openDesktopPath(selectedFile.path).then((opened) => {
            if (!opened) toast.error(t("sidebarFilesTree.toast.operationFailed"));
          });
        }}
      >
        <Icon name="external-link" class="me-2 size-4" />
        <Text>{t("sidebarFilesTree.menu.openInDefaultApp")}</Text>
      </Button>
    </Tooltip>
  ) : null;
  const binaryFileActions = <>{downloadButton}{openInDefaultAppButton}</>;
  return {
    assetAuthErrorFallback, htmlPreview, htmlPreviewFrameRef, htmlPreviewAnnotation,
    canAnnotateHtmlPreview, annotateWhenLoadedRef, rawAsset, isPdfAssetAuthLoading, imageSrc, pdfSrc, downloadButton,
    loadCanvasBytes, maxDataBytes, loadOfficeBytes, loadDataBytes, readDataPieces, exportDocument, saveOfficeBytes, binaryFileActions, tableDelimiter,
  };
}
