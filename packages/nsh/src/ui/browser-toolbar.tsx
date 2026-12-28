import { effect, keymap, platform, signal, Text, View } from "nsh";
import { Input as BaseInput } from "nsh/base";
import type { BrowserHistoryEntry } from "@/lib/browser/history";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import type { ShortcutDisplayPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useUIStore } from "@/stores/useUIStore";

import { ActionToolbar, ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import type { ToolbarGroup } from "./action-toolbar/action-toolbar";
import { BrowserAddressSuggestions } from "./browser-address-suggestions";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { FieldEdges } from "./input/input";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { t } from "../lib/i18n";
import { select } from "../state/bind";

const splitAddress = (address: string): { host: string; rest: string } | null => {
  const match = /^(https?:\/\/)?([^/?#\s]+)(.*)$/i.exec(address.trim());
  if (!match) return null;
  return { host: match[2] ?? "", rest: match[3] ?? "" };
};

export type BrowserToolbarProps = {
  address: string;
  addressMark?: { icon: IconName; label: string };
  suggestions?: readonly BrowserHistoryEntry[];
  onForgetSuggestion?: (url: string) => void;
  onAddressChange: (value: string) => void;
  onSubmit: (value: string) => void;
  onHome?: () => void;
  onBack: () => void;
  onForward: () => void;
  onReload: () => void;
  onOpenExternal: () => void;
  canOpenExternal?: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
  onAnnotate?: () => void;
  onOpenDevTools?: () => void;
  isAnnotating?: boolean;
  onHardReload?: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onZoomReset?: () => void;
  zoomPercent?: number;
  onClearCookies?: () => void;
  onClearCache?: () => void;
  onToggleDeviceBar?: () => void;
  isDeviceBarOpen?: boolean;
  shortcutLabel?: (id: string) => string | undefined;
  testID?: string;
};

const EMPTY: readonly BrowserHistoryEntry[] = [];
const KEY_OPTIONS = { when: "always", overFocused: true, repeat: true } as const;

const SHORTCUT_PLATFORM: ShortcutDisplayPlatform = platform.os === "macos" || platform.os === "ios" ? "macos" : platform.os === "windows" ? "windows" : "other";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : name);

export function BrowserToolbar(props: BrowserToolbarProps) {
  const focused = signal(false);
  const activeSuggestion = signal(-1);
  const zoomPercent = () => props.zoomPercent ?? 100;
  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  const shortcut = (id: string) => (
    props.shortcutLabel
      ? props.shortcutLabel(id)
      : formatShortcutOnPlatform(getEffectiveShortcutCombo(id, shortcutOverrides()), "", SHORTCUT_PLATFORM) || undefined
  );
  const visibleSuggestions = () => (focused() ? props.suggestions ?? EMPTY : EMPTY);

  effect(() => {
    const key = `${props.address}\u0000${focused()}`;
    if (key) activeSuggestion.set(-1);
  });

  const submitAddress = (value: string) => {
    focused.set(false);
    activeSuggestion.set(-1);
    props.onSubmit(value);
  };

  effect(() => {
    const count = visibleSuggestions().length;
    if (count === 0) return;
    const step = (delta: number) => {
      const next = activeSuggestion() + delta;
      activeSuggestion.set(next < -1 ? count - 1 : next >= count ? -1 : next);
    };
    const unbind = [keymap.bind("down", () => step(1), KEY_OPTIONS), keymap.bind("up", () => step(-1), KEY_OPTIONS)];
    if (activeSuggestion() >= 0) {
      unbind.push(keymap.bind("escape", () => activeSuggestion.set(-1), KEY_OPTIONS));
      unbind.push(
        keymap.bind(
          "return",
          () => {
            const chosen = visibleSuggestions()[activeSuggestion()];
            if (chosen) submitAddress(chosen.url);
          },
          KEY_OPTIONS,
        ),
      );
    }
    return () => unbind.forEach((remove) => remove());
  });

  const shownAddress = () => (focused() ? null : splitAddress(props.address));

  const rowActions = (): ToolbarGroup => [
    props.onToggleDeviceBar
      ? { id: part(props.testID, "device"), icon: "smartphone", label: t("contextPanel.browser.deviceToolbar"), onSelect: props.onToggleDeviceBar, pressed: props.isDeviceBarOpen }
      : null,
    props.onAnnotate
      ? { id: part(props.testID, "annotate"), icon: "markup", label: t("contextPanel.browser.annotate.toggle"), onSelect: props.onAnnotate, pressed: props.isAnnotating }
      : null,
  ];
  const menuActions = (): ToolbarGroup => [
    { id: part(props.testID, "external"), icon: "external-link", label: t("contextPanel.browser.openExternal"), onSelect: props.onOpenExternal, disabled: props.canOpenExternal === false },
    props.onHardReload ? { id: part(props.testID, "hard-reload"), icon: "restart", label: t("contextPanel.browser.hardReload"), onSelect: props.onHardReload } : null,
    props.onZoomIn
      ? { id: part(props.testID, "zoom-in"), icon: "zoom-in", label: t("contextPanel.browser.zoomIn"), onSelect: props.onZoomIn, shortcut: shortcut("zoom_in") }
      : null,
    props.onZoomOut
      ? { id: part(props.testID, "zoom-out"), icon: "zoom-out", label: t("contextPanel.browser.zoomOut"), onSelect: props.onZoomOut, shortcut: shortcut("zoom_out") }
      : null,
    props.onOpenDevTools ? { id: part(props.testID, "devtools"), icon: "terminal-box", label: t("contextPanel.browser.devTools"), onSelect: props.onOpenDevTools } : null,
    props.onClearCache ? { id: part(props.testID, "clear-cache"), icon: "database-2", label: t("contextPanel.browser.clearCache"), onSelect: props.onClearCache } : null,
    props.onClearCookies
      ? { id: part(props.testID, "clear-cookies"), icon: "delete-bin", label: t("contextPanel.browser.clearCookies"), onSelect: props.onClearCookies, destructive: true }
      : null,
  ];

  const zoomed = () => zoomPercent() !== 100;

  return (
    <View testID={props.testID} class="min-w-0 flex-row items-center gap-1.5 px-2 py-1.5">
      <View class="shrink-0 flex-row items-center gap-0.5">
        {props.onHome ? (
          <ToolbarTooltipButton id={part(props.testID, "home")} icon="home" label={t("contextPanel.browser.devServers.title")} onSelect={props.onHome} />
        ) : null}
        <ToolbarTooltipButton id={part(props.testID, "back")} icon="arrow-left" label={t("contextPanel.browser.back")} onSelect={props.onBack} disabled={!props.canGoBack} />
        <ToolbarTooltipButton
          id={part(props.testID, "forward")}
          icon="arrow-right"
          label={t("contextPanel.browser.forward")}
          onSelect={props.onForward}
          disabled={!props.canGoForward}
        />
        <ToolbarTooltipButton
          id={part(props.testID, "reload")}
          icon={props.isLoading ? "close" : "refresh"}
          label={props.isLoading ? t("contextPanel.browser.stop") : t("contextPanel.browser.reload")}
          onSelect={props.onReload}
        />
      </View>
      <View class="relative min-w-0 flex-1">
        <View class="group relative h-7 w-full flex-row items-center">
          <BaseInput
            testID={part(props.testID, "address")}
            value={props.address}
            role="combobox"
            accessibilityLabel={t("contextPanel.browser.addressAria")}
            accessibilityState={{ expanded: visibleSuggestions().length > 0 }}
            selectTextOnFocus
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            keyboardType="url"
            onChange={({ value }) => props.onAddressChange(value)}
            onFocus={() => focused.set(true)}
            onBlur={() => focused.set(false)}
            onSubmit={() => submitAddress(props.address)}
            submitBehavior="submit"
            class={cx(
              "h-7 flex-1 rounded-full bg-field-bg shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] px-3.5 text-[12.5px] text-foreground",
              props.addressMark && "ps-8",
              zoomed() && "pe-14",
              shownAddress() && "text-transparent",
            )}
          />
          <FieldEdges radius={14} />
        </View>
        {props.addressMark ? (
          <View
            testID={part(props.testID, "mark")}
            role="image"
            accessibilityLabel={props.addressMark.label}
            tooltip={<Text>{props.addressMark.label}</Text>}
            class="pointer-events-none absolute start-2.5 top-[0.4375rem] text-muted-foreground"
          >
            <Icon name={props.addressMark.icon} class="size-3.5" />
          </View>
        ) : null}
        {shownAddress() ? (
          <View
            testID={part(props.testID, "shown")}
            accessibilityElementsHidden
            class={cx(
              "pointer-events-none absolute inset-y-0 start-0 h-7 min-w-0 flex-row items-center overflow-hidden px-3.5",
              props.addressMark && "ps-8",
              zoomed() ? "end-14" : "end-0",
            )}
          >
            <Text class="truncate text-[12.5px] leading-[18px]">
              <Text class="text-foreground">{shownAddress()?.host ?? ""}</Text>
              <Text class="text-muted-foreground">{shownAddress()?.rest ?? ""}</Text>
            </Text>
          </View>
        ) : null}
        {zoomed() && props.onZoomReset ? (
          <View class="absolute end-1 top-0 h-7 justify-center">
            <Tooltip side="bottom" content={<Text>{t("contextPanel.browser.zoomReset")}</Text>}>
              <TooltipPressable
                testID={part(props.testID, "zoom-reset")}
                role="button"
                accessibilityLabel={t("contextPanel.browser.zoomReset")}
                onPress={() => props.onZoomReset?.()}
                class="h-[1.125rem] justify-center rounded-full bg-foreground/8 px-1.5 text-muted-foreground hover:text-foreground"
              >
                <Text class="text-[12px] leading-[17px] tabular-nums">{`${zoomPercent()}%`}</Text>
              </TooltipPressable>
            </Tooltip>
          </View>
        ) : null}
        <BrowserAddressSuggestions
          entries={visibleSuggestions()}
          activeIndex={activeSuggestion()}
          onSelect={submitAddress}
          onForget={(url: string) => props.onForgetSuggestion?.(url)}
          onHighlight={(index: number) => activeSuggestion.set(index)}
        />
      </View>
      <ActionToolbar class="shrink-0" groups={[rowActions()]} menuOnly={menuActions()} moreLabel={t("documentToolbar.moreActions")} fold />
    </View>
  );
}
