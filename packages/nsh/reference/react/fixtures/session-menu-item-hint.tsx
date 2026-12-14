import { SessionMenuItemHint } from "@/components/session/SessionMenuItemHint";
import { I18nProvider } from "@/lib/i18n";

import { sessionMenuItemHintStates } from "../../../src/ui/session-menu-item-hint.states";
import { Tag } from "./tag";

export function SessionMenuItemHintFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionMenuItemHintStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <SessionMenuItemHint {...props} children={<div>{props.children}</div>} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
