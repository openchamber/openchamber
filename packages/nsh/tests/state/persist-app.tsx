import "../../src/host/install";

import { Text, View, mount } from "nsh";

import { create } from "zustand";
import { persist } from "zustand/middleware";

import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";
import { select } from "../../src/state/bind";
import { localStorageState } from "../../src/state/storage";

const usePrefs = create<{ density: string; setDensity(density: string): void }>()(
  persist((set) => ({ density: "comfortable", setDensity: (density) => set({ density }) }), { name: "nsh-prefs" }),
);

function PersistApp() {
  const density = select(usePrefs, (state) => state.density);
  const schemes = select(useAppLinkTrustStore, (state) => state.trustedSchemes.join(","));
  return (
    <View testID="fixture">
      <Text testID="schemes">{`schemes:${schemes()}`}</Text>
      <Text testID="density">{`density:${density()}`}</Text>
      <View testID="dense" role="button" accessibilityLabel="dense" onPress={() => usePrefs.getState().setDensity("dense")}>
        <Text>dense</Text>
      </View>
      <Text testID="durable">{`durable:${String(localStorageState().durable)}`}</Text>
      <View testID="trust-linear" role="button" accessibilityLabel="trust-linear" onPress={() => useAppLinkTrustStore.getState().trustScheme("Linear")}>
        <Text>trust</Text>
      </View>
    </View>
  );
}

mount(PersistApp);
