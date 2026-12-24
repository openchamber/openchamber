import { GUEST_BLOCK_HEIGHT_DEFAULT, GUEST_BLOCK_HEIGHT_MAX } from "@openchamber/sdk";
import type { GuestBlockCall } from "@openchamber/sdk";
import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { ExtensionBlock } from "@/components/chat/uiBlocks/catalog";
import { pluginModeFromId } from "@/lib/surfaces/modes";
import type { PluginContextPanelMode } from "@/lib/surfaces/modes";
import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { ErrorBoundary } from "./error-boundary/error-boundary";

export type ExtensionBlockPaneProps = {
  mode: PluginContextPanelMode;
  guestId: string;
  nodeId: string | null;
  surface: "block";
  block: { call: GuestBlockCall; entry: string; answer: (text: string) => Promise<void> };
  onResize: (height: number) => void;
};

export type ExtensionBlockFrameProps = {
  block: ExtensionBlock;
  args: Record<string, string>;
  complete: boolean;
  answered: string | null;
  answer: (name: string, text: string) => Promise<void>;
  onScreen?: boolean;
  renderBlockPane?: (props: ExtensionBlockPaneProps) => JSX.Element;
  nested?: boolean;
  testID?: string;
};

const rememberedHeights = new Map<string, number>();
const clampHeight = (height: number) => Math.min(GUEST_BLOCK_HEIGHT_MAX, Math.max(24, Math.round(height)));

function remember(key: string, height: number) {
  rememberedHeights.delete(key);
  rememberedHeights.set(key, height);
  if (rememberedHeights.size > 500) {
    const oldest = rememberedHeights.keys().next();
    if (!oldest.done) rememberedHeights.delete(oldest.value);
  }
}

function BlockUnavailable(props: { testID?: string }) {
  return (
    <View testID={props.testID} class="px-3 py-2">
      <Text class="text-start text-[12.5px] leading-[18px] text-muted-foreground">
        {t("contextPanel.plugin.blockLoadFailed")}
      </Text>
    </View>
  );
}

export function ExtensionBlockFrame(props: ExtensionBlockFrameProps) {
  const heightKey = computed(() => JSON.stringify([props.block.nodeId, props.block.guestId, props.block.name, props.args]));
  const height = signal(rememberedHeights.get(heightKey()) ?? clampHeight(props.block.height ?? GUEST_BLOCK_HEIGHT_DEFAULT));
  const hasBeenOnScreen = signal(props.onScreen ?? true);
  effect(() => {
    if (props.onScreen ?? true) hasBeenOnScreen.set(true);
  });

  const onResize = (next: number) => {
    const clamped = clampHeight(next);
    remember(heightKey(), clamped);
    height.set(clamped);
  };
  const call = computed<GuestBlockCall>(() => ({ name: props.block.name, args: props.args, answered: props.answered }));
  const pane = computed(() => ({
    call: call(),
    entry: props.block.entry,
    answer: (text: string) => props.answer(props.block.name, text),
  }));
  const shown = memo(() => props.complete && hasBeenOnScreen());
  const renderer = memo(() => ({ Pane: props.renderBlockPane }), (a, b) => a.Pane === b.Pane);
  const unavailable = () => <BlockUnavailable testID={props.testID ? `${props.testID}-unavailable` : undefined} />;

  return (
    <View
      testID={props.testID}
      class={`w-full shrink-0 overflow-hidden rounded-xl ${props.nested ? "bg-tile-inset" : "bg-oc-tile"}`}
      style={{ height: height(), padding: 0 }}
    >
      {shown() ? (
        <ErrorBoundary fallback={unavailable()}>
          {() => {
            const { Pane } = renderer();
            const { guestId, nodeId } = untracked(() => props.block);
            return Pane
              ? <Pane mode={pluginModeFromId(guestId)} guestId={guestId} nodeId={nodeId ?? null} surface="block" block={pane()} onResize={onResize} />
              : unavailable();
          }}
        </ErrorBoundary>
      ) : null}
    </View>
  );
}
