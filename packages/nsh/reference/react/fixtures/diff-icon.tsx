import { DiffViewIcon } from "@/components/icons/DiffIcon";
import { I18nProvider } from "@/lib/i18n";

import { diffIconStates } from "../../../src/ui/diff-icon.states";
import { Tag } from "./tag";

export function DiffViewIconFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {diffIconStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <DiffViewIcon {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
