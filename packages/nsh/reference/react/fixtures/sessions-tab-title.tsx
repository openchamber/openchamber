import { SessionsTabTitle } from "@/components/session/SessionsTabTitle";
import { I18nProvider } from "@/lib/i18n";

import { sessionsTabTitleStates } from "../../../src/ui/sessions-tab-title.states";
import { Tag } from "./tag";

export function SessionsTabTitleFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionsTabTitleStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <SessionsTabTitle {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
