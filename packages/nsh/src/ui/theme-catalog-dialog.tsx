import { cleanup, computed, effect, Image, signal, Text, View } from "nsh";

import type { readThemePackage, ThemeExtension } from "@/lib/theme/vscode/catalog";
import type { ThemeDefinition } from "@/lib/theme/definition";
import type { Theme } from "@/types/theme";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { waitingBlink } from "./clock";
import { cx } from "./class-names";
import { textDirection } from "./composer-context-model";
import { Dialog, DialogContent, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsInfoHint } from "./settings-info-hint";
import { ThemeSchematic } from "./theme-schematic";
import { plainToast as toast } from "./toast";

export type ThemeVariants = Awaited<ReturnType<typeof readThemePackage>>;
type Variant = ThemeVariants[number];

type CatalogState =
  | { step: "search"; status: "loading" | "ready" | "error"; results: ThemeExtension[] }
  | { step: "package"; status: "loading" | "error"; extension: ThemeExtension }
  | { step: "variants"; extension: ThemeExtension; variants: ThemeVariants };

export type ThemeCatalogDialogProps = {
  pickFile: () => void;
  fileBusy: boolean;
  onClose: () => void;
  searchThemeCatalog?: (query: string, signal: AbortSignal) => Promise<ThemeExtension[]>;
  readThemePackage?: (extension: ThemeExtension, signal: AbortSignal) => Promise<ThemeVariants>;
  importTheme?: (definition: ThemeDefinition, options: { activate: boolean }) => Promise<Theme>;
  isMobileDevice?: boolean;
  testID?: string;
};

const SKELETON_ROWS = 6;
const SEARCH_DEBOUNCE_MS = 350;
const TILE_HOVER = "hover:bg-foreground/[0.07] dark:hover:bg-foreground/[0.055]";

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

const noCatalog = () => Promise.reject(new Error("catalog"));

function ExtensionIcon(props: { extension: ThemeExtension }) {
  const failed = signal(false);
  return props.extension.icon && !failed() ? (
    <Image src={props.extension.icon} class="size-9 shrink-0 rounded" style={{ objectFit: "contain" }} onError={() => failed.set(true)} />
  ) : (
    <Icon name="palette" class="size-9 shrink-0 text-muted-foreground" />
  );
}

function ResultSkeleton(props: { testID?: string }) {
  const blink = waitingBlink(() => true);
  return (
    <View testID={props.testID} accessibilityLiveRegion="polite" accessibilityLabel={t("common.loading")} class={cx("gap-1", blink() && "opacity-40")}>
      {Array.from({ length: SKELETON_ROWS }, () => (
        <View class="flex-row items-center gap-2 px-2 py-2" accessibilityElementsHidden>
          <View class="size-9 shrink-0 rounded bg-tile-inset" />
          <View class="flex-1 gap-1.5">
            <View class="h-3 w-32 rounded bg-tile-inset" />
            <View class="h-2.5 w-20 rounded bg-tile-inset" />
          </View>
        </View>
      ))}
    </View>
  );
}

function rows<T>(items: readonly T[], columns: number): (T | null)[][] {
  const out: (T | null)[][] = [];
  for (let index = 0; index < items.length; index += columns) {
    const row: (T | null)[] = items.slice(index, index + columns);
    while (row.length < columns) row.push(null);
    out.push(row);
  }
  return out;
}

function VariantSkeleton(props: { columns: number; testID?: string }) {
  const blink = waitingBlink(() => true);
  return (
    <View testID={props.testID} accessibilityLiveRegion="polite" accessibilityLabel={t("common.loading")} class={cx("flex-row gap-2", blink() && "opacity-40")}>
      {Array.from({ length: props.columns }, () => (
        <View class="min-w-0 flex-1 gap-2 rounded-xl bg-oc-tile p-1.5" accessibilityElementsHidden>
          <View class="w-full rounded-lg bg-tile-inset" style={{ aspectRatio: 8 / 5 }} />
          <View class="h-3 w-24 rounded bg-tile-inset" />
        </View>
      ))}
    </View>
  );
}

