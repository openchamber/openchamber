import { computed, effect, Image, signal, View } from "nsh";
import { ColorArea, ColorField, ColorPicker, ColorSlider, Input as NativeInput, Popover } from "nsh/base";
import type { JSX, ViewRef } from "nsh";

import { COLOR_PRESETS, isHexColor } from "@/lib/colorPresets";
import { onFieldLeave } from "../host/focus";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { icons } from "./icons";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { rowTooltip } from "./row-tooltip";

type SettingsColorFieldLabels = {
  empty: string;
  swatch: (color: string) => string;
  custom: string;
  hex: string;
};

type SettingsColorPreset = { id?: string; value: string; paint: string; title: string; label: string };

export type SettingsColorFieldProps = {
  value: string;
  onChange: (value: string) => void;
  labels: SettingsColorFieldLabels;
  legacyCss?: string | null;
  presets?: readonly SettingsColorPreset[];
  hexAlways?: boolean;
  autoFocus?: boolean;
  testID?: string;
};

const SWATCH = "group relative size-6 shrink-0 items-center justify-center overflow-visible rounded-full";
const HEX_PLACEHOLDER = "#RRGGBB";
const HEX_STYLE = "font-mono text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function Swatch(props: {
  testID?: string;
  paint?: string;
  label?: string;
  title?: string;
  selected: boolean;
  pressable?: boolean;
  autoFocus?: boolean;
  onPress?: () => void;
  class?: string;
  children?: JSX.Element;
}) {
  const paint = () => props.paint?.trim();
  const token = () => /^var\(--([\w-]+)\)$/.exec(paint() ?? "")?.[1];
  return (
    <View
      ref={(node: ViewRef) => { if (props.autoFocus) node.focus(); }}
      testID={props.testID}
      role={props.pressable ? "button" : undefined}
      accessibilityElementsHidden={!props.pressable}
      accessibilityLabel={props.label}
      accessibilityState={props.pressable ? { pressed: props.selected } : undefined}
      tooltip={rowTooltip(props.title)}
      class={cx(SWATCH, props.pressable && "max-[1025px]:pointer-coarse:size-9", token() && `bg-${token()}`, props.pressable && !paint() && "focus-visible:bg-interactive-hover", props.class)}
      style={{ backgroundColor: token() ? undefined : paint() }}
      onPress={props.onPress}
      focusable={props.pressable}
    >
      {props.selected ? (
        <View class="pointer-events-none absolute -inset-[4px] rounded-full border-2 border-foreground group-focus-visible:hidden">
          <View class="absolute inset-0 rounded-full border-2 border-background" />
        </View>
      ) : null}
      {props.pressable && paint() ? (
        <View class="pointer-events-none absolute inset-0 hidden rounded-full bg-interactive-hover group-focus-visible:flex" />
      ) : null}
      {props.children}
    </View>
  );
}

