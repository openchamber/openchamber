import { cleanup, computed, platform, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { SearchScope } from "@/lib/search/omniQuery";

import { locale, t } from "../lib/i18n";
import { DropdownMenu, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { TooltipContent } from "./tooltip";

export type SearchInMenuProps = {
  scope: SearchScope;
  onChange: (scope: SearchScope) => void;
  actions?: JSX.Element;
  mobile?: boolean;
  scopes?: readonly SearchScope[];
  testID?: string;
};

const SCOPE_LABEL_KEYS = {
  everything: "search.omni.searchIn.everything",
  titles: "search.omni.searchIn.titles",
  user: "search.omni.searchIn.user",
  assistant: "search.omni.searchIn.assistant",
  reasoning: "search.omni.searchIn.reasoning",
} as const;

export function SearchInMenu(props: SearchInMenuProps) {
  const shown = computed(() => Boolean(props.scopes?.length || props.actions));
  return () => shown() ? untracked(() => <SearchInDropdown {...props} />) : null;
}

function SearchInDropdown(props: SearchInMenuProps) {
  const hasScopes = () => Boolean(props.scopes?.length);
  const current = () => props.scopes?.includes(props.scope) ? props.scope : "everything";
  const scopeLabel = (scope: SearchScope) => {
    locale();
    return t(SCOPE_LABEL_KEYS[scope]);
  };
  const label = () => {
    locale();
    return hasScopes()
      ? t("search.omni.searchIn.trigger", { value: t(SCOPE_LABEL_KEYS[current()]) })
      : t("search.omni.searchIn.actions");
  };
  const groupLabel = () => {
    locale();
    return t("search.omni.searchIn.label");
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const open = signal(false);
  const longPressOpen = signal(false);
  let timer: number | undefined;
  const closeHint = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    longPressOpen.set(false);
  };
  cleanup(closeHint);
  const touch = platform.idiom === "phone" || platform.idiom === "pad";

  return (
    <DropdownMenu
      testID={id("menu")}
      align="end"
      contentClass="min-w-[180px]"
      onOpenChange={(next) => {
        open.set(next);
        if (next) closeHint();
      }}
      trigger={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={label()}
          class={`shrink-0 items-center justify-center rounded-[7px] ${props.mobile ? "size-9" : "size-6"} ${
            current() === "everything"
              ? "text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:bg-interactive-hover"
              : "bg-interactive-selection text-interactive-selection-foreground"
          }`}
          delayLongPress={600}
          onLongPress={touch ? () => {
            if (open()) return;
            closeHint();
            longPressOpen.set(true);
            timer = setTimeout(closeHint, 1600);
          } : undefined}
          tooltip={
            <TooltipContent testID={id("tooltip")} side="bottom" sideOffset={4} disabled={open()} open={longPressOpen() || undefined}>
              <Text>{label()}</Text>
            </TooltipContent>
          }
        >
          <Icon name="filter-3" class="size-3.5" />
        </View>
      }
    >
      {hasScopes() ? (
        <View role="group" testID={id("group")} accessibilityLabel={groupLabel()}>
          <DropdownMenuRadioGroup
            value={current()}
            onValueChange={(next) => {
              const picked = props.scopes?.find((entry) => entry === next);
              if (picked) props.onChange(picked);
            }}
          >
            <DropdownMenuLabel testID={id("label")} label={groupLabel()} />
            {props.scopes?.map((entry) => (
              <DropdownMenuRadioItem
                testID={id(entry)}
                value={entry}
                label={scopeLabel(entry)}
                closeOnSelect
              />
            ))}
          </DropdownMenuRadioGroup>
        </View>
      ) : null}
      {hasScopes() && props.actions ? <DropdownMenuSeparator testID={id("separator")} /> : null}
      {props.actions}
    </DropdownMenu>
  );
}
