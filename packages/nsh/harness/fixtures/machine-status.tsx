import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import dictionary from "../../src/lib/i18n/catalogs/uk.json";
import { MachineStatusLines, MachineStatusMark } from "../../src/ui/machine-status";
import { machineStatusLocale, machineStatusStates } from "../../src/ui/machine-status.states";
import { probe } from "../probe";

export function MachineStatusMarkFixture() {
  const translations = Object.fromEntries(machineStatusStates.flatMap(({ message }) =>
    message ? [[message, dictionary[message]]] : [],
  ));
  addTranslations({ [machineStatusLocale]: translations });
  setLocale(machineStatusLocale);
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {machineStatusStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="min-h-3 gap-1 text-[12px] leading-[16px]" style={{ width, direction }}>
          <View class="flex-row items-center">
            <MachineStatusMark testID={`${id}-mark`} {...props} />
          </View>
          <MachineStatusLines testID={`${id}-line`} {...props} />
        </View>
      ))}
    </View>
  );
}
