import { host, platform, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import german from "../../src/lib/i18n/catalogs/de.json";
import { MachineProviderLogoControl } from "../../src/ui/machine-provider-logo-control";
import {
  machineProviderLogoControlLocale,
  machineProviderLogoControlStates,
  machineProviderLogoPreview,
} from "../../src/ui/machine-provider-logo-control.states";
import type { MachineProviderLogoControlState } from "../../src/ui/machine-provider-logo-control.states";
import { probe } from "../probe";

function State({ state }: { state: MachineProviderLogoControlState }) {
  const { id, width, direction, props } = state;
  const image = signal({ preview: props.preview, exists: props.exists });
  const save = async (...args: [file?: File]) => {
    const [file] = args;
    if (file) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      probe(`${id}:pick:${file.name}:${file.type}:${bytes.join(",")}`)();
      image.set({ preview: machineProviderLogoPreview, exists: true });
    } else {
      probe(`${id}:remove:${args.length}`)();
      image.set({ preview: null, exists: false });
    }
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <View testID={id}>
        <MachineProviderLogoControl
          testID={`${id}-controls`}
          preview={image().preview}
          exists={image().exists}
          busy={props.busy}
          failed={props.failed}
          save={save}
        />
      </View>
    </View>
  );
}

export function MachineProviderLogoControlFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  addTranslations({
    [machineProviderLogoControlLocale]: {
      "common.unavailable": german["common.unavailable"],
      "settings.providers.page.logo.upload": german["settings.providers.page.logo.upload"],
      "settings.providers.page.logo.remove": german["settings.providers.page.logo.remove"],
    },
  });
  setLocale(machineProviderLogoControlLocale);
  const states = host.params.state
    ? machineProviderLogoControlStates.filter(({ id }) => id === host.params.state)
    : machineProviderLogoControlStates;

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => <State state={state} />)}
    </View>
  );
}
