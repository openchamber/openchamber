import { cleanup, computed, effect, keymap, platform, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import type { ScrollRef, Signal, ViewRef } from "nsh";
import { REWIND_MODES } from "@/components/chat/message/rewindModes";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { ChatColumnSession } from "@/components/chat/chatColumnSession";

import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogSheetSurface } from "./dialog/sheet-surface";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { TooltipContent } from "./tooltip";

export type TimelinePrompt = {
  id: string;
  created: number;
  fullText: string;
  preview: string;
};

type RevertAction = (sessionId: string, messageId: string, options: { files: boolean }) => Promise<{ filesUnchanged: boolean } | boolean>;
type ForkAction = (sessionId: string, messageId: string) => Promise<void>;

export type TimelineDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onScrollToMessage?: (messageId: string) => void | Promise<boolean>;
  onScrollByTurnOffset?: (offset: number) => void;
  onResumeToLatest?: () => void;
  canLoadEarlier?: boolean;
  isLoadingEarlier?: boolean;
  onLoadEarlier?: () => void;
  sessionSelection?: ChatColumnSession;
  prompts?: () => readonly TimelinePrompt[];
  syncDirectory?: string;
  retainSessionHistory?: (location: { directory: string; sessionID: string }, reason: "browsing") => () => void;
  deviceInfo?: { isMobile: boolean; isTablet: boolean };
  revertToMessage?: RevertAction;
  forkFromMessage?: ForkAction;
  testID?: string;
};

const meta = "text-[12.5px] leading-[18px]";
const iconAction = "size-5 items-center justify-center text-muted-foreground hover:text-foreground transition-colors";

function TimelineRowAction(props: { id?: string; icon: IconName; label: string; busy?: boolean; touch: boolean; onPress: () => void }) {
  const tooltipOpen = signal<true | undefined>(undefined);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timeout));
  const showTooltip = () => {
    clearTimeout(timeout);
    tooltipOpen.set(true);
    timeout = setTimeout(() => tooltipOpen.set(undefined), 1600);
  };
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.label}
      onPress={props.onPress} disabled={props.busy} accessibilityState={{ disabled: props.busy === true }}
      delayLongPress={600} onLongPress={props.touch ? showTooltip : undefined}
      class={`${iconAction} disabled:opacity-50`}
      tooltip={<TooltipContent testID={props.id ? `${props.id}-tooltip` : undefined} delay={0} side="top" sideOffset={6}
        open={tooltipOpen()} disabled={props.busy}>{props.label}</TooltipContent>}>
      <Icon
        name={props.busy ? "loader-4" : props.icon}
        testID={props.busy && props.id ? `${props.id}-spinner` : undefined}
        class={props.busy ? "size-4 animate-spin" : undefined}
      />
    </View>
  );
}

