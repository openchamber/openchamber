import { host, Image, platform, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import uk from "../../src/lib/i18n/catalogs/uk.json";
import { ProviderLogoImageControl } from "../../src/ui/provider-logo-image-control";
import {
  providerLogoFixtureImage,
  providerLogoImageControlStates,
} from "../../src/ui/provider-logo-image-control.states";
import type { ProviderLogoImageControlState } from "../../src/ui/provider-logo-image-control.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

async function fixturePick() {
  const bytes = Uint8Array.from(atob(providerLogoFixtureImage.split(",")[1]), (char) => char.charCodeAt(0));
  const file = new File([bytes], "logo.png", { type: "image/png" });
  return [{ file, name: file.name, type: file.type, size: file.size, status: "read" as const }];
}

function FixtureRow({ state }: { state: ProviderLogoImageControlState }) {
  const { id, width, direction, props } = state;
  const preview = signal(props.preview);
  const exists = signal(props.exists);
  const visible = signal(true);
  const pick = async () => {
    if (host.params.closeDuringPick) {
      visible.set(false);
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
      probe(`${id}:pickerResolved`)();
    }
    return fixturePick();
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <If when={visible()}>
        <ProviderLogoImageControl
          testID={id}
          preview={preview() ? (
            <Image testID={`${id}-image`} src={providerLogoFixtureImage} class="size-5 object-contain" accessibilityElementsHidden />
          ) : null}
          exists={exists()}
          busy={props.busy}
          pickFiles={host.params.nativePicker ? undefined : pick}
          onPick={(file) => {
            probe(`${id}:onPick`)();
            probe(`${id}:file:${file.name}:${file.type}:${file.size}`)();
            preview.set(true);
            exists.set(true);
          }}
          onRemove={() => {
            probe(`${id}:onRemove`)();
            preview.set(false);
            exists.set(false);
          }}
        />
      </If>
    </View>
  );
}

export function ProviderLogoImageControlFixture() {
  addTranslations({ uk });
  setLocale("uk");
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {providerLogoImageControlStates.map((state) => <FixtureRow state={state} />)}
      {host.params.nativePicker ? <Toaster /> : null}
    </View>
  );
}
