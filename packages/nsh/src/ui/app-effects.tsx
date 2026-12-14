import { effect, View } from "nsh";

import { FieldDictationHost } from "./field-dictation-host";
import { ThemeStateAttributes } from "./theme-state-attributes";

type EffectCleanup = (() => void) | void;

export type SyncRuntimeEffectsProps = {
  backgroundWorkEnabled: boolean;
  runtimeEffects?: (backgroundWorkEnabled: boolean) => EffectCleanup;
  testID?: string;
};

export type SyncAppEffectsProps = SyncRuntimeEffectsProps & {
  appEffects?: (backgroundWorkEnabled: boolean) => EffectCleanup;
};

export function SyncRuntimeEffects(props: SyncRuntimeEffectsProps) {
  effect(() => props.runtimeEffects?.(props.backgroundWorkEnabled));
  return () => <View testID={props.testID} class="hidden" accessibilityElementsHidden />;
}

export function SyncAppEffects(props: SyncAppEffectsProps) {
  effect(() => props.appEffects?.(props.backgroundWorkEnabled));
  return () => (
    <>
      <SyncRuntimeEffects testID={props.testID} backgroundWorkEnabled={props.backgroundWorkEnabled} runtimeEffects={props.runtimeEffects} />
      <FieldDictationHost />
      <ThemeStateAttributes />
    </>
  );
}
