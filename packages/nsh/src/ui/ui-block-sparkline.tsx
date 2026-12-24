import { Canvas, signal, Text, untracked, View } from "nsh";

import { cx } from "./class-names";
import { faded, formatNumber, lastPoint, segmentsOf, plotColor, traceLine } from "./ui-block-kit";
import { MICRO } from "./ui-block-tones";

const BLEED = 4;

export type History = Array<number | null>;

export function Sparkline(props: { values: History; onPoint?: (index: number | null) => void; testID?: string }) {
  const pointed = signal<number | null>(null);
  const width = signal(0);
  const point = (index: number | null) => {
    pointed.set(index);
    props.onPoint?.(index);
  };
  const pointAt = (x: number) => {
    const size = untracked(width);
    if (size > 0) point(Math.round(Math.min(1, Math.max(0, x / size)) * (props.values.length - 1)));
  };
  return () => {
    const values = props.values;
    const points = values.filter((value) => value !== null);
    if (points.length === 0) return <Text>–</Text>;
    const min = Math.min(...points);
    const span = Math.max(...points) - min;
    const share = (index: number) => (values.length === 1 ? 0.5 : index / (values.length - 1));
    const level = (value: number) => (span ? 1 - (value - min) / span : 0.5);
    const color = plotColor(0);
    const current = () => {
      const index = pointed();
      return index !== null && index < values.length ? index : null;
    };
    const filled = props.onPoint !== undefined;
    return (
      <View
        testID={props.testID}
        class={cx("relative", filled ? "h-12 w-32 max-w-[45%] shrink-0" : "mx-1 my-1.5 h-6 w-24")}
        style={{ direction: "ltr" }}
        accessible
        role="image"
        accessibilityLabel={values.map((value) => (value === null ? "–" : formatNumber(value))).join(", ")}
        onLayout={(event) => width.set(event.bounds.size.width)}
        onMouseMove={(event) => pointAt(event.position.x)}
        onMouseLeave={() => point(null)}
      >
        <Canvas
          class="pointer-events-none absolute -inset-1"
          accessibilityElementsHidden
          draw={(pen, size) => {
            const x = (index: number) => BLEED + share(index) * (size.width - 2 * BLEED);
            const y = (value: number) => BLEED + level(value) * (size.height - 2 * BLEED);
            for (const segment of segmentsOf(values)) {
              const first = segment[0];
              const last = segment[segment.length - 1];
              if (!first || !last) continue;
              if (filled) {
                const gradient = pen.createLinearGradient(0, 0, 0, size.height);
                gradient.addColorStop(0, faded(color, 0.3));
                gradient.addColorStop(1, faded(color, 0));
                pen.fillStyle = gradient;
                pen.beginPath();
                traceLine(pen, segment, x, y);
                pen.lineTo(x(last.index), size.height - BLEED);
                pen.lineTo(x(first.index), size.height - BLEED);
                pen.closePath();
                pen.fill();
              }
              pen.strokeStyle = color;
              pen.lineWidth = 1.8;
              pen.lineCap = "round";
              pen.beginPath();
              traceLine(pen, segment, x, y);
              pen.stroke();
            }
          }}
        />
        {() => {
          const active = current() ?? lastPoint(values)?.index;
          return values.map((value, index) => {
            const alone = (values[index - 1] ?? null) === null && (values[index + 1] ?? null) === null;
            if (value === null || (active !== index && !alone)) return null;
            return (
              <View
                class="pointer-events-none absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{ left: `${share(index) * 100}%`, top: `${level(value) * 100}%`, backgroundColor: color }}
              />
            );
          });
        }}
        {() => {
          const index = current();
          if (filled || index === null) return null;
          const value = values[index] ?? null;
          return (
            <View class="pointer-events-none absolute inset-x-0 top-0 items-center">
              <Text class={cx("rounded bg-surface-elevated px-1 tabular-nums", MICRO)}>{value === null ? "–" : formatNumber(value)}</Text>
            </View>
          );
        }}
      </View>
    );
  };
}
