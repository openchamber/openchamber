import { Text, View } from "nsh";
import { Input } from "nsh/base";

import {
  FILL_VIEWPORT,
  VIEWPORT_PRESETS,
  clampViewportSize,
  presetViewport,
  rotateViewport,
  viewportSize,
} from "@/lib/browser/viewport";
import type { BrowserViewport } from "@/lib/browser/viewport";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { ToolbarTooltipButton } from "./action-toolbar/action-toolbar";
import { Button } from "./button";
import { Icon } from "./icon";
import { FieldEdges } from "./input/input";
import { Select } from "./select";
import { Tooltip } from "./tooltip";

export type BrowserColorScheme = "system" | "light" | "dark";

export type BrowserDeviceBarProps = {
  viewport: BrowserViewport;
  onViewportChange: (viewport: BrowserViewport) => void;
  colorScheme: BrowserColorScheme;
  onColorSchemeChange: (scheme: BrowserColorScheme) => void;
  scale: number;
  panelSize: { width: number; height: number };
  presetDefaultOpen?: boolean;
  testID?: string;
};

const RESPONSIVE = "responsive";
const SCHEMES = [
  {
    value: "system",
    icon: "contrast-2",
    label: "contextPanel.browser.device.schemeSystem",
    tooltip: "contextTooltips.terminalBrowser.device.schemeSystem",
  },
  {
    value: "light",
    icon: "sun",
    label: "contextPanel.browser.device.schemeLight",
    tooltip: "contextTooltips.terminalBrowser.device.schemeLight",
  },
  {
    value: "dark",
    icon: "moon",
    label: "contextPanel.browser.device.schemeDark",
    tooltip: "contextTooltips.terminalBrowser.device.schemeDark",
  },
] as const;

const SIDES = ["width", "height"] as const;
const PRESETS = VIEWPORT_PRESETS.map(({ id, label }) => ({ value: id, title: label }));
const SIZE_INPUT = "h-[18px] w-11 min-w-0 bg-transparent text-center text-[12.5px] leading-[18px] tabular-nums text-foreground placeholder:text-muted-foreground";
const SELECTED = "bg-btn-outline-bg hover:bg-btn-outline-bg focus-visible:bg-btn-outline-bg-hover active:bg-surface-background dark:active:bg-surface-elevated text-foreground inset-ring-[0.5px] inset-ring-foreground/16 dark:inset-ring-foreground/14 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)] active:shadow-none";
const UNSELECTED = "text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:bg-interactive-hover";
const scaleNumber = new NumberFormat("en-US", { useGrouping: false });

export function BrowserDeviceBar(props: BrowserDeviceBarProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const size = () => viewportSize(props.viewport);
  const preset = () => props.viewport.kind === "preset" ? props.viewport.id : RESPONSIVE;
  const panelSize = () => ({
    width: Math.round(props.panelSize.width),
    height: Math.round(props.panelSize.height),
  });

  const commitSize = (side: (typeof SIDES)[number], raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return;
    const current = size() ?? panelSize();
    props.onViewportChange({
      kind: "custom",
      width: clampViewportSize(side === "width" ? parsed : current.width),
      height: clampViewportSize(side === "height" ? parsed : current.height),
    });
  };

  return (
    <View testID={props.testID} class="min-w-0 flex-row items-center gap-1.5 px-2 pb-1.5">
      <View class="min-w-0 max-w-[192px] shrink">
        <Select
          testID={id("preset")}
          options={[{ value: RESPONSIVE, title: t("contextPanel.browser.device.responsive") }, ...PRESETS]}
          value={preset()}
          label={t("contextPanel.browser.device.preset")}
          triggerClass="min-w-0 max-w-full"
          popupClass="min-w-32"
          defaultOpen={props.presetDefaultOpen}
          renderValue={(option) => (
            <Text class="min-w-0 shrink truncate text-foreground">{option?.title ?? preset()}</Text>
          )}
          onValueChange={(value) => props.onViewportChange(presetViewport(value) ?? FILL_VIEWPORT)}
        />
      </View>
      <View
        testID={id("dimensions")}
        class="group relative h-7 shrink-0 flex-row items-center rounded-[7px] bg-field-bg px-1 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
      >
        <FieldEdges radius={7} />
        {SIDES.map((side) => (
          <>
            {side === "height" ? <Text class="text-[12.5px] leading-[18px] text-muted-foreground" accessibilityElementsHidden>×</Text> : null}
            <Input
              testID={id(side)}
              role="textbox"
              accessibilityLabel={t(side === "width" ? "contextPanel.browser.device.width" : "contextPanel.browser.device.height")}
              value={String(size()?.[side] ?? "")}
              placeholder={panelSize()[side] > 0 ? String(panelSize()[side]) : ""}
              keyboardType="number-pad"
              autoCapitalize="none"
              autoCorrect={false}
              submitBehavior="submit"
              class={SIZE_INPUT}
              onChange={({ value }) => commitSize(side, value)}
            />
          </>
        ))}
      </View>
      <ToolbarTooltipButton
        id={id("rotate") ?? "rotate"}
        icon="anticlockwise-2"
        label={t("contextPanel.browser.device.rotate")}
        onSelect={() => props.onViewportChange(rotateViewport(props.viewport))}
        disabled={!size()}
      />
      {size() && props.scale < 1 ? (
        <Text testID={id("scale")} class="shrink-0 text-[12px] leading-[17px] tabular-nums text-muted-foreground">
          {`${scaleNumber.format(Math.round(props.scale * 100) || 0)}%`}
        </Text>
      ) : null}
      <View
        testID={id("schemes")}
        role="group"
        accessibilityLabel={t("contextPanel.browser.device.scheme")}
        class="ms-auto flex-row h-7 shrink-0 items-center gap-0.5 rounded-[9px] bg-foreground/4 p-0.5 shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]"
      >
        {SCHEMES.map(({ value, icon, label, tooltip }) => (
          <Tooltip side="bottom" sideOffset={6} testID={id(`${value}-tooltip`)} content={<Text>{t(tooltip)}</Text>}>
            <Button
              testID={id(value)}
              variant="ghost"
              size="xs"
              accessibilityLabel={t(label)}
              pressed={props.colorScheme === value}
              onPress={() => props.onColorSchemeChange(value)}
              class={`h-6 gap-1.5 rounded-[7px] px-1.5 ${props.colorScheme === value ? SELECTED : UNSELECTED}`}
            >
              <Icon name={icon} class="size-3.5" />
              <Text class="text-[12px] leading-[17px] font-normal">{t(label)}</Text>
            </Button>
          </Tooltip>
        ))}
      </View>
    </View>
  );
}
