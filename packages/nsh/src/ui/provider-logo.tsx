import { Image, signal, View } from "nsh";
import type { JSX } from "nsh";

import { Icon } from "./icon";
import type { IconName } from "./icon";
import { providerLogoFallbackIcon, providerLogoSources } from "./provider-logo.sources";
import { bundledProviderLogos } from "./provider-logos";

export type ProviderImage = { url: string | null; failed?: boolean };

export type ProviderLogoProps = {
  providerId: string;
  alt?: string;
  class?: string;
  tint?: boolean;
  ignoreCustomIcon?: boolean;
  customIcon?: IconName;
  uploadedLogo?: ProviderImage;
  guestLogo?: ProviderImage;
  fallback?: JSX.Element;
  onError?: () => void;
  testID?: string;
};

type Source = "local" | "remote" | "none";

export function ProviderLogo(props: ProviderLogoProps) {
  const sources = () => providerLogoSources(props.providerId, bundledProviderLogos);
  const failed = signal<{ providerId: string; source: Source } | null>(null);
  const source = (): Source => {
    const fallen = failed();
    if (fallen && fallen.providerId === props.providerId) return fallen.source;
    return sources().localLogoSrc ? "local" : "remote";
  };
  const undrawable = signal<ReadonlySet<string>>(new Set());
  const standsIn = (image: ProviderImage | undefined) =>
    image !== undefined && !image.failed && !(image.url && undrawable().has(image.url));
  const label = () => (props.alt === "" ? undefined : (props.alt ?? `${props.providerId} logo`));
  const hidden = () => props.alt === "";

  const logoSrc = () => {
    const { localLogoSrc, remoteLogoSrc } = sources();
    if (source() === "local" && localLogoSrc) return localLogoSrc;
    if (source() !== "none" && remoteLogoSrc) return remoteLogoSrc;
    return null;
  };
  const failLogo = () => {
    failed.set({ providerId: props.providerId, source: source() === "local" && sources().localLogoSrc ? "remote" : "none" });
    props.onError?.();
  };

  const drawn = (url: string) => (
    <Image
      testID={props.testID}
      src={url}
      role={hidden() ? undefined : "image"}
      accessibilityLabel={label()}
      accessibilityElementsHidden={hidden() || undefined}
      class={`object-contain ${props.class ?? ""}`}
      onError={() => undrawable.set(new Set(undrawable()).add(url))}
    />
  );
  const slot = () => <View testID={props.testID} accessibilityElementsHidden class={props.class} />;

  return () => {
    const wantsUpload = props.uploadedLogo !== undefined && !props.ignoreCustomIcon;
    if (wantsUpload && standsIn(props.uploadedLogo)) return props.uploadedLogo?.url ? drawn(props.uploadedLogo.url) : slot();
    const chosen = props.ignoreCustomIcon ? undefined : props.customIcon;
    if (chosen) {
      return (
        <View testID={props.testID} class={`text-muted-foreground ${props.class ?? ""}`}>
          <Icon name={chosen} class="size-full" />
        </View>
      );
    }
    const wantsGuest = props.guestLogo !== undefined;
    if (wantsGuest && standsIn(props.guestLogo)) {
      if (props.guestLogo?.url) return drawn(props.guestLogo.url);
      if (!sources().localLogoSrc) return slot();
    }
    const src = logoSrc();
    if (!src) {
      if (props.fallback !== undefined) return props.fallback;
      const icon = providerLogoFallbackIcon(props.providerId);
      return icon ? <Icon testID={props.testID} name={icon} class={`text-muted-foreground ${props.class ?? ""}`} /> : null;
    }
    return (
      <Image
        testID={props.testID}
        src={src}
        role={hidden() ? undefined : "image"}
        accessibilityLabel={label()}
        accessibilityElementsHidden={hidden() || undefined}
          onError={failLogo}
        class={props.tint ? `object-contain tint-current ${props.class ?? ""}` : `object-contain dark:invert ${props.class ?? ""}`}
      />
    );
  };
}
