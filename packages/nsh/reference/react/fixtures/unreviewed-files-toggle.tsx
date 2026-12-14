import { UnreviewedFilesToggle } from "@/components/views/UnreviewedFilesToggle";
import { I18nProvider } from "@/lib/i18n";

import { unreviewedFilesToggleStates } from "../../../src/ui/unreviewed-files-toggle.states";
import { Tag } from "./tag";

export function UnreviewedFilesToggleFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {unreviewedFilesToggleStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <UnreviewedFilesToggle {...props} onChange={() => undefined} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
