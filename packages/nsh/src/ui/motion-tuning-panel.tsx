import { keymap, signal, Text, View } from "nsh";
import { Slider as NativeSlider } from "nsh/base";

import { MOTION_SPRING_NAMES, MOTION_SPRINGS, springCss } from "@/lib/motion/springs";
import type { MotionTuning } from "@/lib/motion/tuning";

import { NumberFormat } from "../lib/i18n/intl";
import { FLOATING_SHADOW } from "./elevation";

const DEFAULT_TUNING: MotionTuning = { springs: MOTION_SPRINGS, popupExitMs: 110 };
const number = new NumberFormat("en", { useGrouping: false, maximumFractionDigits: 20 });
const MICRO = "text-[12px] leading-[17px]";
const FOREGROUND = "text-surface-elevated-foreground";
const ACTION = `${MICRO} text-muted-foreground hover:text-surface-elevated-foreground focus-visible:text-surface-elevated-foreground`;
const SPRING_LABELS = {
  popup: "Popups open (menus, selects, tooltips)",
  layout: "Layout moves (picker width)",
};

export type MotionTuningPanelProps = {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialTuning?: MotionTuning;
  onApplyTuning?: (tuning: MotionTuning, persist: boolean) => void;
  onResetTuning?: () => void;
  testID?: string;
};

type TuningSliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
  testID?: string;
};

function TuningSlider(props: TuningSliderProps) {
  const display = () => `${number.format(props.value)}${props.unit}`;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <View class="flex-col gap-1" testID={id("row")}>
      <View class="flex-row justify-between">
        <Text class={`${MICRO} text-muted-foreground`} testID={id("label")}>{props.label}</Text>
        <Text class={`${MICRO} tabular-nums ${FOREGROUND}`} testID={id("value")}>{display()}</Text>
      </View>
      <NativeSlider
        testID={props.testID}
        accessibilityLabel={`${props.label} ${display()}`}
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={({ value }) => {
          if (Array.isArray(value)) return;
          const snapped = Math.round(value * 100) / 100;
          if (snapped !== props.value) props.onChange(snapped);
        }}
        class="h-4 w-full px-2"
        trackClass="h-4 w-full justify-center"
        indicatorClass="h-2 rounded-full border border-interactive-border bg-surface-muted"
        rangeClass="h-full rounded-full bg-primary-base"
        thumbClass="size-4 rounded-full bg-primary-base active:bg-primary-hover focus-visible:ring-2 focus-visible:ring-interactive-focus-ring"
      />
    </View>
  );
}

export function MotionTuningPanel(props: MotionTuningPanelProps = {}) {
  const ownOpen = signal(false);
  const tuning = signal(props.initialTuning ?? DEFAULT_TUNING);
  const open = () => props.open ?? ownOpen();
  const setOpen = (next: boolean) => {
    ownOpen.set(next);
    props.onOpenChange?.(next);
  };
  if (props.open === undefined) {
    const toggle = () => setOpen(!open());
    keymap.bind({ "ctrl+alt+m": toggle, "cmd+alt+m": toggle }, { when: "always", repeat: true });
  }

  props.onApplyTuning?.(tuning(), false);
  const update = (next: MotionTuning) => {
    tuning.set(next);
    props.onApplyTuning?.(next, true);
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return () => open() ? (
    <View
      testID={props.testID}
      class={`absolute bottom-4 start-4 z-[200] w-72 flex-col gap-3 rounded-xl bg-oc-glass-popover p-3 antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
    >
      <View class="flex-row items-center justify-between">
        <Text testID={id("title")} class={`text-[13.5px] leading-[20px] font-medium ${FOREGROUND}`}>Motion</Text>
        <View class="flex-row items-center gap-2">
          <View
            testID={id("reset")}
            role="button"
            class={ACTION}
            onPress={() => {
              props.onResetTuning?.();
              tuning.set(DEFAULT_TUNING);
            }}
          >
            <Text>Reset</Text>
          </View>
          <View testID={id("close")} role="button" class={ACTION} onPress={() => setOpen(false)}>
            <Text>Close</Text>
          </View>
        </View>
      </View>
      {MOTION_SPRING_NAMES.map((name) => {
        const spec = () => tuning().springs[name];
        const setSpec = (patch: Partial<ReturnType<typeof spec>>) => {
          const current = tuning();
          update({ ...current, springs: { ...current.springs, [name]: { ...current.springs[name], ...patch } } });
        };
        return (
          <View testID={id(name)} class="flex-col gap-2">
            <Text testID={id(`${name}-title`)} class={`${MICRO} font-medium ${FOREGROUND}`}>{SPRING_LABELS[name]}</Text>
            <TuningSlider testID={id(`${name}-duration`)} label="Duration" value={spec().duration} min={0.1} max={0.8} step={0.01} unit="s" onChange={(duration) => setSpec({ duration })} />
            <TuningSlider testID={id(`${name}-bounce`)} label="Bounce" value={spec().bounce} min={0} max={0.4} step={0.01} unit="" onChange={(bounce) => setSpec({ bounce })} />
            <Text testID={id(`${name}-settle`)} class={`${MICRO} text-muted-foreground`}>{`Settles in ${number.format(springCss(spec()).durationMs)}ms`}</Text>
          </View>
        );
      })}
      <TuningSlider
        testID={id("fade")}
        label="Popup fade out"
        value={tuning().popupExitMs}
        min={0}
        max={300}
        step={10}
        unit="ms"
        onChange={(popupExitMs) => update({ ...tuning(), popupExitMs })}
      />
    </View>
  ) : null;
}

export default MotionTuningPanel;
