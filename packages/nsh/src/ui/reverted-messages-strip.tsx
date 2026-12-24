import { platform, signal, Text, View, windowSize } from "nsh";
import type { ViewRef } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Icon } from "./icon";
import { longPressTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";

type RevertedMessage = { id: string; text?: string };

export type RevertedMessagesStripProps = {
  sessionId: string | null;
  directory?: string;
  revertMessageID?: string;
  items?: readonly RevertedMessage[];
  takenBack?: boolean;
  clearStagedRevert?: (sessionId: string) => Promise<void>;
  restoring?: boolean;
  defaultExpanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  testID?: string;
};

const EMPTY: readonly RevertedMessage[] = [];
const touch = platform.idiom === "phone" || platform.idiom === "pad";
const rowHeight = () => (touch && windowSize().width <= 1024 ? 40 : 32);
const ROW = `flex-row min-w-0 items-center gap-2 ps-3 pe-1.5 h-8 max-[1025px]:pointer-coarse:h-10`;
const PREVIEW = "min-w-0 flex-1 truncate text-sm text-muted-foreground";

export function RevertedMessagesStrip(props: RevertedMessagesStripProps) {
  const items = () => props.items ?? EMPTY;
  const key = () => `${props.revertMessageID}:${items()[0]?.id}`;
  const expandedFor = signal<string | null>(props.defaultExpanded ? key() : null);
  const expanded = () => expandedFor() === key();
  const list = signal<ViewRef | null>(null);
  const pending = signal(false);
  const restoring = () => pending() || props.restoring === true;
  const single = () => items().length === 1;
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const restoreLabel = () => t(single() ? "chat.revertPopover.restore" : "chat.revertPopover.restoreAll");
  const disclosureLabel = () => t("chat.revertPopover.staged", { count: items().length });
  const preview = (item: RevertedMessage | undefined) => item?.text || t("chat.revertPopover.noTextContent");
  const touchHint = longPressTooltip();
  const disclosureTip = signal(false);
  const restoreTip = signal(false);
  const closeTips = () => {
    disclosureTip.set(false);
    restoreTip.set(false);
  };

  const toggle = () => {
    closeTips();
    const next = !expanded();
    expandedFor.set(next ? key() : null);
    props.onExpandedChange?.(next);
  };

  const restore = async () => {
    const { sessionId, clearStagedRevert } = props;
    if (restoring() || !sessionId || !clearStagedRevert) return;
    closeTips();
    pending.set(true);
    try {
      await clearStagedRevert(sessionId);
    } catch (error) {
      console.warn("[revert] failed to restore reverted messages:", error);
      toast.error(t("chat.revertPopover.toast.restoreFailed"));
    } finally {
      pending.set(false);
    }
  };

  return (
    <If when={props.sessionId && props.revertMessageID && items().length > 0 && !props.takenBack}>
      <View
        testID={props.testID}
        role="group"
        accessibilityLabel={t("chat.revertPopover.title")}
        class={`w-full border-b border-oc-edge ${single() ? ROW : ""}`}
      >
        <View
          class={single() ? "flex-row min-w-0 flex-1 items-center gap-2" : ROW}
          captureKeys={disclosureTip() || restoreTip() ? ["escape"] : "none"}
          onKeyDown={(event) => {
            if (event.key === "Escape") closeTips();
          }}
        >
          <If
            when={single()}
            else={
              <View
                testID={id("toggle")}
                role="button"
                accessibilityLabel={disclosureLabel()}
                accessibilityState={{ expanded: expanded() }}
                accessibilityControls={expanded() ? list() : null}
                onPress={toggle}
                onFocus={touch ? undefined : () => disclosureTip.set(true)}
                onBlur={() => disclosureTip.set(false)}
                delayLongPress={600}
                onLongPress={touch ? touchHint.onLongPress : undefined}
                tooltip={
                  <TooltipContent
                    testID={id("toggle-tip")}
                    side="top"
                    sideOffset={6}
                    open={touch ? touchHint.open() : disclosureTip()}
                    onOpenChange={disclosureTip.set}
                  >
                    <Text>{t(expanded() ? "contextTooltips.chat.revertedHide" : "contextTooltips.chat.revertedShow")}</Text>
                  </TooltipContent>
                }
                class={`flex-row min-w-0 flex-1 shrink items-center justify-start gap-2 rounded-[7px] text-sm font-normal text-muted-foreground hover:text-foreground h-7 max-[1025px]:pointer-coarse:h-9`}
              >
                <Icon name={"arrow-go-back"} class="size-3.5 shrink-0" />
                <Text class="min-w-0 shrink truncate text-start">{disclosureLabel()}</Text>
                <Icon name={expanded() ? "arrow-up-s" : "arrow-down-s"} class="size-4 shrink-0" />
              </View>
            }
          >
            <Icon name={"arrow-go-back"} class="size-3.5 shrink-0 text-muted-foreground" />
            <Text class={PREVIEW}>{preview(items()[0])}</Text>
          </If>
          <View
            class="shrink-0"
            onFocusIn={touch ? undefined : () => restoreTip.set(true)}
            onFocusOut={() => restoreTip.set(false)}
          >
            <Tooltip
              testID={id("restore-tip")}
              side="top"
              sideOffset={6}
              open={touch ? undefined : restoreTip()}
              onOpenChange={restoreTip.set}
              content={<Text>{t(single() ? "contextTooltips.chat.restoreOne" : "contextTooltips.chat.restoreAll")}</Text>}
            >
              <Button
                testID={id("restore")}
                size="sm"
                variant="ghost"
                disabled={restoring()}
                accessibilityLabel={restoreLabel()}
                onPress={() => void restore()}
                class={`text-primary/80 hover:bg-transparent hover:text-primary ${restoring() ? "px-2" : ""} max-[1025px]:pointer-coarse:h-9`}
              >
                <If when={restoring()}>
                  <Icon name={"loader-4"} class="size-3 shrink-0 animate-spin" />
                </If>
                <Text>{restoreLabel()}</Text>
              </Button>
            </Tooltip>
          </View>
        </View>
        <If when={!single() && expanded()}>
          <ScrollableOverlay
            testID={id("list")}
            ref={(ref) => list.set(ref)}
            outerClass={`h-[${Math.min(160, rowHeight() * items().length)}px]`}
            disableHorizontal
          >
            <Each of={items()} key={(item) => item.id}>
              {(item) => (
                <View testID={id(`row-${item().id}`)} class={ROW}>
                  <View class="size-3.5 shrink-0" accessibilityElementsHidden />
                  <Text class={PREVIEW}>{preview(item())}</Text>
                </View>
              )}
            </Each>
          </ScrollableOverlay>
        </If>
      </View>
    </If>
  );
}
