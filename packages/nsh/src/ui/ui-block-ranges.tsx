import { platform, Text, View } from "nsh";

import { axisTicks } from "@/components/chat/uiBlocks/axisTicks";
import { blockProps } from "@/components/chat/uiBlocks/catalog";

import { cx } from "./class-names";
import { ChartFrame, Ruler } from "./ui-block-frame";
import { chartPick, faded, formatWithUnit, parseProps, plotColor, seriesOf } from "./ui-block-kit";
import type { NodeProps } from "./ui-block-kit";
import { META, MICRO } from "./ui-block-tones";

const HEAT_CELL = platform.idiom === "phone" || platform.idiom === "pad" ? 36 : 22;

export function Heatmap(props: NodeProps) {
  const data = () => parseProps(blockProps.Heatmap, props.props);
  const pick = chartPick(() => {
    const value = data();
    return value ? seriesOf(value.series).length * value.labels.length : 0;
  });
  return () => {
    const value = data();
    const rows = value ? seriesOf(value.series) : [];
    if (!value || rows.length === 0) return null;
    const columns = value.labels.length;
    let low = Infinity;
    let high = -Infinity;
    let peak = 0;
    rows.forEach((row, rowIndex) => row.values.forEach((point, column) => {
      if (point === null || column >= columns) return;
      low = Math.min(low, point);
      if (point > high) {
        high = point;
        peak = rowIndex * columns + column;
      }
    }));
    const color = plotColor(0);
    const describe = (index: number) => {
      const row = rows[Math.floor(index / columns)];
      const column = index % columns;
      const point = row?.values[column];
      return `${row?.name ?? ""} · ${value.labels[column] ?? ""} · ${point == null ? "–" : formatWithUnit(point, value.unit)}`;
    };
    return (
      <ChartFrame class="gap-2">
        <View class="flex-row flex-wrap items-baseline justify-between gap-2">
          <Text class={cx("min-w-0 tabular-nums", META)}>{() => describe(pick.active() ?? peak)}</Text>
          {low < high ? (
            <View class="flex-row items-center gap-2" style={{ direction: "ltr" }}>
              <Text class={cx("tabular-nums text-muted-foreground", META)}>{formatWithUnit(low, value.unit)}</Text>
              <View class="h-2 w-16 rounded-sm" style={{ backgroundImage: `linear-gradient(to right, ${faded(color, 0.12)}, ${color})` }} />
              <Text class={cx("tabular-nums text-muted-foreground", META)}>{formatWithUnit(high, value.unit)}</Text>
            </View>
          ) : null}
        </View>
        <View class="overflow-x-auto" style={{ direction: "ltr" }}>
          <View
            class="min-w-full grid items-center gap-1"
            style={{ gridTemplateColumns: `max-content repeat(${columns}, minmax(${HEAT_CELL}px, 1fr))` }}
          >
            <View />
            {value.labels.map((label) => <Text class={cx("truncate text-center text-muted-foreground", MICRO)}>{label}</Text>)}
            {rows.map((row, rowIndex) => (
              <>
                <Text class={cx("max-w-32 truncate pe-1 text-muted-foreground", MICRO)}>{row.name}</Text>
                {value.labels.map((_, column) => {
                  const point = row.values[column];
                  const index = rowIndex * columns + column;
                  const level = high === low ? 1 : ((point ?? low) - low) / (high - low);
                  return (
                    <View
                      role="button"
                      accessibilityLabel={describe(index)}
                      accessibilityState={{ selected: pick.pinned(index) }}
                      {...pick.events(index)}
                      class={cx("h-7 rounded", pick.active() === index && "inset-ring inset-ring-foreground")}
                      style={{ backgroundColor: point == null ? undefined : faded(color, 0.12 + 0.88 * level) }}
                    />
                  );
                })}
              </>
            ))}
          </View>
        </View>
      </ChartFrame>
    );
  };
}

type Interval = { label: string; start: number; end: number; total?: boolean; delta?: number };

function decimalPlaces(value: number) {
  const [mantissa = "", exponent] = String(value).split("e");
  return Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent ?? 0));
}

