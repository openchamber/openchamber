import { SpacePreparing } from "@/components/session/spaces/SpacePreparing";
import { I18nProvider } from "@/lib/i18n";

import { spacePreparingStates } from "../../../src/ui/space-preparing.states";
import { Tag } from "./tag";

export function SpacePreparingFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {spacePreparingStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <SpacePreparing {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
