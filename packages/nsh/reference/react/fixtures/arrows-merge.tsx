import { ArrowsMerge } from "@/components/icons/ArrowsMerge";
import { I18nProvider } from "@/lib/i18n";

import { arrowsMergeStates } from "../../../src/ui/arrows-merge.states";
import { Tag } from "./tag";

export function ArrowsMergeFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {arrowsMergeStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <ArrowsMerge {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
