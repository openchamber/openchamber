import { MobileHeader } from "@/apps/MobileHeader";
import { I18nProvider } from "@/lib/i18n";

import { mobileHeaderStates } from "../../../src/ui/mobile-header.states";

export function MobileHeaderFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobileHeaderStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
              <MobileHeader {...props} onOpenSessions={() => undefined} onOpenWorkspace={() => undefined} />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
