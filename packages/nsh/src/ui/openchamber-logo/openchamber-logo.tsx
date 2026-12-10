import { effect, Image, reduceMotion, signal, View } from "nsh";

import base from "./base.svg";
import tier0 from "./tier-0.svg";
import tier1 from "./tier-1.svg";
import tier2 from "./tier-2.svg";
import { LOGO_TIERS, tierOpacity } from "./openchamber-logo.art";

const TIERS = [tier0, tier1, tier2];

export type OpenChamberLogoProps = {
  width?: number;
  height?: number;
  isAnimated?: boolean;
  variant?: "default" | "splash";
  label?: string;
  testID?: string;
  class?: string;
};

export function OpenChamberLogo(props: OpenChamberLogoProps) {
  const animated = () => props.isAnimated === true && !reduceMotion();
  const second = signal(Math.floor(Date.now() / 1000));
  effect(() => {
    if (!animated()) return;
    const timer = setInterval(() => second.set(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  });
  const lit = () => (animated() ? second() % LOGO_TIERS : 0);
  const size = () => ({ width: props.width ?? 70, height: props.height ?? 70 });
  return (
    <View
      testID={props.testID}
      role="image"
      accessibilityLabel={props.label ?? "OpenChamber logo"}
      class={`relative shrink-0 text-surface-foreground ${props.class ?? ""}`}
      style={size()}
    >
      <Image src={base} class="absolute inset-0 tint-current" style={size()} />
      {TIERS.map((src, index) => (
        <Image
          testID={props.testID ? `${props.testID}-tier-${index}` : undefined}
          src={src}
          class="absolute inset-0 tint-current"
          style={{ ...size(), opacity: tierOpacity(index, animated(), lit()) }}
        />
      ))}
    </View>
  );
}