export function SettingsColorField(props: SettingsColorFieldProps) {
  const selected = computed(() => props.value.toLowerCase());
  const swatches = computed<readonly SettingsColorPreset[]>(() => props.presets ?? COLOR_PRESETS.map((color) => ({
    value: color, paint: color, title: color, label: props.labels.swatch(color),
  })));
  const isPreset = computed(() => swatches().some((preset) => preset.value === selected()));
  const isLegacy = computed(() => selected() !== "" && !isPreset() && !isHexColor(selected()) && props.legacyCss != null);
  const isCustom = computed(() => selected() !== "" && !isPreset() && !isLegacy());
  const draft = signal(isCustom() ? props.value : "");
  const invalid = () => draft().trim() !== "" && !isHexColor(draft().trim());
  let pickerField: ViewRef | null = null;

  effect(() => {
    const value = props.value;
    draft.set(isCustom() ? value : "");
  });

  const commitDraft = () => {
    const next = draft().trim();
    if (next === "" && !isCustom()) return;
    if (next === "" || isHexColor(next)) props.onChange(next.toLowerCase());
  };
  const visit = onFieldLeave(commitDraft);
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class="min-w-0 max-w-full shrink flex-row flex-wrap items-center gap-2.5">
      <Swatch
        testID={id("empty")}
        pressable
        autoFocus={props.autoFocus}
        label={props.labels.empty}
        title={props.labels.empty}
        selected={selected() === ""}
        onPress={() => props.onChange("")}
        class="border border-border text-muted-foreground"
      >
        <Image src={icons.close} accessibilityElementsHidden class="size-3.5 tint-current" />
      </Swatch>
      {isLegacy() ? <Swatch testID={id("legacy")} paint={props.legacyCss ?? undefined} selected /> : null}
      {swatches().map((preset, index) => (
        <Swatch
          testID={id(`preset-${preset.id ?? index}`)}
          pressable
          label={preset.label}
          title={preset.title}
          paint={preset.paint}
          selected={selected() === preset.value}
          onPress={() => props.onChange(preset.value)}
        />
      ))}
      <Popover
        offset={4}
        margin={8}
        onOpen={() => pickerField?.focus()}
        onClose={() => { pickerField = null; }}
        trigger={
          <Swatch
            testID={id("custom")}
            pressable
            label={props.labels.custom}
            title={props.labels.custom}
            paint={isCustom() ? selected() : undefined}
            selected={isCustom()}
            class={isCustom() ? undefined : "border border-dashed border-border text-muted-foreground hover:text-foreground"}
          >
            {isCustom() ? null : <Image src={icons.add} accessibilityElementsHidden class="size-3.5 tint-current" />}
          </Swatch>
        }
      >
        <View
          testID={id("picker")}
          role="dialog"
          accessibilityLabel={props.labels.custom}
          class={`relative w-56 gap-2 rounded-xl bg-surface-elevated p-3 ${FLOATING_SHADOW}`}
        >
          <ColorPicker
            value={isHexColor(selected()) ? selected() : "#808080"}
            format="hex"
            class="gap-2"
            onChange={({ formatted }) => {
              if (isHexColor(formatted)) props.onChange(formatted.toLowerCase());
            }}
          >
            <ColorArea
              testID={id("picker-area")}
              accessibilityLabel={props.labels.custom}
              class="h-32"
              panelClass="rounded-md"
              thumbClass="size-4 rounded-full border-2 border-background focus-visible:border-foreground"
              fillThumb
            />
            <ColorSlider
              testID={id("picker-hue")}
              accessibilityLabel={props.labels.custom}
              class="h-6 justify-center px-2.5"
              trackClass="h-3 rounded-full"
              thumbClass="size-5 rounded-full border-2 border-background focus-visible:border-foreground"
              fillThumb
            />
            <View class="relative h-7">
              <ColorField
                ref={(node) => { pickerField = node; }}
                testID={id("picker-hex")}
                role="textbox"
                accessibilityLabel={props.labels.hex}
                class={`${FIELD_SURFACE} ${HEX_STYLE} h-7 px-2`}
              />
              <FieldEdges radius={7} />
            </View>
          </ColorPicker>
        </View>
      </Popover>
      {isCustom() || props.hexAlways ? (
        <View class="group relative h-7 w-24 shrink-0">
          <NativeInput
            testID={id("hex")}
            role="textbox"
            value={draft()}
            onChange={({ value }) => draft.set(value)}
            onFocus={visit.onFocus}
            onBlur={visit.onBlur}
            onSubmit={commitDraft}
            submitBehavior="submit"
            placeholder={HEX_PLACEHOLDER}
            accessibilityLabel={props.labels.hex}
            accessibilityState={{ invalid: invalid() }}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            class={`${FIELD_SURFACE} ${HEX_STYLE} h-7 w-full px-2 placeholder:text-muted-foreground selection:bg-interactive-selection selection:text-interactive-selection-foreground`}
          />
          <FieldEdges radius={7} invalid={invalid()} />
        </View>
      ) : null}
    </View>
  );
}
