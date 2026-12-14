import { mcpSkillServer } from "@/components/sections/skills/skillLocations";
import { useUIStore } from "@/stores/useUIStore";
import { effect, Overlay, signal, Text, untracked, View } from "nsh";
import type { ViewRef, ViewStyle } from "nsh";

import { t } from "../lib/i18n";
import { select as selectStore } from "../state/bind";
import { AutocompleteLoadingRow, AutocompleteRowDetail, autocompleteRowText } from "./autocomplete-row-parts";
import { FLOATING_SHADOW } from "./elevation";
import { ScrollableOverlay } from "./scrollable-overlay";

export interface SkillInfo {
  name: string;
  scope: string;
  source?: string;
  description?: string;
  path?: string;
}

export interface SkillAutocompleteHandle {
  handleKeyDown: (key: string) => void;
}

export interface SkillAutocompleteProps {
  searchQuery: string;
  onSkillSelect: (skillName: string) => void;
  onClose: () => void;
  style?: ViewStyle;
  ref?: { current: SkillAutocompleteHandle | null } | ((handle: SkillAutocompleteHandle | null) => void);
  filteredSkills?: readonly SkillInfo[];
  skillsLoading?: boolean;
  mobileMaxHeight?: number;
  anchor?: ViewRef;
  testID?: string;
}

const EMPTY_SKILLS: readonly SkillInfo[] = [];

export function SkillAutocomplete(props: SkillAutocompleteProps) {
  const skills = () => props.filteredSkills ?? EMPTY_SKILLS;
  const selected = signal(0);
  const rows = new WeakMap<SkillInfo, ViewRef>();
  const mobile = selectStore(useUIStore, (state) => state.isMobile);
  let popup: ViewRef | undefined;

  const reveal = (index: number) => {
    const skill = skills()[index];
    if (skill) rows.get(skill)?.reveal({ vertical: "nearest", animated: false });
  };
  const select = (index: number) => {
    selected.set(index);
    reveal(index);
  };
  const handle: SkillAutocompleteHandle = {
    handleKeyDown(key) {
      if (key === "Escape") {
        props.onClose();
        return;
      }
      const items = skills();
      if (!items.length) return;
      if (key === "ArrowDown" || key === "ArrowUp") {
        const delta = key === "ArrowDown" ? 1 : -1;
        select((selected() + delta + items.length) % items.length);
      } else if (key === "Enter" || key === "Tab") {
        props.onSkillSelect(items[selected() % items.length].name);
      }
    },
  };

  effect(() => {
    const ref = props.ref;
    if (ref instanceof Function) ref(handle);
    else if (ref) ref.current = handle;
    return () => {
      if (ref instanceof Function) ref(null);
      else if (ref?.current === handle) ref.current = null;
    };
  });

  let previous: readonly SkillInfo[] | undefined;
  let previousQuery: string | undefined;
  let previousLength: number | undefined;
  effect(() => {
    const items = skills();
    const query = props.searchQuery;
    if (previousLength !== undefined && previousLength !== items.length) {
      popup?.animateLayout({ type: "spring", springDamping: 1, duration: 294 });
    }
    previousLength = items.length;
    if (previous !== items || previousQuery !== query) {
      previous = items;
      previousQuery = query;
      select(0);
    }
  });
  const popupStyle = () => {
    const maxHeight = props.style?.maxHeight ?? props.mobileMaxHeight;
    const style: ViewStyle = { ...props.style };
    if (maxHeight !== undefined) style.maxHeight = maxHeight;
    return style;
  };

  const content = (anchored: boolean) => (
    <View
      testID={props.testID}
      role="listbox"
      accessibilityLabel={t("chat.workStatus.breakdown.skills")}
      ref={(node) => { popup = node; }}
      class={`min-w-0 w-full max-w-[420px] max-h-64 flex-col rounded-xl bg-oc-glass-popover text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW} ${anchored ? "relative" : `absolute z-[100] bottom-full mb-2 ${props.style?.left === undefined ? "start-0" : ""}`}`}
      style={popupStyle()}
    >
      <ScrollableOverlay fillContainer={false} outerClass="shrink" class="min-h-0 shrink" contentClass="p-1">
        {skills().length ? (
          <View>
            {skills().map((item, index) => {
              const extension = mcpSkillServer(item) ?? undefined;
              const isSelected = () => selected() === index;
              const hover = () => { if (!isSelected()) select(index); };
              return (
                <View
                  testID={props.testID ? `${props.testID}-row-${index}` : undefined}
                  ref={(node) => {
                    rows.set(item, node);
                    if (index === untracked(selected)) reveal(index);
                  }}
                  role="option"
                  accessibilityLabel={item.name}
                  accessibilityDescription={item.description?.replace(/\s+/g, " ").trim()}
                  accessibilityState={{ selected: isSelected() }}
                  focusable={false}
                  class={`flex-row items-center gap-2 px-2 py-1.5 cursor-pointer rounded-[9px] ${autocompleteRowText(mobile())} ${isSelected() ? "bg-interactive-selection text-interactive-selection-foreground" : ""}`}
                  onPress={() => props.onSkillSelect(item.name)}
                  onMouseMove={hover}
                  onMouseEnter={hover}
                >
                  <Text class="max-w-[60%] shrink-0 truncate font-semibold">{item.name}</Text>
                  <AutocompleteRowDetail
                    scope={item.name === "openchamber-extensions" ? "openchamber" : extension ? "opencode" : item.scope === "project" ? "project" : "user"}
                    extension={extension}
                    description={item.description}
                  />
                </View>
              );
            })}
          </View>
        ) : props.skillsLoading ? (
          <View class={`${mobile() ? "min-h-[35px]" : "min-h-8"} justify-center`}><AutocompleteLoadingRow mobile={mobile()} /></View>
        ) : (
          <Text class={`px-2 py-1.5 ${autocompleteRowText(mobile())} text-muted-foreground`}>{t("chat.autocomplete.skillsEmpty")}</Text>
        )}
      </ScrollableOverlay>
      {!mobile() && (
        <Text class="shrink-0 px-3 py-1.5 border-t border-border text-[12.5px] leading-[18px] text-muted-foreground">
          {t("chat.autocomplete.keyboardHint")}
        </Text>
      )}
    </View>
  );

  return () => props.anchor ? (
    <Overlay anchor={props.anchor} placement="top" align="start" offset={8} onPressOutside={() => props.onClose()}>
      {content(true)}
    </Overlay>
  ) : content(false);
}
