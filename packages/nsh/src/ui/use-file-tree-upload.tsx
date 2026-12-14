import { cleanup, effect, Picker, signal, Text, View } from "nsh";

import { uploadFailureOf } from "@/components/views/files/uploadFailure";
import type { UploadFailure } from "@/components/views/files/uploadFailure";
import { isFilesystemError } from "@/lib/api/files-errors";
import { notifyFileContentInvalidated } from "@/lib/fileContentInvalidation";
import { formatFileSize } from "@/lib/fileSize";

import { direction, t } from "../lib/i18n";
import { captureRuntimeInstance, getRuntimeKey } from "../state/runtime-switch";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type UploadFile = (
  path: string,
  file: File,
  options: { directory: string; overwrite: boolean },
) => Promise<{ success: boolean; path: string }>;

type FileTreeUploadOptions = {
  root: string;
  refreshDirectory: (directory: string) => Promise<void>;
  uploadFile?: UploadFile;
  bottomSheet?: boolean;
  testID?: string;
};

type UploadConflicts = {
  directory: string;
  files: File[];
  isCurrentDestination: () => boolean;
};

type UploadOutcome =
  | { kind: "uploaded"; path: string }
  | { kind: "conflict"; file: File }
  | { kind: "failed"; failure: UploadFailure };

type UploadCandidate = { file: File } | { failure: UploadFailure };

const MAX_PARALLEL_UPLOADS = 3;
const MAX_REPORTED_FAILURES = 3;
const PICKER_MAX_BYTES = 512 * 1024 * 1024;

function describeFailure({ name, reason, limitBytes }: UploadFailure): string {
  switch (reason) {
    case "too-large": {
      const limit = formatFileSize(limitBytes);
      return limit
        ? t("sidebarFilesTree.toast.uploadFailedTooLarge", { name, limit })
        : t("sidebarFilesTree.toast.uploadFailedUnknown", { name });
    }
    case "permission":
      return t("sidebarFilesTree.toast.uploadFailedPermission", { name });
    case "outside-workspace":
      return t("sidebarFilesTree.toast.uploadFailedOutsideWorkspace", { name });
    case "folder-missing":
      return t("sidebarFilesTree.toast.uploadFailedFolderMissing", { name });
    default:
      return t("sidebarFilesTree.toast.uploadFailedUnknown", { name });
  }
}

function reportFailures(failures: UploadFailure[]): void {
  if (failures.length === 0) return;
  if (failures.length === 1 && failures[0].name) {
    toast.error(describeFailure(failures[0]));
    return;
  }
  const reported = failures.filter(({ name }) => name);
  const more = reported.length - MAX_REPORTED_FAILURES;
  const lines = reported.slice(0, MAX_REPORTED_FAILURES).map(describeFailure);
  if (more > 0) {
    lines.push(t(more === 1
      ? "sidebarFilesTree.toast.uploadFailedAndMoreSingle"
      : "sidebarFilesTree.toast.uploadFailedAndMorePlural", { count: more }));
  }
  toast.error(t("sidebarFilesTree.toast.uploadFailed"), lines.length ? { description: lines.join("\n") } : undefined);
}