function getSearchSnippet(text: string, query: string): string | null {
  const index = text.toLowerCase().indexOf(query.toLowerCase());
  if (index < 0) return null;
  const start = Math.max(0, index - 30);
  const end = Math.min(text.length, index + query.length + 30);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).replace(/\n/g, " ")}${end < text.length ? "…" : ""}`;
}

export function TimelineDialog(props: TimelineDialogProps) {
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const sessionDirectory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const selection = () => props.sessionSelection ?? { sessionId: sessionId(), directory: sessionDirectory() };
  const query = signal("");
  const mobile = () => props.deviceInfo?.isMobile ?? (platform.idiom === "phone" || platform.idiom === "pad");
  const sheet = () => (props.deviceInfo ? props.deviceInfo.isMobile && !props.deviceInfo.isTablet : dialogSheetSurface());
  return () => selection().sessionId ? (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        testID={props.testID}
        accessibilityLabel={t("chat.timeline.title")}
        accessibilityDescription={mobile() ? undefined : t("chat.timeline.description")}
        showCloseButton={false}
        sheet={sheet()}
        class="max-w-2xl overflow-hidden"
      >
        {props.open ? <TimelineBody props={props} selection={selection} query={query} mobile={mobile} sheet={sheet} /> : null}
      </DialogContent>
    </Dialog>
  ) : null;
}

function TimelineBody(body: {
  props: TimelineDialogProps;
  selection: () => ChatColumnSession;
  query: Signal<string>;
  mobile: () => boolean;
  sheet: () => boolean;
}) {
  const { props, query, mobile, selection } = body;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const alwaysShowActions = () => mobile() || (props.deviceInfo?.isTablet ?? platform.idiom === "pad");
  const forking = signal<string | null>(null);
  const selected = signal<string | null>(null);
  const offset = signal(0);
  const rowHeight = signal(60);
  const headerHeight = signal(46);
  const searchHeight = signal(32);
  const footerHeight = signal(148);
  const loadHeight = signal(28);
  const showLoad = () => props.canLoadEarlier && props.onLoadEarlier;
  const bodyMaxHeight = () => {
    const { width, height } = windowSize();
    const padding = body.sheet() ? 32 : 40;
    const layerPadding = body.sheet() ? 12 : 32;
    return Math.max(0, Math.min(height - layerPadding, height * (width < 768 ? 0.85 : 0.7)) - padding);
  };
  const listMaxHeight = () => {
    const fixed = headerHeight() + searchHeight() + footerHeight() + (showLoad() ? loadHeight() + 16 : 0);
    return Math.max(rowHeight() + dateHeight(), bodyMaxHeight() - fixed - 48 - 8 - (mobile() ? 8 : 16));
  };
  const mobileTypography = () => alwaysShowActions() && windowSize().width <= 1024;
  const metaHeight = () => mobileTypography() ? 23 : 18;
  const dateHeight = () => metaHeight() + 16;
  const metaClass = () => mobileTypography() ? "text-[16px] leading-[23px]" : meta;
  const dateFormat = computed(() => new DateTimeFormat(currentIntlLocale(), { year: "numeric", month: "short", day: "numeric" }));
  const timeFormat = computed(() => new DateTimeFormat(currentIntlLocale(), { hour: "numeric", minute: "2-digit" }));
  const prompts = computed(() => props.prompts?.() ?? []);
  const messages = computed(() => {
    const filter = query().trim().toLowerCase();
    const rows = prompts();
    return filter ? rows.filter((prompt) => prompt.fullText.toLowerCase().includes(filter)) : rows;
  });
  const groups = computed(() => {
    const result: { id: string; label: string; rows: { prompt: TimelinePrompt; top: number }[] }[] = [];
    let top = 0;
    for (const prompt of messages()) {
      const label = dateFormat().format(prompt.created);
      let group = result.at(-1);
      if (!group || group.label !== label) {
        group = { id: prompt.id, label, rows: [] };
        result.push(group);
        top += dateHeight();
      }
      group.rows.push({ prompt, top });
      top += rowHeight();
    }
    return result;
  });
  let list: ScrollRef | undefined;
  let anchor: { id: string; offset: number; before: readonly TimelinePrompt[] } | undefined;
  const rowViews = new Map<string, ViewRef>();
  const visibleRows = () => groups().flatMap((group) => group.rows);
  let active = true;
  let navigating = false;
  cleanup(() => { active = false; });

  effect(() => {
    const { directory, sessionId } = selection();
    const historyDirectory = directory ?? props.syncDirectory;
    const retain = props.retainSessionHistory;
    if (historyDirectory && sessionId) return untracked(() => retain?.({ directory: historyDirectory, sessionID: sessionId }, "browsing"));
  });

  effect(() => {
    const rows = messages();
    const hasSearch = query().trim() !== "";
    if (anchor) return;
    const next = (hasSearch ? rows[0] : rows.at(-1))?.id ?? null;
    if (next === untracked(selected)) return;
    selected.set(next);
    if (hasSearch) list?.scrollTo({ y: 0, animated: false });
    else list?.scrollToEnd({ animated: false });
  });

  effect(() => {
    const rows = visibleRows();
    const loading = props.isLoadingEarlier === true;
    if (!anchor || loading) return;
    const row = rows.find(({ prompt }) => prompt.id === anchor?.id);
    if (row && prompts() !== anchor.before) {
      list?.scrollTo({ y: Math.max(0, row.top - anchor.offset), animated: false });
    }
    anchor = undefined;
  });

  function loadEarlier() {
    if (!props.canLoadEarlier || props.isLoadingEarlier || !props.onLoadEarlier) return;
    const row = visibleRows().find(({ top }) => top + rowHeight() >= offset());
    if (row) {
      anchor = { id: row.prompt.id, offset: row.top - offset(), before: prompts() };
    }
    props.onLoadEarlier();
  }

  function reveal(messageId: string | null) {
    if (messageId) rowViews.get(messageId)?.reveal({ vertical: "nearest", animated: false });
  }

  function move(delta: number) {
    const rows = messages();
    if (!rows.length) return;
    const index = Math.max(0, rows.findIndex(({ id }) => id === selected()));
    const next = rows[(index + delta + rows.length) % rows.length];
    if (!next) return;
    selected.set(next.id);
    reveal(next.id);
  }

  async function navigate(messageId: string) {
    if (navigating) return;
    const sessionId = selection().sessionId;
    navigating = true;
    try {
      const result = await props.onScrollToMessage?.(messageId);
      if (result !== false && active && selection().sessionId === sessionId) props.onOpenChange(false);
    } catch {
      return;
    } finally {
      navigating = false;
    }
  }

  const submit = () => {
    const messageId = selected();
    if (messageId) void navigate(messageId);
  };

  async function forkFrom(messageId: string) {
    const sessionId = selection().sessionId;
    if (!sessionId || forking() === messageId) return;
    forking.set(messageId);
    try {
      await (props.forkFromMessage ?? useSessionUIStore.getState().forkFromMessage)(sessionId, messageId);
      if (active) props.onOpenChange(false);
    } catch {
      return;
    } finally {
      if (forking() === messageId) forking.set(null);
    }
  }

  async function rewindTo(messageId: string, files: boolean) {
    const sessionId = selection().sessionId;
    if (!sessionId) return;
    try {
      const rewound = await (props.revertToMessage ?? useSessionUIStore.getState().revertToMessage)(sessionId, messageId, { files });
      if (rewound && active && selection().sessionId === sessionId) props.onOpenChange(false);
    } catch {
      return;
    }
  }

  let unbind: (() => void) | undefined;
  const releaseKeys = () => { unbind?.(); unbind = undefined; };
  cleanup(releaseKeys);
  const bindKeys = () => {
    if (unbind) return;
    const options = { when: "always", forFocus: true, overFocused: true } as const;
    const removeArrows = keymap.bind({ up: () => move(-1), down: () => move(1) }, { ...options, repeat: true });
    const removeEnter = keymap.bind("enter", submit, options);
    unbind = () => { removeArrows(); removeEnter(); };
  };
  const loadLabel = () => t("chat.history.loadOlder");
  const searchLabel = () => t("chat.timeline.searchPlaceholder");
  const closeLabel = () => t("dialog.common.actions.close");
  const turns = () => (
    <>
      <View testID={id("previous")} role="button" accessibilityLabel={t("chat.timeline.actions.previousTurn")}
        onPress={() => { props.onScrollByTurnOffset?.(-1); props.onOpenChange(false); }}
        class="text-[11px] leading-[16.5px] uppercase tracking-wide text-muted-foreground hover:text-foreground">
        <Text>{t("chat.timeline.actions.previousTurn")}</Text>
      </View>
      <Text testID={id("turn-separator")} class="text-[16px] leading-[24px] text-muted-foreground/50">/</Text>
      <View testID={id("latest")} role="button" accessibilityLabel={t("chat.timeline.actions.latest")}
        onPress={() => { props.onResumeToLatest?.(); props.onOpenChange(false); }}
        class="text-[11px] leading-[16.5px] uppercase tracking-wide text-muted-foreground hover:text-foreground">
        <Text>{t("chat.timeline.actions.latest")}</Text>
      </View>
    </>
  );
  const content = () => (
    <View class="w-full gap-4">
      <View onLayout={({ bounds }) => headerHeight.set(bounds.size.height)}>
        <DialogHeader class="shrink-0">
          <DialogTitle testID={id("title")} icon="time">{t("chat.timeline.title")}</DialogTitle>
          {mobile() ? null : <DialogDescription testID={id("description")}>{t("chat.timeline.description")}</DialogDescription>}
        </DialogHeader>
      </View>
      <View class="relative mt-2 shrink-0" onLayout={({ bounds }) => searchHeight.set(bounds.size.height)}>
        <Input autoFocus testID={id("search")} placeholder={searchLabel()} value={query()}
          onChange={(value) => {
            anchor = undefined;
            query.set(value);
            if (value.trim()) list?.scrollTo({ y: 0, animated: false });
            else list?.scrollToEnd({ animated: false });
          }}
          onFocus={bindKeys} onBlur={releaseKeys}
          onSubmit={submit}
          inputClass="h-full ps-[1.625rem]" class="w-full" />
        <View class="absolute start-3 top-2 size-4 pointer-events-none">
          <Icon name="search" class="text-muted-foreground" />
        </View>
      </View>
      {showLoad() ? (
        <View class="flex-row shrink-0 justify-center py-1" onLayout={({ bounds }) => loadHeight.set(bounds.size.height)}>
          <Button testID={id("load")} size="sm" variant="link" accessibilityLabel={loadLabel()}
            onPress={loadEarlier} disabled={props.isLoadingEarlier}
            class="h-auto px-1 py-0 text-muted-foreground hover:text-foreground">
            {props.isLoadingEarlier ? <Icon testID={id("load-spinner")} name="loader-4" class="size-4 animate-spin" /> : null}
            <Text>{loadLabel()}</Text>
          </Button>
        </View>
      ) : null}
      <View class="min-h-0" style={{ maxHeight: listMaxHeight(), height: messages().length
        ? messages().length * rowHeight() + groups().length * dateHeight()
        : 88 }}>
        <ScrollableOverlay disableHorizontal outerClass="min-h-0 flex-1" testID={id("list")}
          ref={(ref) => {
            list = ref;
            if (!query().trim()) ref?.scrollToEnd({ animated: false });
          }}
          onScroll={(event) => offset.set(event.offset.y)}>
          {messages().length === 0 ? (
            <Text testID={id("empty")} class="py-8 text-center text-[16px] leading-[24px] text-muted-foreground">
              {query() ? t("chat.timeline.empty.search") : t("chat.timeline.empty.session")}
            </Text>
          ) : groups().map((group) => (
            <View>
              <View testID={id(`date-${group.id}`)}
                class="sticky top-0 z-10 flex-row items-center gap-3 bg-background/95 py-2 backdrop-blur-sm">
                <View class="h-px flex-1 bg-oc-edge" />
                <Text class={`${metaClass()} text-muted-foreground`}>{group.label}</Text>
                <View class="h-px flex-1 bg-oc-edge" />
              </View>
              {group.rows.map(({ prompt }) => {
                const hovered = signal(false);
                let view: ViewRef | undefined;
                cleanup(() => { if (rowViews.get(prompt.id) === view) rowViews.delete(prompt.id); });
                const isSelected = () => selected() === prompt.id;
                const busy = () => forking() === prompt.id;
                const summary = () => {
                  const search = query();
                  const snippet = search.trim() ? getSearchSnippet(prompt.fullText, search) : null;
                  return snippet ?? (prompt.preview ? `${prompt.preview}${prompt.preview.length >= 80 ? "…" : ""}` : t("chat.timeline.noTextContent"));
                };
                const row = `row-${prompt.id}`;
                const fork = () => t("chat.timeline.actions.forkFromHere");
                return (
                  <View testID={id(row) ?? `timeline-message-${prompt.id}`} ref={(ref) => { view = ref; rowViews.set(prompt.id, ref); }}
                    role="button" accessibilityLabel={summary()} accessibilityState={{ selected: isSelected() }}
                    focusable={false} onLayout={({ bounds }) => rowHeight.set(bounds.size.height)} onPress={() => void navigate(prompt.id)}
                    onMouseEnter={() => { hovered.set(true); selected.set(prompt.id); if (!anchor) reveal(prompt.id); }}
                    onMouseLeave={() => hovered.set(false)}
                    class={`group py-1.5 rounded cursor-pointer transition-colors hover:bg-interactive-hover/30 ${isSelected() ? "bg-interactive-selection" : ""}`}>
                    <View class="h-6 flex-row items-center gap-3">
                      <View class="min-w-0 flex-1 flex-row items-center gap-3">
                        <Text testID={id(`${row}-time`)} class={`min-w-16 shrink-0 text-end whitespace-nowrap tabular-nums ${metaClass()} ${isSelected() ? "text-interactive-selection-foreground/70" : "text-muted-foreground"}`}>
                          {timeFormat().format(prompt.created)}
                        </Text>
                        <Text testID={id(`${row}-preview`)} style={{ writingDirection: "auto" }}
                          class={`min-w-0 flex-1 truncate text-start text-[16px] leading-[24px] ${isSelected() ? "text-interactive-selection-foreground" : "text-foreground"}`}>
                          {summary()}
                        </Text>
                      </View>
                      <View class="h-5 shrink-0 me-2 flex-row items-center">
                        {alwaysShowActions() || hovered() ? (
                          <View class="flex-row gap-1">
                            <TimelineRowAction id={id(`${row}-fork`)} icon="git-branch" label={fork()} busy={busy()}
                              touch={alwaysShowActions()} onPress={() => void forkFrom(prompt.id)} />
                          </View>
                        ) : null}
                      </View>
                    </View>
                    <View class="flex-row flex-wrap justify-end gap-x-1 pe-2">
                      {REWIND_MODES.map(({ label, files }) => (
                        <Button testID={id(`${row}-revert-${files ? "files" : "conversation"}`)} size="xs" variant="ghost"
                          label={t(label)} onPress={() => void rewindTo(prompt.id, files)} />
                      ))}
                    </View>
                  </View>
                );
              })}
            </View>
          ))}
        </ScrollableOverlay>
      </View>
      {mobile() ? (
        <View testID={id("footer")} onLayout={({ bounds }) => footerHeight.set(bounds.size.height)}
          class="mt-2 flex-row shrink-0 items-center justify-center gap-2 border-t border-oc-edge pt-2">{turns()}</View>
      ) : (
        <View testID={id("footer")} onLayout={({ bounds }) => footerHeight.set(bounds.size.height)}
          class="mt-4 p-3 bg-muted/30 rounded-lg shrink-0">
          <Text testID={id("actions-title")} class={`${metaClass()} text-muted-foreground font-medium mb-2`}>{t("chat.timeline.actions.title")}</Text>
          <View class="mb-2 flex-row items-center gap-2">{turns()}</View>
          <View class={`gap-1.5 ${metaClass()} text-muted-foreground`}>
            <View class="flex-row items-center gap-2">
              <Text testID={id("help-jump")}>{t("chat.timeline.help.clickMessage")}</Text>
            </View>
            <View class="flex-row items-center gap-2">
              <Icon name="git-branch" class="size-4" />
              <Text testID={id("help-fork")}>{t("chat.timeline.help.createSessionFromHere")}</Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );
  return (
    <>
      <Scroll class="w-full min-h-0 shrink" style={{ maxHeight: bodyMaxHeight() }} scrollbar={false}>{content()}</Scroll>
      <View testID={id("close")} role="button" accessibilityLabel={closeLabel()} onPress={() => props.onOpenChange(false)}
        class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground active:bg-interactive-active active:text-foreground">
        <Icon name="close" />
      </View>
    </>
  );
}
