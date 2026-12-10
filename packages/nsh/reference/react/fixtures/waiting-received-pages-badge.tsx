import { WaitingReceivedPagesBadge } from "@/components/chat/sharePages/received/WaitingReceivedPagesBadge";
import { I18nProvider } from "@/lib/i18n";

import { waitingReceivedPagesBadgeStates } from "../../../src/ui/waiting-received-pages-badge.states";
import { Tag } from "./tag";

export function WaitingReceivedPagesBadgeFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {waitingReceivedPagesBadgeStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <WaitingReceivedPagesBadge {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
