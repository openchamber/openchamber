import { colorScheme } from "nsh";

import { providerLogoIds } from "@/hooks/useProviderLogo";
import { customProviderIconName } from "@/lib/customProviderIcons";
import { providerLogoUploadSupported, useUploadedProviderLogoUrl } from "@/lib/customProviderLogos";
import { useGuestProviderLogo, useGuestProviderLogoUrl } from "@/lib/guests/provider-logos";
import { useUIStore } from "@/stores/useUIStore";

import { useHook } from "../state/hooks/use-hook";
import { ProviderLogo } from "./provider-logo";
import type { ProviderLogoProps } from "./provider-logo";

type Chosen = Pick<ProviderLogoProps, "customIcon" | "uploadedLogo" | "guestLogo">;

function useChosenProviderLogo(providerId: string, theme: "light" | "dark"): Chosen {
  const icon = useUIStore((state) => state.customProviderIcons[providerId]);
  const logo = useUIStore((state) => state.customProviderLogos[providerId]);
  const stored = providerLogoUploadSupported() ? logo : undefined;
  const uploaded = useUploadedProviderLogoUrl(providerId, stored, theme);
  const guest = useGuestProviderLogo(providerLogoIds(providerId));
  const guestUrl = useGuestProviderLogoUrl(icon || stored ? null : guest, theme);
  return {
    customIcon: icon ? customProviderIconName(icon) : undefined,
    uploadedLogo: stored ? uploaded : undefined,
    guestLogo: guest ? guestUrl : undefined,
  };
}

export function SettingsProviderLogo(props: Omit<ProviderLogoProps, keyof Chosen>) {
  const chosen = useHook(() => useChosenProviderLogo(props.providerId, colorScheme() === "dark" ? "dark" : "light"));
  return <ProviderLogo {...props} customIcon={chosen().customIcon} uploadedLogo={chosen().uploadedLogo} guestLogo={chosen().guestLogo} />;
}
