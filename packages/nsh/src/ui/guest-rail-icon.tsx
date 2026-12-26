import { Image, signal, View } from "nsh";

import { GUEST_RAIL_ICON_MASK_SIZE } from "@/components/layout/guestRailIconMask";
import { DIRECTIONAL_ICONS } from "@/components/icon/directionalIcons";
import type { IconName } from "@/components/icon/icons";
import { iconSpriteData } from "@/components/icon/sprite";
import { FALLBACK_GUEST_ICON } from "@/lib/guests/icon";
import { useGuestIconSource } from "@/lib/guests/useGuestIconSource";

import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { icons } from "./icons";
import type { IconName as BundledIconName } from "./icons";

type GuestIconStyleProps = {
  className?: string;
  class?: string;
  testID?: string;
};

export type GuestIconMaskProps = GuestIconStyleProps & {
  src: string | undefined;
};

export type GuestIconProps = GuestIconStyleProps & {
  icon: IconName;
  iconSrc?: string;
  resolvedSrc?: string;
};

const INLINE_SVG_PREFIX = "data:image/svg+xml,";

function hasBundledIcon(name: IconName): name is BundledIconName {
  return Object.hasOwn(icons, name);
}

function spriteSource(name: IconName) {
  if (hasBundledIcon(name)) return icons[name];
  const body = iconSpriteData[name];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`;
  return `${INLINE_SVG_PREFIX}${encodeURIComponent(svg)}`;
}

function NamedGuestIcon(props: GuestIconStyleProps & { name: IconName }) {
  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      class={cx("size-4 items-center justify-center", props.className ?? props.class)}
    >
      <Image
        src={spriteSource(props.name)}
        class={cx("size-full tint-current", DIRECTIONAL_ICONS.has(props.name) && "rtl:-scale-x-100")}
        fadeDuration={0}
      />
    </View>
  );
}

function MaskedGuestIcon(props: GuestIconStyleProps & { src: string }) {
  const loaded = signal<{ src: string; aspectRatio: number } | undefined>(undefined);
  const aspectRatio = () => {
    const image = loaded();
    return image?.src === props.src ? image.aspectRatio : 1;
  };
  const artwork = () => {
    const src = props.src;
    return (
      <Image
        src={src}
        testID={props.testID ? `${props.testID}-artwork` : undefined}
        class="shrink-0 tint-current object-contain"
        style={{ width: GUEST_RAIL_ICON_MASK_SIZE, aspectRatio: aspectRatio() }}
        fadeDuration={0}
        onLoad={({ size }) => {
          const ratio = size.width / size.height;
          if (src === props.src && Number.isFinite(ratio) && ratio > 0 && ratio !== aspectRatio()) {
            loaded.set({ src, aspectRatio: ratio });
          }
        }}
      />
    );
  };
  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      class={cx("items-center justify-center overflow-hidden", props.className ?? props.class)}
    >
      {artwork()}
    </View>
  );
}

export function GuestIconMask(props: GuestIconMaskProps) {
  return () => props.src ? (
    <MaskedGuestIcon src={props.src} className={props.className ?? props.class} testID={props.testID} />
  ) : <NamedGuestIcon name={FALLBACK_GUEST_ICON} className={props.className ?? props.class} testID={props.testID} />;
}

function PackageGuestIcon(props: GuestIconStyleProps & { src: string; resolvedSrc?: string }) {
  if (props.resolvedSrc !== undefined) return <GuestIconMask src={props.resolvedSrc} className={props.className} testID={props.testID} />;
  const source = useHook(() => useGuestIconSource(props.src));
  return <GuestIconMask src={source()} className={props.className} testID={props.testID} />;
}

export function GuestIcon(props: GuestIconProps) {
  return () => props.iconSrc ? (
    <PackageGuestIcon
      src={props.iconSrc}
      resolvedSrc={props.resolvedSrc}
      className={props.className ?? props.class}
      testID={props.testID}
    />
  ) : <NamedGuestIcon name={props.icon} className={props.className ?? props.class} testID={props.testID} />;
}
