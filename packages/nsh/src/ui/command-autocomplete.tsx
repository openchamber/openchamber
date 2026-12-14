import { cleanup, computed, effect, Overlay, signal, Text, View } from "nsh";
import type { ViewRef, ViewStyle } from "nsh";
import type { CSSProperties } from "react";

import { reservedComposerCommandNames } from "@/components/chat/composer/submit/guestCommands";
import type { GuestCommandEntry } from "@/lib/guests/commands";
import { matchesFuzzyQuery, rankByQuery } from "@/lib/search/fuzzySearch";
import type { Command } from "@/stores/useCommandsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { AutocompleteRowDetail, autocompleteRowHeight, autocompleteRowText } from "./autocomplete-row-parts";
import { FLOATING_SHADOW } from "./elevation";
import { ScrollableOverlay } from "./scrollable-overlay";

type CommandSource = "openchamber" | "opencode" | "extension";

export interface CommandInfo {
  id: string;
  name: string;
  source: CommandSource;
  description?: string;
  searchAliases?: string[];
  agent?: string;
  model?: string;
  isBuiltIn?: boolean;
  isOpenChamber?: boolean;
  scope?: string;
  extensionName?: string;
}

export interface CommandAutocompleteHandle {
  handleKeyDown: (key: string) => void;
}

type CommandAutocompleteProps = {
  searchQuery: string;
  onCommandSelect: (command: CommandInfo) => void;
  onClose: () => void;
  style?: CSSProperties;
  ref?: { current: CommandAutocompleteHandle | null } | ((handle: CommandAutocompleteHandle | null) => void);
  currentSessionId?: string | null;
  commandsWithMetadata?: readonly Command[];
  refreshCommands?: () => void | Promise<boolean>;
  guestCommands?: readonly GuestCommandEntry[];
  isVSCodeRuntime?: boolean;
  mobileMaxHeight?: number;
  rankedCommands?: readonly CommandInfo[];
  testID?: string;
};

const SESSION_COMMANDS = [
  ["btw", "btwDescription"],
  ["compact", "compactDescription"],
  ["fork", "forkDescription"],
  ["init", "initDescription"],
  ["redo", "redoDescription"],
  ["summary", "summaryDescription"],
  ["timeline", "timelineDescription"],
  ["undo", "undoDescription"],
] as const;

const START_COMMANDS = [
  ["catch-up", "catchUpDescription"],
  ["craft-goal", "craftGoalDescription"],
  ["debug", "debugDescription"],
  ["explore", "exploreDescription"],
  ["plan-feature", "featurePlanDescription"],
  ["schedule-task", "scheduleTaskDescription"],
  ["weigh", "weighDescription"],
  ["workspace-review", "workspaceReviewDescription"],
] as const;

const CLASSIC_COMMANDS = new Set(["compact", "init", "redo", "timeline", "undo"]);
const FOOTER_HEIGHT = 31;
const LIST_PADDING = 4;

function localCommand([name, description]: typeof SESSION_COMMANDS[number] | typeof START_COMMANDS[number] | readonly ["handoff-review", "handoffReviewDescription"]): CommandInfo {
  const isBuiltIn = CLASSIC_COMMANDS.has(name);
  return {
    name,
    id: `openchamber:${name}`,
    source: "openchamber",
    description: t(`chat.commandAutocomplete.command.${description}`),
    ...(isBuiltIn ? { isBuiltIn: true } : { isOpenChamber: true }),
  };
}

function commandCatalog(
  local: CommandInfo[],
  configured: readonly Command[],
  guests: readonly GuestCommandEntry[],
  goalModeEnabled: boolean,
): CommandInfo[] {
  const byName = new Map(local.map((command) => [command.name, command]));
  let index = 0;
  for (const { name, description, agent, model, scope, fromOpenCode } of configured) {
    if (goalModeEnabled && fromOpenCode && !scope && name === "goal") continue;
    const builtin = name === "init" || name === "review";
    const custom: CommandInfo = {
      id: `opencode:${scope ?? "global"}:${name}:${agent ?? ""}:${model ?? ""}:${index++}`,
      name, source: "opencode", description, agent: agent ?? undefined, model: model ?? undefined,
      isBuiltIn: builtin, isOpenChamber: name === "new-extension", scope,
    };
    const previous = byName.get(name);
    if (!previous) {
      byName.set(name, custom);
      continue;
    }
    const useCustom = builtin && previous.source === "opencode" && !previous.isBuiltIn;
    const primary = useCustom ? custom : previous;
    const alternate = useCustom ? previous : custom;
    const aliases = new Set([...primary.searchAliases ?? [], alternate.description, ...alternate.searchAliases ?? []]);
    aliases.delete(undefined);
    aliases.delete("");
    aliases.delete(primary.description);
    byName.set(name, aliases.size > 0
      ? { ...primary, searchAliases: [...aliases].filter((alias): alias is string => alias !== undefined) }
      : primary);
  }
  const reserved = reservedComposerCommandNames(configured);
  return [
    ...byName.values(),
    ...guests.flatMap(({ guestId, guestName, command }): CommandInfo[] => {
      if (reserved.has(command.name)) return [];
      reserved.add(command.name);
      return [{
        id: `extension:${guestId}:${command.name}`,
        name: command.name,
        source: "extension",
        description: command.description,
        extensionName: guestName,
      }];
    }),
  ].sort((a, b) => a.name.localeCompare(b.name));
}

