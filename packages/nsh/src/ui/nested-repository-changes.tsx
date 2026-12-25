import { effect, signal, Text, untracked, View } from "nsh";

import { DEFAULT_CONTEXT_DIFF_LINES, LARGE_DIFF_CHANGED_LINES } from "@/components/views/diffView/diffContextLines";
import type { DiffData, DiffFindReveal, FileEntry } from "@/components/views/diffView/types";
import { describeChange } from "@/components/views/git/changeStatus";
import type { GitPathUnavailableReason } from "@/lib/api/git-path-diff";
import type { GitAPI } from "@/lib/api/types";
import { hasFileVersionsDiff } from "@/lib/toolHelpers";

import { Button } from "./button";
import { cx, tokenTextClass } from "./class-names";
import { createTextDiffDataFromPatch, formatDiffTotals, isStagedStatusFile, isWorkingStatusFile, toNestedFileEntries } from "./diff-data";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { InlineDiffViewer } from "./inline-diff-viewer";
import type { DiffFindWordRequest, PierreDiffViewerHandle } from "./pierre-diff-viewer";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";
import { direction, getInlineStartSide, t, template } from "../lib/i18n";

export type NestedRepositoryChangesProps = {
  directory: string;
  revision: number;
  renderSideBySide: boolean;
  wrapLines: boolean;
  hideWhitespace: boolean;
  findKeyPrefix?: string;
  registerViewerRef?: (key: string, handle: PierreDiffViewerHandle | null) => void;
  onFindWordRequest?: (key: string, request: DiffFindWordRequest) => void;
  findReveal?: DiffFindReveal | null;
  git?: Pick<GitAPI, "getGitStatus" | "getGitFileDiff" | "getGitDiff">;
  runtimeKey?: () => string;
  unavailableReason?: (error: Error) => GitPathUnavailableReason | undefined;
  addProject?: (path: string) => Promise<{ id: string; path: string } | null>;
  openNewSessionDraft?: (options: { selectedProjectId: string; directoryOverride: string }) => void;
  initialExpandedPaths?: readonly string[];
  testID?: string;
};

type FileProps = NestedRepositoryChangesProps & { file: FileEntry };
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
const TITLE = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground";
const TEXT_BUTTON = "self-center text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-primary hover:underline";
const idFor = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;

function FileDiff(props: FileProps) {
  const result = signal<{ status: "loading" } | { status: "ready"; data: DiffData } | { status: "error"; message: string }>({ status: "loading" });
  const forceLarge = signal(false);
  const viewer = signal<PierreDiffViewerHandle | null>(null);
  const findKey = () => props.findKeyPrefix === undefined ? null : `${props.findKeyPrefix}${props.file.path}`;
  const staged = () => isStagedStatusFile(props.file) && !isWorkingStatusFile(props.file);
  effect(() => {
    const key = findKey();
    if (key !== null && props.findReveal?.key === key) forceLarge.set(true);
  });
  effect(() => {
    const key = findKey();
    const handle = viewer();
    const register = props.registerViewerRef;
    if (key === null || !handle || !register) return;
    untracked(() => register(key, handle));
    return () => untracked(() => register(key, null));
  });
  effect(() => {
    const { git, directory, file, revision, unavailableReason } = props;
    const runtimeKey = props.runtimeKey?.();
    const options = { path: file.path, staged: staged(), previousPath: file.previousPath };
    void revision;
    let live = true;
    const current = () => live && runtimeKey === props.runtimeKey?.();
    const request: Promise<DiffData> = !git?.getGitFileDiff || !git.getGitDiff
      ? Promise.reject(new Error(t("diffView.unavailable.missingTitle")))
      : hasFileVersionsDiff(file.path)
        ? git.getGitFileDiff(directory, options).then((next) => ({ original: next.original ?? "", modified: next.modified ?? "", isBinary: next.isBinary, submodule: next.submodule, contextMode: "full" }))
        : git.getGitDiff(directory, { ...options, contextLines: DEFAULT_CONTEXT_DIFF_LINES }).then((next) => ({ ...createTextDiffDataFromPatch(file.path, next.diff, "patch"), submodule: next.submodule }));
    void request.then((data) => { if (current()) result.set({ status: "ready", data }); }, (error) => {
      if (!current()) return;
      const reason = error instanceof Error ? unavailableReason?.(error) : undefined;
      const message = reason === "nested_repository" ? t("diffView.unavailable.nestedRepositoryTitle")
        : reason === "untracked_directory" ? t("diffView.unavailable.untrackedDirectoryTitle")
          : reason === "path_not_found" ? t("diffView.unavailable.missingTitle") : error instanceof Error ? error.message : String(error);
      result.set({ status: "error", message });
    });
    return () => { live = false; };
  });
  return () => {
    const loaded = result();
    if (loaded.status === "loading") return <View class={`flex-row items-center justify-center gap-2 px-4 py-4 ${META}`}><Spinner class="size-4" /><Text>{t("diffView.state.loadingDiff")}</Text></View>;
    if (loaded.status === "error") return <Text class={`px-4 py-4 text-center ${META}`}>{loaded.message}</Text>;
    const count = props.file.insertions + props.file.deletions;
    if (!forceLarge() && count > LARGE_DIFF_CHANGED_LINES) return (
      <View class="items-center gap-2 px-4 py-4">
        <Text class={META}>{t("diffView.state.largeDiff", { count })}</Text>
        <View testID={idFor(props.testID, "render-anyway")} class={TEXT_BUTTON} role="button" onPress={() => forceLarge.set(true)}><Text>{t("diffView.actions.renderAnyway")}</Text></View>
      </View>
    );
    const key = findKey();
    return <InlineDiffViewer filePath={props.file.path} diff={loaded.data} staged={staged()} renderSideBySide={props.renderSideBySide} wrapLines={props.wrapLines} hideWhitespace={props.hideWhitespace}
      viewerRef={viewer.set}
      onFindWordRequest={(request: DiffFindWordRequest) => { if (key !== null) props.onFindWordRequest?.(key, request); }} />;
  };
}

