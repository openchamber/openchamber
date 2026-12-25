import { effect, Image, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import { getFileExtension, getImageMimeType, isImageFile, looksLikeBinaryText } from "@/lib/toolHelpers";

import { unzipArchive, type UnzipArchive } from "../lib/zip-archive";
import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { BinaryArtifact } from "./binary-artifact";
import { Button } from "./button";
import { ContentLoadingState, ContentState } from "./content-state";
import { FileTypeIcon } from "./file-type-icon";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { TooltipContent, TooltipView } from "./tooltip";

const MAX_ENTRY_BYTES = 25 * 1024 * 1024;
const MAX_TEXT_CHARS = 2_000_000;

type Entry = { name: string; size: number };
type Opened = { entry: Entry; kind: "text"; text: string } | { entry: Entry; kind: "image"; url: string } | { entry: Entry; kind: "binary"; url: string };
type ArchiveState = { status: "loading" } | { status: "failed" } | { status: "ready"; data: Uint8Array; entries: Entry[] };



const compareText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);

const byName = (left: Entry, right: Entry) => compareText(left.name.toLowerCase(), right.name.toLowerCase()) || compareText(left.name, right.name);

const listArchive = async (unzip: UnzipArchive, data: Uint8Array): Promise<Entry[]> => {
  const entries: Entry[] = [];
  await unzip(data, (info) => {
    if (!info.name.endsWith("/")) entries.push({ name: info.name, size: info.originalSize });
    return false;
  });
  return entries.sort(byName);
};

const readEntry = async (unzip: UnzipArchive, data: Uint8Array, entry: Entry): Promise<Opened> => {
  const bytes = (await unzip(data, (info) => info.name === entry.name))[entry.name];
  const blob = (type: string) => URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
  if (isImageFile(entry.name) && getFileExtension(entry.name) !== "svg") return { entry, kind: "image", url: blob(getImageMimeType(entry.name)) };
  const text = new TextDecoder().decode(bytes.subarray(0, MAX_TEXT_CHARS));
  return looksLikeBinaryText(text) ? { entry, kind: "binary", url: blob("application/octet-stream") } : { entry, kind: "text", text };
};

export type ArchiveArtifactProps = {
  name: string;
  path: string;
  sizeBytes: number | null;
  loadBytes: (path: string, signal: AbortSignal) => Promise<Uint8Array<ArrayBuffer>>;
  actions?: JSX.Element;
  downloadEntry?: (fileName: string, url: string) => void;
  unzip?: UnzipArchive;
  testID?: string;
};

export function ArchiveArtifact(props: ArchiveArtifactProps) {
  const state = signal<ArchiveState>({ status: "loading" });
  const opened = signal<Opened | null>(null);
  const tooLarge = signal(false);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const unzip = () => props.unzip ?? unzipArchive;

  effect(() => {
    const path = props.path;
    const loadBytes = props.loadBytes;
    const controller = new AbortController();
    untracked(() => {
      void loadBytes(path, controller.signal)
        .then(async (data) => state.set({ status: "ready", data, entries: await listArchive(unzip(), data) }))
        .catch(() => {
          if (!controller.signal.aborted) state.set({ status: "failed" });
        });
    });
    return () => controller.abort();
  });

  effect(() => {
    const current = opened();
    return () => {
      if (current && current.kind !== "text") URL.revokeObjectURL(current.url);
    };
  });

  const open = async (data: Uint8Array, entry: Entry) => {
    tooLarge.set(entry.size > MAX_ENTRY_BYTES);
    if (entry.size > MAX_ENTRY_BYTES) {
      opened.set(null);
      return;
    }
    try {
      opened.set(await readEntry(unzip(), data, entry));
    } catch {
      tooLarge.set(true);
    }
  };

  const body = (current: Opened | null, data: Uint8Array, entries: Entry[]) => {
    if (!current) {
      return (
        <View role="list" class="p-1">
          {entries.map((entry, index) => (
            <View
              testID={id(`entry-${index}`)}
              role="button"
              accessibilityLabel={entry.name}
              class="w-full min-w-0 flex-row items-center gap-2 rounded px-2 py-1 text-start hover:bg-interactive-hover"
              onPress={() => void open(data, entry)}
            >
              <FileTypeIcon filePath={entry.name} class="size-4 shrink-0" />
              <Text class="min-w-0 flex-1 truncate text-[16px] leading-[24px]">{entry.name}</Text>
              <Text class="shrink-0 text-[12.5px] leading-[18px] text-muted-foreground">{formatArtifactSize(entry.size)}</Text>
            </View>
          ))}
        </View>
      );
    }
    if (current.kind === "text") {
      return (
        <Text testID={id("text")} class="whitespace-pre-wrap p-3 font-mono text-[12.5px] leading-[18px] text-foreground" style={{ direction: "ltr" }}>
          {current.text}
        </Text>
      );
    }
    if (current.kind === "image") {
      return <Image src={current.url} accessibilityLabel={current.entry.name} class="m-3 max-w-full" />;
    }
    return (
      <ContentState
        title={current.entry.name}
        actions={(
          <TooltipView tooltip={<TooltipContent><Text>{t("contextTooltips.files.downloadCopy")}</Text></TooltipContent>}>
            <Button
              variant="outline"
              size="sm"
              label={t("filesView.editor.saveFile")}
              onPress={() => props.downloadEntry?.(current.entry.name.split("/").pop() ?? current.entry.name, current.url)}
            />
          </TooltipView>
        )}
      />
    );
  };

  return () => {
    const current = state();
    if (current.status === "loading") return <ContentLoadingState testID={props.testID} label={t("filesView.artifact.state.loading")} />;
    if (current.status === "failed") {
      return (
        <BinaryArtifact
          testID={props.testID}
          name={props.name}
          path={props.path}
          sizeBytes={props.sizeBytes}
          download={props.actions}
          description={t("filesView.artifact.archive.unreadable")}
        />
      );
    }
    const { data, entries } = current;
    return (
      <View testID={props.testID} class="h-full min-h-0">
        <ArtifactMetaBar
          items={[t("filesView.artifact.archive.files", { count: entries.length }), formatArtifactSize(props.sizeBytes), opened()?.entry.name ?? ""]}
          actions={opened() ? (
            <TooltipView tooltip={<TooltipContent><Text>{t("filesView.artifact.archive.back")}</Text></TooltipContent>}>
              <Button
                testID={id("back")}
                variant="ghost"
                size="sm"
                accessibilityLabel={t("filesView.artifact.archive.back")}
                onPress={() => opened.set(null)}
              >
                <Icon name="arrow-left" class="size-4" />
              </Button>
            </TooltipView>
          ) : props.actions}
        />
        {() => (tooLarge() ? (
          <Text class="p-3 text-muted-foreground">{t("filesView.artifact.archive.entryTooLarge")}</Text>
        ) : null)}
        <ScrollableOverlay outerClass="min-h-0 flex-1">
          {() => body(opened(), data, entries)}
        </ScrollableOverlay>
      </View>
    );
  };
}
