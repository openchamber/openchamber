import { host, platform, Text, View } from "nsh";

import { getPermissionToolPresentation } from "../../src/ui/permission-tool-presentation";
import { permissionToolPresentationStates } from "../../src/ui/permission-tool-presentation.states";
import { probe } from "../probe";

export function PermissionToolPresentationFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {permissionToolPresentationStates.map(({ id, width, direction, permission }) => {
        const tool = getPermissionToolPresentation(permission);
        return (
          <View testID={id} style={{ width, direction }} class="flex-row items-center gap-1.5 text-muted-foreground">
            <View testID={`${id}-icon`} class="size-3 shrink-0">{tool.icon}</View>
            <Text testID={`${id}-name`} class="min-w-0 shrink text-[12.5px] leading-[18px] font-medium" style={{ writingDirection: "auto" }}>{tool.name}</Text>
          </View>
        );
      })}
    </View>
  );
}
