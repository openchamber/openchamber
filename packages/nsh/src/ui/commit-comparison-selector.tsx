import { cleanup, computed, keymap, platform, signal, Text, View, windowSize } from "nsh";
import { Button as PopupButton } from "nsh/base";
import type { CommandRef } from "nsh/base";
import type { GitLogEntry } from "@/lib/api/types";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import { useUIStore } from "@/stores/useUIStore";
import type { TimeFormatPreference } from "@/stores/useUIStore";

import { phoneSurface } from "../host/phone-surface";
import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { Command } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { DropdownTriggerEdges, dropdownTriggerVariants, SHEET_TRIGGER_FILL } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { rowTooltip } from "./row-tooltip";
import { scaled, textLine } from "./root-size";

export type CommitComparisonSelectorProps = {
  commits: readonly GitLogEntry[];
  selectedHash: string | null;
  loading: boolean;
  error: string | null;
  onSelect: (commit: GitLogEntry) => void;
  onRefresh: () => void;
  mobile?: boolean;
  tabletLayoutEnabled?: boolean;
  defaultOpen?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const rowHeight = () => phoneSurface() || (platform.idiom === "pad" && windowSize().width <= 1024) ? scaled(12) + textLine(23) * 2 : scaled(12) + textLine(20) + textLine(18);
const COMMAND_NAVIGATION = { ...DROPDOWN_NAVIGATION_KEYS, "ctrl+j": "down", "ctrl+k": "up" } as const;

function commitDateFormatter(locale: string, preference: TimeFormatPreference) {
  const hour12 = preference === "auto" ? undefined : preference === "12h";
  const dateTime = new DateTimeFormat(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12,
  });
  const clock = new DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", hour12 });
  return (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    const hour = clock.formatToParts(date).find((part) => part.type === "hour");
    return dateTime.formatToParts(date)
      .map((part) => part.type === "hour" && hour ? hour.value : part.value)
      .join("")
      .replace(/\u202f/g, " ");
  };
}

