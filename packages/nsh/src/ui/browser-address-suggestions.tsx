import { Image, signal, Text, View } from "nsh";

import type { BrowserHistoryEntry } from "@/lib/browser/history";

import { t } from "../lib/i18n";
import { FLOATING_SHADOW } from "./elevation";
import { icons } from "./icons";
import { TooltipContent } from "./tooltip";

export type BrowserAddressSuggestionsProps = {
  entries: readonly BrowserHistoryEntry[];
  activeIndex: number;
  onSelect: (url: string) => void;
  onForget: (url: string) => void;
  onHighlight: (index: number) => void;
  browserUrlLabel?: (url: string) => string;
  testID?: string;
};

function ForgetButton(props: { testID?: string; onForget: () => void }) {
  const focused = signal(false);
  const dismissed = signal(false);
  const label = () => t("contextPanel.browser.history.forget");
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      focusable
      captureKeys={focused() && !dismissed() ? ["escape"] : undefined}
      class="shrink-0 rounded-[7px] p-1 text-muted-foreground opacity-0 transition-opacity hover:text-surface-elevated-foreground focus-visible:opacity-100 group-hover:opacity-100"
      onPressDown={({ clickCount }) => {
        if (!clickCount) return;
        dismissed.set(true);
        props.onForget();
      }}
      onFocus={() => focused.set(true)}
      onBlur={() => {
        focused.set(false);
        dismissed.set(false);
      }}
      onMouseEnter={() => dismissed.set(false)}
      onMouseLeave={() => {
        if (!focused()) dismissed.set(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") dismissed.set(true);
      }}
      tooltip={
        <TooltipContent
          testID={props.testID && `${props.testID}-tooltip`}
          sideOffset={6}
          open={dismissed() ? false : focused() ? true : undefined}
        >
          <Text>{label()}</Text>
        </TooltipContent>
      }
    >
      <Image src={icons.close} accessibilityElementsHidden class="tint-current size-3" />
    </View>
  );
}

function SuggestionRow(props: {
  entry: BrowserHistoryEntry;
  selected: boolean;
  browserUrlLabel?: BrowserAddressSuggestionsProps["browserUrlLabel"];
  onSelect: (url: string) => void;
  onForget: (url: string) => void;
  onHighlight: () => void;
  testID?: string;
}) {
  const title = () => {
    const { title, url } = props.entry;
    if (title) return title;
    if (props.browserUrlLabel) return props.browserUrlLabel(url);
    if (!url || url === "about:blank") return "";
    try {
      return new URL(url).host || url;
    } catch {
      return url;
    }
  };
  return (
    <View
      testID={props.testID}
      role="option"
      accessibilityLabel={[title(), props.entry.url].filter(Boolean).join(" ")}
      accessibilityState={{ selected: props.selected }}
      focusable={false}
      class={`group flex-row cursor-pointer items-center gap-2 rounded-[9px] px-2 py-1 ${props.selected ? "bg-interactive-hover" : "hover:bg-interactive-hover"}`}
      onPressDown={(event) => {
        if (event?.clickCount) props.onSelect(props.entry.url);
      }}
      onPress={(event) => {
        if (!event?.clickCount) props.onSelect(props.entry.url);
      }}
      onMouseEnter={props.onHighlight}
    >
      <Image src={icons.global} accessibilityElementsHidden class="tint-current size-3.5 shrink-0 text-muted-foreground" />
      <View class="min-w-0 flex-1">
        {title() ? (
          <Text testID={props.testID && `${props.testID}-title`} class="truncate text-[12px] leading-[17px] text-surface-elevated-foreground">
            {title()}
          </Text>
        ) : null}
        {props.entry.url ? (
          <Text testID={props.testID && `${props.testID}-url`} class="truncate text-[12px] leading-[17px] text-muted-foreground">
            {props.entry.url}
          </Text>
        ) : null}
      </View>
      <ForgetButton
        testID={props.testID && `${props.testID}-forget`}
        onForget={() => props.onForget(props.entry.url)}
      />
    </View>
  );
}

export function BrowserAddressSuggestions(props: BrowserAddressSuggestionsProps) {
  return () => (props.entries.length === 0 ? null : (
    <View
      testID={props.testID}
      role="listbox"
      accessibilityLabel={t("contextPanel.browser.history.label")}
      class={`absolute inset-x-0 top-full z-50 mt-1 rounded-xl bg-oc-glass-popover p-1 antialiased backdrop-blur-[22px] backdrop-saturate-[124%] dark:backdrop-blur-[26px] dark:backdrop-saturate-[116%] ${FLOATING_SHADOW}`}
    >
      <Each of={props.entries} key={(entry: BrowserHistoryEntry) => entry.url}>
        {(entry, index) => (
          <SuggestionRow
            entry={entry()}
            selected={index() === props.activeIndex}
            browserUrlLabel={props.browserUrlLabel}
            onSelect={props.onSelect}
            onForget={props.onForget}
            onHighlight={() => props.onHighlight(index())}
            testID={props.testID && `${props.testID}-row-${index()}`}
          />
        )}
      </Each>
    </View>
  ));
}
