import { View } from "nsh";

import { DeviceFlowCode } from "../../src/ui/device-flow-code";
import { deviceFlowCodeColumns } from "../../src/ui/device-flow-code.states";
import { probe } from "../probe";

export function DeviceFlowCodeFixture() {
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {deviceFlowCodeColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <DeviceFlowCode testID={id} {...props} onOpen={probe(`${id}:onOpen`)} onCancel={probe(`${id}:onCancel`)} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
