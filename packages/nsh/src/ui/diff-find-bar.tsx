import { computed, effect, keymap, signal, Text, untracked, View, windowSize } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { FieldEdges } from "./input/input";
import { Tooltip } from "./tooltip";

export const DIFF_FIND_BAR_ATTR = "data-diff-find-bar";

export type DiffFindBarProps = {
  query: string;
  onQueryChange: (query: string) => void;
  total: number;
  currentIndex: number;
  isSearching: boolean;
  failedCount?: number;
  onNext: () => void;
  onPrevious: () => void;
  onClose: () => void;
  focusNonce?: number;
  className?: string;
  testID?: string;
};

const MICRO = "text-[12px] leading-[17px]";
const countNumber = new NumberFormat("en-US", { useGrouping: false });

function FindAction(props: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Tooltip
      side="bottom"
      sideOffset={6}
      delay={600}
      triggerClass="shrink-0 size-6"
      triggerTestID={props.disabled && props.testID ? `${props.testID}-trigger` : undefined}
      testID={props.testID ? `${props.testID}-tooltip` : undefined}
      content={<Text>{props.label}</Text>}
    >
      <Button
        testID={props.testID}
        variant="ghost"
        size="sm"
        disabled={props.disabled}
        onPress={props.onPress}
        accessibilityLabel={props.label}
        class={`group size-6 p-0 text-muted-foreground hover:text-surface-elevated-foreground disabled:hover:bg-transparent ${FOCUS_FILL}`}
      >
        <View accessibilityElementsHidden class="pointer-events-none">
          <Icon name={props.icon} class="size-3.5 text-muted-foreground group-hover:text-surface-elevated-foreground group-disabled:text-muted-foreground" />
        </View>
      </Button>
    </Tooltip>
  );
}

export function DiffFindBar(props: DiffFindBarProps) {
  const inputRef = signal<InputRef | null>(null);
  const focused = signal(false);
  const composing = signal(false);
  const focusRequest = computed(() => props.focusNonce ?? 0);
  effect(() => {
    const input = inputRef();
    if (input && focusRequest() > 0) {
      input.focus();
      input.setSelection(0, untracked(() => props.query.length));
    }
  });
  effect(() => {
    if (!focused() || composing()) return;
    return keymap.bind({
      enter: () => props.onNext(),
      "shift+enter": () => props.onPrevious(),
      escape: () => props.onClose(),
    }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const failedCount = () => props.failedCount ?? 0;
  const hasNoMatches = () => props.total === 0 && !props.isSearching && props.query.trim().length > 0;
  const position = () => props.currentIndex + 1;
  const matchesLabel = () => props.total > 0
    ? t("diffFind.countAria", { current: position(), total: props.total })
    : hasNoMatches() ? t("diffFind.noMatches") : undefined;
  const countLabel = () => props.isSearching
    ? [matchesLabel(), t("diffFind.searchingAria")].filter(Boolean).join(", ")
    : matchesLabel();
  const countText = () => props.total > 0
    ? `${countNumber.format(position())}/${countNumber.format(props.total)}${props.isSearching ? "+" : ""}`
    : hasNoMatches() ? t("diffFind.noMatches") : "";

  return (
    <View
      nativeID={DIFF_FIND_BAR_ATTR}
      testID={props.testID}
      class={cx("absolute end-3 top-3 z-40 flex-col rounded-lg border border-oc-edge bg-surface-elevated px-1.5 py-1 antialiased", FLOATING_SHADOW, props.className)}
    >
      <View class="flex-row items-center gap-1">
        <View accessibilityElementsHidden class="ms-0.5 shrink-0">
          <Icon name="search" class="size-3.5 text-muted-foreground" />
        </View>
        <View
          class="group relative h-7 min-w-0 shrink rounded-md"
          style={{ width: windowSize().width >= 768 ? 224 : 160 }}
        >
          <Input
            ref={(input) => inputRef.set(input)}
            testID={id("input")}
            role="textbox"
            accessibilityLabel={t("diffFind.placeholder")}
            placeholder={t("diffFind.placeholder")}
            value={props.query}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            submitBehavior="submit"
            onChange={({ value }) => props.onQueryChange(value)}
            onSubmit={() => { if (!composing()) props.onNext(); }}
            onFocus={() => focused.set(true)}
            onBlur={() => {
              focused.set(false);
              composing.set(false);
            }}
            onCompositionChange={({ composing: active }) => composing.set(active)}
            class="h-full w-full rounded-md bg-field-bg px-2 text-[14px] leading-[20px] text-surface-elevated-foreground placeholder:text-muted-foreground selection:bg-interactive-selection selection:text-interactive-selection-foreground hover:bg-field-bg-hover focus:hover:bg-field-bg shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
          />
          <FieldEdges radius={7} />
        </View>
        <View testID={id("count")} class="min-h-px min-w-12 shrink px-1" accessibilityLiveRegion="polite" accessibilityLabel={countLabel()}>
          {countText() ? (
            <Text class={`${MICRO} text-center text-muted-foreground tabular-nums`}>{countText()}</Text>
          ) : null}
        </View>
        <FindAction testID={id("previous")} icon="arrow-up" label={t("diffFind.previousAria")} disabled={props.total === 0} onPress={props.onPrevious} />
        <FindAction testID={id("next")} icon="arrow-down" label={t("diffFind.nextAria")} disabled={props.total === 0} onPress={props.onNext} />
        <FindAction testID={id("close")} icon="close" label={t("diffFind.closeAria")} onPress={props.onClose} />
      </View>
      {failedCount() > 0 ? (
        <Text testID={id("warning")} class={`w-0 min-w-full px-1 pb-0.5 ${MICRO} text-status-warning`}>
          {t("diffFind.failedCount", { count: failedCount() })}
        </Text>
      ) : null}
    </View>
  );
}
