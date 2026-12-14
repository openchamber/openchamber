import { PermissionDefaultModeField } from "@/components/sections/openchamber/PermissionDefaultModeField";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { permissionDefaultModeFieldStates } from "../../../src/ui/permission-default-mode-field.states";
import { Tagger } from "./tag";

useUIStore.setState({ permissionDefaultMode: "ask" });

export function PermissionDefaultModeFieldFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {permissionDefaultModeFieldStates.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <PermissionDefaultModeField {...props} />
            </div>
          ))}
          <Tagger
            apply={(root) => {
              for (const { id } of permissionDefaultModeFieldStates) {
                root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild?.setAttribute("data-testid", id);
              }
            }}
          />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
