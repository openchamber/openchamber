import { View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { PermissionDefaultModeField } from "../../src/ui/permission-default-mode-field";
import { permissionDefaultModeFieldStates } from "../../src/ui/permission-default-mode-field.states";
import { probe } from "../probe";

export function PermissionDefaultModeFieldFixture() {
  useUIStore.setState({ permissionDefaultMode: "ask" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {permissionDefaultModeFieldStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <PermissionDefaultModeField
            testID={id}
            {...props}
            safetyAvailable={false}
            openClassificationProviders={probe(`${id}:providers`)}
            selectAgent={(agent) => probe(`${id}:agent:${agent}`)()}
          />
        </View>
      ))}
    </View>
  );
}
