import * as React from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { useFileAssets } from "@/components/views/files/view/useFileAssets";
import type { FilesAPI, RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { FILE_ASSETS_ROOT, fileNodeOf, useFileAssetsState } from "../../../src/ui/use-file-assets.states";

const state = useFileAssetsState(new URLSearchParams(location.search).get("unit") ?? undefined);

const files: FilesAPI = {
  listDirectory: () => Promise.resolve({ directory: FILE_ASSETS_ROOT, entries: [] }),
  search: () => Promise.resolve([]),
  createDirectory: (path) => Promise.resolve({ success: false, path }),
  downloadFile: state.canDownload ? () => Promise.resolve() : undefined,
};
const runtime: RuntimeAPIs["runtime"] = { platform: "web", isDesktop: false, isVSCode: false };
const selectedFile = fileNodeOf(state.path);
const noop = () => undefined;
const lastLoadedFileStatRef = { current: null };
const selectedFilePathRef = { current: state.path ?? "" };

function Actions() {
  const { t } = useI18n();
  const assets = useFileAssets({
    draft: { draftContent: "" },
    fileDocument: { desktopImageSrc: "", fileContent: "", fileContentRevision: 0, lastLoadedFileStatRef, setFileError: noop },
    fileKinds: { isHtml: false, isSelectedFont: false, isSelectedImage: false, isSelectedMedia: false, isSelectedPdf: true, isSelectedSvg: false, isTable: false },
    fileSaving: { readFileStat: () => Promise.resolve(null) },
    scope: { root: FILE_ASSETS_ROOT, runtimeKey: "local" },
    tabs: {
      resolveFileReadOptions: () => ({ allowOutsideWorkspace: false }),
      selectedFile,
      selectedFilePathRef,
      selectedFileReadOptions: { allowOutsideWorkspace: false, directory: FILE_ASSETS_ROOT },
    },
    viewModes: { htmlViewMode: "edit" },
    files,
    isMobile: false,
    runtime,
    t,
  });
  return (
    <div data-testid={state.id} dir={state.direction} style={{ display: "flex", alignItems: "center", gap: 8, width: state.width }}>
      {assets.binaryFileActions}
    </div>
  );
}

export function UseFileAssetsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", padding: 16 }}>
          <Actions />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
