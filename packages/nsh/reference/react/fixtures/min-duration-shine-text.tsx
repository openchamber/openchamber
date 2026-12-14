import { MinDurationShineText } from "@/components/chat/message/parts/MinDurationShineText";
import { I18nProvider } from "@/lib/i18n";

import { minDurationShineTextStates } from "../../../src/ui/min-duration-shine-text.states";
import { Tag } from "./tag";

export function MinDurationShineTextFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {minDurationShineTextStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <MinDurationShineText {...props} children={<div>{props.children}</div>} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