export function NestedRepositoryChanges(props: NestedRepositoryChangesProps) {
  const status = signal<{ kind: "loading" } | { kind: "ready"; files: readonly FileEntry[] } | { kind: "error"; message: string }>({ kind: "loading" });
  const retry = signal(0);
  const expanded = signal<ReadonlySet<string>>(new Set(untracked(() => props.initialExpandedPaths)));
  const part = (id: string) => idFor(props.testID, id);

  effect(() => {
    const { git, directory, revision } = props;
    const runtimeKey = props.runtimeKey?.();
    void revision;
    void retry();
    if (!git) return;
    let live = true;
    const current = () => live && runtimeKey === props.runtimeKey?.();
    void git.getGitStatus(directory, { fresh: true }).then((next) => {
      if (current()) status.set({ kind: "ready", files: toNestedFileEntries(next) });
    }, (error) => {
      if (current()) status.set({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    });
    return () => { live = false; };
  });
  effect(() => {
    const { findReveal, findKeyPrefix } = props;
    if (!findReveal || findKeyPrefix === undefined || !findReveal.key.startsWith(findKeyPrefix)) return;
    const path = findReveal.key.slice(findKeyPrefix.length);
    const previous = untracked(expanded);
    if (!previous.has(path)) expanded.set(new Set(previous).add(path));
  });
  const toggle = (path: string) => {
    const next = new Set(untracked(expanded));
    if (!next.delete(path)) next.add(path);
    expanded.set(next);
  };
  const openProject = async () => {
    const project = await props.addProject?.(props.directory);
    if (!project) { toast.error(t("diffView.nestedRepository.openFailed")); return; }
    props.openNewSessionDraft?.({ selectedProjectId: project.id, directoryOverride: project.path });
  };

  return () => {
    const loaded = status();
    return (
      <View testID={props.testID} class="flex-col gap-2 py-3">
        <View class="flex-row items-center gap-3 px-3">
          <View class="min-w-0 flex-1">
            <Text class={TITLE}>{t("diffView.unavailable.nestedRepositoryTitle")}</Text>
            <Text class={META}>{t("diffView.nestedRepository.description")}</Text>
          </View>
          <Tooltip content={t("contextTooltips.diff.openAsProject")} sideOffset={6} triggerClass="shrink-0">
            <Button testID={part("open-project")} size="sm" variant="outline" onPress={() => void openProject()} label={t("diffView.nestedRepository.openAsProject")} />
          </Tooltip>
        </View>
        {loaded.kind === "loading" ? <View class={`flex-row items-center justify-center gap-2 px-4 py-4 ${META}`}><Spinner class="size-4" /><Text>{t("diffView.nestedRepository.loading")}</Text></View> : null}
        {loaded.kind === "error" ? <View class="items-center gap-2 px-4 py-4">
          <Text class={TITLE}>{t("diffView.nestedRepository.loadFailed")}</Text>
          <Text class={`max-w-[32rem] text-center ${META}`}>{loaded.message}</Text>
          <View testID={part("retry")} role="button" class={TEXT_BUTTON} onPress={() => retry.set(untracked(retry) + 1)}><Text>{t("diffView.actions.retry")}</Text></View>
        </View> : null}
        {loaded.kind === "ready" && loaded.files.length === 0 ? <Text class={`px-3 ${META}`}>{t("diffView.nestedRepository.noChanges")}</Text> : null}
        {loaded.kind === "ready" && loaded.files.length > 0 ? <View class="flex-col">
          {loaded.files.map((file) => {
            const open = expanded().has(file.path);
            const descriptor = describeChange(file);
            const description = template(descriptor.descriptionKey);
            const rowID = part(`file-${file.path}`);
            return (
              <View>
                <View testID={rowID} role="button" accessibilityState={{ expanded: open }} onPress={() => toggle(file.path)}
                  tooltip={<TooltipContent><Text>{file.path}</Text></TooltipContent>}
                  class="w-full flex-row items-center gap-2 px-3 py-1 text-start text-foreground/80 transition-colors hover:text-foreground">
                  <Icon name={open ? "arrow-down-s" : "arrow-right-s"} class="size-4 text-muted-foreground" />
                  <Text class={cx("w-4 shrink-0 text-center text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold uppercase", tokenTextClass(descriptor.color))} accessibilityLabel={description} tooltip={<TooltipContent><Text>{description}</Text></TooltipContent>}>{descriptor.code}</Text>
                  <FileTypeIcon filePath={file.path} class="size-3.5 shrink-0" />
                  <Text class="min-w-0 flex-1 truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" style={{ writingDirection: "auto", textAlign: getInlineStartSide(direction()) }}>{file.path}</Text>
                  {formatDiffTotals(file.insertions, file.deletions)}
                </View>
                {open ? <FileDiff {...props} file={file} testID={rowID} /> : null}
              </View>
            );
          })}
        </View> : null}
      </View>
    );
  };
}
