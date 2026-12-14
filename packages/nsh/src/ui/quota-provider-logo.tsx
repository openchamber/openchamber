import { isGuestPackageSvgIcon, resolveGuestIconName } from "@/lib/guests/icon";
import type { ExtensionQuotaProvider } from "@/lib/quota/extensionProviders";

import { GuestIcon } from "./guest-rail-icon";
import { ProviderLogo } from "./provider-logo";
import type { ProviderLogoProps } from "./provider-logo";

export type QuotaProviderLogoProps = Pick<ProviderLogoProps, "customIcon" | "uploadedLogo" | "guestLogo"> & {
  providerId: string;
  className?: string;
  class?: string;
  tint?: boolean;
  extension?: Pick<ExtensionQuotaProvider, "id" | "icon"> | null;
  iconSrc?: string;
};

export function QuotaProviderLogo(props: QuotaProviderLogoProps) {
  return () => {
    const extension = props.extension;
    const className = props.className ?? props.class;
    if (extension && extension.id === props.providerId) {
      return (
        <GuestIcon
          icon={resolveGuestIconName(extension.icon)}
          iconSrc={isGuestPackageSvgIcon(extension.icon) ? props.iconSrc : undefined}
          className={className}
        />
      );
    }

    return (
      <ProviderLogo
        providerId={props.providerId}
        class={className}
        tint={props.tint}
        customIcon={props.customIcon}
        uploadedLogo={props.uploadedLogo}
        guestLogo={props.guestLogo}
      />
    );
  };
}
