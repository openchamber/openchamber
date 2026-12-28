import { computed, Text, View } from "nsh";

import { updateDesktopSettings } from "@/lib/persistence";
import { QUOTA_PROVIDERS, type QuotaProviderMeta } from "@/lib/quota/providers";
import type { ProviderResult } from "@/types/quota";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { QuotaProviderLogo } from "./quota-provider-logo";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SETTINGS_SECTION_TITLE_CLASS } from "./settings-section";
import { SettingsMachinePicker } from "./settings-target-picker";
import type { SettingsMachineTarget } from "./settings-target-picker";

type DisplayMode = "usage" | "remaining";
type ResetDisplay = "absolute" | "relative";
type UsageTone = "safe" | "warn" | "critical";

export type UsageSidebarProps = {
  onItemSelect?: () => void;
  providers?: readonly QuotaProviderMeta[];
  results?: readonly ProviderResult[];
  isLoading?: boolean;
  online?: boolean;
  selectedProviderId?: string | null;
  onSelectProvider?: (providerId: string) => void;
  onRefresh?: () => void;
  displayMode?: DisplayMode;
  onDisplayModeChange?: (mode: DisplayMode) => void;
  resetDisplay?: ResetDisplay;
  onResetDisplayChange?: (display: ResetDisplay) => void;
  resolveUsageTone?: (percent: number | null) => UsageTone;
  vscodeRuntime?: boolean;
  machineTarget?: SettingsMachineTarget;
  testID?: string;
};

const getUsagePercent = (usage: { windows?: Record<string, { usedPercent: number | null }> } | null | undefined) => {
  const values = Object.values(usage?.windows ?? {})
    .map((window) => window.usedPercent)
    .filter((value): value is number => value !== null);
  return values.length === 0 ? null : Math.max(...values);
};

