import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { useHook } from "../state/hooks/use-hook";
import React from 'react';
import { cx } from "./class-names";
import { TooltipContent } from "./tooltip";

export type MinDurationShineTextProps = {
  active: boolean;
  minDurationMs?: number;
  class?: string;
  children: JSX.Element;
  style?: Record<string, string | number>;
  title?: string;
  testID?: string;
};

const MAX_BUSY_DURATION_MS = 5 * 60 * 1000;

export function MinDurationShineText(props: MinDurationShineTextProps) {
  const view = useHook(() => {
    const { active, minDurationMs = 300, class: className, children, style, title } = props;
    const busyStartRef = React.useRef<number | null>(active ? Date.now() : null);
    const [isBusy, setIsBusy] = React.useState(active);
    const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    if (active && busyStartRef.current === null) {
        busyStartRef.current = Date.now();
    }
    React.useEffect(() => {
            if (active) {
                if (timerRef.current !== null) {
                    clearTimeout(timerRef.current);
                    timerRef.current = null;
                }
                if (busyStartRef.current === null) {
                    busyStartRef.current = Date.now();
                }
    
                const elapsed = Date.now() - busyStartRef.current;
                if (elapsed >= MAX_BUSY_DURATION_MS) {
                    setIsBusy(false);
                    busyStartRef.current = null;
                    return;
                }
    
                setIsBusy(true);
                return;
            }
    
            if (!isBusy) {
                busyStartRef.current = null;
                return;
            }
    
            const startedAt = busyStartRef.current ?? Date.now();
            const elapsed = Date.now() - startedAt;
    
            if (elapsed >= MAX_BUSY_DURATION_MS) {
                setIsBusy(false);
                busyStartRef.current = null;
                return;
            }
    
            const remaining = Math.max(0, minDurationMs - elapsed);
    
            timerRef.current = setTimeout(() => {
                setIsBusy(false);
                busyStartRef.current = null;
                timerRef.current = null;
            }, remaining);
    
            return () => {
                if (timerRef.current !== null) {
                    clearTimeout(timerRef.current);
                    timerRef.current = null;
                }
            };
        }, [active, minDurationMs, isBusy]);
    return () => (
      <View
        testID={props.testID}
        class={cx("transition-opacity duration-200", isBusy && "opacity-70", className)}
        style={style}
        tooltip={title ? <TooltipContent><Text>{title}</Text></TooltipContent> : undefined}
      >
        {children}
      </View>
    );
  });
  return () => view()();
}