function VariantCard(props: { variant: Variant; selected: boolean; saved: boolean; disabled: boolean; onToggle: () => void; testID?: string }) {
  const ready = () => props.variant.status === "ready";
  const interactive = () => ready() && !props.saved && !props.disabled;
  const theme = () => (props.variant.status === "ready" ? props.variant.theme : null);
  const themeSchematic = () => {
    const shown = theme();
    return shown ? <ThemeSchematic layout="desktop" theme={shown} className="w-full rounded-lg" /> : null;
  };
  return (
    <View
      testID={props.testID}
      role="checkbox"
      accessibilityLabel={props.variant.name}
      accessibilityState={{ checked: props.saved || props.selected, disabled: !interactive() }}
      focusable={interactive()}
      disabled={!interactive()}
      onPress={props.onToggle}
      class={cx(
        "min-w-0 flex-1 gap-1.5 rounded-xl bg-oc-tile p-1.5",
        interactive() ? `${TILE_HOVER} focus-visible:bg-interactive-hover` : "cursor-default",
        !ready() && "opacity-60",
      )}
    >
      {themeSchematic() ?? (
        <View class="w-full items-center justify-center rounded-lg bg-tile-inset" style={{ aspectRatio: 8 / 5 }}>
          <Icon name="palette" class="size-6 text-muted-foreground" />
        </View>
      )}
      <View class="min-w-0 flex-row items-start gap-2 px-1 pb-0.5">
        {props.saved ? (
          <Icon name="check" class="mt-0.5 size-4 shrink-0 text-status-success-text" />
        ) : (
          <View
            accessibilityElementsHidden
            class={cx(
              "mt-[3px] size-3.5 shrink-0 items-center justify-center rounded-[4px] border",
              props.selected ? "border-choice-border-on" : "border-choice-border",
            )}
          >
            {props.selected ? <Icon name="check" class="size-2.5 text-foreground" /> : null}
          </View>
        )}
        <View class="min-w-0 flex-1">
          <View class="min-w-0 flex-row items-baseline gap-1.5">
            <Text class="min-w-0 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" style={{ direction: textDirection(props.variant.name) }}>{props.variant.name}</Text>
            {props.saved ? <Text class="shrink-0 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-success-text">{t("settings.themeImport.installed")}</Text> : null}
          </View>
          {!ready() ? <Text class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error-text">{t("settings.themeImport.error.invalid")}</Text> : null}
        </View>
      </View>
    </View>
  );
}

export function ThemeCatalogDialog(props: ThemeCatalogDialogProps) {
  const isMobile = () => useUIStore((state) => state.isMobile) || props.isMobileDevice === true;
  const query = signal("");
  const state = signal<CatalogState>({ step: "search", status: "loading", results: [] });
  const selected = signal<Set<string>>(new Set());
  const saved = signal<Set<string>>(new Set());
  const saving = signal(false);
  const result = signal<"partial" | null>(null);

  const lifetime = new AbortController();
  const unsubscribe = subscribeRuntimeEndpointChanged(() => lifetime.abort());
  cleanup(() => {
    unsubscribe();
    lifetime.abort();
  });

  const searchStep = computed(() => state().step === "search");
  effect(() => {
    if (!searchStep()) return;
    const text = query().trim();
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (lifetime.signal.aborted) return;
      state.set({ step: "search", status: "loading", results: [] });
      try {
        const results = await (props.searchThemeCatalog ?? noCatalog)(text, controller.signal);
        if (!controller.signal.aborted) state.set({ step: "search", status: "ready", results });
      } catch {
        if (!controller.signal.aborted) state.set({ step: "search", status: "error", results: [] });
      }
    }, text ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  });

  const load = async (extension: ThemeExtension) => {
    const abort = lifetime.signal;
    state.set({ step: "package", status: "loading", extension });
    saved.set(new Set());
    result.set(null);
    selected.set(new Set());
    try {
      const variants = await (props.readThemePackage ?? noCatalog)(extension, abort);
      if (abort.aborted) return;
      state.set({ step: "variants", extension, variants });
      selected.set(new Set(variants.filter((variant) => variant.status === "ready").map((variant) => variant.key)));
    } catch {
      if (!abort.aborted) state.set({ step: "package", status: "error", extension });
    }
  };

  const backToSearch = () => {
    result.set(null);
    state.set({ step: "search", status: "loading", results: [] });
  };

  const install = async () => {
    const current = state();
    if (current.step !== "variants" || saving()) return;
    const abort = lifetime.signal;
    saving.set(true);
    result.set(null);
    let failed = false;
    for (const variant of current.variants) {
      if (abort.aborted) break;
      if (variant.status !== "ready" || !selected().has(variant.key) || saved().has(variant.key)) continue;
      try {
        if (!props.importTheme) throw new Error("import");
        await props.importTheme(variant.definition, { activate: false });
        if (abort.aborted) break;
        saved.set(new Set(saved()).add(variant.key));
        const next = new Set(selected());
        next.delete(variant.key);
        selected.set(next);
      } catch {
        failed = true;
      }
    }
    if (!abort.aborted) {
      saving.set(false);
      result.set(failed ? "partial" : null);
      if (failed) toast.error(t("settings.themeImport.partialError"));
      else toast.success(t("settings.themeImport.complete"));
    }
  };

  const toggle = (key: string) => {
    const next = new Set(selected());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    selected.set(next);
  };

  const selectable = () => {
    const current = state();
    return current.step === "variants" ? current.variants.filter((variant) => variant.status === "ready" && !saved().has(variant.key)) : [];
  };
  const allSelected = () => selectable().length > 0 && selectable().every((variant) => selected().has(variant.key));
  const busy = () => saving() || props.fileBusy;
  const title = () => {
    const current = state();
    return current.step === "search" ? t("settings.themeImport.action") : current.extension.label;
  };

  const backButton = () => {
    const current = state();
    return current.step === "search" ? null : (
      <Button
        testID={sub(props.testID, "back")}
        variant="ghost"
        size="sm"
        class="w-7 shrink-0 px-0"
        accessibilityLabel={t("settings.themeImport.back")}
        disabled={saving() || (current.step === "package" && current.status === "loading")}
        onPress={backToSearch}
      >
        <Icon name="arrow-left" class="size-4" />
      </Button>
    );
  };

  const selectAll = () => (state().step === "variants" && selectable().length > 1 ? (
    <Button
      testID={sub(props.testID, "select-all")}
      variant="ghost"
      size="sm"
      class="shrink-0 text-muted-foreground hover:text-foreground"
      disabled={busy()}
      onPress={() => selected.set(allSelected() ? new Set() : new Set(selectable().map((variant) => variant.key)))}
      label={t(allSelected() ? "settings.themeImport.deselectAll" : "settings.themeImport.selectAll")}
    />
  ) : null);

  const searchField = () => (searchStep() ? (
    <View class={cx("relative min-w-0", isMobile() ? "w-full" : "w-72")}>
      <Input
        testID={sub(props.testID, "search")}
        autoFocus={!isMobile()}
        size="compact"
        label={t("settings.themeImport.search")}
        placeholder={t("settings.themeImport.search")}
        value={query()}
        onChange={(next) => query.set(next.slice(0, 160))}
        class="ps-7"
      />
      <View class="pointer-events-none absolute start-2 top-0 bottom-0 justify-center">
        <Icon name="search" class="size-3.5 text-muted-foreground" />
      </View>
    </View>
  ) : null);

  const message = (text: string, alert = false) => (
    <Text
      testID={sub(props.testID, "message")}
      accessibilityLiveRegion={alert ? "assertive" : "polite"}
      class={cx("px-2 py-6 text-center text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", alert ? "text-status-error-text" : "text-muted-foreground")}
    >
      {text}
    </Text>
  );

  const body = () => {
    const current = state();
    if (current.step === "search") {
      if (current.status === "loading") return <ResultSkeleton testID={sub(props.testID, "skeleton")} />;
      if (current.status === "error") return message(t("settings.themeImport.catalogError"), true);
      if (!current.results.length) return message(t("settings.themeImport.empty"));
      return (
        <View class="gap-1">
          {current.results.map((extension) => (
            <Button
              testID={sub(props.testID, `result-${extension.namespace}.${extension.name}`)}
              variant="ghost"
              class="h-auto w-full justify-start py-2 text-start"
              onPress={() => void load(extension)}
            >
              <ExtensionIcon extension={extension} />
              <View class="min-w-0">
                <Text class="truncate" style={{ direction: textDirection(extension.label) }}>{extension.label}</Text>
                <Text class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{extension.namespace}</Text>
              </View>
            </Button>
          ))}
        </View>
      );
    }
    if (current.step === "package") {
      return current.status === "loading"
        ? <VariantSkeleton testID={sub(props.testID, "variant-skeleton")} columns={isMobile() ? 2 : 3} />
        : message(t("settings.themeImport.catalogError"), true);
    }
    if (!current.variants.some((variant) => variant.status === "ready")) return message(t("settings.themeImport.noReadableThemes"), true);
    return (
      <View testID={sub(props.testID, "variants")} class="gap-2">
        {rows(current.variants, isMobile() ? 2 : 3).map((row) => (
          <View class="flex-row gap-2">
            {row.map((variant) => (variant ? (
              <VariantCard
                testID={sub(props.testID, `variant-${variant.key}`)}
                variant={variant}
                selected={selected().has(variant.key)}
                saved={saved().has(variant.key)}
                disabled={busy()}
                onToggle={() => toggle(variant.key)}
              />
            ) : <View class="min-w-0 flex-1" />))}
          </View>
        ))}
      </View>
    );
  };

  const footer = () => (
    <View testID={sub(props.testID, "footer")} class={cx("flex-row items-center gap-2", isMobile() ? "flex-col-reverse items-stretch" : "justify-between")}>
      <Button
        testID={sub(props.testID, "choose-file")}
        variant="ghost"
        class={cx("text-muted-foreground hover:text-foreground", !isMobile() && "-ms-2")}
        disabled={busy()}
        onPress={() => props.pickFile()}
      >
        <Icon name="file-upload" class="size-4" />
        <Text>{t("settings.themeImport.chooseFile")}</Text>
      </Button>
      {state().step === "variants" ? (
        <Button
          testID={sub(props.testID, "import")}
          disabled={!selected().size || busy()}
          onPress={() => void install()}
          label={t(saving() ? "settings.themeImport.busy" : "settings.themeImport.importSelected")}
        />
      ) : null}
    </View>
  );

  const statusLine = () => (
    <View testID={sub(props.testID, "status")} class="min-h-5" accessibilityLiveRegion="assertive">
      {result() === "partial" ? <Text class="truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error-text">{t("settings.themeImport.partialError")}</Text> : null}
    </View>
  );

  return isMobile() ? (
    <MobileOverlayPanel
      testID={sub(props.testID, "panel")}
      open
      title={title()}
      onClose={() => props.onClose()}
      renderHeader={(closeButton) => (
        <View class="flex-row items-center gap-1 border-b border-oc-edge-muted py-2 ps-3 pe-3">
          {backButton()}
          <Text role="header" class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground" style={{ direction: textDirection(title()) }}>{title()}</Text>
          {selectAll()}
          {closeButton}
        </View>
      )}
      subheader={searchField() ?? undefined}
      footer={<View class="gap-1">{statusLine()}{footer()}</View>}
    >
      <View class="px-1">{body()}</View>
    </MobileOverlayPanel>
  ) : (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen) props.onClose();
      }}
    >
      <DialogContent testID={sub(props.testID, "popup")} class="max-w-2xl gap-3" forceBackdrop showCloseButton={false} accessibilityLabel={title()} accessibilityDescription={t("settings.themeImport.catalogHint")}>
        <View testID={sub(props.testID, "header")} class="min-h-7 flex-row items-center gap-1">
          {backButton()}
          {searchStep() ? null : <DialogTitle class="min-w-0 truncate" direction={textDirection(title())}>{title()}</DialogTitle>}
          {searchField()}
          {searchStep() ? <SettingsInfoHint>{t("settings.themeImport.catalogHint")}</SettingsInfoHint> : null}
          <View class="flex-1" />
          {selectAll()}
          <Button
            testID={sub(props.testID, "close")}
            variant="ghost"
            size="sm"
            class="ms-1 w-7 shrink-0 px-0 text-muted-foreground hover:text-foreground"
            accessibilityLabel={t("dialog.common.actions.close")}
            onPress={() => props.onClose()}
          >
            <Icon name="close" class="size-4" />
          </Button>
        </View>
        <ScrollableOverlay outerClass="h-[31rem]" class="pe-1" disableHorizontal>
          {body()}
        </ScrollableOverlay>
        {statusLine()}
        {footer()}
      </DialogContent>
    </Dialog>
  );
}

