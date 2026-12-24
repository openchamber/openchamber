import { cleanup, host, View } from "nsh";

import { FilesystemError } from "@/lib/api/files-errors";
import type { FilesystemErrorReason } from "@/lib/api/files-errors";
import { subscribeToFileContentInvalidation } from "@/lib/fileContentInvalidation";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";
import { useFileTreeUpload } from "../../src/ui/use-file-tree-upload";
import { fileTreeUploadStates, uploadFixtureResult, uploadNames, uploadPendingNames, uploadRoot, uploadStateOf } from "../../src/ui/use-file-tree-upload.states";
import { probe } from "../probe";

function makeError(reason: FilesystemErrorReason, maxBytes?: number) {
  return new FilesystemError("Upload failed", { reason, maxBytes, status: reason === "unknown" ? 403 : undefined });
}

export function FileTreeUploadFixture() {
  const state = uploadStateOf(String(host.params.unit ?? ""));
  const { id, directory } = state;
  const unsubscribe = subscribeToFileContentInvalidation(({ runtimeKey, paths }) => {
    probe(`invalidate:${runtimeKey}:${paths.join(",")}`)();
  });
  cleanup(unsubscribe);

  const upload = useFileTreeUpload({
    root: uploadRoot,
    testID: id,
    bottomSheet: state.bottomSheet,
    uploadFile: state.unavailable ? undefined : async (path, file, options) => {
      probe(`upload:${path}:${options.directory}:${options.overwrite}`)();
      if (host.params.picker === "true") probe(`picked:${file.name}:${await file.text()}`)();
      return uploadFixtureResult(state, path, file.name, options.overwrite, makeError);
    },
    refreshDirectory: async (target) => { probe(`refresh:${target}`)(); },
  });

  const files = (names: readonly string[]) => names.map((name) => new File(["sample"], name));
  const start = async () => {
    if (state.locale !== "en") await showLocale(state.locale);
    await upload.uploadFiles(directory, files(state.initial.map(({ name }) => name)));
    if (state.busy) void upload.uploadFiles(directory, files(uploadPendingNames));
  };
  void Promise.resolve().then(start);

  const choose = () => {
    probe(`choose:${id}`)();
    if (host.params.picker === "true") void upload.pickFiles(directory);
    else void upload.uploadFiles(directory, files(uploadNames));
  };

  return (
    <View testID="fixture" class="w-full flex-1 bg-background text-foreground" style={{ direction: state.direction }}>
      <View testID={`${id}-frame`} class="bg-background w-full flex-1 items-start p-4">
        <View class="items-start" accessibilityElementsHidden={upload.hasUploadConflicts}>
          {upload.canUpload ? (
            <Button testID={`${id}-choose`} variant="outline" disabled={upload.uploadingDirectory !== null}
              label={t("sidebarFilesTree.actions.uploadFilesTitle")} onPress={choose} />
          ) : null}
        </View>
        {upload.uploadElements}
        <Toaster
          rtl={state.direction === "rtl"}
          closeLabel={t("dialog.common.actions.close")}
          testIDs={{ "toast-1": `${id}-notice`, "toast-2": `${id}-notice-2` }}
        />
      </View>
    </View>
  );
}

export const fileTreeUploadFixtures = fileTreeUploadStates.map((state) => [state.id, FileTreeUploadFixture] as const);
