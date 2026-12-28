import { cleanup, effect, platform, signal, Text, View } from "nsh";
import type { InputRef, JSX } from "nsh";
import { Input } from "nsh/base";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { TooltipContent } from "./tooltip";

export type FileTreeSearchMode = "names" | "contents";

export type FileTreeSearchFieldProps = {
  canSearchContents: boolean;
  contentSearchActive: boolean;
  searchMode: FileTreeSearchMode;
  onSearchModeChange: (mode: FileTreeSearchMode) => void;
  regexSearch: boolean;
  onToggleRegex: () => void;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  inputRef: { current: InputRef | null };
  testID?: string;
};

const modes = [
  { value: "names", icon: "search", label: "sidebarFilesTree.search.mode.names" },
  { value: "contents", icon: "file-search", label: "sidebarFilesTree.search.mode.contents" },
] as const;

const RESTING_EDGE =
  "group-focus-within:inset-ring-[0.5px] group-focus-within:inset-ring-foreground/16 dark:group-focus-within:inset-ring-foreground/14";

const REGEX_NOTATION = ".*";
const touch = platform.idiom === "phone" || platform.idiom === "pad";

function SearchHint(props: {
  id?: string;
  label: string;
  render: (tooltip: JSX.Element, longPress: (() => void) | undefined, setFocused: (focused: boolean) => void) => JSX.Element;
}) {
  const held = signal(false);
  const focused = signal(false);
  const dismissed = signal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clearTimer = () => {
    if (timer !== undefined) clearTimeout(timer);
  };
  cleanup(clearTimer);
  return props.render(
    <TooltipContent testID={props.id} side="bottom" sideOffset={6}
      open={focused() ? !dismissed() : held() ? true : undefined}
      onOpenChange={(open) => { if (!open && focused()) dismissed.set(true); }}>
      <Text>{props.label}</Text>
    </TooltipContent>,
    touch ? () => {
      held.set(true);
      clearTimer();
      timer = setTimeout(() => held.set(false), 1600);
    } : undefined,
    (next) => { dismissed.set(false); focused.set(next); },
  );
}

export function FileTreeSearchField(props: FileTreeSearchFieldProps) {
  const id = (part: string) => props.testID === undefined ? undefined : `${props.testID}-${part}`;
  const hasQuery = () => props.searchQuery.trim().length > 0;
  const placeholder = () => t(props.contentSearchActive ? "sidebarFilesTree.search.contentsPlaceholder" : "sidebarFilesTree.search.placeholder");
  const modeLabel = () => t("sidebarFilesTree.search.mode.aria");
  const clearLabel = () => t("sidebarFilesTree.search.clearAria");
  const regexLabel = () => t("sidebarFilesTree.search.regexTitle");
  const input = signal<InputRef | null>(null);
  const modeHovered = signal(false);
  const modeFocused = signal(false);
  const focusInput = () => input()?.focus();
  effect(() => {
    const ref = props.inputRef;
    const node = input();
    ref.current = node;
    return () => { if (ref.current === node) ref.current = null; };
  });

  return (
    <View testID={props.testID} class="relative min-w-0 flex-1">
      <View
        testID={id("surface")}
        class={`${FIELD_SURFACE} h-7 w-full min-w-0 flex-row items-center ps-7 ${props.contentSearchActive ? "pe-14" : hasQuery() ? "pe-7" : "pe-2"} ${modeHovered() ? "hover:bg-field-bg" : modeFocused() ? "focus-within:hover:bg-field-bg-hover" : ""}`}
        focusable={false}
        onPress={focusInput}
      >
        <FieldEdges radius={7} class={modeFocused() ? RESTING_EDGE : ""} />
        {props.canSearchContents ? (
          <View
            class="absolute inset-s-0.5 top-0.5 size-6"
            onMouseEnter={() => modeHovered.set(true)}
            onMouseLeave={() => modeHovered.set(false)}
            onFocusIn={() => modeFocused.set(true)}
            onFocusOut={() => modeFocused.set(false)}
          >
            <DropdownMenu
              align="start"
              side="bottom"
              trigger={
                <SearchHint id={id("mode-hint")} label={modeLabel()} render={(tooltip, longPress) => (
                    <View
                      testID={id("mode")}
                      role="button"
                      accessibilityLabel={modeLabel()}
                      accessibilityState={{ hasPopup: true }}
                      class="size-6 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
                      tooltip={tooltip}
                      delayLongPress={600}
                      onLongPress={longPress}
                    >
                      <Icon name={props.contentSearchActive ? "file-search" : "search"} class="size-3.5" />
                    </View>
                )} />
              }
            >
              <DropdownMenuRadioGroup
                value={props.searchMode}
                onValueChange={(value) => props.onSearchModeChange(value === "contents" ? "contents" : "names")}
              >
                {modes.map(({ value, icon, label }) => (
                  <View class="relative">
                    <DropdownMenuRadioItem
                      testID={id(value)}
                      value={value}
                      label={t(label)}
                      closeOnSelect
                      class="items-center ps-[1.875rem]"
                    />
                    <Icon name={icon} class="pointer-events-none absolute inset-s-2 top-[0.4375rem] size-3.5 text-surface-elevated-foreground" />
                  </View>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenu>
          </View>
        ) : (
          <Icon name="search" class="pointer-events-none absolute inset-s-2 top-[0.4375rem] size-3.5 text-muted-foreground" />
        )}
        <Input
          testID={id("input")}
          ref={(node) => input.set(node)}
          value={props.searchQuery}
          placeholder={placeholder()}
          accessibilityLabel={placeholder()}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          onChange={({ value }) => props.onSearchQueryChange(value)}
          submitBehavior="submit"
          class="h-7 min-w-0 flex-1 bg-transparent text-[13.5px] leading-5 text-surface-elevated-foreground placeholder:text-muted-foreground selection:bg-interactive-selection selection:text-interactive-selection-foreground"
        />
      </View>
      {props.contentSearchActive ? (
        <SearchHint id={id("regex-hint")} label={props.regexSearch ? t("contextTooltips.files.searchPlainText") : regexLabel()} render={(tooltip, longPress, setFocused) => (
            <View class="absolute inset-e-1 top-1 z-10" tooltip={tooltip} delayLongPress={600} onLongPress={longPress}
              onFocusIn={() => setFocused(true)} onFocusOut={() => setFocused(false)}>
              <Button
                testID={id("regex")}
                variant="chip"
                size="xs"
                pressed={props.regexSearch}
                accessibilityLabel={regexLabel()}
                onPress={() => {
                  props.onToggleRegex();
                  focusInput();
                }}
                class="h-5 min-w-0 px-1 font-mono text-[12px] leading-[17px] aria-pressed:hover:bg-btn-chip-bg-pressed"
                label={REGEX_NOTATION}
              />
            </View>
        )} />
      ) : null}
      {hasQuery() ? (
        <SearchHint id={id("clear-hint")} label={clearLabel()} render={(tooltip, longPress) => (
            <View
              testID={id("clear")}
              role="button"
              accessibilityLabel={clearLabel()}
              class={`absolute top-1.5 z-10 size-4 items-center justify-center text-muted-foreground hover:text-foreground ${props.contentSearchActive ? "inset-e-8" : "inset-e-2"}`}
              tooltip={tooltip}
              delayLongPress={600}
              onLongPress={longPress}
              onPress={() => {
                props.onSearchQueryChange("");
                focusInput();
              }}
            >
              <Icon name="close" class="size-3.5" />
            </View>
        )} />
      ) : null}
    </View>
  );
}
