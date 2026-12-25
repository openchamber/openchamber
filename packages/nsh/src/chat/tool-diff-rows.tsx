import { computed, effect, signal, View } from "nsh";
import type { JSX } from "nsh";
import { PatchDiff, ToolDiff, Transcript as NativeTranscript } from "openchamber-native";

import { extractFirstChangedLineFromDiff, getDiffPatchEntries } from "@/components/chat/message/parts/toolDiffUtils";
import { getRelativePath } from "@/components/chat/message/parts/toolRow/toolPaths";
import { directoryKeyOn, locationOf } from "@/lib/locations/location";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "../ui/button";
import { DiffViewToggle, type DiffViewMode } from "../ui/diff-view-toggle";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { Icon, type IconName } from "../ui/icon";
import { Tooltip } from "../ui/tooltip";
import { renderPathLikeGitChanges } from "../ui/tool-path-rendering";
import { CHAT_LINE_HEIGHT, PlainDiffFallback } from "../ui/plain-diff-fallback";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";

type ToolDiffFile = ReturnType<typeof NativeTranscript.diffFiles>[number];
export type ToolDiffEntry = ToolDiffFile & { id: string; title?: string; patch?: string; text?: boolean };

export function toolDiffEntries(files: ToolDiffFile[]): ToolDiffEntry[] {
  return files.flatMap((file) => {
    if (!file.loose) return [{ ...file, id: `${file.index}` }];
    const unnamed = `File ${file.index + 1}`;
    const stored = { files: [{ patch: file.loose, relativePath: file.path || unnamed }] };
    return getDiffPatchEntries(stored, undefined, (path) => path).map((entry, part) => ({
      ...file,
      id: `${file.index}-${part}`,
      path: file.path || (entry.title === unnamed ? "" : entry.title),
      title: entry.title,
      line: extractFirstChangedLineFromDiff(entry.patch) ?? file.line,
      patch: entry.patch,
      text: entry.renderMode === "text",
    }));
  });
}

export function useToolDiffMode() {
  const preferredMode = computed<DiffViewMode>(() =>
    useUIStore((state) => state.diffLayoutPreference) === "side-by-side" ? "side-by-side" : "unified");
  const mode = signal(preferredMode());
  effect(() => { mode.set(preferredMode()); });
  return mode;
}

export function ToolDiffActions(props: {
  partId: string;
  file?: ToolDiffEntry;
  directory: string;
  filePanelDirectory?: string;
  mode: DiffViewMode;
  onModeChange: (mode: DiffViewMode) => void;
  onInspect?: () => void;
}) {
  const mobileActions = useMobileAppActions();
  const workspace = () => locationOf(props.directory);
  const absolute = () => toAbsoluteFilePath(workspace().path, props.file?.path ?? "");
  const panelDirectory = () => props.filePanelDirectory || props.directory;
  const openFile = () => {
    const ui = useUIStore.getState();
    const path = directoryKeyOn(workspace(), absolute());
    ui.openContextFileAtLine(panelDirectory(), path, props.file?.line || 1, 1);
    mobileActions()?.openFiles();
  };
  const openDiff = () => {
    const ui = useUIStore.getState();
    const relative = getRelativePath(absolute(), workspace().path);
    if (!ui.isMobile) ui.openContextDiff(panelDirectory(), relative);
    ui.navigateToDiff(relative, false, "working");
  };
  const action = (label: string, icon: IconName, onPress: () => void) => (
    <Tooltip content={label}>
      <Button variant="ghost" size="icon" class="size-6 shrink-0 text-muted-foreground hover:text-foreground"
        accessibilityLabel={label} onPress={() => { props.onInspect?.(); onPress(); }}>
        <Icon name={icon} class="size-3.5" />
      </Button>
    </Tooltip>
  );
  return (
    <>
      <If when={!props.file?.text}>
        <DiffViewToggle testID={`tool-diff-${props.partId}-${props.file?.index ?? 0}-mode`}
          mode={props.mode} onModeChange={(mode) => { props.onInspect?.(); props.onModeChange(mode); }} iconClassName="size-3.5" />
      </If>
      <If when={Boolean(props.directory && props.file?.path)}>
        <If when={!props.file?.deleted}>
          {action(t("chat.toolPart.openFileAtFirstChange"), "file-edit", openFile)}
        </If>
        {action(t("chat.toolPart.openFileDiff"), "git-pull-request", openDiff)}
      </If>
    </>
  );
}

function DiffScroll(props: { children: JSX.Element }) {
  return <View class="-me-1.5"><ToolScrollableSection>{props.children}</ToolScrollableSection></View>;
}

function EntryDiff(props: { partId: string; entry: ToolDiffEntry; mode: DiffViewMode }) {
  const split = () => props.mode === "side-by-side";
  return (
    <If when={props.entry.patch} else={<ToolDiff partId={props.partId} fileIndex={props.entry.index} split={split()} />}>
      {(patch) => (
        <If when={props.entry.text} else={<PatchDiff patch={patch()} split={split()} />}>
          <PlainDiffFallback diff={patch()} lineHeight={CHAT_LINE_HEIGHT} />
        </If>
      )}
    </If>
  );
}

export function ApplyPatchBody(props: { partId: string; directory: string; filePanelDirectory?: string; entries: ToolDiffEntry[]; onInspect?: () => void }) {
  const mode = useToolDiffMode();
  return (
    <DiffScroll>
      <View class="min-w-0 gap-3">
        <Each of={props.entries} key={(entry) => entry.id}>
          {(entry) => {
            const workspace = () => locationOf(props.directory);
            const relative = () => {
              const name = entry().title ?? entry().path;
              return name ? getRelativePath(toAbsoluteFilePath(workspace().path, name), workspace().path) : `File ${entry().index + 1}`;
            };
            return (
              <View class="min-w-0">
                <View class="mb-1 min-h-8 min-w-0 flex-row items-center gap-1 py-1">
                  {renderPathLikeGitChanges(relative())}
                  <ToolDiffActions partId={props.partId} file={entry()} directory={props.directory}
                    filePanelDirectory={props.filePanelDirectory} mode={mode()} onModeChange={mode.set} onInspect={props.onInspect} />
                </View>
                <EntryDiff partId={props.partId} entry={entry()} mode={mode()} />
              </View>
            );
          }}
        </Each>
      </View>
    </DiffScroll>
  );
}

export function ToolDiffBody(props: { partId: string; entry?: ToolDiffEntry; mode: DiffViewMode }) {
  return (
    <DiffScroll>
      <If when={props.entry}>
        {(entry) => <EntryDiff partId={props.partId} entry={entry()} mode={props.mode} />}
      </If>
    </DiffScroll>
  );
}
