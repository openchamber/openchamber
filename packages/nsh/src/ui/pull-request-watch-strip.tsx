import { Image, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import { usePrWatchStore } from "@/sync/pr-watch";
import type { PrWatch } from "@/sync/pr-watch";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type PullRequestWatchStripProps = {
  sessionId: string | null;
  changeRequestTermOfUrl?: (url: string) => ChangeRequestTerm;
  stopPrWatch?: (sessionId: string, url?: string) => Promise<void>;
  defaultExpanded?: boolean;
  testID?: string;
};

const STATUS_LABEL = {
  pending: "chat.prWatch.status.pending",
  passed: "chat.prWatch.status.passed",
  failed: "chat.prWatch.status.failed",
  waking: "chat.prWatch.status.waking",
  open: null,
  unknown: null,
} as const satisfies Record<PrWatch["status"], string | null>;

const NO_WATCHES: readonly PrWatch[] = [];
const ROW = `flex-row min-w-0 items-center gap-2 ps-3 pe-1.5 h-8 max-[1025px]:pointer-coarse:h-10`;
const BUTTON_COLOR = `text-muted-foreground hover:bg-transparent hover:text-foreground ${FOCUS_FILL}`;
const STOP_BUTTON = `${BUTTON_COLOR} max-[1025px]:pointer-coarse:min-h-9`;

function StopButton(props: { all?: boolean; testID?: string; disabled: boolean; onPress: () => void }) {
  return (
    <Tooltip
      testID={props.testID && `${props.testID}-tooltip`}
      triggerClass="shrink-0"
      side="top"
      sideOffset={6}
      disabled={props.disabled}
      content={<Text>{t(props.all ? "contextTooltips.chat.prWatchStopAll" : "contextTooltips.chat.prWatchStop")}</Text>}
    >
      <Button
        testID={props.testID}
        variant="ghost"
        size="sm"
        class={STOP_BUTTON}
        disabled={props.disabled}
        onPress={props.onPress}
        label={t(props.all ? "chat.prWatch.actions.stopAll" : "chat.prWatch.actions.stop")}
      />
    </Tooltip>
  );
}

function WatchRow(props: { watch: PrWatch; term: ChangeRequestTerm; testID?: string; disabled: boolean; onStop: (url: string) => void }) {
  const status = () => {
    const key = STATUS_LABEL[props.watch.status];
    return key ? ` · ${t(key)}` : null;
  };
  return (
    <View testID={props.testID} class={ROW}>
      <Image src={icons["git-pull-request"]} accessibilityElementsHidden class="size-3.5 shrink-0 tint-current text-muted-foreground" />
      <Text
        testID={props.testID && `${props.testID}-label`}
        class="min-w-0 flex-1 truncate text-start text-sm text-foreground"
        tooltip={props.watch.title ? (
          <TooltipContent testID={props.testID && `${props.testID}-title-tooltip`}>
            <Text class="max-w-80">{props.watch.title}</Text>
          </TooltipContent>
        ) : undefined}
      >
        {t(changeRequestCopy("chat.prWatch.title", props.term), { number: props.watch.number })}
        <Text class="text-muted-foreground">{status()}</Text>
      </Text>
      <StopButton testID={props.testID && `${props.testID}-stop`} disabled={props.disabled} onPress={() => props.onStop(props.watch.url)} />
    </View>
  );
}

export function PullRequestWatchStrip(props: PullRequestWatchStripProps) {
  const watches = select(usePrWatchStore, (state) => (props.sessionId ? state.bySession.get(props.sessionId) : undefined) ?? NO_WATCHES);
  const expanded = signal(props.defaultExpanded ?? false);
  const list = signal<ViewRef | null>(null);
  const termOf = (url: string) => props.changeRequestTermOfUrl?.(url) ?? "pullRequest";
  const countLabel = () => {
    const entries = watches();
    const firstTerm = entries[0] ? termOf(entries[0].url) : "pullRequest";
    const term = entries.every((watch) => termOf(watch.url) === firstTerm) ? firstTerm : "change";
    return t(changeRequestCopy("chat.prWatch.count", term), { count: entries.length });
  };
  const stop = async (url?: string) => {
    const { sessionId, stopPrWatch } = props;
    if (!sessionId || !stopPrWatch) return;
    try {
      await stopPrWatch(sessionId, url);
    } catch (error) {
      console.warn("[pr-watch] failed to stop watching", error);
      toast.error(t("chat.prWatch.toast.stopFailed"));
    }
  };
  const id = (part: string) => props.testID && `${props.testID}-${part}`;

  return (
    <If when={watches().length > 0}>
      <View testID={props.testID} class="min-w-0 border-b border-oc-edge" accessibilityLiveRegion="polite">
        <If when={watches().length > 1}>
          <View testID={id("summary")} class={ROW}>
            <Tooltip
              testID={id("toggle-tooltip")}
              triggerClass="min-w-0 flex-1"
              side="top"
              sideOffset={6}
              content={<Text>{t(expanded() ? "contextTooltips.chat.prWatchesHide" : "contextTooltips.chat.prWatchesShow")}</Text>}
            >
              <TooltipPressable
                testID={id("toggle")}
                role="button"
                accessibilityLabel={countLabel()}
                accessibilityState={{ expanded: expanded() }}
                accessibilityControls={expanded() ? list() : null}
                onPress={() => expanded.update((value) => !value)}
                class={`w-full min-w-0 flex-row items-center gap-2 rounded-[7px] text-sm font-normal ${BUTTON_COLOR} h-7 max-[1025px]:pointer-coarse:h-9`}
              >
                <Image src={icons["git-pull-request"]} accessibilityElementsHidden class="size-3.5 shrink-0 tint-current" />
                <Text class="min-w-0 flex-1 truncate text-start">{countLabel()}</Text>
                <Image src={icons[expanded() ? "arrow-up-s" : "arrow-down-s"]} accessibilityElementsHidden class="size-4 shrink-0 tint-current" />
              </TooltipPressable>
            </Tooltip>
            <StopButton all testID={id("stop-all")} disabled={!props.stopPrWatch} onPress={() => void stop()} />
          </View>
        </If>
        <If when={watches().length === 1 || expanded()}>
          <View ref={list.set}>
            <Each of={watches()} key={(watch: PrWatch) => watch.url}>
              {(watch, index) => (
                <WatchRow
                  testID={id(`row-${index()}`)}
                  watch={watch()}
                  term={termOf(watch().url)}
                  disabled={!props.stopPrWatch}
                  onStop={(url) => void stop(url)}
                />
              )}
            </Each>
          </View>
        </If>
      </View>
    </If>
  );
}
