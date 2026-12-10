import { Section } from "@/components/views/usage/UsageStatsSection";
import { I18nProvider } from "@/lib/i18n";

import { usageStatsSectionStates } from "../../../src/ui/usage-stats-section.states";
import { Tag } from "./tag";

export function SectionFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {usageStatsSectionStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <Section {...props} children={<div>{props.children}</div>} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
