import { signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import french from "../../src/lib/i18n/catalogs/fr.json";
import { MachineModelFields } from "../../src/ui/machine-model-fields";
import { machineModelFieldsStates, machineModelFixtureLocale } from "../../src/ui/machine-model-fields.states";
import { probe } from "../probe";

export function MachineModelFieldsFixture() {
  addTranslations({ [machineModelFixtureLocale]: french });
  setLocale(machineModelFixtureLocale);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {machineModelFieldsStates.map(({ id, width, direction, value: initial }) => {
        const value = signal(initial);
        const changed = probe(`${id}:onChange`);
        return (
          <View testID={`${id}-frame`} class="shrink-0" style={{ width, direction }}>
            <MachineModelFields
              testID={id}
              value={value()}
              onChange={(next) => {
                changed();
                probe(`${id}:value:${JSON.stringify(next)}`)();
                value.set(next);
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
