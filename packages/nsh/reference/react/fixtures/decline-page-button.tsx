import { DeclinePageButton } from "@/components/chat/message/parts/DeclinePageButton";
import { I18nProvider } from "@/lib/i18n";

import { declinePageButtonStates } from "../../../src/ui/decline-page-button.states";
import { Tag } from "./tag";

export function DeclinePageButtonFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {declinePageButtonStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <DeclinePageButton {...props} onDecline={() => undefined} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
