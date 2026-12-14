import AssistantTextPart from "@/components/chat/message/parts/AssistantTextPart";
import { I18nProvider } from "@/lib/i18n";

import { assistantTextPartStates } from "../../../src/ui/parts-assistant-text-part.states";
import { Tag } from "./tag";

export function AssistantTextPartFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {assistantTextPartStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <Tag id={state.id}>
              <AssistantTextPart part={state.part} messageId="msg-1" streamPhase={state.streamPhase} range={state.range} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
