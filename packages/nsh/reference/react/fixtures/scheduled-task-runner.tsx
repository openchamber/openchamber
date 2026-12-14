import { useLayoutEffect, useState } from "react";

import { RunHereButton, ScheduledTaskRunnerLine } from "@/components/session/ScheduledTaskRunner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { scheduledTaskRunnerLocale, scheduledTaskRunnerStates } from "../../../src/ui/scheduled-task-runner.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of scheduledTaskRunnerStates) {
    const frame = root.querySelector(`[data-testid="${id}"]`);
    const line = frame?.querySelector(":scope > [data-runner-line] > div");
    const button = frame?.querySelector(":scope > [data-runner-action] > button");
    for (const [part, element] of [["line", line], ["button", button]] as const) {
      element?.setAttribute("data-testid", `${id}-${part}`);
      element?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-${part}-icon`);
    }
  }
}

function RunnerCase({ state }: { state: (typeof scheduledTaskRunnerStates)[number] }) {
  const { id, width, direction, props: { task, devices, disabled } } = state;
  const [pressed, setPressed] = useState(false);

  return (
    <div dir={direction} data-testid={id} style={{ width }}>
      <div data-runner-line>
        <ScheduledTaskRunnerLine task={task} devices={devices} />
      </div>
      <div data-runner-action className="flex flex-col items-start">
        <RunHereButton task={task} devices={devices} disabled={disabled} onRunHere={() => setPressed(true)} />
      </div>
      {pressed ? <div data-testid={`${id}-ran`} className="size-2 bg-foreground" /> : null}
    </div>
  );
}

export function ScheduledTaskRunnerLineFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    void useI18nStore.getState().setLocale(scheduledTaskRunnerLocale);
  }, []);
  if (locale !== scheduledTaskRunnerLocale) return null;

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div className="flex flex-col items-start gap-3 p-4">
        {scheduledTaskRunnerStates.map((state) => <RunnerCase key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
