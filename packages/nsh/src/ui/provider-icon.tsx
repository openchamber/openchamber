import { Image } from "nsh";

import { PROVIDER_FALLBACK_ICON, providerIconSrc, providerSpriteName } from "@/components/sourceControl/providerIconSprite";
import type { ProviderIconVariant } from "@/components/sourceControl/providerIconSprite";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";

import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";

export type ProviderIconProps = {
  descriptor: SourceControlProviderDescriptor;
  variant?: ProviderIconVariant;
  className?: string;
  testID?: string;
};

const nativeIcon = (name: string): IconName | null =>
  Object.hasOwn(icons, name) ? (name as IconName) : null;

const imageClass = (className: string | undefined): string =>
  `shrink-0 size-4 tint-current ${className ?? ""}`;

export function ProviderIcon(props: ProviderIconProps) {
  return () => {
    const variant = props.variant ?? "line";
    const sprite = providerSpriteName(props.descriptor, variant);
    if (sprite) {
      const native = nativeIcon(sprite);
      if (native) return <Icon testID={props.testID} name={native} class={props.className} accessibilityElementsHidden />;
      return (
        <Image
          testID={props.testID}
          src={providerIconSrc({ ...props.descriptor, icon: { sprite } })}
          class={imageClass(props.className)}
          accessibilityElementsHidden
        />
      );
    }
    const path = props.descriptor.icon.path;
    if (!path) {
      const fallback = nativeIcon(PROVIDER_FALLBACK_ICON);
      if (fallback) return <Icon testID={props.testID} name={fallback} class={props.className} accessibilityElementsHidden />;
      return (
        <Image
          testID={props.testID}
          src={providerIconSrc({ ...props.descriptor, icon: { sprite: PROVIDER_FALLBACK_ICON } })}
          class={imageClass(props.className)}
          accessibilityElementsHidden
        />
      );
    }
    return (
      <Image
        testID={props.testID}
        src={providerIconSrc({ ...props.descriptor, icon: { path } })}
        class={imageClass(props.className)}
        accessibilityElementsHidden
      />
    );
  };
}
