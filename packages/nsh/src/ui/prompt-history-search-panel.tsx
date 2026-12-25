import { computed, effect, keymap, signal, Text, untracked, View, windowSize } from "nsh";
import type { ViewRef } from "nsh";
import { Input } from "nsh/base";

import { filterPromptHistory, preparePromptHistory } from "@/components/chat/composer/state/promptHistorySearch";
import type { PromptHistoryCandidate } from "@/components/chat/composer/state/promptHistorySearch";
import type { MessageHistoryValue } from "@/components/chat/composer/state/useMessageHistory";

import { useShortcutChordCapture } from "../host/focus";
import { t } from "../lib/i18n";
import { Button } from "./button";
import { ComposerFloatingPanel, type FloatingPanelClearance } from "./composer-floating-panel";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip } from "./tooltip";

const PREVIEW_LIMIT = 500;
const LIST_MAX_HEIGHT_PX = 320;
const PANEL_MAX_HEIGHT_PX = 400;
const PANEL_GAP_PX = 12;
const BOUNDARY_GAP_PX = 8;
const HINT_MIN_WIDTH = 640;

type Direction = "older" | "newer";

export type PromptHistorySearchPanelProps<TAttachment> = {
  history: readonly MessageHistoryValue<TAttachment>[];
  initialQuery: string;
  olderRequest: number;
  onPick: (candidate: PromptHistoryCandidate<TAttachment>) => void;
  onClose: (reason: "dismiss" | "blur") => void;
  anchorClearance?: number;
  /** The panel's height above the composer, for the column's end fade, tail reserve and riders (React's publishFloatingPanelClearance). */
  onClearanceChange?: (clearance: FloatingPanelClearance | null) => void;
  testID?: string;
};

const availableHeight = (clearance: number | undefined): number | undefined => {
  if (clearance === undefined) return undefined;
  const available = Math.max(0, Math.floor(clearance - BOUNDARY_GAP_PX));
  return available < PANEL_MAX_HEIGHT_PX + PANEL_GAP_PX ? available : undefined;
};

const preview = (text: string): string => (text.length > PREVIEW_LIMIT ? `${text.slice(0, PREVIEW_LIMIT)}…` : text);

