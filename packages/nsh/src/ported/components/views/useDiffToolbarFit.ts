import React from "react";

export interface ToolbarFit {
  steps: readonly string[];
  clippedText?: string;
  clippedTextCeilingRem?: number;
  overflowSteps?: readonly string[];
}

export interface ToolbarMeasurement {
  availableWidth: number;
  contentWidth: number;
  text?: readonly { width: number; intrinsicWidth: number; triggerWidth: number; ceilingUnit: number }[];
}

export interface ToolbarFitTarget {
  measure: (steps: readonly string[], clippedText?: string) => ToolbarMeasurement | undefined;
  apply: (steps: readonly string[]) => void;
  observe: (refit: () => void) => () => void;
}

export const DIFF_TOOLBAR_MENU_STEPS = {
  walkthrough: "data-diff-toolbar-more-walkthrough",
} as const;

const DIFF_TOOLBAR_FIT: ToolbarFit = {
  steps: ["data-diff-toolbar-compact-walkthrough", "data-diff-toolbar-compact", DIFF_TOOLBAR_MENU_STEPS.walkthrough],
  clippedText: ".truncate",
  overflowSteps: [DIFF_TOOLBAR_MENU_STEPS.walkthrough],
};

export const fitToolbar = (target: ToolbarFitTarget, fit: ToolbarFit = DIFF_TOOLBAR_FIT): void => {
  const steps: string[] = [];
  for (const step of fit.steps) {
    const watchedText = fit.overflowSteps?.includes(step) ? undefined : fit.clippedText;
    const measurement = target.measure(steps, watchedText);
    if (!measurement) return;
    const clipped = watchedText && measurement.text?.some((text) => {
      const ceiling = fit.clippedTextCeilingRem;
      const atCeiling = ceiling && text.triggerWidth >= ceiling * text.ceilingUnit - 1;
      return text.intrinsicWidth > text.width + 1 && !atCeiling;
    });
    if (measurement.contentWidth <= measurement.availableWidth + 1 && !clipped) break;
    steps.push(step);
  }
  target.apply(steps);
};

export const useToolbarFit = (ref: React.RefObject<ToolbarFitTarget | null>, fit: ToolbarFit): void => {
  const subscription = React.useRef<{ target: ToolbarFitTarget; release: () => void } | null>(null);
  const currentFit = React.useRef(fit);
  currentFit.current = fit;

  React.useLayoutEffect(() => {
    const target = ref.current;
    if (subscription.current?.target !== target) {
      subscription.current?.release();
      subscription.current = target ? { target, release: target.observe(() => fitToolbar(target, currentFit.current)) } : null;
    }
    if (target) fitToolbar(target, fit);
  });
  React.useLayoutEffect(() => () => {
    subscription.current?.release();
    subscription.current = null;
  }, []);
};

export const useDiffToolbarFit = (ref: React.RefObject<ToolbarFitTarget | null>): void => useToolbarFit(ref, DIFF_TOOLBAR_FIT);
