import { Text, View, computed, effect, keymap, signal, untracked } from "nsh";
import type { JSX, KeyEvent, ViewRef, InputRef } from "nsh";

import type * as Desktop from "@/lib/desktop";
import { updateDesktopSettings as persistDesktopSettings } from "@/lib/persistence";
import type * as Shortcuts from "@/lib/shortcuts";
import { shortcutSearchItemId } from "@/lib/settings/search";
import type { CustomizableShortcutAction, ShortcutActionId, ShortcutCombo } from "@/lib/shortcuts";
import { useUIStore } from "@/stores/useUIStore";

import { inPage } from "../web/page/seam";
import { createStamp, hole, stampTools } from "../web/page/stamp";
import { reportShortcutCapture } from "../host/focus";
import { t } from "../lib/i18n";
import { builtRows } from "./built-rows";
import { Button, buttonClass, stampedButton } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges, Input } from "./input/input";
import { rem } from "./root-size";
import { SettingsButtons } from "./settings-buttons";
import { newSettings, SettingsChipGroup, SettingsFieldRow, SettingsSection, stampedFieldRow } from "./settings-section";
import { settingsWindowHeight } from "./settings-window-size";
import { ShortcutRecordingDialog, updateShortcutRecordingState } from "./shortcut-recording-dialog";

const ROW_REMS = 34 / 16;

const CATEGORIES = ["session", "models", "panels", "navigation", "application"] as const;

export type KeyboardShortcutsModule = Pick<typeof Shortcuts,
  | "formatShortcutForDisplay"
  | "getCustomizableShortcutActions"
  | "getEffectiveShortcutBinding"
  | "isShortcutAvailable"
  | "isSingleChordShortcut"
  | "normalizeCombo"
  | "shortcutMatchesRecordedCombo"
  | "UNASSIGNED_SHORTCUT"
> & Partial<Pick<typeof Shortcuts, "getShortcutBindingConflicts" | "isMenuAcceleratorCombo" | "isRiskyBrowserShortcut">>
  & { shortcutRegistry: Pick<typeof Shortcuts.shortcutRegistry, "suspend"> };

export type KeyboardShortcutsDesktop = Pick<typeof Desktop,
  | "getDesktopMiniChatGlobalShortcut"
  | "getDesktopQuakeMode"
  | "setDesktopMiniChatGlobalShortcut"
  | "setDesktopQuakeModeShortcut"
>;

export type KeyboardShortcutsSettingsProps = {
  shortcuts?: KeyboardShortcutsModule;
  desktop?: KeyboardShortcutsDesktop;
  updateDesktopSettings?: typeof persistDesktopSettings;
  testID?: string;
};

type AssignmentFilter = "all" | "assigned" | "unassigned";

function ResetAllShortcutsButton(props: { persist: (overrides: Record<string, ShortcutCombo>) => void; testID?: string }) {
  const hasOverrides = computed(() => useUIStore((state) => Object.keys(state.shortcutOverrides).length > 0));
  const { confirm, dialog } = useConfirmDialog({ cancel: t("settings.common.actions.cancel") }, props.testID ? `${props.testID}-confirm` : undefined);
  return (
    <>
      {hasOverrides() ? (
        <Button
          testID={props.testID}
          variant="outline"
          size="sm"
          class="shrink-0"
          label={t("settings.openchamber.keyboardShortcuts.actions.resetAll")}
          onPress={() => {
            void confirm({
              title: t("settings.openchamber.keyboardShortcuts.resetAllDialog.title"),
              message: t("settings.openchamber.keyboardShortcuts.resetAllDialog.message"),
              action: t("settings.openchamber.keyboardShortcuts.resetAllDialog.action"),
              destructive: true,
            }).then((confirmed) => {
              if (!confirmed) return;
              useUIStore.getState().resetAllShortcutOverrides();
              props.persist({});
            });
          }}
        />
      ) : null}
      {dialog}
    </>
  );
}

