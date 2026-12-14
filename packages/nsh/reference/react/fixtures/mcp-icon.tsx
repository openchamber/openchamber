import { McpIcon } from "@/components/icons/McpIcon";
import { I18nProvider } from "@/lib/i18n";

import { mcpIconStates } from "../../../src/ui/mcp-icon.states";
import { Tag } from "./tag";

export function McpIconFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mcpIconStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}>
              <McpIcon {...props} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
