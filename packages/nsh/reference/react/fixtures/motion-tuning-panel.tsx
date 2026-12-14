import { useEffect, useState } from "react";

import MotionTuningPanel from "@/components/dev/MotionTuningPanel";
import { dict as ukrainian } from "@/lib/i18n/messages/uk";

import { MOTION_FRAME_HEIGHT, motionTuningPanelStates } from "../../../src/ui/motion-tuning-panel.states";
import { Tagger } from "./tag";

const storageKey = "oc.dev.motionTuning";
const mountOrder = [
  ...motionTuningPanelStates.filter(({ props }) => props.open),
  ...motionTuningPanelStates.filter(({ props }) => !props.open),
];

function tagSlider(row: Element | undefined, id: string) {
  if (!row) return;
  row.setAttribute("data-testid", `${id}-row`);
  row.querySelector("input")?.setAttribute("data-testid", id);
  row.firstElementChild?.children[0]?.setAttribute("data-testid", `${id}-label`);
  row.firstElementChild?.children[1]?.setAttribute("data-testid", `${id}-value`);
}

function tagPanels(root: HTMLElement) {
  for (const { id } of motionTuningPanelStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const panel = frame?.querySelector(".oc-glass-popover");
    if (!panel) continue;
    panel.setAttribute("data-testid", id);
    panel.children[0]?.firstElementChild?.setAttribute("data-testid", `${id}-title`);
    const buttons = panel.querySelectorAll("button");
    buttons[0]?.setAttribute("data-testid", `${id}-reset`);
    buttons[1]?.setAttribute("data-testid", `${id}-close`);
    for (const [index, name] of ["popup", "layout"].entries()) {
      const group = panel.children[index + 1];
      group?.setAttribute("data-testid", `${id}-${name}`);
      group?.children[0]?.setAttribute("data-testid", `${id}-${name}-title`);
      tagSlider(group?.children[1], `${id}-${name}-duration`);
      tagSlider(group?.children[2], `${id}-${name}-bounce`);
      group?.children[3]?.setAttribute("data-testid", `${id}-${name}-settle`);
    }
    tagSlider(panel.children[3], `${id}-fade`);
  }
}

export function MotionTuningPanelFixture() {
  const [mounted, setMounted] = useState(0);
  const [previous] = useState(() => window.localStorage.getItem(storageKey));

  useEffect(() => () => {
    if (previous === null) window.localStorage.removeItem(storageKey);
    else window.localStorage.setItem(storageKey, previous);
  }, [previous]);

  useEffect(() => {
    const next = mountOrder[mounted];
    if (!next) return;
    if (!next.props.open) {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyM", ctrlKey: true, altKey: true, cancelable: true }));
    }
    if (next.props.initialTuning) window.localStorage.setItem(storageKey, JSON.stringify(next.props.initialTuning));
    else window.localStorage.removeItem(storageKey);
    setMounted(mounted + 1);
  }, [mounted]);

  return (
    <div className="flex w-max items-start gap-2 bg-background p-2 pe-16 text-foreground">
      {motionTuningPanelStates.map((state) => (
        <div
          key={state.id}
          data-testid={`${state.id}-frame`}
          dir={state.direction}
          className="relative shrink-0"
          style={{ width: state.width, height: MOTION_FRAME_HEIGHT, transform: "translate(0)" }}
        >
          {state.props.initialTuning ? (
            <span data-testid={`${state.id}-caption`} className="absolute top-0 start-4 typography-micro text-muted-foreground">
              {ukrainian["common.language.ukrainian"]}
            </span>
          ) : null}
          {mountOrder.indexOf(state) < mounted ? <MotionTuningPanel /> : null}
        </div>
      ))}
      <Tagger apply={tagPanels} />
    </div>
  );
}