type ShortcutRowProps = {
  item?: string;
  ids: { row: string | undefined; binding: string | undefined; edit: string | undefined; back: string | undefined };
  label: string;
  binding: string;
  editLabel: string;
  edit: () => void;
  backLabel: string;
  backOff: boolean;
  back: () => void;
  onHeight?: (height: number) => void;
};

const EDIT = { variant: "secondary", size: "xs", class: "!font-normal" } as const;
const BACK = { variant: "ghost", size: "xs", class: "!font-normal" } as const;

function ShortcutRow(props: ShortcutRowProps) {
  return (
    <SettingsFieldRow testID={props.ids.row} settingsItem={props.item} label={props.label} controlClass="flex-wrap" onHeight={props.onHeight}>
      <Text testID={props.ids.binding} class="min-w-32 rounded-md bg-tile-inset px-2 py-1 text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{props.binding}</Text>
      <Button {...EDIT} testID={props.ids.edit} label={props.editLabel} onPress={props.edit} />
      <Button {...BACK} testID={props.ids.back} disabled={props.backOff} label={props.backLabel} onPress={props.back} />
    </SettingsFieldRow>
  );
}

type FormatShortcut = KeyboardShortcutsModule["formatShortcutForDisplay"];
const shownCombos = new WeakMap<FormatShortcut, Map<string, string>>();

function shownCombo(format: FormatShortcut, combo: ShortcutCombo, unassignedLabel?: string): string {
  let shown = shownCombos.get(format);
  if (!shown) shownCombos.set(format, shown = new Map());
  const key = `${combo}\n${unassignedLabel ?? ""}`;
  let text = shown.get(key);
  if (text === undefined) shown.set(key, text = format(combo, unassignedLabel));
  return text;
}

function shortcutStamp(): (row: ShortcutRowProps) => JSX.Element {
  const fitsFinger = SettingsButtons();
  const nothing = () => {};
  const looks = computed(() => ({ edit: buttonClass(EDIT, fitsFinger()), back: buttonClass(BACK, fitsFinger()) }));
  const stamp = createStamp(() => (
    <ShortcutRow
      ids={{ row: hole("row"), binding: hole("binding"), edit: hole("edit"), back: hole("back") }}
      label={hole("label")}
      binding={hole("binding")}
      editLabel={hole("edit")}
      edit={nothing}
      backLabel={hole("back")}
      backOff={false}
      back={nothing}
    />
  ));
  return (row) => untracked(() => {
    let backID = row.ids.back;
    const { root, drawn, at, write } = stamp(row.ids);
    const { prop, seam } = stampTools();
    const place = stampedFieldRow(root, row.item!);
    const edit = stampedButton(at("edit"), row.edit);
    const back = stampedButton(at("back"), row.back);
    seam.reactive.renderEffect(() => {
      place();
      write("label", row.label);
      write("binding", row.binding);
      write("edit", row.editLabel);
      write("back", row.backLabel);
      edit({ label: row.editLabel, class: looks().edit });
      back({ label: row.backLabel, class: looks().back, disabled: row.backOff });
      if (row.ids.back !== backID) prop(at("back"), "testID", backID = row.ids.back);
    });
    return drawn;
  });
}

