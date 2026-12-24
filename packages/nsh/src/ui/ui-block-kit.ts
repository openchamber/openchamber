import { cleanup, context, signal, token, untracked } from "nsh";
import type { z } from "zod";

import { blockNode, blockProps } from "@/components/chat/uiBlocks/catalog";
import type { BlockValue } from "@/components/chat/uiBlocks/catalog";

export type NodeProps = { props: BlockValue };

export const parseProps = <S extends z.ZodType>(schema: S, props: BlockValue): z.infer<S> | null => {
  const parsed = schema.safeParse(props);
  return parsed.success ? parsed.data : null;
};

export const formatNumber = (value: number) => {
  const fixed = Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(15)));
  const [whole = "", fraction] = fixed.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
  return `${value < 0 ? "-" : ""}${grouped}${fraction ? `.${fraction}` : ""}`;
};
export const unitSuffix = (unit?: string) => (!unit ? "" : /^[%°]/.test(unit) ? unit : ` ${unit}`);
export const unitLeads = (unit?: string) => unit === "$" || unit === "£";
export const formatWithUnit = (value: number, unit?: string) => (unitLeads(unit) ? `${unit}${formatNumber(value)}` : `${formatNumber(value)}${unitSuffix(unit)}`);

export const BoxDepth = context<number>(0);
export const InCardContext = context<boolean>(false);

const SERIES_TOKENS = ["oc-series-1", "oc-series-2", "oc-series-3", "oc-series-4", "oc-series-5", "oc-series-6"] as const;
export const plotColor = (index: number) => token(SERIES_TOKENS[(index + 1) % SERIES_TOKENS.length] ?? "oc-series-2");

export const faded = (color: string, share: number) => {
  const opaque = color.length === 9 ? Number.parseInt(color.slice(7), 16) / 255 : 1;
  return `${color.slice(0, 7)}${Math.round(opaque * share * 255).toString(16).padStart(2, "0")}`;
};

export type Series = z.infer<typeof blockProps.Series>;

export const seriesOf = (nodes: BlockValue[]): Series[] =>
  nodes.flatMap((node) => {
    const series = blockProps.Series.safeParse(blockNode.safeParse(node).data?.props);
    return series.success ? [series.data] : [];
  });

export const pointsOf = (series: Series[]) => series.flatMap((item) => item.values.filter((point): point is number => point !== null));

type Segment = Array<{ index: number; point: number }>;

export const segmentsOf = (values: Array<number | null>): Segment[] => {
  const segments: Segment[] = [];
  let current: Segment = [];
  values.forEach((point, index) => {
    if (point === null) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push({ index, point });
    }
  });
  if (current.length) segments.push(current);
  return segments;
};

export const lastPoint = (values: Array<number | null>) => {
  for (let index = values.length - 1; index >= 0; index--) {
    const point = values[index];
    if (point !== null && point !== undefined) return { index, point };
  }
  return null;
};

type Pen = {
  moveTo: (x: number, y: number) => void;
  lineTo: (x: number, y: number) => void;
  bezierCurveTo: (ax: number, ay: number, bx: number, by: number, x: number, y: number) => void;
};

export function traceLine(pen: Pen, segment: Segment, x: (index: number) => number, y: (value: number) => number) {
  segment.forEach(({ index, point }, at) => {
    const previous = segment[at - 1];
    if (!previous) pen.moveTo(x(index), y(point));
    else if (segment.length < 4) pen.lineTo(x(index), y(point));
    else {
      const dx = (x(index) - x(previous.index)) * 0.4;
      pen.bezierCurveTo(x(previous.index) + dx, y(previous.point), x(index) - dx, y(point), x(index), y(point));
    }
  });
}

export function lineValueAt(segment: Segment, at: number): number | null {
  const next = segment.findIndex(({ index }) => index >= at);
  const to = segment[next];
  if (!to || segment.length < 2) return null;
  if (to.index === at) return to.point;
  const from = segment[next - 1];
  if (!from) return null;
  const share = (at - from.index) / (to.index - from.index);
  if (segment.length < 4) return from.point + (to.point - from.point) * share;
  let low = 0;
  let high = 1;
  for (let step = 0; step < 20; step++) {
    const middle = (low + high) / 2;
    const rest = 1 - middle;
    if (1.2 * rest * rest * middle + 1.8 * rest * middle * middle + middle ** 3 < share) low = middle;
    else high = middle;
  }
  return from.point + (to.point - from.point) * low * low * (3 - 2 * low);
}

export function chartPick(count: () => number) {
  const hover = signal<number | null>(null);
  const pin = signal<number | null>(null);
  return {
    active: () => {
      const index = hover() ?? pin();
      return index !== null && index < count() ? index : null;
    },
    pinned: (index: number) => pin() === index,
    hover: (index: number | null) => hover.set(index),
    toggle: (index: number) => pin.set(untracked(pin) === index ? null : index),
    events: (index: number) => ({
      onMouseEnter: () => hover.set(index),
      onMouseLeave: () => hover.set(null),
      onPress: () => pin.set(untracked(pin) === index ? null : index),
    }),
  };
}

export type SeriesFocus = {
  focused: () => number | null;
  picked: () => number | null;
  hover: (index: number | null) => void;
  rest: (index: number | null) => void;
  toggle: (index: number) => void;
};

const LINE_FOCUS_DELAY_MS = 200;
const LINE_UNFOCUS_DELAY_MS = 120;

export function seriesFocus(count: () => number): SeriesFocus {
  const hovered = signal<number | null>(null);
  const picked = signal<number | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let next: number | null = null;
  const show = (index: number | null) => {
    clearTimeout(timer);
    next = index;
    hovered.set(index);
  };
  cleanup(() => clearTimeout(timer));
  const inRange = (index: number | null) => (index !== null && index < count() ? index : null);
  return {
    focused: () => inRange(hovered()) ?? inRange(picked()),
    picked: () => inRange(picked()),
    hover: show,
    rest: (index) => {
      if (index === next) return;
      clearTimeout(timer);
      next = index;
      timer = setTimeout(() => hovered.set(index), index === null ? LINE_UNFOCUS_DELAY_MS : LINE_FOCUS_DELAY_MS);
    },
    toggle: (index) => picked.set(untracked(picked) === index ? null : index),
  };
}