function addAmounts(a: number, b: number) {
  const digits = Math.max(decimalPlaces(a), decimalPlaces(b));
  return digits > 0 && digits <= 100 ? Number((a + b).toFixed(digits)) : a + b;
}

function Ranges(props: { rows: Interval[]; unit?: string; waterfall?: boolean }) {
  const pick = chartPick(() => props.rows.length);
  return () => {
    const rows = props.rows;
    const ends = rows.flatMap(({ start, end }) => [start, end]);
    const min = Math.min(...ends);
    const max = Math.max(...ends);
    const ticks = axisTicks(min, max);
    const low = ticks[0] ?? 0;
    const span = (ticks[ticks.length - 1] ?? 0) - low || 1;
    const at = (value: number): `${number}%` => `${(100 * (value - low)) / span}%`;
    const show = (value: number) => formatWithUnit(value, props.unit);
    const detail = (row: Interval) => `${row.label} · ${row.total ? show(row.end) : `${show(row.start)} → ${show(row.end)}`}`;
    const summary = props.waterfall ? `${show(rows[0]?.end ?? 0)} → ${show(rows[rows.length - 1]?.end ?? 0)}` : `${show(min)} → ${show(max)}`;
    const headline = () => {
      const active = pick.active();
      const row = active === null ? undefined : rows[active];
      return row ? detail(row) : summary;
    };
    return (
      <ChartFrame class="gap-3">
        <View class="gap-3" style={{ direction: "ltr" }}>
          <Text class={cx("truncate text-end tabular-nums", META)}>{headline}</Text>
          <View class="grid items-center gap-x-2 gap-y-3" style={{ gridTemplateColumns: "fit-content(32%) minmax(96px, 1fr) fit-content(30%)" }}>
            <View />
            <Ruler ticks={ticks} />
            <View />
            {rows.map((row, index) => {
              const amount = row.delta ?? addAmounts(row.end, -row.start);
              const color = props.waterfall && !row.total ? plotColor(amount < 0 ? 1 : 2) : plotColor(0);
              const solid = () => props.waterfall || pick.active() === index;
              return (
                <>
                  <Text class={META}>{row.label}</Text>
                  <View
                    role="button"
                    accessibilityLabel={detail(row)}
                    accessibilityState={{ selected: pick.pinned(index) }}
                    {...pick.events(index)}
                    class="relative h-6"
                  >
                    {ticks.map((tick) => <View class="pointer-events-none absolute inset-y-0 w-px bg-edge-muted" style={{ left: at(tick) }} />)}
                    <View
                      class="pointer-events-none absolute inset-y-1 rounded-sm"
                      style={{
                        left: at(Math.min(row.start, row.end)),
                        width: `${(100 * Math.abs(row.end - row.start)) / span}%`,
                        backgroundColor: solid() ? color : faded(color, 0.42),
                        borderLeftWidth: props.waterfall && amount ? 0 : 2,
                        borderLeftColor: color,
                        opacity: pick.active() === null || pick.active() === index ? 1 : 0.55,
                      }}
                    />
                    {props.waterfall && index < rows.length - 1 ? (
                      <View class="pointer-events-none absolute top-5 z-10 h-5 border-l border-dashed border-muted-foreground" style={{ left: at(row.end) }} />
                    ) : null}
                  </View>
                  <Text class={cx("text-end font-medium tabular-nums", META)}>{`${props.waterfall && !row.total && amount > 0 ? "+" : ""}${show(amount)}`}</Text>
                </>
              );
            })}
          </View>
        </View>
      </ChartFrame>
    );
  };
}

export function Waterfall(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Waterfall, props.props);
    if (!value) return null;
    let end = value.start;
    const rows: Interval[] = [{ label: value.startLabel, start: 0, end, total: true }];
    for (const change of value.changes) {
      const start = end;
      end = addAmounts(start, change.delta);
      rows.push({ label: change.label, start, end, delta: change.delta });
    }
    rows.push({ label: value.endLabel, start: 0, end, total: true });
    return <Ranges rows={rows} unit={value.unit} waterfall />;
  };
}

export function Gantt(props: NodeProps) {
  return () => {
    const value = parseProps(blockProps.Gantt, props.props);
    return value ? <Ranges rows={value.tasks} unit={value.unit} /> : null;
  };
}
