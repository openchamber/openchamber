import { Canvas, signal, Text, token, untracked, View } from "nsh";

import { axisTicks } from "@/components/chat/uiBlocks/axisTicks";
import { blockProps } from "@/components/chat/uiBlocks/catalog";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { ChartHeader, HeadlineUnit } from "./ui-block-chart-header";
import { ChartFrame } from "./ui-block-frame";
import { faded, formatNumber, formatWithUnit, lastPoint, lineValueAt, parseProps, pointsOf, segmentsOf, plotColor, seriesFocus, seriesOf, traceLine } from "./ui-block-kit";
import type { NodeProps, Series } from "./ui-block-kit";
import { META } from "./ui-block-tones";

function TrendHeader(props: { series: Series; labels: string[]; unit?: string }) {
  return () => {
    const values = props.series.values.slice(0, props.labels.length);
    const first = values.findIndex((point) => point !== null);
    const last = lastPoint(values);
    if (first < 0 || !last) return null;
    const start = values[first] ?? 0;
    const change = start === 0 || last.index === first ? null : ((last.point - start) / Math.abs(start)) * 100;
    return (
      <View class="flex-row flex-wrap items-baseline gap-x-2">
        <View class="flex-row items-baseline">
          <HeadlineUnit unit={props.unit} leading />
          <Text class="text-[24px] leading-[32px] font-semibold tabular-nums">{formatNumber(last.point)}</Text>
          <HeadlineUnit unit={props.unit} />
        </View>
        {change !== null ? (
          <Text class={cx("tabular-nums text-muted-foreground", META)}>
            {t("chat.uiBlock.chart.changeSince", { change: `${change > 0 ? "+" : ""}${formatNumber(Math.round(change))}%`, label: props.labels[first] ?? "" })}
          </Text>
        ) : null}
      </View>
    );
  };
}

const CHART_HEIGHT = 140;
const BLEED = 4;
const LINE_HIT_DISTANCE = 7;

