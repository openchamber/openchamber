import { host, platform, View } from "nsh";

import type { FilesAPI, RuntimeAPIs } from "@/lib/api/types";

import { t } from "../../src/lib/i18n";
import { useHook } from "../../src/state/hooks/use-hook";
import { Toaster } from "../../src/ui/sonner";
import { useFileAssets } from "../../src/ui/use-file-assets";
import { FILE_ASSETS_ROOT, fileNodeOf, useFileAssetsState } from "../../src/ui/use-file-assets.states";
import { probe } from "../probe";

export function UseFileAssetsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = useFileAssetsState(String(host.params.state ?? host.params.unit ?? ""));
  const desktop = host.params.desktop === "true";
  const failDownload = host.params.failDownload === "true";
  const selectedFile = fileNodeOf(state.path);
  const files: FilesAPI = {
    listDirectory: () => Promise.resolve({ directory: FILE_ASSETS_ROOT, entries: [] }),
    search: () => Promise.resolve([]),
    createDirectory: (path) => Promise.resolve({ success: false, path }),
    downloadFile: state.canDownload
      ? (path: string, options) => {
        probe(`${state.id}:downloadFile:${path}`)();
        probe(`${state.id}:downloadFrom:${options?.directory ?? ""}`)();
        return failDownload ? Promise.reject(new Error("offline")) : Promise.resolve();
      }
      : undefined,
  };
  const runtime: RuntimeAPIs["runtime"] = { platform: "web", isDesktop: false, isVSCode: false };
  const assets = useHook(() =>
    useFileAssets({
      draft: { draftContent: "" },
      fileDocument: { desktopImageSrc: "", fileContent: "", fileContentRevision: 0, lastLoadedFileStatRef: { current: null }, setFileError: () => undefined },
      fileKinds: { isHtml: false, isSelectedFont: false, isSelectedImage: false, isSelectedMedia: false, isSelectedPdf: true, isSelectedSvg: false, isTable: false },
      fileSaving: { readFileStat: () => Promise.resolve(null) },
      scope: { root: FILE_ASSETS_ROOT, runtimeKey: "local" },
      tabs: {
        resolveFileReadOptions: () => ({ allowOutsideWorkspace: false }),
        selectedFile,
        selectedFilePathRef: { current: state.path ?? "" },
        selectedFileReadOptions: { allowOutsideWorkspace: false, directory: FILE_ASSETS_ROOT },
      },
      viewModes: { htmlViewMode: "edit" },
      files,
      isMobile: false,
      runtime,
      t,
      host: desktop
        ? {
          desktopLocalOriginActive: true,
          openDesktopPath: (path) => {
            probe(`${state.id}:openDesktopPath:${path}`)();
            return Promise.resolve(true);
          },
        }
        : undefined,
    }),
  );
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={state.id} class="flex-row items-center gap-2" style={{ width: state.width, direction: state.direction }}>
        {assets().binaryFileActions}
      </View>
      {failDownload ? <Toaster /> : null}
    </View>
  );
}
