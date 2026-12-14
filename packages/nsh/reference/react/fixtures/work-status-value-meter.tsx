import { useLayoutEffect, useRef, useState } from "react";

import { WorkStatusMeter, WorkStatusValue } from "@/components/chat/work-status/WorkStatusPrimitives";
import { WorkStatusTouchContext } from "@/components/chat/work-status/touchContext";

import {
  workStatusMeterStates,
  workStatusValueMeterLayouts,
  workStatusValueMeterPhases,
  workStatusValueStates,
} from "../../../src/ui/work-status-value-meter.states";
import { Tag } from "./tag";

export { WorkStatusValue };

function MeterCase({ id, percent, colorToken }: { id: string; percent: number; colorToken: string }) {
  const trackId = `work-status-meter-${id}`;
  return (
    <div
      className="flex flex-col"
      ref={(element) => {
        const track = element?.firstElementChild;
        track?.setAttribute("data-testid", trackId);
        track?.firstElementChild?.setAttribute("data-testid", `${trackId}-fill`);
      }}
    >
      <WorkStatusMeter percent={percent} color={`var(--${colorToken})`} />
    </div>
  );
}

export function WorkStatusValueMeterFixture() {
  const layoutId = new URLSearchParams(location.search).get("work-status-layout");
  const layout = workStatusValueMeterLayouts.find(({ id }) => id === layoutId) ?? workStatusValueMeterLayouts[0];
  const [phase, setPhase] = useState<(typeof workStatusValueMeterPhases)[number]>(workStatusValueMeterPhases[0]);
  const root = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    function changePhase(event: Event) {
      if (!(event instanceof CustomEvent)) return;
      const next = workStatusValueMeterPhases.find(({ id }) => id === event.detail);
      if (next) setPhase(next);
    }
    element.addEventListener("work-status-value-meter:phase", changePhase);
    return () => element.removeEventListener("work-status-value-meter:phase", changePhase);
  }, []);

  const valueClass = `flex shrink-0 items-center gap-1.5 tabular-nums text-foreground ${
    layout.touch ? "typography-ui-label font-medium" : "text-[0.8125rem]"
  }`;

  return (
    <WorkStatusTouchContext.Provider value={layout.touch}>
      <div
        ref={root}
        className="flex w-64 flex-col gap-3 p-4"
        dir={layout.direction}
        data-work-status-value-meter={layout.id}
        data-work-status-phase={phase.id}
      >
        <div className={valueClass}>
          {workStatusValueStates.map(({ tone, text }) => (
            <Tag key={tone} id={`work-status-value-${tone}`}>
              <WorkStatusValue tone={tone}>{text}</WorkStatusValue>
            </Tag>
          ))}
        </div>
        <div className="flex flex-col">
          <div className={`${valueClass} self-end`}>
            <Tag id="work-status-value-context">
              <WorkStatusValue tone={phase.tone}>{`${phase.percent.toFixed(1)}%`}</WorkStatusValue>
            </Tag>
          </div>
          <MeterCase id="context" percent={phase.percent} colorToken={phase.colorToken} />
        </div>
        {workStatusMeterStates.map(({ id, percent, colorToken }) => (
          <MeterCase key={id} id={id} percent={percent} colorToken={colorToken} />
        ))}
      </div>
    </WorkStatusTouchContext.Provider>
  );
}
