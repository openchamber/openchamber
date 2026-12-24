import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { effect, keymap, mount, signal, Text, View } from "nsh";

import { useUpdateStore } from "@/stores/useUpdateStore";

import { AboutPageHost } from "../../src/app/settings-pages/about-host";

installScreenProviders("/work/alpha");
useUpdateStore.setState({
  available: true,
  runtimeType: "web",
  info: { available: true, version: "2.4.0", currentVersion: "2.3.0" },
  checkForUpdates: async () => undefined,
});

function App() {
  const checks = signal(0);
  effect(() => keymap.bind({
    f9: () => {
      useUpdateStore.setState({ checking: true });
      useUpdateStore.setState({ checking: false });
      checks.set(checks() + 1);
    },
  }, { when: "always", forFocus: true, overFocused: true }));
  return (
    <View class="h-full bg-background text-foreground">
      <Text>{`checks:${checks()}`}</Text>
      <AboutPageHost testID="about" isMobile initialUpdateDialogOpen server={() => ({ web: true, version: "2.3.0", serviceUrls: null })} onServerUpdated={() => undefined} />
    </View>
  );
}

mount(App);