function dimension(value: string | number | undefined): number | `${number}%` | "auto" | undefined {
  if (value === undefined || value === "auto") return value;
  const parsed = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|%)?$/.exec(String(value));
  if (parsed) return parsed[2] === "%" ? `${Number(parsed[1])}%` : Number(parsed[1]);
  return undefined;
}

function length(value: string | number | undefined) {
  const result = dimension(value);
  return result === "auto" ? undefined : result;
}

export function CommandAutocomplete(props: CommandAutocompleteProps) {
  const mobile = () => useUIStore((state) => state.isMobile);
  const catalog = computed(() => {
    const hasSession = Boolean(props.currentSessionId === undefined
      ? useSessionUIStore((state) => state.currentSessionId)
      : props.currentSessionId);
    const draftOpen = useSessionUIStore((state) => state.newSessionDraft?.open === true);
    const local = [
      ...(hasSession ? SESSION_COMMANDS.map(localCommand) : []),
      ...(hasSession || draftOpen ? START_COMMANDS.map(localCommand) : []),
    ];
    if (hasSession && !mobile() && !props.isVSCodeRuntime) {
      local.push(localCommand(["handoff-review", "handoffReviewDescription"]));
    }
    return commandCatalog(
      local,
      props.commandsWithMetadata ?? [],
      props.isVSCodeRuntime ? [] : props.guestCommands ?? [],
      useUIStore((state) => state.sessionGoalEnabled),
    );
  });
  const commands = computed(() => {
    if (props.rankedCommands) return props.rankedCommands;
    const query = props.searchQuery;
    if (!query) return catalog();
    const matches = catalog().filter(({ name, description, searchAliases }) =>
      [name, description, ...searchAliases ?? []].some((text) => text && matchesFuzzyQuery(text, query)));
    const ranked = rankByQuery(matches, query, ({ name }) => [name]);
    const named = new Set(ranked);
    return ranked.concat(matches.filter((command) => !named.has(command)));
  });
  // React resets the highlight when the command list itself changes (its `useEffect` on `commands`),
  // never when the same rows are rebuilt. The live list is ranked from fresh arrays on every render,
  // so the old identity check dropped the row between two key presses: ArrowDown then ArrowUp wrapped
  // from the top to the last command instead of stepping back to the first.
  const selectionKey = computed(() => `${props.searchQuery}\u0000${commands().map((command) => command.id).join("\u0000")}`);
  const selection = signal<{ index: number; key: string } | null>(null);
  const selectedIndex = () => {
    const current = selection();
    return current?.key === selectionKey() ? current.index : 0;
  };
  const selectIndex = (index: number) => selection.set({ index, key: selectionKey() });
  const refs = new Map<string, ViewRef>();
  const reveal = (ref?: ViewRef) => ref?.reveal({ vertical: "nearest", animated: false });
  effect(() => reveal(refs.get(commands()[selectedIndex()]?.id)));

  const handle: CommandAutocompleteHandle = {
    handleKeyDown(key) {
      if (key === "Escape") {
        props.onClose();
        return;
      }
      const items = commands();
      if (items.length === 0) return;
      const index = selectedIndex();
      if (key === "ArrowDown" || key === "ArrowUp") {
        const next = (index + (key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        if (next === index) reveal(refs.get(items[index].id));
        else selectIndex(next);
      } else if (key === "Enter" || key === "Tab") {
        props.onCommandSelect(items[index]);
      }
    },
  };

  effect(() => {
    const refresh = props.refreshCommands;
    void refresh?.();
  });
  effect(() => {
    const ref = props.ref;
    if (ref instanceof Function) ref(handle);
    else if (ref) ref.current = handle;
    return () => {
      if (ref instanceof Function) ref(null);
      else if (ref?.current === handle) ref.current = null;
    };
  });

  const placement = () => props.style?.top !== undefined && props.style.transform !== "translateY(-100%)" ? "bottom" : "top";
  const offset = () => {
    const marginBottom = length(props.style?.marginBottom);
    return Number.isFinite(marginBottom) ? Number(marginBottom) : props.style?.top === undefined ? 8 : 0;
  };
  const anchor = signal<ViewRef | null>(null);
  const width = signal(0);
  const anchorStyle = (): ViewStyle => {
    const style = props.style;
    return {
      start: style?.left === undefined && style?.right === undefined ? 0 : undefined,
      left: dimension(style?.left),
      right: dimension(style?.right),
      top: style?.top === undefined && (style?.bottom === undefined || style.bottom === "auto") ? 0 : dimension(style.top),
      bottom: dimension(style?.bottom),
      width: dimension(style?.width) ?? "100%",
      maxWidth: length(style?.maxWidth) ?? 560,
    };
  };
  const footerHeight = signal(FOOTER_HEIGHT);
  const naturalHeight = () => Math.max(1, commands().length) * autocompleteRowHeight(mobile()) + LIST_PADDING * 2 + (mobile() ? 0 : footerHeight());
  const maxHeight = () => props.style?.maxHeight === undefined ? props.mobileMaxHeight ?? 256 : length(props.style.maxHeight);
  const boxHeight = () => {
    const fixed = dimension(props.style?.height);
    if (fixed !== undefined && typeof fixed !== "number") return fixed;
    const cap = maxHeight();
    const height = fixed ?? naturalHeight();
    return typeof cap === "number" ? Math.min(height, cap) : height;
  };
  const overlayHeight = () => {
    const height = boxHeight();
    return typeof height === "number" ? height : undefined;
  };
  let popup: ViewRef | undefined;
  effect(() => {
    naturalHeight();
    maxHeight();
    popup?.animateLayout({ type: "spring", springDamping: 1, duration: 294 });
  });
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;

  return (
    <>
      <View
        ref={anchor.set}
        onLayout={({ bounds }) => width.set(bounds.size.width)}
        class="pointer-events-none absolute h-0 min-w-0"
        style={anchorStyle()}
      />
      <If when={width() > 0 ? anchor() : null}>
        {(target) => (
          <Overlay
            anchor={target()}
            placement={placement()}
            align="start"
            offset={offset()}
            margin={0}
            class="z-[100]"
            style={{ width: width(), height: overlayHeight() }}
            onPressOutside={() => props.onClose()}
          >
            <View
              ref={(ref) => { popup = ref; }}
              testID={props.testID}
              role="listbox"
              accessibilityLabel={t("commandPalette.title")}
              class={`w-full min-w-0 flex-col rounded-xl bg-oc-glass-popover text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
              style={{ height: boxHeight(), maxHeight: maxHeight() }}
            >
              <ScrollableOverlay outerClass="flex-1 min-h-0" contentClass="p-1" class="overscroll-none">
                <Each of={commands()} key={(command) => command.id}>
                  {(command, index) => {
                    const id = command().id;
                    const scope = () => command().isOpenChamber ? "openchamber" : command().isBuiltIn ? "opencode" : command().scope === "project" ? "project" : command().scope ? "user" : null;
                    cleanup(() => { refs.delete(id); });
                    return (
                      <View
                        testID={part(`row-${index()}`)}
                        ref={(ref) => {
                          refs.set(id, ref);
                          if (selectedIndex() === index()) reveal(ref);
                        }}
                        role="option"
                        accessibilityLabel={`/${command().name}`}
                        accessibilityState={{ selected: selectedIndex() === index() }}
                        focusable={false}
                        onPress={() => props.onCommandSelect(command())}
                        onMouseMove={({ pointerType }) => {
                          if (pointerType !== "touch" && selectedIndex() !== index()) selectIndex(index());
                        }}
                        class={`${mobile() ? "h-[35px]" : "h-8"} shrink-0 flex-row items-center gap-2 px-2 py-1.5 cursor-pointer rounded-lg ${autocompleteRowText(mobile())} ${selectedIndex() === index() ? "bg-interactive-selection text-interactive-selection-foreground" : ""}`}
                      >
                        <Text class="max-w-[60%] shrink-0 truncate font-medium">{`/${command().name}`}</Text>
                        <AutocompleteRowDetail scope={scope()} extension={command().extensionName} description={command().description} />
                      </View>
                    );
                  }}
                </Each>
                <If when={!commands().length}>
                  <Text testID={part("empty")} class={`px-2 py-1.5 ${autocompleteRowText(mobile())} text-muted-foreground`}>
                    {t("chat.commandAutocomplete.empty")}
                  </Text>
                </If>
              </ScrollableOverlay>
              <If when={!mobile()}>
                <View
                  testID={part("hint")}
                  class="shrink-0 border-t border-border px-3 py-1.5"
                  onLayout={({ bounds }) => footerHeight.set(bounds.size.height)}
                >
                  <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.autocomplete.keyboardHint")}</Text>
                </View>
              </If>
            </View>
          </Overlay>
        )}
      </If>
    </>
  );
}
