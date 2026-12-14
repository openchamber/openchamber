import { View } from "nsh";

import { ProviderLogo } from "./provider-logo";
import type { ProviderLogoProps } from "./provider-logo";

type ProviderLogoOverride = Pick<ProviderLogoProps, "customIcon" | "uploadedLogo" | "guestLogo">;

export type MobileRunProviderLogosProps = {
  providerIDs: readonly string[];
  providerLogos?: Readonly<Record<string, ProviderLogoOverride | undefined>>;
  testID?: string;
};

const MAX_LOGOS = 4;

export function MobileRunProviderLogos(props: MobileRunProviderLogosProps) {
  return (
    <View testID={props.testID} class="flex-row shrink-0 items-center -space-x-1">
      <Each of={props.providerIDs.slice(0, MAX_LOGOS)}>
        {(providerID, index) => {
          const cellID = (suffix = "") => props.testID ? `${props.testID}-cell-${index()}${suffix}` : undefined;
          const logo = () => props.providerLogos?.[providerID()];
          return (
            <View
              testID={cellID()}
              class="size-4 shrink-0 items-center justify-center rounded-full bg-background ring-1 ring-background"
            >
              <ProviderLogo
                providerId={providerID()}
                customIcon={logo()?.customIcon}
                uploadedLogo={logo()?.uploadedLogo}
                guestLogo={logo()?.guestLogo}
                testID={cellID("-logo")}
                class="size-3 opacity-80"
              />
            </View>
          );
        }}
      </Each>
    </View>
  );
}
