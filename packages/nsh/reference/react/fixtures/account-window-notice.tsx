import { AccountWindowNotice } from "@/components/sections/machines/AccountWindowNotice";
import { I18nProvider } from "@/lib/i18n";

import { accountWindowNoticeStates } from "../../../src/ui/account-window-notice.states";
import { Tag } from "./tag";

export function AccountWindowNoticeFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {accountWindowNoticeStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <AccountWindowNotice {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
