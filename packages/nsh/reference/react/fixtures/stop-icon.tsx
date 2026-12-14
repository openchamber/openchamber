import { StopIcon } from "@/components/icons/StopIcon";
import { I18nProvider } from "@/lib/i18n";

import { stopIconStates } from "../../../src/ui/stop-icon.states";
import { Tag } from "./tag";

export function StopIconFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {stopIconStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <StopIcon {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