export function CommitComparisonSelector(props: CommitComparisonSelectorProps) {
  const open = signal(props.defaultOpen ?? false);
  const search = signal("");
  const useSheet = () => props.mobile && !(props.tabletLayoutEnabled ?? (
    platform.idiom === "pad" || Math.min(windowSize().width, windowSize().height) >= 600
  ));
  const changeOpen = (next: boolean) => {
    if (next === open()) return;
    open.set(next);
    if (!next) search.set("");
    else if (!props.loading) props.onRefresh();
  };
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const label = () => t("commitComparison.select");

  function Trigger() {
    return (
      <PopupButton
        testID={props.testID}
        accessibilityLabel={label()}
        hasPopup
        expanded={open()}
        onPress={useSheet() ? () => changeOpen(true) : undefined}
        class={`${dropdownTriggerVariants({ size: props.mobile ? "mobile" : "default" })} min-w-0 max-w-48 shrink-0 px-2.5 font-medium ${useSheet() ? SHEET_TRIGGER_FILL : ""}`}
        tooltip={useSheet() || open() ? undefined : rowTooltip(
          props.selectedHash ? t("contextTooltips.diff.commitShown", { hash: props.selectedHash }) : label(),
          { side: "bottom", testID: partID("tooltip") },
        )}
      >
        <DropdownTriggerEdges />
        <Icon name="git-commit" class="size-3.5 text-muted-foreground" />
        <Text class="min-w-0 truncate">{props.selectedHash?.slice(0, 8) ?? label()}</Text>
        <Icon name="arrow-down-s" class="size-3.5 text-muted-foreground" />
      </PopupButton>
    );
  }

  function Picker() {
    const formatDate = computed(() => commitDateFormatter(currentIntlLocale(), useUIStore((state) => state.timeFormatPreference)));
    const rows = computed(() => {
      if (!open() || props.loading || props.error) return [];
      return rankByQuery(props.commits, search(), (commit) => [commit.message, commit.author_name, commit.hash]).map((commit) => {
        const metadata = `${commit.author_name} · ${formatDate()(commit.date)}`;
        const shortHash = `· ${commit.hash.slice(0, 8)}`;
        return { id: commit.hash, label: `${commit.message} ${metadata} ${shortHash}`, commit, metadata, shortHash };
      });
    });
    const rowById = computed(() => new Map(rows().map((row) => [row.id, row])));
    const status = () => props.loading || Boolean(props.error);
    let command: CommandRef | undefined;
    let highlighted: string | null = null;
    let releaseKeys: (() => void) | undefined;
    const unbindKeys = () => {
      releaseKeys?.();
      releaseKeys = undefined;
    };
    cleanup(unbindKeys);
    const bindKeys = () => {
      if (releaseKeys) return;
      const bindings = Object.fromEntries(Object.entries(COMMAND_NAVIGATION).map(([key, direction]) => [
        key,
        () => {
          const items = rows();
          const index = Math.max(0, items.findIndex((row) => row.id === highlighted));
          const next = items[index + (direction === "down" ? 1 : -1)];
          if (next) command?.highlight(next.id);
        },
      ]));
      releaseKeys = keymap.bind(bindings, { when: "always", forFocus: true, overFocused: true, repeat: true });
    };
    const maxListHeight = () => props.mobile
      ? Math.min(windowSize().height * 0.45, scaled(384), windowSize().height - scaled(160))
      : Math.min(600, windowSize().height - scaled(160));
    const height = () => {
      if (status()) return scaled(32);
      const count = rows().length;
      return scaled(32) + Math.min(Math.max(0, maxListHeight()), count ? count * rowHeight() + scaled(8) : scaled(76));
    };
    return (
      <View
        testID={partID("picker")}
        class="min-w-0 overflow-hidden rounded-xl text-surface-elevated-foreground"
        style={useSheet() ? { width: "100%" } : { width: Math.min(512, windowSize().width - 32) }}
      >
        <View class="overflow-hidden" style={{ height: height() }} onFocusIn={bindKeys} onFocusOut={unbindKeys}>
          <Command
            testID={partID("commits")}
            ref={(ref) => { command = ref; }}
            items={rows()}
            shouldFilter={false}
            autoFocus={!useSheet()}
            query={search()}
            onQueryChange={search.set}
            onHighlightChange={(id) => { highlighted = id; }}
            onCancel={() => changeOpen(false)}
            onSelect={(id) => {
              const row = rowById().get(id);
              if (!open() || !row) return;
              props.onSelect(row.commit);
              changeOpen(false);
            }}
            placeholder={t("commitComparison.search")}
            accessibilityLabel={t("commitComparison.search")}
            empty={status() ? "" : t("commitComparison.noCommits")}
            listClass={rows().length > 0 ? "p-1 pr-2.5" : undefined}
            renderItem={(item) => {
              const row = () => rowById().get(item.id);
              return (
                <>
                  <View class="min-w-0 flex-1">
                    <Text
                      class={`${LABEL} truncate font-semibold text-start`}
                      style={{ writingDirection: "auto" }}
                      tooltip={rowTooltip(row()?.commit.message)}
                    >
                      {row()?.commit.message}
                    </Text>
                    <View class={`flex-row min-w-0 gap-1 ${META} text-muted-foreground`}>
                      <Text class="min-w-0 shrink truncate">{row()?.metadata}</Text>
                      <Text class="shrink-0">{row()?.shortHash}</Text>
                    </View>
                  </View>
                  {props.selectedHash === item.id ? <Icon name="check" class="size-3.5 text-muted-foreground" /> : null}
                </>
              );
            }}
          />
        </View>
        {props.loading ? (
          <View testID={partID("loading")} class={`flex-row items-center justify-center gap-2 p-4 ${META} text-muted-foreground`}>
            <Icon name="loader-4" class="size-4 animate-spin" />
            <Text>{t("diffView.state.loadingChanges")}</Text>
          </View>
        ) : props.error ? (
          <View testID={partID("error")} class={`items-center gap-2 p-4 ${META} text-muted-foreground`}>
            <Text>{t("commitComparison.loadError")}</Text>
            <Text class="max-w-full break-words">{props.error}</Text>
            <Button testID={partID("retry")} variant="outline" size={props.mobile ? "lg" : "sm"} label={t("diffView.actions.retry")} onPress={props.onRefresh} />
          </View>
        ) : null}
      </View>
    );
  }

  return () => useSheet() ? (
    <>
      <Trigger />
      <MobileOverlayPanel
        testID={partID("sheet")}
        open={open()}
        title={label()}
        closeLabel={t("dialog.common.actions.close")}
        onClose={() => changeOpen(false)}
      >
        <Picker />
      </MobileOverlayPanel>
    </>
  ) : (
    <DropdownMenu
      open={open()}
      onOpenChange={changeOpen}
      trigger={<Trigger />}
      align="start"
      contentClass="p-0"
    >
      <Picker />
    </DropdownMenu>
  );
}
