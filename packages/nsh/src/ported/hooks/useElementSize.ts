import type { ViewProps, ViewRef } from "nsh";

import { useLayoutEffect, useMemo, useState } from "../../state/hooks/react";

type ElementSize = { width: number; height: number };
type ElementSizeRef<T extends ViewRef> = ((view: T | null) => void | (() => void)) & {
  onLayout: NonNullable<ViewProps["onLayout"]>;
};

export function useElementSize<T extends ViewRef = ViewRef>(): [ElementSizeRef<T>, ElementSize | null] {
  const [size, setSize] = useState<ElementSize | null>(null);
  const ref = useMemo(() => {
    let current: T | null = null;
    let revision = 0;
    const publish = ({ width, height }: ElementSize) => {
      setSize((previous) => previous?.width === width && previous.height === height ? previous : { width, height });
    };
    const attach = (view: T | null) => {
      current = view;
      const attachedAt = ++revision;
      if (!view) return;
      void view.measure().then((measurement) => {
        if (current === view && revision === attachedAt && measurement) publish(measurement.bounds.size);
      }, () => {});
      return () => {
        if (current !== view) return;
        current = null;
        revision += 1;
      };
    };
    const onLayout: NonNullable<ViewProps["onLayout"]> = ({ bounds }) => {
      if (!current) return;
      revision += 1;
      publish(bounds.size);
    };
    return Object.assign(attach, { onLayout });
  }, [setSize]);
  useLayoutEffect(() => () => { ref(null); }, [ref]);
  return [ref, size];
}
