import { computed, effect, platform, signal, Text, untracked, View } from "nsh";
import type { ViewRef } from "nsh";

import { timerMinutesLeft, waitOrigin, waitSubject } from "@/components/chat/waitPresentation";
import { useExtensionWaitsStore } from "@/sync/extension-waits";
import type { ExtensionWait } from "@/sync/extension-waits";
import { stopExtensionWaits } from "@/sync/extension-waits-sync";
import { t, translate } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { ClockPaused, clockStep } from "./clock";
import { Icon } from "./icon";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

export type ExtensionWaitStripProps = {
  sessionId: string | null;
  stopExtensionWaits?: (sessionId: string, waitId?: string) => Promise<void>;
  now?: number;
  testID?: string;
};

const NO_WAITS: readonly ExtensionWait[] = [];
const MINUTE_MS = 60_000;
const touch = platform.idiom === "phone" || platform.idiom === "pad";
const ROW = cx("min-w-0 flex-row items-center gap-2 ps-3 pe-1.5", "h-8 max-[1025px]:pointer-coarse:h-10");

type WaitRow = { id: string; wait: ExtensionWait | null };

const isRunningTimer = (wait: ExtensionWait | undefined) => wait?.source === "timer" && wait.status === "waiting";

function WaitText(props: { wait: ExtensionWait; now: number; more?: number }) {
  const title = () => [waitSubject(props.wait, translate), waitOrigin(props.wait)].filter(Boolean).join(" · ");
  const details = () => {
    const minutes = props.wait.status === "waiting" ? timerMinutesLeft(props.wait, props.now) : undefined;
    return [
      waitOrigin(props.wait),
      minutes === undefined ? undefined : t("chat.waits.remaining", { minutes }),
      props.wait.status === "waking" ? t("chat.extensionWait.status.waking") : undefined,
      props.more ? `+${props.more}` : undefined,
    ].filter(Boolean).join(" · ");
  };
  return (
    <Text
      class="min-w-0 flex-1 truncate text-start text-[14px] leading-[20px] font-normal text-foreground"
      tooltip={<TooltipContent><Text>{title()}</Text></TooltipContent>}
    >
      {t("chat.extensionWait.title", { title: waitSubject(props.wait, translate) })}
      {details() ? <Text class="text-muted-foreground">{` · ${details()}`}</Text> : null}
    </Text>
  );
}

export function ExtensionWaitStrip(props: ExtensionWaitStripProps) {
  const waits = select(useExtensionWaitsStore, ({ bySession }) =>
    props.sessionId ? bySession.get(props.sessionId) ?? NO_WAITS : NO_WAITS,
  );
  const shown = memo(() => waits().find((wait) => wait.status === "waking") ?? waits()[0]);
  const others = memo(() => Math.max(0, waits().length - 1));
  const openFor = signal<string | null>(null);
  const expanded = memo(() => props.sessionId !== null && openFor() === props.sessionId && others() > 0);
  const held = signal<readonly string[] | null>(null);
  const list = signal<ViewRef | null>(null);
  effect(() => {
    if (!expanded()) {
      openFor.set(null);
      held.set(null);
      return;
    }
    const ids = waits().map((wait) => wait.waitId);
    const kept = untracked(held);
    const arrived = kept === null ? [] : ids.filter((id) => !kept.includes(id)).reverse();
    if (kept !== null && arrived.length > 0) held.set([...arrived, ...kept]);
  });
  const rows = computed((): WaitRow[] => {
    const byId = new Map(waits().map((wait) => [wait.waitId, wait]));
    return (held() ?? [...byId.keys()]).map((id) => ({ id, wait: byId.get(id) ?? null }));
  });

  const paused = ClockPaused();
  const ticking = () => props.now === undefined && !paused && (isRunningTimer(shown()) || (expanded() && waits().some(isRunningTimer)));
  const step = clockStep(ticking, "second");
  const clock = signal(Date.now());
  effect(() => {
    if (!ticking()) return;
    step();
    const next = Date.now();
    clock.update((current) => Math.floor(current / MINUTE_MS) === Math.floor(next / MINUTE_MS) ? current : next);
  });
  const now = () => props.now ?? clock();

  const stop = async (waitId?: string) => {
    const sessionId = untracked(shown)?.sessionID;
    if (!sessionId) return;
    try {
      await (props.stopExtensionWaits ?? stopExtensionWaits)(sessionId, waitId);
    } catch (error) {
      console.warn("[extension-waits] failed to stop waiting", error);
      toast.error(t("chat.extensionWait.toast.stopFailed"));
    }
  };
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const stopButton = (button: { testID?: string; label: () => string; onPress: () => void }) => (
    <Button
      testID={button.testID}
      variant="ghost"
      size="sm"
      onPress={button.onPress}
      class={cx("shrink-0 text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-interactive-hover", "max-[1025px]:pointer-coarse:min-h-9")}
      label={button.label()}
    />
  );
  const timerIcon = () => <Icon name="timer" accessibilityElementsHidden class="size-3.5 shrink-0 text-muted-foreground" />;

  return (
    <If when={shown()}>
      {(current) => (
        <View testID={props.testID} class="border-b border-oc-edge" role="group" accessibilityLiveRegion="polite">
          <If when={expanded()}>
            <View
              testID={part("list")}
              ref={(ref) => list.set(ref)}
              onMouseEnter={() => { if (!touch) held.set(untracked(waits).map((wait) => wait.waitId)); }}
              onMouseLeave={() => held.set(null)}
            >
              <Each of={rows()} key={(row: WaitRow) => row.id}>
                {(row) => (
                  <View class={ROW}>
                    <If when={row().wait}>
                      {(wait) => (
                        <>
                          {timerIcon()}
                          <WaitText wait={wait()} now={now()} />
                          {stopButton({
                            testID: part(`stop-${untracked(row).id}`),
                            label: () => t("chat.extensionWait.actions.stop"),
                            onPress: () => void stop(untracked(row).id),
                          })}
                        </>
                      )}
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </If>
          <View class={ROW}>
            <If
              when={others() > 0}
              else={<>{timerIcon()}<WaitText wait={current()} now={now()} /></>}
            >
              <View
                testID={part("toggle")}
                role="button"
                focusable
                accessibilityState={{ expanded: expanded() }}
                accessibilityControls={expanded() ? list() : null}
                class="min-h-7 min-w-0 flex-1 flex-row items-center gap-2 rounded-[7px] text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
                onPress={() => openFor.set(untracked(expanded) ? null : props.sessionId)}
              >
                <Icon name="timer" accessibilityElementsHidden class="size-3.5 shrink-0" />
                <WaitText wait={current()} now={now()} more={others()} />
                <Icon name={expanded() ? "arrow-down-s" : "arrow-up-s"} accessibilityElementsHidden class="size-4 shrink-0" />
              </View>
            </If>
            <Each of={[others() > 0 ? "all" : current().waitId]}>
              {() => stopButton({
                testID: part("stop"),
                label: () => t(others() > 0 ? "chat.extensionWait.actions.stopAll" : "chat.extensionWait.actions.stop"),
                onPress: () => void stop(untracked(others) > 0 ? undefined : untracked(shown)?.waitId),
              })}
            </Each>
          </View>
        </View>
      )}
    </If>
  );
}
