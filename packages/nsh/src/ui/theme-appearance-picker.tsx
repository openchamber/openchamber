import { computed, effect, platform, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, KeyEvent, ScrollRef, ViewRef } from "nsh";
import { FileDropZone } from "openchamber-native";
import { useContext } from "react";

import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { getDropdownNavigationKey } from "@/components/ui/dropdown-navigation";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "@/lib/runtime-switch";
import { MAX_THEME_IMPORT_BYTES, ThemeImportError } from "@/lib/theme/importErrors";
import { inspectThemePackage, isThemePackageFile, MAX_THEME_PACKAGE_BYTES } from "@/lib/theme/themePackage";
import type { ThemeExtension } from "@/lib/theme/vscode/catalog";
import type { Theme, ThemeMode } from "@/types/theme";

import { dominantTextDirection } from "@/lib/i18n/textDirection";
import { direction, t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { fadeMask, scrollEdges } from "./scroll-shadow";
import { settingsAnchor } from "./settings-anchors";
import { SettingsCardSearch } from "./settings-cards";
import { SETTINGS_RAISED_CLASS, SettingsChipGroup, SettingsSection } from "./settings-section";
import { ThemeImportButton, type ThemeFile, type ThemeImportResult } from "./theme-import-button";
import { ThemeSchematic, type ThemeSchematicLayout } from "./theme-schematic";
import { plainToast as toast } from "./toast";
import { useThemePackageInstaller } from "./use-theme-package-installer";

declare module "nsh/types" {
  interface ScrollProps {
    /** Draw the scrollbar using the browser on desktop web. */
    browserScrollbar?: boolean;
  }
}

const overlayScrollbar = platform.os === "web" || platform.idiom === "phone" || platform.idiom === "pad";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const LIST_FADE = 12;

type ThemeVariant = "light" | "dark";

const MODE_OPTIONS = [
  { value: "system", labelKey: "settings.openchamber.visual.option.themeMode.system" },
  { value: "light", labelKey: "settings.openchamber.visual.option.themeMode.light" },
  { value: "dark", labelKey: "settings.openchamber.visual.option.themeMode.dark" },
] as const satisfies ReadonlyArray<{ value: ThemeMode; labelKey: string }>;

const themeLabel = (theme: Theme): string => {
  const suffix = theme.metadata.variant === "dark" ? " Dark" : " Light";
  const name = theme.metadata.name;
  return name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
};

const filterThemes = (themes: Theme[], query: string): Theme[] => {
  const needle = query.trim().toLowerCase();
  if (!needle) return themes;
  const rank = (name: string) => {
    if (name.startsWith(needle)) return 0;
    if (name.split(/[\s()\-_]+/).some((word) => word.startsWith(needle))) return 1;
    return name.includes(needle) ? 2 : -1;
  };
  return themes
    .map((theme) => ({ theme, rank: rank(themeLabel(theme).toLowerCase()) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.theme);
};

const keyOf = (event: KeyEvent) =>
  getDropdownNavigationKey({
    key: event.key,
    code: event.code,
    ctrlKey: event.modifiers.control,
    metaKey: event.modifiers.platform,
    altKey: event.modifiers.alt,
    shiftKey: event.modifiers.shift,
  }) ?? event.key;

export type ThemeAppearancePickerProps = {
  themeSystem?: ThemeContextValue;
  isMobile?: boolean;
  variantTab?: ThemeVariant | null;
  onVariantTabChange?: (variant: ThemeVariant) => void;
  exportTheme?: (themeId: string) => Promise<void>;
  isThemePackageFile?: (name: string) => boolean;
  importThemeFile?: Parameters<typeof ThemeImportButton>[0]["importThemeFile"];
  layoutDirection?: "ltr" | "rtl";
  testID?: string;
};

const searchThemeCatalog = async (query: string, signal: AbortSignal) => (await import("@/lib/theme/vscode/catalog")).searchThemeCatalog(query, signal);
const readThemePackage = async (extension: ThemeExtension, signal: AbortSignal) => (await import("@/lib/theme/vscode/catalog")).readThemePackage(extension, signal);

export function ThemeAppearancePicker(props: ThemeAppearancePickerProps) {
  const contextValue = useHook(() => useContext(ThemeSystemContext));
  const system = () => props.themeSystem ?? contextValue();
  const hasSystem = computed(() => system() !== undefined);
  const importTheme: ThemeContextValue["importTheme"] = (source, options) => {
    const themeSystem = system();
    if (!themeSystem) return Promise.reject(new ThemeImportError("unsupported"));
    return themeSystem.importTheme(source, options);
  };
  const installer = useThemePackageInstaller({ inspectThemePackage, importTheme });
  const isPackage = (name: string) => (props.isThemePackageFile ?? isThemePackageFile)(name);
  const importThemeFile = async (file: ThemeFile): Promise<ThemeImportResult> => {
    if (props.importThemeFile) return props.importThemeFile(file);
    if (file.size > MAX_THEME_IMPORT_BYTES) return { ok: false, code: "size" };
    try {
      const { importVSCodeTheme } = await import("@/lib/theme/vscode/import");
      const definition = importVSCodeTheme(await file.text(), file.name);
      const theme = await importTheme(definition);
      return { ok: true, name: theme.metadata.name };
    } catch (error) {
      return { ok: false, code: error instanceof ThemeImportError ? error.code : "invalid" };
    }
  };
  const ownVariant = signal<ThemeVariant | null>(null);
  const previewId = signal<string | null>(null);
  const query = signal("");
  const dropping = signal(false);
  const dropReads = new Map<number, () => boolean>();
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const modeRefs = new Map<ThemeMode, ViewRef>();
  const focusWanted = signal<ThemeMode | null>(null);
  effect(() => {
    const mode = focusWanted();
    if (!mode || system()?.themeMode !== mode) return;
    focusWanted.set(null);
    requestAnimationFrame(() => modeRefs.get(mode)?.focus());
  });
  const lightAnchor = settingsAnchor(() => "appearance.light-theme");
  const darkAnchor = settingsAnchor(() => "appearance.dark-theme");

  const chosenVariant = () => (props.variantTab !== undefined ? props.variantTab : ownVariant());
  const setVariant = (next: ThemeVariant) => {
    ownVariant.set(next);
    props.onVariantTabChange?.(next);
  };
  const layout = (): ThemeSchematicLayout => (props.isMobile ? "phone" : "desktop");

  return () => {
    if (!hasSystem()) return null;
    const variant = (): ThemeVariant => {
      const theme = system();
      return chosenVariant() ?? (theme?.themeMode === "system" ? theme.currentTheme.metadata.variant : theme?.themeMode ?? "light");
    };
    const sorted = computed(() => [...(system()?.availableThemes ?? [])].sort((a, b) => themeLabel(a).localeCompare(themeLabel(b))));
    const byVariant = (variant: ThemeVariant) => sorted().filter((entry) => entry.metadata.variant === variant);
    const selectedTheme = (variant: ThemeVariant) => {
      const theme = system();
      const id = variant === "light" ? theme?.lightThemeId : theme?.darkThemeId;
      const themes = byVariant(variant);
      return themes.find((entry) => entry.metadata.id === id) ?? themes[0];
    };
    const preview = () => sorted().find((entry) => entry.metadata.id === previewId());
    const shown = (variant: ThemeVariant) => {
      const entry = preview();
      return entry?.metadata.variant === variant ? entry : selectedTheme(variant);
    };

    const selectMode = (mode: ThemeMode) => {
      system()?.setThemeMode(mode);
      if (mode !== "system") setVariant(mode);
    };
    const selectTheme = (entry: Theme) => {
      previewId.set(null);
      if (entry.metadata.variant === "light") system()?.setLightThemePreference(entry.metadata.id);
      else system()?.setDarkThemePreference(entry.metadata.id);
    };

    const modeKey = (event: KeyEvent, index: number, value: ThemeMode) => {
      if (event.key === " " || event.key === "Enter") {
        selectMode(value);
        return;
      }
      const rtl = (props.layoutDirection ?? direction()) === "rtl";
      const forward = rtl ? "ArrowLeft" : "ArrowRight";
      const backward = rtl ? "ArrowRight" : "ArrowLeft";
      const step = event.key === forward || event.key === "ArrowDown" ? 1 : event.key === backward || event.key === "ArrowUp" ? -1 : 0;
      if (!step) return;
      const next = MODE_OPTIONS[(index + step + MODE_OPTIONS.length) % MODE_OPTIONS.length];
      if (!next) return;
      selectMode(next.value);
      focusWanted.set(next.value);
    };

    return (
      <View testID={props.testID} class="flex-col">
        <SettingsSection title={t("settings.openchamber.visual.section.colorMode")} settingsItem="appearance.color-mode">
          <View
            testID={part("modes")}
            role="radiogroup"
            accessibilityLabel={t("settings.openchamber.visual.section.colorMode")}
            class="flex-row gap-1 rounded-2xl bg-foreground/4 p-1 shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)] @xl:gap-1.5 dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]"
          >
            {MODE_OPTIONS.map((option, index) => {
              const selected = () => system()?.themeMode === option.value;
              return (
                <View
                  testID={part(`mode-${option.value}`)}
                  ref={(ref: ViewRef) => modeRefs.set(option.value, ref)}
                  role="radio"
                  accessibilityLabel={t(option.labelKey)}
                  accessibilityState={{ checked: selected() }}
                  focusable={selected()}
                  captureKeys={["space", "enter", "left", "right", "up", "down"]}
                  onPress={() => {
                    selectMode(option.value);
                    focusWanted.set(option.value);
                  }}
                  onKeyDown={(event) => modeKey(event, index, option.value)}
                  class={cx(
                    "min-w-0 flex-1 flex-col items-center gap-0.5 rounded-xl px-1.5 pt-1.5 pb-0.5",
                    LABEL,
                    selected()
                      ? `${SETTINGS_RAISED_CLASS} bg-surface-background text-foreground dark:bg-surface-elevated`
                      : "text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover",
                  )}
                >
                  {selectedTheme("light") && selectedTheme("dark") ? (
                    <ThemeSchematic
                      layout={layout()}
                      theme={shown(option.value === "light" ? "light" : "dark")}
                      splitWith={option.value === "system" ? shown("light") : undefined}
                      className="w-full rounded-lg"
                    />
                  ) : null}
                  <Text class="w-full truncate whitespace-nowrap text-center">{t(option.labelKey)}</Text>
                </View>
              );
            })}
          </View>
        </SettingsSection>

        <SettingsSection
          title={t("settings.openchamber.visual.section.themes")}
          class="pt-4"
          info={
            <View class="flex-col">
              <Text>{t("settings.openchamber.visual.field.themeImportInfoTooltip")}</Text>
              <Text class="mt-1">{t("settings.themeImport.catalogHint")}</Text>
            </View>
          }
          headerAction={
            <ThemeImportButton
              installer={installer}
              customThemesLoading={system()?.customThemesLoading}
              isThemePackageFile={isPackage}
              importThemeFile={importThemeFile}
              catalog={{ searchThemeCatalog, readThemePackage, importTheme, isMobileDevice: props.isMobile }}
              testID={part("import")}
            />
          }
        >
          {installer.dialog}
          <FileDropZone
            maxBytes={MAX_THEME_PACKAGE_BYTES}
            readInBackground
            onReading={({ id }) => {
              const isCurrent = captureRuntimeInstance();
              const base = getRuntimeApiBaseUrl();
              dropReads.set(id, () => isCurrent() && base === getRuntimeApiBaseUrl());
            }}
            onFiles={({ files }) => {
              dropping.set(false);
              const isCurrent = dropReads.get(files.id);
              dropReads.delete(files.id);
              if (files.id && !isCurrent?.()) return;
              const picked = files.items.find((entry) => isPackage(entry.filename));
              if (picked) void installer.install(new File([picked.bytes], picked.filename, { type: picked.mime }));
              else if (files.tooLarge.some(isPackage)) toast.error(t("settings.themePackage.error.size"));
              else toast.error(t("settings.themePackage.error.invalid"));
            }}
          >
            <View
              class="relative flex-col gap-3"
              onFileDragEnter={() => dropping.set(true)}
              onFileDragLeave={() => dropping.set(false)}
            >
              <View class="flex-row flex-wrap items-center justify-between gap-2">
                <SettingsChipGroup
                  value={variant()}
                  onChange={setVariant}
                  accessibilityLabel={t("settings.openchamber.visual.section.themes")}
                  class="max-w-full"
                  options={[
                    {
                      value: "light",
                      label: (
                        <View ref={lightAnchor.ref} testID={part("tab-light")} class={cx("min-w-0 flex-row items-center gap-1.5", lightAnchor.highlightClass())}>
                          <Icon name="sun" class="size-3.5 shrink-0" />
                          <Text>{t("settings.openchamber.visual.option.themeMode.light")}</Text>
                        </View>
                      ),
                    },
                    {
                      value: "dark",
                      label: (
                        <View ref={darkAnchor.ref} testID={part("tab-dark")} class={cx("min-w-0 flex-row items-center gap-1.5", darkAnchor.highlightClass())}>
                          <Icon name="moon" class="size-3.5 shrink-0" />
                          <Text>{t("settings.openchamber.visual.option.themeMode.dark")}</Text>
                        </View>
                      ),
                    },
                  ]}
                />
                <SettingsCardSearch
                  testID={part("search")}
                  value={query()}
                  onChange={(value: string) => query.set(value)}
                  placeholder={t("settings.themeImport.search")}
                  compact
                  class={cx("mb-0", props.isMobile ? "w-full max-w-none" : "w-56")}
                />
              </View>
              <Each of={[variant()]}>
                {(current) => (
                  <ThemeList
                    testID={part("list")}
                    themes={filterThemes(byVariant(current()), query())}
                    emptyText={query().trim() ? t("settings.openchamber.visual.field.noThemesMatch", { query: query().trim() }) : null}
                    selectedId={selectedTheme(current())?.metadata.id}
                    ariaLabel={t(current() === "light" ? "settings.openchamber.visual.field.lightTheme" : "settings.openchamber.visual.field.darkTheme")}
                    touch={props.isMobile === true}
                    customThemeIds={system()?.customThemeIds ?? []}
                    deleteImportedTheme={async (id) => system()?.deleteImportedTheme(id)}
                    exportTheme={props.exportTheme}
                    onSelect={selectTheme}
                    onPreview={(id) => previewId.set(id)}
                  />
                )}
              </Each>
              {dropping() ? (
                <View class="pointer-events-none absolute inset-0 z-10 items-center justify-center rounded-xl border-2 border-dashed border-primary bg-background px-4">
                  <Text class={cx("text-center text-foreground", LABEL)}>{t("settings.themePackage.drop")}</Text>
                </View>
              ) : null}
            </View>
          </FileDropZone>
        </SettingsSection>
      </View>
    );
  };
}

type ThemeListProps = {
  themes: Theme[];
  emptyText: string | null;
  selectedId: string | undefined;
  ariaLabel: string;
  touch: boolean;
  customThemeIds: readonly string[];
  deleteImportedTheme: (themeId: string) => Promise<void>;
  exportTheme?: (themeId: string) => Promise<void>;
  onSelect: (theme: Theme) => void;
  onPreview: (id: string | null) => void;
  testID?: string;
};

const chosenPlaces = new Map<string, number>();

const LIST_HEIGHT = 328;
const SETTINGS_SIDEBAR = 256;
const PAGE_PADDING = 48;
const TWO_COLUMNS_FROM = 576;

const expectedPlace = (themes: readonly Theme[], selectedId: string | undefined, touch: boolean): number => {
  const index = themes.findIndex((theme) => theme.metadata.id === selectedId);
  const page = Math.min(windowSize().width * 0.9, 1200) - SETTINGS_SIDEBAR - PAGE_PADDING;
  const columns = !touch && page >= TWO_COLUMNS_FROM ? 2 : 1;
  const row = touch ? 44 : 32;
  const content = Math.ceil(themes.length / columns) * row;
  if (index < 0 || content <= LIST_HEIGHT) return 0;
  const centred = LIST_FADE + Math.floor(index / columns) * row - (LIST_HEIGHT - row) / 2;
  return Math.max(0, Math.floor(centred / row) * row);
};

function ThemeList(props: ThemeListProps) {
  const deletingId = signal<string | null>(null);
  const focusedId = signal<string | null>(null);
  let focusWithin = false;
  const rows = new Map<string, ViewRef>();
  const boxes = new Map<string, { top: number; height: number }>();
  let scroller: ScrollRef | undefined;
  let revealed = false;
  const placeKey = () => JSON.stringify([props.testID, props.selectedId, props.themes.length]);
  const startsAt = untracked(() => chosenPlaces.get(placeKey()) ?? expectedPlace(props.themes, props.selectedId, props.touch));
  const offset = signal(startsAt);
  const viewport = signal(0);
  const contentHeight = signal(0);
  const mask = () => fadeMask(scrollEdges({ at: offset(), content: contentHeight(), viewport: viewport() }, 0), LIST_FADE, "vertical", viewport());
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const selectedId = computed(() => props.selectedId);
  const tabStopId = computed(() =>
    props.themes.some((theme) => theme.metadata.id === focusedId()) ? focusedId() : selectedId() ?? props.themes[0]?.metadata.id ?? null);
  const rowSize = computed(() => (props.touch ? "min-h-11" : "h-8"));
  const shared = computed(() => ({ custom: new Set(props.customThemeIds), exports: props.exportTheme !== undefined }));

  const revealSelected = () => {
    const height = viewport();
    const box = props.selectedId === undefined ? undefined : boxes.get(props.selectedId);
    if (!scroller || !box) return;
    const opening = !revealed;
    revealed = true;
    const visible = box.top >= offset() && box.top + box.height <= offset() + height;
    if (contentHeight() <= height || (visible && !opening)) return;
    const centred = Math.max(0, box.top - (height - box.height) / 2);
    let y = 0;
    for (const theme of props.themes) {
      const top = (boxes.get(theme.metadata.id)?.top ?? 0) - LIST_FADE;
      if (top <= centred) y = Math.max(y, top);
    }
    chosenPlaces.set(placeKey(), y);
    if (Math.abs(offset() - y) > 1) scroller.scrollTo({ y, animated: false });
  };

  effect(() => {
    if (!contentHeight() || !viewport()) return;
    requestAnimationFrame(revealSelected);
  });

  const keepVisible = (id: string) => {
    const box = boxes.get(id);
    if (!scroller || !box) return;
    const above = box.top - LIST_FADE;
    const below = box.top + box.height + LIST_FADE - viewport();
    if (above < offset()) scroller.scrollTo({ y: Math.max(0, above), animated: false });
    else if (below > offset()) scroller.scrollTo({ y: below, animated: false });
  };

  const focusRow = (id: string | undefined) => {
    if (!id) return;
    focusedId.set(id);
    requestAnimationFrame(() => {
      rows.get(id)?.focus();
      keepVisible(id);
    });
  };

  const exportTheme = async (theme: Theme) => {
    try {
      await props.exportTheme?.(theme.metadata.id);
    } catch {
      toast.error(t("settings.themePackage.exportError"));
    }
  };

  const remove = async (theme: Theme, index: number, hadFocus: boolean) => {
    if (deletingId()) return;
    const id = theme.metadata.id;
    const neighbour = props.themes[index + 1] ?? props.themes[index - 1];
    deletingId.set(id);
    try {
      await props.deleteImportedTheme(id);
      props.onPreview(null);
      if (hadFocus) setTimeout(() => focusRow(neighbour?.metadata.id), 0);
    } catch {
      toast.error(t("settings.themeImport.deleteError"));
    } finally {
      deletingId.set(null);
    }
  };

  const keyDown = (event: KeyEvent, theme: Theme, index: number) => {
    const key = keyOf(event);
    const target = key === "ArrowDown" ? props.themes[index + 1]
      : key === "ArrowUp" ? props.themes[index - 1]
        : key === "Home" ? props.themes[0]
          : key === "End" ? props.themes[props.themes.length - 1]
            : undefined;
    if (target) {
      focusRow(target.metadata.id);
      props.onPreview(target.metadata.id);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      props.onSelect(theme);
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && props.customThemeIds.includes(theme.metadata.id)) {
      void remove(theme, index, true);
    }
  };

  return (
    <Scroll
      browserScrollbar
      testID={props.testID}
      contentOffset={{ x: 0, y: startsAt }}
      ref={(ref) => { scroller = ref; }}
      class="relative max-h-[20.5rem] flex-col overflow-hidden rounded-xl bg-oc-tile px-1 py-3"
      style={{ maskImage: mask(), paddingEnd: !overlayScrollbar && contentHeight() > viewport() && viewport() > 0 ? 15 : undefined }}
      onLayout={({ bounds }) => viewport.set(bounds.size.height)}
      onScroll={({ offset: at, contentSize, size }) => {
        offset.set(at.y);
        contentHeight.set(contentSize.height);
        viewport.set(size.height);
      }}
      onMouseLeave={() => props.onPreview(null)}
      onFocusIn={() => { focusWithin = true; }}
      onFocusOut={() => {
        focusWithin = false;
        props.onPreview(null);
      }}
    >
      <View class="flex-col" onLayout={({ bounds }) => contentHeight.set(bounds.size.height)}>
        {props.themes.length === 0 && props.emptyText ? (
          <Text testID={part("empty")} accessibilityLiveRegion="polite" class={cx("px-2 py-6 text-center text-muted-foreground", LABEL)}>{props.emptyText}</Text>
        ) : null}
        <View testID={part("listbox")} role="listbox" accessibilityLabel={props.ariaLabel} class="grid grid-cols-1 gap-x-1 @xl:grid-cols-2">
          {props.themes.map((theme, index) => {
            const id = theme.metadata.id;
            const selected = () => id === selectedId();
            const label = themeLabel(theme);
            const labelStyle = { direction: dominantTextDirection(label) };
            const optionID = untracked(() => part(`option-${id}`));
            const deletable = shared().custom.has(id);
            const exportable = deletable && shared().exports;
            return (
              <View
                testID={optionID}
                ref={(ref: ViewRef) => rows.set(id, ref)}
                role="option"
                accessibilityLabel={label}
                accessibilityState={{ selected: selected() }}
                focusable={id === tabStopId()}
                captureKeys={["up", "down", "home", "end", "enter", "space", "delete", "backspace", "ctrl+n", "ctrl+p"]}
                onPress={() => {
                  focusedId.set(id);
                  props.onSelect(theme);
                  requestAnimationFrame(() => rows.get(id)?.focus());
                }}
                onKeyDown={(event) => keyDown(event, theme, index)}
                onLayout={({ bounds }) => boxes.set(id, { top: LIST_FADE + bounds.origin.y, height: bounds.size.height })}
                onFocus={() => focusedId.set(id)}
                onMouseEnter={(event) => {
                  if (event.pointerType === "mouse") props.onPreview(id);
                }}
                class={cx(
                  "relative min-w-0 flex-row items-center gap-2.5 rounded-md ps-2",
                  LABEL,
                  rowSize(),
                  deletable ? "pe-1" : "pe-2",
                  selected()
                    ? "bg-oc-selected text-interactive-selection-foreground"
                    : "text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:bg-interactive-hover focus-visible:text-foreground",
                )}
              >
                <ThemeSwatch theme={theme} />
                <Text class="min-w-0 flex-1 truncate whitespace-nowrap" style={labelStyle}>{label}</Text>
                {selected() ? <Icon name="check" class="size-4 shrink-0 text-muted-foreground" /> : null}
                {exportable ? (
                  <View
                    testID={part(`export-${id}`)}
                    role="button"
                    focusable={false}
                    class="size-6 shrink-0 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-btn-ghost-bg-hover hover:text-foreground"
                    accessibilityLabel={t("settings.themePackage.export", { name: label })}
                    onPress={() => void exportTheme(theme)}
                  >
                    <Icon name="download" class="size-4" />
                  </View>
                ) : null}
                {deletable ? (
                  <View
                    testID={part(`delete-${id}`)}
                    role="button"
                    focusable={false}
                    class="size-6 shrink-0 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-btn-ghost-bg-hover hover:text-foreground disabled:opacity-50"
                    disabled={deletingId() === id}
                    accessibilityLabel={t("settings.themeImport.delete", { name: label })}
                    onPress={() => void remove(theme, index, focusWithin)}
                  >
                    <Icon name={deletingId() === id ? "loader" : "delete-bin"} class={deletingId() === id ? "size-4 animate-spin" : "size-4"} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>
    </Scroll>
  );
}

function ThemeSwatch(props: { theme: Theme }): JSX.Element {
  const { colors, metadata } = props.theme;
  const face = {
    backgroundColor: colors.surface.background,
    borderWidth: 1,
    borderColor: metadata.variant === "dark" ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.12)",
  };
  const dot = { backgroundColor: colors.primary.base };
  return (
    <View
      accessibilityElementsHidden
      class="size-5 shrink-0 items-center justify-center rounded-md"
      style={face}
    >
      <View class="size-2 rounded-full" style={dot} />
    </View>
  );
}
