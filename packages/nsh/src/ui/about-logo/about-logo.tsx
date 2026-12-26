import { reduceMotion, signal, token, View } from "nsh";

import { LevitatingLogo } from "../levitating-logo/levitating-logo";
import { OpenChamberLogo } from "../openchamber-logo/openchamber-logo";

export function AboutLogo(props: { size?: number; label?: string; testID?: string }) {
  const levitating = signal(false);
  const size = () => props.size ?? 64;
  let taps = 0;
  let lastTap = -Infinity;

  const tap = () => {
    if (levitating() || reduceMotion()) return;
    const now = performance.now();
    taps = now - lastTap < 700 ? taps + 1 : 1;
    lastTap = now;
    if (taps === 7) {
      taps = 0;
      levitating.set(true);
    }
  };

  return (
    <View testID={props.testID} focusable={false} onPress={tap} class="relative" style={{ width: size(), height: size() }}>
      {levitating() ? (
        <LevitatingLogo size={size()} color={token("surface-foreground")} onDone={() => levitating.set(false)} />
      ) : (
        <OpenChamberLogo width={size()} height={size()} label={props.label} />
      )}
    </View>
  );
}
