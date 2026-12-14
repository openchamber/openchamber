import { context, reduceMotion, View } from "nsh";
import type { JSX } from "nsh";

import { createFireworks, FireworksAnimation } from "./fireworks/fireworks";
import type { Celebration, FireworksController } from "./fireworks/fireworks";

export type FireworksProviderProps = {
  children: JSX.Element;
  celebration?: Celebration | null;
  testID?: string;
};

type FireworksContextValue = Pick<FireworksController, "triggerFireworks" | "dismissFireworks">;

const FireworksContext = context<FireworksContextValue>({
  triggerFireworks: () => {},
  dismissFireworks: () => {},
});

export function FireworksProvider(props: FireworksProviderProps) {
  const { active, burstKey, show, triggerFireworks, dismissFireworks } = createFireworks(() => props.celebration ?? null);
  return (
    <FireworksContext.Provider value={{ triggerFireworks, dismissFireworks }}>
      {props.children}
      {active() && !reduceMotion() && (
        <View testID={props.testID} accessibilityElementsHidden class="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
          <FireworksAnimation active burstKey={burstKey()} show={show()} />
        </View>
      )}
    </FireworksContext.Provider>
  );
}

export function useFireworksCelebration(): FireworksContextValue {
  return FireworksContext();
}
