import { batch, cleanup, computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { InputRef } from "nsh";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Input, InputEscapeAction } from "./input/input";
import { Tooltip } from "./tooltip";

const SEARCH_DEBOUNCE_MS = 120;

export type MarkdownPreviewMatch = {
  query: string;
  total: number;
  index: number;
};

export type MarkdownPreviewSearchProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  focusNonce: number;
  onClosed?: () => void;
  className?: string;
  findMatches?: (query: string) => number;
  onMatchChange?: (match: MarkdownPreviewMatch | null) => void;
  contentVersion?: number | string;
  holdBlocks?: () => () => void;
  testID?: string;
};

function FindBarButton(props: { label: string; icon: IconName; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <Tooltip side="bottom" sideOffset={6} content={<Text>{props.label}</Text>}>
      <Button
        testID={props.testID}
        variant="ghost"
        size="sm"
        class="size-6 px-0 text-muted-foreground"
        onPress={props.onPress}
        accessibilityLabel={props.label}
        disabled={props.disabled}
      >
        <Icon name={props.icon} class="size-3.5" />
      </Button>
    </Tooltip>
  );
}

export function MarkdownPreviewSearch(props: MarkdownPreviewSearchProps) {
  const query = signal("");
  const searched = signal("");
  const total = signal(0);
  const index = signal(0);
  const focused = signal(false);
  const open = computed(() => props.open);
  let input: InputRef | null = null;
  let timer: number | null = null;

  const cancelPendingSearch = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const runSearch = (nextQuery: string, keepIndex = false) => {
    const nextTotal = props.findMatches?.(nextQuery) ?? 0;
    batch(() => {
      searched.set(nextQuery);
      total.set(nextTotal);
      index.set(!keepIndex || nextTotal === 0 ? 0 : Math.min(index(), nextTotal - 1));
    });
  };

  const scheduleSearch = (nextQuery: string, keepIndex = false) => {
    cancelPendingSearch();
    timer = setTimeout(() => {
      timer = null;
      runSearch(nextQuery, keepIndex);
    }, SEARCH_DEBOUNCE_MS);
  };

  cleanup(cancelPendingSearch);

  effect(() => {
    if (!open()) return;
    const release = untracked(() => {
      const hold = props.holdBlocks?.();
      runSearch(query(), true);
      return hold;
    });
    return () => {
      release?.();
      cancelPendingSearch();
    };
  });

  let seenVersion = untracked(() => props.contentVersion);
  effect(() => {
    const version = props.contentVersion;
    const shown = open();
    untracked(() => {
      if (version === seenVersion) return;
      seenVersion = version;
      if (!shown || !query().trim()) return;
      scheduleSearch(query(), true);
    });
  });

  effect(() => {
    const match = open() ? { query: searched(), total: total(), index: index() } : null;
    untracked(() => props.onMatchChange?.(match));
  });
  cleanup(() => props.onMatchChange?.(null));

  let seenNonce = untracked(() => props.focusNonce);
  effect(() => {
    const nonce = props.focusNonce;
    const shown = open();
    untracked(() => {
      if (nonce === seenNonce) return;
      seenNonce = nonce;
      if (!shown || !input) return;
      input.focus();
      input.setSelection(0, query().length);
    });
  });

  const goToNext = () => index.set(total() === 0 ? 0 : (index() + 1) % total());
  const goToPrevious = () => index.set(total() === 0 ? 0 : (index() - 1 + total()) % total());
  const close = () => {
    props.onOpenChange(false);
    props.onClosed?.();
  };

  effect(() => {
    if (focused()) return keymap.bind("shift+enter", goToPrevious, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });

  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const countText = () => {
    if (query().trim() && total() === 0) return t("filesView.preview.find.noMatches");
    return total() > 0 ? `${index() + 1}/${total()}` : "";
  };
  const countLabel = () =>
    total() > 0 ? t("filesView.preview.find.countAria", { current: index() + 1, total: total() }) : t("filesView.preview.find.noMatches");

  return (
    <>
      {open() ? (
        <View
          testID={props.testID}
          class={cx(
            "absolute end-3 top-3 z-10 flex-row items-center gap-1 rounded-lg border border-oc-edge bg-surface-elevated px-1.5 py-1 shadow-lg",
            props.className,
          )}
        >
          <Icon name="search" class="ms-0.5 size-3.5 text-muted-foreground" />
          <InputEscapeAction.Provider value={close}>
            <Input
              testID={part("input")}
              size="compact"
              autoFocus
              inputRef={(node) => { input = node; }}
              value={query()}
              placeholder={t("filesView.preview.find.placeholder")}
              label={t("filesView.preview.find.placeholder")}
              class="w-56 rounded-md px-2"
              inputClass="h-5 text-[14px]"
              onFocus={() => focused.set(true)}
              onBlur={() => focused.set(false)}
              onChange={(next) => {
                query.set(next);
                scheduleSearch(next);
              }}
              submitBehavior="submit"
              onSubmit={goToNext}
            />
          </InputEscapeAction.Provider>
          <Text
            testID={part("count")}
            accessibilityLiveRegion="polite"
            accessibilityLabel={countLabel()}
            class="min-w-12 px-1 text-center text-[12px] leading-[17px] text-muted-foreground tabular-nums"
          >
            {countText()}
          </Text>
          <FindBarButton
            testID={part("previous")}
            label={t("filesView.preview.find.previousAria")}
            icon="arrow-up"
            onPress={goToPrevious}
            disabled={total() === 0}
          />
          <FindBarButton
            testID={part("next")}
            label={t("filesView.preview.find.nextAria")}
            icon="arrow-down"
            onPress={goToNext}
            disabled={total() === 0}
          />
          <FindBarButton testID={part("close")} label={t("filesView.preview.find.closeAria")} icon="close" onPress={close} />
        </View>
      ) : null}
    </>
  );
}
