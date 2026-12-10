import { OpenChamberBadge } from "@/components/chat/sharePages/accountBadges";
import { I18nProvider } from "@/lib/i18n";

import { accountBadgesStates } from "../../../src/ui/account-badges.states";
import { Tag } from "./tag";

export function OpenChamberBadgeFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {accountBadgesStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <OpenChamberBadge {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
