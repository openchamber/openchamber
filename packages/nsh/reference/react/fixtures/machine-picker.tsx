import { useLayoutEffect, useRef, useState } from "react";

import { MachinePicker } from "@/components/machine-work/MachinePicker";
import { I18nProvider } from "@/lib/i18n";
import { dict as ukrainian } from "@/lib/i18n/messages/uk";
import { useI18nStore } from "@/lib/i18n/store";
import { useNodesStore } from "@/lib/locations/nodes-store";
import type { NodeMark } from "@/lib/locations/nodes-store";

import { machinePickerEmptyLocale, machinePickerEmptyState, machinePickerStates } from "../../../src/ui/machine-picker.states";
import type { MachinePickerState } from "../../../src/ui/machine-picker.states";

function Frame({ state: { id, width, direction, props } }: { state: MachinePickerState }) {
  const ref = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<NodeMark | null>(null);
  useLayoutEffect(() => {
    const picker = ref.current?.firstElementChild;
    picker?.setAttribute("data-testid", id);
    for (const row of picker?.querySelectorAll("button") ?? []) {
      const [name, status] = row.querySelectorAll("span");
      const machine = props.machines?.find((item) => item.name === name?.textContent);
      if (!machine) continue;
      const rowId = `${id}-${machine.id}`;
      row.dataset.testid = rowId;
      name.setAttribute("data-testid", `${rowId}-name`);
      status?.setAttribute("data-testid", `${rowId}-status`);
    }
  }, [id, props.machines]);
  return (
    <div ref={ref} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <MachinePicker onPick={setPicked} />
      {picked ? (
        <div data-testid={`${id}-picked`} className="truncate typography-meta text-foreground">
          {picked.name}
        </div>
      ) : null}
    </div>
  );
}

function Frames({ states, empty = false }: { states: readonly MachinePickerState[]; empty?: boolean }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousNodes = useNodesStore.getState();
    const previousLocale = useI18nStore.getState();
    const machines = states[0]?.props.machines ?? [];
    useNodesStore.setState({ nodes: new Map([...machines].reverse().map((machine) => [machine.id, machine])), loaded: false });
    if (empty) useI18nStore.setState({ locale: machinePickerEmptyLocale, dictionary: ukrainian });
    setReady(true);
    return () => {
      useNodesStore.setState(previousNodes);
      if (empty) useI18nStore.setState(previousLocale);
    };
  }, [states, empty]);
  return ready ? (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map((state) => <Frame key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  ) : null;
}

const emptyStates = [machinePickerEmptyState];

export function MachinePickerFixture() {
  return <Frames states={machinePickerStates} />;
}

export function MachinePickerEmptyFixture() {
  return <Frames states={emptyStates} empty />;
}