export function KeyboardShortcutsSettings(props: KeyboardShortcutsSettingsProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const persist = (nextOverrides: Record<string, ShortcutCombo>) => {
    void (props.updateDesktopSettings ?? persistDesktopSettings)({ shortcutOverrides: nextOverrides });
  };
  const unassigned = () => props.shortcuts?.UNASSIGNED_SHORTCUT ?? "";
  const shortcutOverrides = computed(() => useUIStore((state) => state.shortcutOverrides));
  const overviewFeatureAvailable = computed(() => useUIStore((state) => state.overviewFeatureAvailable));
  const editingAction = signal<CustomizableShortcutAction | null>(null);
  const query = signal("");
  const assignmentFilter = signal<AssignmentFilter>("all");
  const keyFilterChords = signal<ShortcutCombo[]>([]);
  const keyFilter = computed(() => {
    const chords = keyFilterChords();
    return chords.length > 0 && props.shortcuts ? props.shortcuts.normalizeCombo(chords.join(" ")) : null;
  });
  const recordingKey = signal(false);
  const searchFocused = signal(false);
  const capturingKeys = computed(() => recordingKey() && searchFocused());
  effect(() => {
    const registry = props.shortcuts?.shortcutRegistry;
    if (!capturingKeys() || !registry) return;
    return untracked(() => registry.suspend());
  });
  let captureRef: ViewRef | null = null;
  let searchRef: InputRef | null = null;
  const capture = reportShortcutCapture();

  const globalMiniChatCombo = signal<ShortcutCombo | null>(null);
  const refreshGlobalMiniChatCombo = () => {
    const read = props.desktop?.getDesktopMiniChatGlobalShortcut;
    if (!read) return;
    void read().then((status) => globalMiniChatCombo.set(status?.combo ?? null)).catch(() => {});
  };
  const globalQuakeCombo = signal<ShortcutCombo | null>(null);
  const refreshGlobalQuakeCombo = () => {
    const read = props.desktop?.getDesktopQuakeMode;
    if (!read) return;
    void read().then((status) => globalQuakeCombo.set(status?.combo ?? null)).catch(() => {});
  };
  refreshGlobalMiniChatCombo();
  refreshGlobalQuakeCombo();

  const actions = computed<readonly CustomizableShortcutAction[]>(() => {
    const shortcuts = props.shortcuts;
    if (!shortcuts) return [];
    const overview = overviewFeatureAvailable();
    return shortcuts.getCustomizableShortcutActions().filter((action) => shortcuts.isShortcutAvailable(action, overview));
  });
  effect(() => {
    const editing = editingAction();
    if (editing && !actions().includes(editing)) untracked(() => editingAction.set(null));
  });

  const binding = (action: CustomizableShortcutAction) => props.shortcuts?.getEffectiveShortcutBinding(action, shortcutOverrides()) ?? "";
  const save = (actionId: ShortcutActionId, combo: ShortcutCombo, replaceActionId?: ShortcutActionId) => {
    const store = useUIStore.getState();
    const nextOverrides = { ...store.shortcutOverrides, [actionId]: combo };
    store.setShortcutOverride(actionId, combo);
    if (replaceActionId === "mini_chat_global") {
      void props.desktop?.setDesktopMiniChatGlobalShortcut(null).then((status) => {
        if (status) globalMiniChatCombo.set(status.combo);
      });
    } else if (replaceActionId === "quake_mode_global") {
      void props.desktop?.setDesktopQuakeModeShortcut(unassigned()).then((status) => {
        if (status) globalQuakeCombo.set(status.combo);
      });
    } else if (replaceActionId) {
      nextOverrides[replaceActionId] = unassigned();
      store.setShortcutOverride(replaceActionId, unassigned());
    }
    persist(nextOverrides);
  };
  const resetOne = (actionId: ShortcutActionId) => {
    const store = useUIStore.getState();
    const nextOverrides = { ...store.shortcutOverrides };
    delete nextOverrides[actionId];
    store.clearShortcutOverride(actionId);
    persist(nextOverrides);
  };
  const format = (combo: ShortcutCombo, unassignedLabel?: string) => props.shortcuts ? shownCombo(props.shortcuts.formatShortcutForDisplay, combo, unassignedLabel) : combo;
  const shortcutDisplay = (action: CustomizableShortcutAction): string => {
    const isPrefixStyle = "prefixStyle" in action && action.prefixStyle;
    const combo = binding(action);
    const formatted = format(combo, t("settings.openchamber.keyboardShortcuts.unassigned"));
    if (!isPrefixStyle || !combo || combo === unassigned()) return formatted;
    const suffix = action.id === "switch_session_tab"
      ? t("settings.openchamber.keyboardShortcuts.action.switch_session_tab.suffix")
      : t("settings.openchamber.keyboardShortcuts.action.switch_context_surface.suffix");
    return `${formatted}${suffix}`;
  };

  const recorderOverrides = computed(() => {
    const overrides = { ...shortcutOverrides() };
    const miniChat = globalMiniChatCombo();
    const quake = globalQuakeCombo();
    if (miniChat) overrides.mini_chat_global = miniChat;
    if (quake) overrides.quake_mode_global = quake;
    return overrides;
  });

  const isAssigned = (action: CustomizableShortcutAction): boolean => {
    const combo = binding(action);
    return combo !== "" && combo !== unassigned();
  };

  const visibleActions = computed(() => {
    const needle = query().trim().toLowerCase();
    const filter = assignmentFilter();
    const recorded = keyFilter();
    const overrides = shortcutOverrides();
    const shortcuts = props.shortcuts;
    return actions().filter((action) => {
      if (filter !== "all" && isAssigned(action) !== (filter === "assigned")) return false;
      if (recorded && shortcuts && !shortcuts.shortcutMatchesRecordedCombo(action, recorded, overrides)) return false;
      if (!needle) return true;
      const label = t(action.settingsLabelKey).toLowerCase();
      const idText = action.id.replace(/_/g, " ");
      const combo = isAssigned(action) ? binding(action).toLowerCase() : "";
      return label.includes(needle) || idText.includes(needle) || combo.includes(needle);
    });
  });

  const hasVisibleActions = () => visibleActions().length > 0;
  const activeFilterLabel = () => {
    const recorded = keyFilter();
    return recorded ? format(recorded) : query().trim() || t(`settings.openchamber.keyboardShortcuts.filter.${assignmentFilter()}`);
  };
  const visibleCategories = computed(() => CATEGORIES.filter((category) => visibleActions().some((action) => action.category === category)));

  const positions = computed(() => new Map(visibleCategories()
    .flatMap((category) => visibleActions().filter((action) => action.category === category))
    .map((action, position) => [action, position])));
  const isNew = newSettings();
  const stampRow = shortcutStamp();
  const rowHeight = signal<number | null>(null);
  const firstRows = Math.ceil(untracked(settingsWindowHeight) / untracked(() => rem(ROW_REMS)));
  const built = builtRows(firstRows, () => positions().size);
  const heights = new Map<string, number>();
  const measured = (id: string, height: number) => {
    heights.set(id, height);
    if (heights.size < Math.min(firstRows, untracked(positions).size)) return;
    rowHeight.set([...heights.values()].reduce((sum, one) => sum + one, 0) / heights.size);
  };

  effect(() => {
    if (!searchFocused() || recordingKey() || !query()) return;
    const unbind = keymap.bind("escape", () => query.set(""), { forFocus: true, when: "always", overFocused: true });
    return unbind;
  });

  const startRecording = () => {
    query.set("");
    keyFilterChords.set([]);
    const next = !untracked(recordingKey);
    recordingKey.set(next);
    if (!next) {
      capture.onBlur();
      searchFocused.set(false);
    }
    queueMicrotask(() => (next ? captureRef : searchRef)?.focus());
  };

  const recordKey = (event: KeyEvent) => {
    if (event.repeat) return;
    const { modifiers } = event;
    if (event.key === "Escape" && !modifiers.alt && !modifiers.control && !modifiers.platform && !modifiers.shift) {
      keyFilterChords.set([]);
      return;
    }
    const chords = untracked(keyFilterChords);
    const next = updateShortcutRecordingState(
      { chords, livePreview: null, settled: chords.length >= 2 },
      {
        altKey: modifiers.alt,
        code: event.code,
        ctrlKey: modifiers.control,
        isComposing: false,
        key: event.key,
        metaKey: modifiers.platform,
        repeat: event.repeat,
        shiftKey: modifiers.shift,
      },
      "keydown",
      2,
      { recordBackspace: true },
    );
    keyFilterChords.set(next.chords);
  };

  return (
    <View testID={props.testID} class="min-w-0">
      <View class={cx("mb-6 flex-col items-start gap-3 @xl:max-w-[30.25rem]", hasVisibleActions() && "mb-10")}>
        <View testID={id("search-row")} class="relative w-full justify-center">
          {recordingKey() ? (
            <View
              testID={id("key-capture")}
              ref={(ref: ViewRef) => { captureRef = ref; }}
              focusable
              accessibilityLabel={t("settings.common.sidebar.searchPlaceholder")}
              captureKeys="all"
              class={cx(FIELD_SURFACE, "h-8 w-full flex-row items-center ps-7")}
              onFocus={() => { capture.onFocus(); searchFocused.set(true); }}
              onBlur={() => { capture.onBlur(); searchFocused.set(false); }}
              onPress={() => captureRef?.focus()}
              onKeyDown={recordKey}
            >
              <FieldEdges radius={7} />
              {keyFilter() ? null : (
                <Text class="text-[14px] leading-[21px] text-muted-foreground">{t("settings.common.sidebar.searchPlaceholder")}</Text>
              )}
            </View>
          ) : (
            <Input
              testID={id("search")}
              inputRef={(node) => { searchRef = node; }}
              value={query()}
              onChange={(value) => query.set(value)}
              onFocus={() => searchFocused.set(true)}
              onBlur={() => searchFocused.set(false)}
              placeholder={t("settings.common.sidebar.searchPlaceholder")}
              label={t("settings.common.sidebar.searchPlaceholder")}
              inputClass="ps-[18px] pe-[54px]"
            />
          )}
          <Icon name="search" class="pointer-events-none absolute start-2 size-3.5 text-muted-foreground" />
          {keyFilter() ? (
            <View testID={id("key-filter")} class="pointer-events-none absolute start-7 rounded-md bg-tile-inset px-1.5 py-0.5">
              <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{format(keyFilter() ?? "")}</Text>
            </View>
          ) : null}
          <View class="absolute end-1 flex-row items-center gap-0.5">
            {recordingKey() ? (
              <View testID={id("recording")} class="me-1 rounded-sm bg-muted px-1.5 py-0.5">
                <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.openchamber.keyboardShortcuts.findByKey.recording")}</Text>
              </View>
            ) : null}
            {keyFilter() || query() ? (
              <Button
                testID={id("clear-search")}
                variant="ghost"
                size="xs"
                class="w-[1.625rem] !font-normal"
                accessibilityLabel={t("settings.common.sidebar.clearSearch")}
                onPress={() => {
                  keyFilterChords.set([]);
                  query.set("");
                  (untracked(recordingKey) ? captureRef : searchRef)?.focus();
                }}
              >
                <Icon name="close" class="size-3.5" />
              </Button>
            ) : null}
            <Button
              testID={id("find-by-key")}
              variant="ghost"
              size="xs"
              class={cx("w-[1.625rem] !font-normal", recordingKey() && "bg-interactive-selection text-primary-base")}
              pressed={recordingKey()}
              accessibilityLabel={t("settings.openchamber.keyboardShortcuts.findByKey.button")}
              onPress={startRecording}
            >
              <Icon name="keyboard" class="size-3.5" />
            </Button>
          </View>
        </View>
        <View class="w-full flex-row items-center justify-between gap-3">
          <SettingsChipGroup
            testID={id("filter")}
            value={assignmentFilter()}
            accessibilityLabel={t("settings.openchamber.keyboardShortcuts.title")}
            onChange={(value: AssignmentFilter) => assignmentFilter.set(value)}
            options={[
              { value: "all", label: t("settings.openchamber.keyboardShortcuts.filter.all") },
              { value: "assigned", label: t("settings.openchamber.keyboardShortcuts.filter.assigned") },
              { value: "unassigned", label: t("settings.openchamber.keyboardShortcuts.filter.unassigned") },
            ]}
          />
          <ResetAllShortcutsButton testID={id("reset-all")} persist={persist} />
        </View>
      </View>
      {!hasVisibleActions() ? (
        <Text testID={id("no-matches")} class="px-2 py-6 text-center text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {t("settings.common.sidebar.noMatches", { query: activeFilterLabel() })}
        </Text>
      ) : null}
      <View>
        <Each of={visibleCategories()}>
          {(category: () => (typeof CATEGORIES)[number], visibleIndex: () => number) => (
            <SettingsSection
              testID={id(`category-${category()}`)}
              settingsItem={visibleIndex() === 0 ? "shortcuts.keyboard-shortcuts" : undefined}
              title={t(`settings.openchamber.keyboardShortcuts.category.${category()}`)}
            >
              <View>
                <Each of={visibleActions().filter((action) => action.category === category())}>
                  {(shown: () => CustomizableShortcutAction) => {
                    const action = untracked(shown);
                    const searchID = shortcutSearchItemId(action.id);
                    const [rowID, bindingID, editID, resetID, clearID] = untracked(() =>
                      ["row", "binding", "edit", "reset", "clear"].map((name) => id(`${name}-${action.id}`)));
                    const onHeight = !inPage() && untracked(() => (positions().get(action) ?? 0) < firstRows)
                      ? (height: number) => measured(action.id, height) : undefined;
                    const changed = () => action.id in shortcutOverrides();
                    let stays = false;
                    const ready = computed(() => stays ||= (positions().get(action) ?? 0) < built());
                    const row: ShortcutRowProps = {
                      item: searchID,
                      ids: { row: rowID, binding: bindingID, edit: editID, get back() { return changed() ? resetID : clearID; } },
                      get label() { return t(action.settingsLabelKey); },
                      get binding() { return shortcutDisplay(action); },
                      get editLabel() { return t("settings.openchamber.keyboardShortcuts.actions.edit"); },
                      edit: () => {
                        refreshGlobalMiniChatCombo();
                        refreshGlobalQuakeCombo();
                        editingAction.set(action);
                      },
                      get backLabel() { return t(changed() ? "settings.common.actions.reset" : "settings.openchamber.keyboardShortcuts.actions.clear"); },
                      get backOff() { return !changed() && !isAssigned(action); },
                      back: () => changed() ? resetOne(action.id) : save(action.id, unassigned()),
                      onHeight,
                    };
                    const stamped = computed(() => inPage() && !isNew(searchID));
                    return () => stamped() ? stampRow(row) : ready() ? (
                      <ShortcutRow {...row} />
                    ) : <View style={{ height: rowHeight() ?? rem(ROW_REMS) }} />;
                  }}
                </Each>
              </View>
            </SettingsSection>
          )}
        </Each>
      </View>
      <ShortcutRecordingDialog
        testID={id("edit-dialog")}
        action={editingAction()}
        overrides={recorderOverrides()}
        formatShortcutForDisplay={props.shortcuts?.formatShortcutForDisplay}
        getShortcutBindingConflicts={props.shortcuts?.getShortcutBindingConflicts}
        isShortcutAvailable={props.shortcuts?.isShortcutAvailable}
        isMenuAcceleratorCombo={props.shortcuts?.isMenuAcceleratorCombo}
        isRiskyBrowserShortcut={props.shortcuts?.isRiskyBrowserShortcut}
        maxChords={editingAction() && props.shortcuts?.isSingleChordShortcut(editingAction()!) ? 1 : undefined}
        onSave={save}
        onOpenChange={(open: boolean) => {
          if (!open) editingAction.set(null);
        }}
      />
    </View>
  );
}
