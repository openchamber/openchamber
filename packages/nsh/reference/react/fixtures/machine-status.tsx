import { MachineStatusLines, MachineStatusMark } from "@/components/session/sidebar/works/MachineStatus";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as dictionary } from "@/lib/i18n/messages/uk";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";

import { machineStatusLocale, machineStatusStates } from "../../../src/ui/machine-status.states";
import { Tag } from "./tag";

function seedFixture() {
  const marks = parseNodeMarks(machineStatusStates.flatMap(({ props: { mark } }) => mark ? [mark] : [])) ?? [];
  useNodesStore.setState({ loaded: false, nodes: new Map(marks.map((mark) => [mark.id, mark])) });
  useI18nStore.setState({ locale: machineStatusLocale, dictionary, loadingLocale: null });
}

export function MachineStatusMarkFixture() {
  seedFixture();
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        {machineStatusStates.map(({ id, width, direction, props: { nodeId } }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} className="flex min-h-3 flex-col gap-1 text-xs" style={{ width }}>
            <div className="flex items-center">
              <Tag id={`${id}-mark`}>
                <MachineStatusMark nodeId={nodeId} />
              </Tag>
            </div>
            <Tag id={`${id}-line`}>
              <MachineStatusLines nodeId={nodeId} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
