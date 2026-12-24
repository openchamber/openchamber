import { WorkflowAgentPlace } from "@/components/chat/workflows/WorkflowAgentPlace";
import { I18nProvider } from "@/lib/i18n";

import { workflowAgentPlaceStates } from "../../../src/ui/workflow-agent-place.states";
import { Tag } from "./tag";

export function WorkflowAgentPlaceFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {workflowAgentPlaceStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", alignItems: "center", width }}>
            <Tag id={id}>
              <WorkflowAgentPlace {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
