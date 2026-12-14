import { SidebarSearchEmptyState } from "@/components/session/sidebar/shell/SidebarSearchEmptyState";
import { I18nProvider } from "@/lib/i18n";

import { sidebarSearchEmptyStateStates } from "../../../src/ui/sidebar-search-empty-state.states";
import { Tag } from "./tag";

export function SidebarSearchEmptyStateFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sidebarSearchEmptyStateStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <SidebarSearchEmptyState {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
