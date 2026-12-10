import { cleanup, signal, View } from "nsh";

const BAR_COUNT = 8;
const TAIL_OPACITY = [1, 0.82, 0.66, 0.52, 0.4, 0.32, 0.26, 0.22];
const BEAT_MS = 250;
const BAR = { left: 7.27, top: 1.33, width: 1.47, height: 4 };

export function Spinner(props: { class?: string; label?: string }) {
  const lit = signal(0);
  const timer = setInterval(() => lit.set((lit() + 1) % BAR_COUNT), BEAT_MS);
  cleanup(() => clearInterval(timer));
  return (
    <View
      role={props.label ? "image" : undefined}
      accessibilityLabel={props.label}
      accessibilityElementsHidden={props.label === undefined}
      class={`relative size-4 shrink-0 ${props.class ?? ""}`}
    >
      {TAIL_OPACITY.map((_, bar) => (
        <View class="absolute inset-0" style={{ rotate: `${bar * (360 / BAR_COUNT)}deg` }}>
          <View
            class="absolute rounded-full bg-current"
            style={{ ...BAR, opacity: TAIL_OPACITY[(lit() - bar + BAR_COUNT) % BAR_COUNT] }}
          />
        </View>
      ))}
    </View>
  );
}
