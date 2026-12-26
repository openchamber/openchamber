import { Canvas, signal, Text, token, View } from "nsh";
import { Icon } from "../icon";
import { createRingTransition } from "../motion/ring-transition";
import { MobileOverlayPanel } from "../mobile-overlay-panel/mobile-overlay-panel";
import { Tooltip } from "../tooltip";
import { TooltipPressable } from "../tooltip-hold";

type Reading = { state: "compacted" } | { state: "measured"; totalTokens: number; percentage: number; colorPercentage?: number };
type Detail = "usedTokens" | "contextLimit" | "outputLimit" | "cost" | "usage";
type Props = {
  reading: Reading;
  contextLimit: number;
  outputLimit?: number;
  cost?: number | null;
  size?: "default" | "compact";
  isMobile?: boolean;
  hideIcon?: boolean;
  showPercentIcon?: boolean;
  onClick?: () => void;
  pressed?: boolean;
  class?: string;
  valueClass?: string;
  percentIconClass?: string;
  testID?: string;
  strings: {
    label: string;
    title: string;
    close: string;
    compacted: string;
    field: (name: Detail) => string;
    tooltip: (name: Detail, value: string) => string;
    money: (value: number) => string;
  };
};

function tokenCount(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}K`;
  return value.toFixed(1).replace(/\.0$/, "");
}

function ProgressRing(props: { value?: number; tone: number; class?: string }) {
  const progress = () => Number.isFinite(props.value) ? Math.min(100, Math.max(0, Math.round(props.value ?? 0))) : 0;
  const ring = createRingTransition(
    () => props.value === undefined ? null : progress(),
    () => props.tone >= 80 ? "status-error" as const : props.tone >= 50 ? "status-warning" as const : "status-success" as const,
  );
  return (
    <Canvas class={`size-3.5 ${props.class ?? ""}`} role="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: props.value === undefined ? undefined : progress(), text: props.value === undefined ? undefined : `${progress()}%` }}
      draw={(cx, size) => {
        const side = Math.min(size.width, size.height);
        const radius = side * 0.425;
        const arc = (end: number, color: string) => {
          cx.beginPath();
          cx.strokeStyle = color;
          cx.arc(side / 2, side / 2, radius, -Math.PI / 2, end);
          cx.stroke();
        };
        cx.lineWidth = side * 0.15;
        arc(1.5 * Math.PI, token("interactive-border"));
        const fill = ring();
        if (!fill?.percent) return;
        const end = -Math.PI / 2 + 2 * Math.PI * fill.percent / 100;
        cx.lineCap = "round";
        if (fill.mix < 1) arc(end, token(fill.under));
        cx.globalAlpha = fill.mix;
        arc(end, token(fill.tone));
        cx.globalAlpha = 1;
      }}
    />
  );
}

export function ContextUsageDisplay(props: Props) {
  const shown = signal(false);
  const measured = () => props.reading.state === "measured" ? props.reading : undefined;
  const number = () => Math.min(999, measured()?.percentage ?? 0).toFixed(1);
  const percent = () => measured() ? `${number()}%` : "—";
  const tone = () => measured()?.colorPercentage ?? measured()?.percentage ?? 0;
  const color = () => tone() >= 90 ? "text-status-error" : tone() >= 75 ? "text-status-warning" : "text-status-success";
  const interactive = () => !props.isMobile && !!props.onClick;
  const details = (): [Detail, string][] => {
    const reading = measured();
    const rows: [Detail, string][] = [
      ["usedTokens", reading ? tokenCount(reading.totalTokens) : "—"],
      ["contextLimit", tokenCount(props.contextLimit)],
      ["outputLimit", tokenCount(Math.max(0, props.outputLimit ?? 0))],
    ];
    const cost = props.cost ?? 0;
    if (cost > 0 && Number.isFinite(cost)) rows.push(["cost", props.strings.money(cost)]);
    return rows;
  };
  const control = () => (
    <TooltipPressable testID={props.testID} role={interactive() ? "button" : undefined}
      accessibilityLabel={props.strings.label} accessibilityState={{ pressed: interactive() ? props.pressed ?? false : undefined }}
      onPress={props.isMobile ? () => shown.set(true) : props.onClick}
      class={`flex-row items-center gap-1.5 ${props.size === "compact" ? "text-[12px] leading-[17px]" : "text-[12.5px] leading-[18px]"} ${interactive() ? "rounded-[6px] px-2 py-1.5 text-foreground transition-colors hover:bg-interactive-hover focus-visible:ring-2 focus-visible:ring-ring" : "text-muted-foreground"} ${props.class ?? ""}`}>
      {!props.isMobile && !props.hideIcon ? <Icon name="donut-chart" /> : null}
      <View class={`font-medium flex-row items-center gap-1.5 ${props.valueClass ?? ""}`}>
        {props.showPercentIcon ? <>
          <ProgressRing value={measured()?.percentage} tone={tone()} class={props.percentIconClass} />
          <Text class="text-foreground">{percent()}</Text>
        </> : measured() ? <><Text class={color()}>{number()}</Text><Text>%</Text></> : <Text>—</Text>}
      </View>
    </TooltipPressable>
  );
  return <>{props.isMobile ? <>
    {control()}
    <MobileOverlayPanel open={shown()} onClose={() => shown.set(false)} title={props.strings.title} closeLabel={props.strings.close}>
      <View class="gap-1.5">
        <View class="rounded-[8px] px-3 py-2 gap-1 bg-oc-tile">
          {details().map(([field, value]) => <View class="flex-row justify-between items-center text-[12px] leading-[17px]">
            <Text class="text-muted-foreground">{props.strings.field(field)}</Text><Text class="font-medium text-foreground">{value}</Text>
          </View>)}
          <View class="flex-row justify-between items-center pt-1 border-t border-oc-edge-muted text-[12px] leading-[17px]">
            <Text class="text-muted-foreground">{props.strings.field("usage")}</Text>
            <Text class={`font-semibold ${measured() ? color() : "text-muted-foreground"}`}>{percent()}</Text>
          </View>
        </View>
        {measured() ? null : <Text class="px-1 text-[12px] leading-[17px] text-muted-foreground">{props.strings.compacted}</Text>}
      </View>
    </MobileOverlayPanel>
  </> : <Tooltip content={<View class="gap-0.5">{details().map(([field, value]) => (
    <Text class="text-[12px] leading-[15px]">{field === "usedTokens" && !measured() ? props.strings.compacted : props.strings.tooltip(field, value)}</Text>
  ))}</View>}>{control()}</Tooltip>}</>;
}