export function LineChart(props: NodeProps) {
  const pointed = signal<number | null>(null);
  const focus = seriesFocus(() => parseProps(blockProps.LineChart, props.props)?.series.length ?? 0);
  const plotWidth = signal(0);
  return () => {
    const value = parseProps(blockProps.LineChart, props.props);
    if (!value) return null;
    const labels = value.labels;
    const series = seriesOf(value.series);
    const area = series.length === 1;
    const points = pointsOf(series);
    if (points.length === 0) return null;
    const ticks = area ? axisTicks(Math.min(...points), Math.max(...points)) : axisTicks(Math.min(...points, 0), Math.max(...points, 0));
    const end = area ? lastPoint(series[0]?.values.slice(0, labels.length) ?? []) : null;
    const low = ticks[0] ?? 0;
    const span = (ticks[ticks.length - 1] ?? 0) - low || 1;
    const xShare = (index: number) => (labels.length < 2 ? 0.5 : index / (labels.length - 1));
    const yShare = (point: number) => 1 - (point - low) / span;
    const step = Math.max(1, Math.ceil((labels.length - 1) / 5));
    const axisLabels = labels.map((label, index) => ({ label, index })).filter(({ index }) => index % step === 0 || index === labels.length - 1);
    const hovered = () => {
      const index = pointed();
      return index !== null && index < labels.length ? index : null;
    };
    const dimmedSeries = (index: number) => !area && focus.focused() !== null && focus.focused() !== index;
    const tickLabel = (tick: number) => (!area && tick === ticks[ticks.length - 1] ? formatWithUnit(tick, value.unit) : formatNumber(tick));
    const pointAt = (x: number) => {
      const widthNow = untracked(plotWidth);
      if (widthNow <= 0 || labels.length === 0) return;
      const share = Math.min(1, Math.max(0, x / widthNow));
      pointed.set(labels.length < 2 ? 0 : Math.round(share * (labels.length - 1)));
    };
    const focusAt = (x: number, y: number) => {
      if (area) return;
      const widthNow = untracked(plotWidth);
      if (widthNow <= 0 || labels.length === 0) return;
      const share = Math.min(1, Math.max(0, x / widthNow));
      const at = share * (labels.length - 1);
      const reach = 0.02;
      const stepWidth = widthNow / Math.max(1, labels.length - 1);
      let best: number | null = null;
      let nearest = LINE_HIT_DISTANCE;
      series.forEach((item, seriesIndex) => {
        for (const segment of segmentsOf(item.values.slice(0, labels.length))) {
          const point = lineValueAt(segment, at);
          if (point === null) continue;
          const before = lineValueAt(segment, at - reach);
          const after = lineValueAt(segment, at + reach);
          const run = (before === null ? 0 : reach) + (after === null ? 0 : reach);
          const slope = run === 0 ? 0 : (((after ?? point) - (before ?? point)) * CHART_HEIGHT) / span / (run * stepWidth);
          const distance = Math.abs(y - yShare(point) * CHART_HEIGHT) / Math.hypot(1, slope);
          if (distance < nearest) {
            nearest = distance;
            best = seriesIndex;
          }
        }
      });
      focus.rest(best);
    };
    return (
      <ChartFrame>
        <View class="gap-2" style={{ direction: "ltr" }}>
          {area && series[0] ? (
            <TrendHeader series={series[0]} labels={labels} unit={value.unit} />
          ) : (
            <ChartHeader series={series} focus={focus} />
          )}
          <View class="grid gap-x-2 gap-y-1.5 pt-2" style={{ gridTemplateColumns: "max-content minmax(0, 1fr)" }}>
            <View class={cx("relative h-[140px] tabular-nums text-muted-foreground", META)}>
              {ticks.map((tick) => (
                <Text class="whitespace-nowrap text-end opacity-0">{tickLabel(tick)}</Text>
              ))}
              {ticks.map((tick) => (
                <Text class="absolute end-0 -translate-y-1/2 whitespace-nowrap leading-none" style={{ top: `${yShare(tick) * 100}%` }}>
                  {tickLabel(tick)}
                </Text>
              ))}
            </View>
            <View
              class="relative h-[140px] min-w-0"
              onLayout={(event) => plotWidth.set(event.bounds.size.width)}
              onMouseMove={(event) => {
                pointAt(event.position.x);
                focusAt(event.position.x, event.position.y);
              }}
              onMouseLeave={() => {
                pointed.set(null);
                focus.rest(null);
              }}
              onPress={(event) => pointAt(event.position.x)}
            >
              <Canvas
                class="pointer-events-none absolute -inset-1"
                accessibilityElementsHidden
                draw={(cx2, size) => {
                  const width = size.width - 2 * BLEED;
                  const height = size.height - 2 * BLEED;
                  cx2.translate(BLEED, BLEED);
                  cx2.lineWidth = 1;
                  for (const tick of ticks) {
                    cx2.strokeStyle = token("interactive-border");
                    cx2.globalAlpha = tick === 0 && !area ? 1 : 0.7;
                    cx2.setLineDash(tick === 0 ? [] : [3, 5]);
                    cx2.beginPath();
                    cx2.moveTo(0, yShare(tick) * height);
                    cx2.lineTo(width, yShare(tick) * height);
                    cx2.stroke();
                  }
                  cx2.setLineDash([]);
                  cx2.globalAlpha = 1;
                  const x = (index: number) => xShare(index) * width;
                  const y = (point: number) => yShare(point) * height;
                  const only = series[0];
                  if (area && only) {
                    const gradient = cx2.createLinearGradient(0, 0, 0, height);
                    gradient.addColorStop(0, faded(plotColor(0), 0.36));
                    gradient.addColorStop(1, faded(plotColor(0), 0));
                    for (const segment of segmentsOf(only.values.slice(0, labels.length))) {
                      const firstPoint = segment[0];
                      const lastOfSegment = segment[segment.length - 1];
                      if (!firstPoint || !lastOfSegment) continue;
                      cx2.fillStyle = gradient;
                      cx2.beginPath();
                      traceLine(cx2, segment, x, y);
                      cx2.lineTo(x(lastOfSegment.index), height);
                      cx2.lineTo(x(firstPoint.index), height);
                      cx2.closePath();
                      cx2.fill();
                    }
                  }
                  const hoverIndex = hovered();
                  if (hoverIndex !== null) {
                    cx2.strokeStyle = token("muted-foreground");
                    cx2.globalAlpha = 0.6;
                    cx2.lineWidth = 1;
                    cx2.setLineDash([3, 3]);
                    cx2.beginPath();
                    cx2.moveTo(xShare(hoverIndex) * width, 0);
                    cx2.lineTo(xShare(hoverIndex) * width, height);
                    cx2.stroke();
                    cx2.setLineDash([]);
                    cx2.globalAlpha = 1;
                  }
                  series.forEach((item, seriesIndex) => {
                    cx2.globalAlpha = dimmedSeries(seriesIndex) ? 0.15 : 1;
                    cx2.strokeStyle = plotColor(seriesIndex);
                    cx2.lineWidth = 2.5;
                    cx2.lineJoin = "round";
                    cx2.lineCap = "round";
                    for (const segment of segmentsOf(item.values.slice(0, labels.length))) {
                      cx2.beginPath();
                      traceLine(cx2, segment, x, y);
                      cx2.stroke();
                    }
                  });
                  cx2.globalAlpha = 1;
                }}
              />
              {series.map((item, seriesIndex) => item.values.slice(0, labels.length).map((point, index) => {
                if (point === null) return null;
                const alone = (item.values[index - 1] ?? null) === null && (item.values[index + 1] ?? null) === null;
                const gapEdge = item.values[index - 1] === null || item.values[index + 1] === null;
                const large = hovered() === index || (hovered() === null && (end?.index ?? labels.length - 1) === index);
                if (!gapEdge && !alone && !large) return null;
                return (
                  <View
                    class={cx("pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full", large ? "size-2.5 ring-2 ring-surface-elevated" : "size-1.5")}
                    style={{
                      left: `${xShare(index) * 100}%`,
                      top: `${yShare(point) * 100}%`,
                      opacity: dimmedSeries(seriesIndex) ? 0.15 : 1,
                      backgroundColor: plotColor(seriesIndex),
                    }}
                  />
                );
              }))}
              {hovered() !== null ? (
                <View
                  class={cx(
                    "pointer-events-none absolute top-0 z-10 gap-0.5 rounded-lg border border-interactive-border bg-surface-elevated px-2 py-1.5 shadow-md",
                    (hovered() ?? 0) / Math.max(1, labels.length - 1) > 0.5 ? "-translate-x-full -ms-2" : "ms-2",
                    META,
                  )}
                  style={{
                    left: `${xShare(hovered() ?? 0) * 100}%`,
                    width: "max-content",
                    maxWidth: Math.max(0, plotWidth() * Math.max((hovered() ?? 0) / Math.max(1, labels.length - 1), 1 - (hovered() ?? 0) / Math.max(1, labels.length - 1)) - 8),
                  }}
                >
                  <Text class="font-medium">{labels[hovered() ?? 0] ?? ""}</Text>
                  {series.map((item, seriesIndex) => {
                    const point = item.values[hovered() ?? 0];
                    return (
                      <View class={cx("flex-row items-center gap-1.5", dimmedSeries(seriesIndex) && "opacity-40")}>
                        <View class="size-2 shrink-0 rounded-full" style={{ backgroundColor: plotColor(seriesIndex) }} />
                        {series.length > 1 ? <Text class="min-w-0 truncate text-muted-foreground">{item.name}</Text> : null}
                        <Text class="ms-auto ps-2 tabular-nums">{point === null || point === undefined ? "–" : formatWithUnit(point, value.unit)}</Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
            <View />
            <View class={cx("relative h-4 text-muted-foreground", META)}>
              {axisLabels.map(({ label, index }) => (
                <Text
                  class={cx(
                    "absolute top-0 whitespace-nowrap",
                    index === 0 ? "translate-x-0" : index === labels.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
                  )}
                  style={{ left: `${xShare(index) * 100}%` }}
                >
                  {label}
                </Text>
              ))}
            </View>
          </View>
        </View>
      </ChartFrame>
    );
  };
}
