import { Canvas, signal, Text, View } from "nsh";

import { axisTicks } from "@/components/chat/uiBlocks/axisTicks";
import { blockProps } from "@/components/chat/uiBlocks/catalog";

import { direction, t } from "../lib/i18n";
import { cx } from "./class-names";
import { ChartHeader, HeadlineUnit } from "./ui-block-chart-header";
import { ChartFrame, Ruler } from "./ui-block-frame";
import { chartPick, faded, formatNumber, formatWithUnit, parseProps, pointsOf, plotColor, seriesFocus, seriesOf } from "./ui-block-kit";
import type { NodeProps, Series } from "./ui-block-kit";
import { META } from "./ui-block-tones";

const WIDE_CHART = 416;
const DONUT_SIZE = 160;

const shareText = (fraction: number) => (fraction > 0 && fraction < 0.005 ? "<1%" : `${Math.round(100 * fraction)}%`);

type Data = { labels: string[]; series: Series[]; unit?: string; points: number[] };

function Donut(props: Data & { total: number }) {
  const width = signal(WIDE_CHART);
  const pick = chartPick(() => props.labels.length);
  return () => {
    const slices = (props.series[0]?.values ?? []).slice(0, props.labels.length).map((value) => value ?? 0);
    const total = props.total;
    const donut = Math.min(DONUT_SIZE, width() / 2);
    const shares = slices.map((amount) => shareText(amount / total));
    const shareWidth = 7 * (Math.max(...shares.map((share) => share.length)) - 1) + 10;
    const dimmed = (index: number) => pick.active() !== null && pick.active() !== index;
    const center = () => formatWithUnit(slices[pick.active() ?? -1] ?? total, props.unit);
    const sliceAt = (x: number, y: number) => {
      const unit = donut / 120;
      const dx = x / unit - 60;
      const dy = y / unit - 60;
      const radius = Math.hypot(dx, dy);
      if (radius < 39 || radius > 59) return null;
      let left = ((Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1) * total;
      for (let index = 0; index < slices.length; index++) {
        left -= slices[index] ?? 0;
        if (left < 0) return index;
      }
      return null;
    };
    return (
      <ChartFrame>
        <View
          class={cx("items-center", width() >= WIDE_CHART ? "flex-row gap-6" : "gap-3")}
          onLayout={(event) => width.set(event.bounds.size.width)}
        >
          <View
            class="relative shrink-0"
            style={{ width: donut, height: donut }}
            onMouseMove={(event) => pick.hover(sliceAt(event.position.x, event.position.y))}
            onMouseLeave={() => pick.hover(null)}
            onPress={(event) => {
              const index = sliceAt(event.position.x, event.position.y);
              if (index !== null) pick.toggle(index);
            }}
          >
            <Canvas
              class="pointer-events-none absolute inset-0"
              accessibilityElementsHidden
              draw={(pen, size) => {
                const unit = size.width / 120;
                let offset = 0;
                slices.forEach((amount, index) => {
                  const part = amount / total;
                  const gap = Math.min(0.0065, part / 4);
                  pen.globalAlpha = dimmed(index) ? 0.28 : 1;
                  pen.strokeStyle = plotColor(index);
                  pen.lineWidth = (pick.active() === index ? 19 : 16) * unit;
                  pen.beginPath();
                  pen.arc(60 * unit, 60 * unit, 49 * unit, (offset - 0.25) * 2 * Math.PI, (offset + part - gap - 0.25) * 2 * Math.PI);
                  pen.stroke();
                  offset += part;
                });
                pen.globalAlpha = 1;
              }}
            />
            <View class="pointer-events-none absolute inset-[19%] items-center justify-center">
              <Text class={cx("max-w-full truncate text-muted-foreground", META)}>{() => props.labels[pick.active() ?? -1] ?? t("chat.uiBlock.chart.total")}</Text>
              <Text class={cx("max-w-full truncate font-semibold tabular-nums", center().length > 7 ? META : "text-[20px] leading-[28px]")}>{center()}</Text>
            </View>
          </View>
          <View class={cx("min-w-0", width() >= WIDE_CHART ? "flex-1" : "w-full")}>
            {slices.map((amount, index) => (
              <View
                role="button"
                accessibilityState={{ selected: pick.pinned(index) }}
                {...pick.events(index)}
                class={cx("flex-row items-center gap-2 py-1.5 pointer-coarse:min-h-9", dimmed(index) && "opacity-50")}
              >
                <View class="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: plotColor(index) }} />
                <Text class={cx("min-w-0 flex-1", META)}>{props.labels[index] ?? ""}</Text>
                <Text class={cx("shrink-0 text-end font-semibold tabular-nums", META)}>{formatWithUnit(amount, props.unit)}</Text>
                <Text class={cx("shrink-0 text-end tabular-nums text-muted-foreground", META)} style={{ minWidth: shareWidth }}>{shares[index]}</Text>
              </View>
            ))}
          </View>
        </View>
      </ChartFrame>
    );
  };
}

function BarSummary(props: { points: number[]; unit?: string; total: number | null }) {
  const figure = (label: string, value: number) => (
    <View>
      <Text class={cx("text-muted-foreground", META)}>{label}</Text>
      <View class="flex-row items-baseline">
        <HeadlineUnit unit={props.unit} leading />
        <Text class="text-[20px] leading-[28px] font-semibold tabular-nums">{formatNumber(value)}</Text>
        <HeadlineUnit unit={props.unit} />
      </View>
    </View>
  );
  return () => {
    const average = props.points.reduce((sum, point) => sum + point, 0) / props.points.length;
    const largest = Math.max(...props.points);
    return (
      <View class="flex-row items-start gap-5">
        {props.total !== null ? figure(t("chat.uiBlock.chart.total"), props.total) : null}
        {figure(t("chat.uiBlock.chart.largest"), largest)}
        {props.total === null
          ? figure(t("chat.uiBlock.chart.average"), Math.abs(average) >= 1000 ? Math.round(average) : Number(average.toPrecision(4)))
          : null}
      </View>
    );
  };
}

function Bars(props: Data & { total: number | null; focused: () => number | null }) {
  const width = signal(WIDE_CHART);
  return () => {
    const { labels, series, unit, total, points } = props;
    const single = series.length === 1;
    const largest = Math.max(...points);
    const ticks = axisTicks(Math.min(0, ...points), Math.max(0, largest));
    const low = ticks[0] ?? 0;
    const span = total ?? ((ticks[ticks.length - 1] ?? 0) - low || 1);
    const suffix = !single && unit?.includes(" ") ? unit.match(/^[%°]/)?.[0] : unit;
    const faint = (index: number) => props.focused() !== null && props.focused() !== index;
    const inline = single && width() >= WIDE_CHART;
    const bar = (point: number | null, index: number) => {
      const color = plotColor(index);
      const negative = point !== null && point < 0;
      return (
        <View class={cx("relative", single ? "h-4" : "h-2.5")}>
          {low < 0 ? <View class="absolute inset-y-0 w-px bg-edge-strong" style={{ start: `${(100 * -low) / span}%` }} /> : null}
          {point === null ? null : (
            <View
              class={cx("absolute h-full", negative ? "rounded-s" : "rounded-e", faint(index) && "opacity-25")}
              style={{
                start: `${(100 * (Math.min(0, point) - low)) / span}%`,
                width: `${(100 * Math.abs(point)) / span}%`,
                ...(single
                  ? { backgroundImage: `linear-gradient(to ${direction() === "rtl" ? "left" : "right"}, ${faded(color, 0.42)}, ${color})` }
                  : index === 0
                    ? { backgroundColor: faded(color, 0.28), backgroundImage: stripes(color) }
                    : { backgroundColor: color }),
              }}
            />
          )}
        </View>
      );
    };
    const row = (label: string, at: number) => {
      const values = series.map((item) => item.values[at] ?? null);
      const top = single && values[0] === largest;
      const name = <Text class={cx("min-w-0", top && "font-semibold", META)}>{label}</Text>;
      const figures = (
        <View class="min-w-0 flex-row flex-wrap items-baseline justify-end gap-x-3">
          {values.map((point, index) => (
            <Text class={cx("tabular-nums", top && "font-semibold", faint(index) && "opacity-40", META)} style={single ? undefined : { color: plotColor(index) }}>
              {point === null ? "–" : formatWithUnit(point, suffix)}
            </Text>
          ))}
          {total !== null && values[0] != null ? (
            <Text class={cx("tabular-nums text-muted-foreground", top && "font-semibold", META)}>{shareText(values[0] / total)}</Text>
          ) : null}
        </View>
      );
      const plot = <View class="gap-1">{values.map(bar)}</View>;
      return inline ? <>{name}{plot}{figures}</> : (
        <View class="gap-1.5">
          <View class="grid items-baseline gap-x-2" style={{ gridTemplateColumns: "minmax(0, 1fr) fit-content(70%)" }}>{name}{figures}</View>
          {plot}
        </View>
      );
    };
    const ruler = total === null ? <Ruler ticks={ticks} class={inline ? "mx-0.5" : undefined} /> : null;
    return (
      <View onLayout={(event) => width.set(event.bounds.size.width)}>
        {inline ? (
          <View class="grid items-center gap-x-2 gap-y-3" style={{ gridTemplateColumns: "fit-content(36%) minmax(0, 1fr) fit-content(35%)" }}>
            {labels.map(row)}
            {ruler ? <><View />{ruler}<View /></> : null}
          </View>
        ) : (
          <View class="gap-3">
            {labels.map(row)}
            {ruler}
          </View>
        )}
      </View>
    );
  };
}

const stripes = (color: string) => `repeating-linear-gradient(120deg, transparent 0px, transparent 3px, ${color} 3px, ${color} 4.5px)`;

export function BarChart(props: NodeProps) {
  const value = () => parseProps(blockProps.BarChart, props.props);
  const focus = seriesFocus(() => value()?.series.length ?? 0);
  return () => {
    const block = value();
    if (!block) return null;
    const series = seriesOf(block.series);
    const points = pointsOf(series);
    if (points.length === 0) return null;
    const single = series.length === 1;
    const smallest = Math.min(...points);
    const sum = points.reduce((total, point) => total + point, 0);
    const total = block.whole && single && smallest >= 0 && sum > 0 ? sum : null;
    const data = { labels: block.labels, series, points, unit: block.unit };
    if (
      total !== null && points.length === block.labels.length && points.length >= 2 && points.length <= 6
      && smallest / total >= 0.02 && (Math.max(...points) - smallest) / total >= 0.05
    ) {
      return <Donut {...data} total={total} />;
    }
    return (
      <ChartFrame class="gap-3">
        {single ? <BarSummary points={points} unit={block.unit} total={total} /> : (
          <View class="flex-row flex-wrap items-center justify-between gap-2">
            <ChartHeader series={series} focus={focus} stripedFirst={stripes} />
            {block.unit?.includes(" ") ? <Text class={cx("text-muted-foreground", META)}>{block.unit}</Text> : null}
          </View>
        )}
        <Bars {...data} total={total} focused={focus.focused} />
      </ChartFrame>
    );
  };
}