export function PromptHistorySearchPanel<TAttachment>(props: PromptHistorySearchPanelProps<TAttachment>) {
  const candidates = computed(() => preparePromptHistory(props.history));
  const query = signal(untracked(() => props.initialQuery));
  const matching = computed(() => filterPromptHistory(candidates(), query()));
  const selected = signal<PromptHistoryCandidate<TAttachment> | null>(null);
  const inputFocused = signal(false);
  // The app shortcut bridge must leave history navigation to the search field.
  useShortcutChordCapture(() => inputFocused() ? ["mod+p", "ctrl+p", "mod+n", "ctrl+n"] : null);
  const panelFocused = signal(false);
  const rows = signal<ReadonlyMap<string, ViewRef>>(new Map());
  const list = signal<ViewRef | null>(null);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const active = (): PromptHistoryCandidate<TAttachment> | null => {
    const picked = selected();
    return picked && matching().includes(picked) ? picked : matching().at(-1) ?? null;
  };
  const panelMaxHeight = () => {
    const available = availableHeight(props.anchorClearance);
    return available === undefined ? PANEL_MAX_HEIGHT_PX : Math.max(0, available - PANEL_GAP_PX);
  };
  const activeRow = () => {
    const current = active();
    return current ? rows().get(current.value.text) ?? null : null;
  };
  const keepRow = (text: string, node: ViewRef) => {
    if (untracked(() => rows().get(text)) === node) return;
    const next = new Map(untracked(() => rows()));
    next.set(text, node);
    rows.set(next);
  };

  const moveSelection = (direction: Direction, steps = 1) => {
    const current = active();
    if (!current) return;
    const list = matching();
    const next = Math.max(0, Math.min(list.length - 1, list.indexOf(current) + (direction === "older" ? -steps : steps)));
    selected.set(list[next] ?? null);
  };

  let previousOlderRequest = untracked(() => props.olderRequest);
  effect(() => {
    const requested = props.olderRequest - previousOlderRequest;
    previousOlderRequest = props.olderRequest;
    if (requested > 0) untracked(() => moveSelection("older", requested));
  });

  effect(() => {
    panelMaxHeight();
    activeRow()?.reveal({ vertical: "nearest", animated: false });
  });

  effect(() => {
    if (!panelFocused()) return;
    return keymap.bind({ escape: () => props.onClose("dismiss") }, { when: "always", overFocused: true });
  });

  effect(() => {
    if (!inputFocused()) return;
    return keymap.bind(
      {
        up: () => moveSelection("older"),
        down: () => moveSelection("newer"),
        "ctrl+up": () => moveSelection("older"),
        "ctrl+down": () => moveSelection("newer"),
        "cmd+up": () => moveSelection("older"),
        "cmd+down": () => moveSelection("newer"),
        "ctrl+p": () => moveSelection("older"),
        "ctrl+n": () => moveSelection("newer"),
        enter: () => {
          const current = active();
          if (current) props.onPick(current);
        },
      },
      { when: "always", overFocused: true },
    );
  });

  const status = (key: "chat.promptHistorySearch.empty" | "chat.promptHistorySearch.noMatches", name: string) => (
    <View testID={part(name)} accessibilityLiveRegion="polite" class="min-h-0 px-3 py-4">
      <Text class="text-center text-[12.5px] leading-[18px] text-muted-foreground">{t(key)}</Text>
    </View>
  );

  return (
    <View
      testID={props.testID}
      onFocusIn={() => panelFocused.set(true)}
      onFocusOut={() => {
        panelFocused.set(false);
        props.onClose("blur");
      }}
    >
      <ComposerFloatingPanel
        testID={part("panel")}
        role="dialog"
        ariaLabel={t("chat.promptHistorySearch.title")}
        maxHeight={panelMaxHeight()}
        onClearanceChange={(clearance) => props.onClearanceChange?.(clearance)}
        header={
          <>
            <Icon name="search" class="size-3.5 shrink-0 text-muted-foreground/70" />
            <Input
              testID={part("input")}
              autoFocus
              selectTextOnFocus
              value={query()}
              onChange={({ value }) => {
                selected.set(null);
                query.set(value);
              }}
              onFocus={() => inputFocused.set(true)}
              onBlur={() => inputFocused.set(false)}
              role="combobox"
              accessibilityState={{ expanded: true }}
              accessibilityControls={list()}
              accessibilityActiveDescendant={activeRow()}
              accessibilityLabel={t("chat.promptHistorySearch.title")}
              placeholder={t("chat.promptHistorySearch.searchPlaceholder")}
              submitBehavior="submit"
              class="h-8 min-w-0 flex-1 bg-transparent p-0 text-[16px] leading-[20px] placeholder:text-muted-foreground"
            />
            <Tooltip side="top" sideOffset={6} content={<Text>{t("chat.promptHistorySearch.close")}</Text>}>
              <Button
                testID={part("close")}
                variant="ghost"
                size="xs"
                accessibilityLabel={t("chat.promptHistorySearch.close")}
                onPress={() => props.onClose("dismiss")}
                class="size-6 rounded-full p-0"
              >
                <Icon name="close" class="size-3.5" />
              </Button>
            </Tooltip>
          </>
        }
      >
        {candidates().length === 0
          ? status("chat.promptHistorySearch.empty", "empty")
          : matching().length === 0
            ? status("chat.promptHistorySearch.noMatches", "no-matches")
            : (
              <ScrollableOverlay testID={part("list")} outerClass="max-h-[320px] flex-1" disableHorizontal fillContainer={false}>
                <View ref={(node) => list.set(node)} testID={part("listbox")} role="listbox" accessibilityLabel={t("chat.promptHistorySearch.title")} style={{ maxHeight: LIST_MAX_HEIGHT_PX }}>
                  {matching().map((candidate, position) => {
                    const count = candidate.value.attachments.length;
                    const isActive = () => candidate === active();
                    return (
                      <View
                        ref={(node) => keepRow(candidate.value.text, node)}
                        testID={part(`row-${position}`)}
                        role="option"
                        focusable={false}
                        accessibilityState={{ selected: isActive() }}
                        onPress={() => props.onPick(candidate)}
                        class={`flex-col items-stretch gap-0.5 px-3 py-2 select-none ${isActive() ? "bg-interactive-selection text-interactive-selection-foreground" : "hover:bg-interactive-hover"}`}
                      >
                        <Text class="line-clamp-2 text-start text-[12.5px] leading-[18px]">{preview(candidate.value.text)}</Text>
                        {count > 0 ? (
                          <View class="flex-row items-center gap-1 text-muted-foreground">
                            <Icon name="file" class="size-3" />
                            <Text class="text-[12px] leading-[17px]">
                              {count === 1
                                ? t("chat.promptHistorySearch.attachmentsSingle", { count: String(count) })
                                : t("chat.promptHistorySearch.attachmentsPlural", { count: String(count) })}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </ScrollableOverlay>
            )}
        {windowSize().width < HINT_MIN_WIDTH ? null : (
          <View testID={part("hint")} accessibilityElementsHidden class="shrink-0 border-t border-interactive-border px-3 py-1.5">
            <Text class="text-[12px] leading-[17px] text-muted-foreground">{t("chat.promptHistorySearch.hint")}</Text>
          </View>
        )}
      </ComposerFloatingPanel>
    </View>
  );
}