export function useFileTreeUpload(options: FileTreeUploadOptions) {
  const uploadingDirectory = signal<string | null>(null);
  const uploadConflicts = signal<UploadConflicts | null>(null);
  let alive = true;
  let pickerOpen = false;
  cleanup(() => { alive = false; });

  effect(() => {
    const conflicts = uploadConflicts();
    if (conflicts && !conflicts.isCurrentDestination()) uploadConflicts.set(null);
  });

  const captureDestination = () => {
    const workspaceRoot = options.root;
    const isCurrentRuntime = captureRuntimeInstance();
    return () => alive && workspaceRoot === options.root && isCurrentRuntime();
  };

  const uploadCandidates = async (directory: string, candidates: UploadCandidate[], overwrite: boolean): Promise<void> => {
    const { uploadFile, root, refreshDirectory } = options;
    if (!alive || !uploadFile || candidates.length === 0 || uploadingDirectory() !== null || !root) return;

    const runtimeKey = getRuntimeKey();
    const isCurrentRuntime = captureRuntimeInstance();
    const isCurrentDestination = captureDestination();
    uploadingDirectory.set(directory);
    if (overwrite) uploadConflicts.set(null);

    const upload = async (candidate: UploadCandidate): Promise<UploadOutcome> => {
      if ("failure" in candidate) return { kind: "failed", failure: candidate.failure };
      const { file } = candidate;
      const { name } = file;
      if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\\") || !isCurrentRuntime()) {
        return { kind: "failed", failure: uploadFailureOf(name, null) };
      }

      const path = `${directory.replace(/[\\/]+$/, "")}/${name}`;
      try {
        const result = await uploadFile(path, file, { directory: root, overwrite });
        if (result.success) return { kind: "uploaded", path };
        return { kind: "failed", failure: uploadFailureOf(name, null) };
      } catch (caught) {
        const error = isFilesystemError(caught) ? caught : null;
        if (!overwrite && error?.reason === "already-exists") return { kind: "conflict", file };
        return { kind: "failed", failure: uploadFailureOf(name, error) };
      }
    };

    try {
      const failures: UploadFailure[] = [];
      const outcomes: UploadOutcome[] = [];
      for (let index = 0; index < candidates.length; index += MAX_PARALLEL_UPLOADS) {
        const batch = candidates.slice(index, index + MAX_PARALLEL_UPLOADS);
        const batchOutcomes = await Promise.all(batch.map(async (candidate) => {
          const outcome = await upload(candidate);
          if (outcome.kind === "failed") failures.push(outcome.failure);
          return outcome;
        }));
        outcomes.push(...batchOutcomes);
      }

      const uploadedPaths = outcomes.flatMap((outcome) => outcome.kind === "uploaded" ? [outcome.path] : []);
      const conflictingFiles = outcomes.flatMap((outcome) => outcome.kind === "conflict" ? [outcome.file] : []);
      if (uploadedPaths.length > 0) {
        notifyFileContentInvalidated({ runtimeKey, paths: uploadedPaths });
        if (isCurrentDestination()) await refreshDirectory(directory);
        toast.success(t(conflictingFiles.length > 0
          ? "sidebarFilesTree.toast.uploadedWithoutConflicts"
          : "sidebarFilesTree.toast.uploaded"));
      }
      reportFailures(failures);
      if (conflictingFiles.length > 0 && isCurrentDestination()) {
        uploadConflicts.set({ directory, files: conflictingFiles, isCurrentDestination });
      }
    } finally {
      if (alive) uploadingDirectory.set(null);
    }
  };

  const uploadFiles = (directory: string, files: File[], overwrite = false) =>
    uploadCandidates(directory, files.map((file) => ({ file })), overwrite);

  const pickFiles = async (directory: string): Promise<void> => {
    if (!options.uploadFile || !directory || !options.root || pickerOpen || uploadingDirectory() !== null) return;
    const isCurrentDestination = captureDestination();
    pickerOpen = true;
    const picked = await Picker.pickFiles({ multiple: true, maxSize: PICKER_MAX_BYTES })
      .catch(() => {
        if (isCurrentDestination()) toast.error(t("sidebarFilesTree.toast.uploadFailed"));
        return [];
      })
      .finally(() => { pickerOpen = false; });
    if (!isCurrentDestination()) return;
    await uploadCandidates(directory, picked.map(({ file, name }) => file
      ? { file }
      : { failure: { name, reason: "too-large", limitBytes: PICKER_MAX_BYTES } }), false);
  };

  const dismiss = () => uploadConflicts.set(null);
  const replace = () => {
    const pending = uploadConflicts();
    if (!pending) return;
    if (!pending.isCurrentDestination()) {
      dismiss();
      return;
    }
    void uploadFiles(pending.directory, pending.files, true);
  };
  const id = (part: string) => options.testID ? `${options.testID}-${part}` : undefined;
  const description = () => t("sidebarFilesTree.dialog.uploadConflicts.description", { path: uploadConflicts()?.directory ?? "" });

  const uploadElements = (
    <Dialog open={uploadConflicts() !== null} onOpenChange={(open) => { if (!open) dismiss(); }}>
      <DialogContent
        testID={id("popup")}
        backdropTestID={id("backdrop")}
        backdropClass="bg-surface-overlay/60"
        sheet={options.bottomSheet}
        layerStyle={{ direction: direction() }}
        accessibilityLabel={t("sidebarFilesTree.dialog.uploadConflicts.title")}
        accessibilityDescription={description()}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("sidebarFilesTree.dialog.uploadConflicts.title")}</DialogTitle>
          <DialogDescription testID={id("description")}>{description()}</DialogDescription>
        </DialogHeader>
        <ScrollableOverlay frameTestID={id("files")} outerClass="max-h-52" class="max-h-52" contentClass="gap-1 pe-2" fillContainer={false}>
          {(uploadConflicts()?.files ?? []).map((file, index) => (
            <View
              testID={id(`file-${index + 1}`)}
              class="shrink-0 rounded-md bg-muted px-2 py-1"
              tooltip={<TooltipContent><Text>{file.name}</Text></TooltipContent>}
            >
              <Text class="truncate text-[12.5px] leading-[18px]">{file.name}</Text>
            </View>
          ))}
        </ScrollableOverlay>
        <DialogFooter testID={id("footer")}>
          <Button
            testID={id("cancel")}
            variant="outline"
            label={t("sidebarFilesTree.dialog.cancel")}
            disabled={uploadingDirectory() !== null}
            onPress={dismiss}
          />
          <Button
            testID={id("replace")}
            label={t("sidebarFilesTree.dialog.uploadConflicts.replace")}
            disabled={uploadingDirectory() !== null}
            onPress={replace}
          />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return {
    get canUpload() { return Boolean(options.uploadFile); },
    get hasUploadConflicts() { return uploadConflicts() !== null; },
    get uploadingDirectory() { return uploadingDirectory(); },
    uploadFiles,
    pickFiles,
    uploadElements,
  };
}
