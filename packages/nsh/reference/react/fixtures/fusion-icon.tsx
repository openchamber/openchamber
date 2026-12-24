import { FusionIcon } from "@/components/icons/FusionIcon";
import { I18nProvider } from "@/lib/i18n";

import { fusionIconStates } from "../../../src/ui/fusion-icon.states";
import { Tag } from "./tag";

export function FusionIconFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {fusionIconStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <FusionIcon className="size-4" {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
