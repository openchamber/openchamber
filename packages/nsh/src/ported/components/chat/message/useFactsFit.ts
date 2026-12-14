import { useLayoutEffect } from "react";
import type { RefObject } from "react";

type FactMeasurement = {
  id: string;
  priority: number;
  width: number;
};

export type FactsMeasurements = {
  availableWidth: number;
  modelWidth: number;
  facts: readonly FactMeasurement[];
};

export type FactsFitTarget = {
  contentKey: () => string;
  readMeasurements: () => FactsMeasurements | null;
  setHidden: (ids: ReadonlySet<string>) => void;
  subscribeLayout: (refit: () => void) => () => void;
};

export function fitFacts(target: FactsFitTarget): void {
  const measured = target.readMeasurements();
  if (!measured) return;
  const { availableWidth, modelWidth, facts } = measured;
  let total = facts.reduce((width, fact) => width + fact.width, modelWidth);
  const hidden = new Set<string>();
  if (total > availableWidth + 1) {
    for (const fact of [...facts].sort((left, right) => left.priority - right.priority)) {
      hidden.add(fact.id);
      total -= fact.width;
      if (total <= availableWidth + 1) break;
    }
  }
  target.setHidden(hidden);
}

export function observeFactsResizes(target: FactsFitTarget): () => void {
  let fitting = false;
  let active = true;
  const release = target.subscribeLayout(() => {
    if (!active || fitting) return;
    fitting = true;
    try {
      fitFacts(target);
    } finally {
      fitting = false;
    }
  });
  return () => {
    active = false;
    release();
  };
}

export function useFactsFit(ref: RefObject<FactsFitTarget | null>): void {
  const target = ref.current;
  const text = target?.contentKey();
  useLayoutEffect(() => target ? observeFactsResizes(target) : undefined, [target]);
  useLayoutEffect(() => {
    if (target) fitFacts(target);
  }, [target, text]);
}
