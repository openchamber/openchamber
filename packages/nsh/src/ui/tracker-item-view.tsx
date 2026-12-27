import { effect, signal, Text, untracked, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { openUrl } from "../host/open-url";
import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button } from "./button";
import { boardChecksDialog, BoardPreview } from "./source-board-view";
import type { BoardPreviewSource } from "./source-board-view";

export type TrackerItemRead =
  | { kind: "loading" }
  | { kind: "unavailable"; shouldFallBack?: boolean }
  | { kind: "failed"; message?: string; retry: () => void; shouldFallBack?: boolean }
  | { kind: "item"; source: BoardPreviewSource };

export type TrackerItemViewProps = {
  url: string;
  panelDirectory: string;
  tabId: string;
  read?: TrackerItemRead;
  requested?: () => boolean;
  settleRequest?: () => void;
  openExternal?: (url: string) => void;
  testID?: string;
};

const loading = { kind: "loading" } as const;
const noop = () => {};

function Status(props: { text: string; action?: string; onPress?: () => void; testID?: string }) {
  return (
    <View class="h-full min-h-0 items-center justify-center gap-3 p-6 text-muted-foreground">
      <Text testID={props.testID ? `${props.testID}-message` : undefined} class="text-center text-[12.5px] leading-[18px]">{props.text}</Text>
      {props.action ? <Button testID={props.testID ? `${props.testID}-action` : undefined} label={props.action} size="sm" variant="outline" onPress={props.onPress} /> : null}
    </View>
  );
}

const openHttp = (url: string) => {
  if (!URL.canParse(url)) return;
  const parsed = new URL(url);
  if (parsed.protocol === "https:" || parsed.protocol === "http:") void openUrl(parsed.href);
};

function Item(props: { source: BoardPreviewSource; testID?: string }) {
  const checksOpen = signal(false);
  const checks = boardChecksDialog(() => props.source, checksOpen, checksOpen.set);
  return (
    <>
      <BoardPreview board={{ testID: props.testID }} active={props.source} mobile={false} onOpenChecks={() => checksOpen.set(true)} onStartWorktree={noop} />
      {checks()}
    </>
  );
}

export function TrackerItemView(props: TrackerItemViewProps) {
  const read = () => props.read ?? loading;
  const open = () => (props.openExternal ?? openHttp)(props.url);
  const shown = memo(() => {
    const current = read();
    return current.kind === "item" ? current.source : null;
  });
  const items = memo(() => {
    const source = shown();
    return source ? [source] : [];
  });
  const ready = memo(() => shown() !== null);
  const unavailable = memo(() => {
    const current = read();
    return (current.kind === "unavailable" || current.kind === "failed") && current.shouldFallBack === true;
  });
  effect(() => {
    if (ready()) untracked(() => props.settleRequest?.());
  });
  effect(() => {
    if (!unavailable()) return;
    untracked(() => {
      if (!props.requested?.()) return;
      open();
      useUIStore.getState().closeContextPanelTab(props.panelDirectory, props.tabId);
    });
  });
  const status = () => {
    const current = read();
    switch (current.kind) {
      case "item": return null;
      case "loading": return <Status testID={props.testID} text={t("common.loading")} />;
      case "failed": return <Status testID={props.testID} text={current.message || t("contextPanel.tracker.loadFailed")} action={t("references.picker.actions.retry")} onPress={current.retry} />;
      case "unavailable": return <Status testID={props.testID} text={t("contextPanel.tracker.unavailable")} action={t("contextPanel.preview.actions.openExternal")} onPress={open} />;
    }
  };
  return (
    <View testID={props.testID} class="h-full min-h-0">
      <Each of={items()} key={(source) => source.browser.previewKey ?? ""}>{(source) => <Item source={source()} testID={props.testID} />}</Each>
      {status()}
    </View>
  );
}
