import { host, platform, View } from "nsh";

import { MobileRunProviderLogos } from "../../src/ui/mobile-run-provider-logos";
import type { MobileRunProviderLogosProps } from "../../src/ui/mobile-run-provider-logos";
import { mobileRunProviderCustomIcons, mobileRunProviderLogoData, mobileRunProviderLogosStates } from "../../src/ui/mobile-run-provider-logos.states";
import { probe } from "../probe";

const providerLogos: MobileRunProviderLogosProps["providerLogos"] = {
  ollama: { customIcon: mobileRunProviderCustomIcons.ollama },
  mistral: { customIcon: mobileRunProviderCustomIcons.mistral, uploadedLogo: { url: mobileRunProviderLogoData } },
  groq: { guestLogo: { url: mobileRunProviderLogoData } },
  cohere: { uploadedLogo: { url: null } },
  deepseek: { customIcon: mobileRunProviderCustomIcons.deepseek, uploadedLogo: { url: null, failed: true } },
};

export function MobileRunProviderLogosFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileRunProviderLogosStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }}>
          <MobileRunProviderLogos testID={id} {...props} providerLogos={providerLogos} />
        </View>
      ))}
    </View>
  );
}
