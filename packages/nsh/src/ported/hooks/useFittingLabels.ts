import { useLayoutEffect, useState } from "react";

type LabelMeasurement = {
  width: number;
  gap: number;
  standWidth?: number;
};

export type FittingLabelMeasurements = {
  availableWidth: number;
  childWidths: readonly number[];
  gap: number;
  morphing?: boolean;
  labels: ReadonlyMap<string, LabelMeasurement>;
};

const NONE: ReadonlySet<string> = new Set();

export const FIT_LABEL_CLASS = "max-w-[16rem] truncate";
export const FOLDED_LABEL_CLASS = "sr-only max-w-[16rem]";

export function useFittingLabels(measurements: FittingLabelMeasurements | null, order: readonly string[]): ReadonlySet<string> {
  const [folded, setFolded] = useState(NONE);
  const orderKey = order.join("\u0000");

  useLayoutEffect(() => {
    if (!measurements || measurements.morphing) return;
    const { availableWidth, childWidths, gap, labels } = measurements;
    const used = childWidths.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, childWidths.length - 1);
    const free = availableWidth - used;
    setFolded((current) => {
      if (free < -0.5) {
        const next = orderKey.split("\u0000").find((key) => !current.has(key) && labels.has(key));
        return next ? new Set([...current, next]) : current;
      }
      const restore = [...current].at(-1);
      if (!restore) return current;
      const label = labels.get(restore);
      if (label) {
        const freed = label.standWidth === undefined ? 0 : label.standWidth + label.gap;
        if (free + freed < label.width + label.gap) return current;
      }
      const next = new Set(current);
      next.delete(restore);
      return next;
    });
  }, [measurements, orderKey]);

  return folded;
}