const persist = (changes: { usageDisplayMode?: DisplayMode; usageResetDisplay?: ResetDisplay }) => {
  void updateDesktopSettings(changes).catch(() => undefined);
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const TOUCH_TEXT = "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const TOUCH_HEIGHT = "max-[1025px]:pointer-coarse:min-h-9";

const STATUS = { off: "bg-surface-muted-foreground opacity-40", critical: "bg-status-error", warn: "bg-status-warning", safe: "bg-status-success" } as const;

export function UsageSidebar(props: UsageSidebarProps) {
  const id = props.testID;
  const providers = () => props.providers ?? QUOTA_PROVIDERS;
  const results = () => props.results ?? [];
  const displayMode = () => props.displayMode ?? "usage";
  const resetDisplay = () => props.resetDisplay ?? "absolute";
  const isLoading = () => props.isLoading === true;
  const online = () => props.online !== false;
  const displayLabel = (mode: DisplayMode) =>
    mode === "remaining" ? t("settings.usage.sidebar.field.displayModeRemaining") : t("settings.usage.sidebar.field.displayModeUsage");
  const resetLabel = (display: ResetDisplay) =>
    display === "relative" ? t("settings.usage.sidebar.field.resetTimeRelative") : t("settings.usage.sidebar.field.resetTimeAbsolute");
  return (
    <View testID={id} class="h-full flex-col bg-background">
      <View class="border-b border-border px-3 pt-4 pb-3">
        <View class="mb-3 min-w-0 flex-row items-center justify-between gap-2">
          <Text testID={part(id, "title")} role="header" class={`${SETTINGS_SECTION_TITLE_CLASS} shrink-0`}>
            {t("settings.usage.sidebar.title")}
          </Text>
          {props.vscodeRuntime ? null : (
            <View class="min-w-0 shrink flex-row text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
              <SettingsMachinePicker
                area="usage"
                machine={props.machineTarget?.machine}
                pending={props.machineTarget?.pending}
                hasMachines={props.machineTarget?.hasMachines}
                nodes={props.machineTarget?.nodes}
                testID={part(id, "machine")}
              />
            </View>
          )}
        </View>
        <View class="flex-row items-center justify-between gap-2">
          <Text testID={part(id, "total")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t("settings.usage.sidebar.total", { count: providers().length })}
          </Text>
          <View class="flex-row items-center gap-2">
            <Button
              testID={part(id, "refresh")}
              size="sm"
              variant="ghost"
              class="h-7 w-7 px-0 text-muted-foreground"
              onPress={() => props.onRefresh?.()}
              accessibilityLabel={t("settings.usage.sidebar.actions.refreshAria")}
              disabled={isLoading() || !online()}
            >
              <Icon name="refresh" class={cx("size-4", isLoading() && "animate-spin")} />
            </Button>
          </View>
        </View>
        <View class="mt-2 flex-row items-center justify-between gap-2">
          <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.usage.sidebar.field.display")}</Text>
          <Select
            testID={part(id, "display")}
            label={t("settings.usage.sidebar.field.display")}
            value={displayMode()}
            popupClass="w-[10.25rem]"
            options={[
              { value: "usage", title: displayLabel("usage") },
              { value: "remaining", title: displayLabel("remaining") },
            ]}
            triggerClass={`w-fit ${TOUCH_HEIGHT} ${TOUCH_TEXT}`}
            onValueChange={(value) => {
              if (value !== "usage" && value !== "remaining") return;
              props.onDisplayModeChange?.(value);
              persist({ usageDisplayMode: value });
            }}
          />
        </View>
        <View class="mt-2 flex-row items-center justify-between gap-2">
          <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.usage.sidebar.field.resetTime")}</Text>
          <Select
            testID={part(id, "reset")}
            label={t("settings.usage.sidebar.field.resetTime")}
            value={resetDisplay()}
            options={[
              { value: "absolute", title: resetLabel("absolute") },
              { value: "relative", title: resetLabel("relative") },
            ]}
            triggerClass={`w-fit ${TOUCH_HEIGHT} ${TOUCH_TEXT}`}
            onValueChange={(value) => {
              if (value !== "absolute" && value !== "relative") return;
              props.onResetDisplayChange?.(value);
              persist({ usageResetDisplay: value });
            }}
          />
        </View>
      </View>
      <ScrollableOverlay outerClass="min-h-0 flex-1" class="px-3 py-2" contentClass="gap-1" disableHorizontal>
        {providers().map((provider) => {
          const result = computed(() => results().find((entry) => entry.providerId === provider.id));
          const configured = memo(() => result()?.configured);
          const status = memo(() => (configured() ? STATUS[props.resolveUsageTone?.(getUsagePercent(result()?.usage)) ?? "safe"] : STATUS.off));
          const isSelected = memo(() => provider.id === props.selectedProviderId);
          return (
            <View
              testID={part(id, `provider-${provider.id}`)}
              class={cx("group relative flex-row items-center rounded-md px-1.5 py-1 transition-all duration-200", isSelected() ? "bg-interactive-selection" : "hover:bg-interactive-hover")}
            >
              <View
                testID={part(id, `provider-${provider.id}-button`)}
                role="button"
                accessibilityState={{ selected: isSelected() }}
                onPress={() => {
                  props.onSelectProvider?.(provider.id);
                  props.onItemSelect?.();
                }}
                class="min-w-0 max-[1025px]:pointer-coarse:min-h-9 flex-1 flex-row items-center gap-2 rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
              >
                <View class={cx("h-2.5 w-2.5 shrink-0 rounded-full", status())} />
                <QuotaProviderLogo providerId={provider.id} className="h-4 w-4 shrink-0" />
                <Text class="min-w-0 flex-1 truncate text-[13.5px] font-normal leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{provider.name}</Text>
                {configured() === false ? (
                  <Text class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{t("settings.usage.sidebar.status.notSet")}</Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </ScrollableOverlay>
    </View>
  );
}
