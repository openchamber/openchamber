import { View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { ExtensionsPage, type ExtensionsPageProps } from "../../src/ui/extensions-page";
import { EXTENSIONS_GUESTS, EXTENSIONS_UNREADABLE, extensionsPageStates } from "../../src/ui/extensions-page.states";
import { probe } from "../probe";

const never = <T,>() => new Promise<T>(() => {});

const services = (id: string): ExtensionsPageProps => ({
  loadGuestCatalog: async () => probe(`${id}:load`)(),
  guestInstall: {
    installGuest: async (input) => {
      probe(`${id}:install:${input}`)();
      return { ok: false, code: "already-installed", id: "jira-bridge" };
    },
    setGuestEnabled: async (guestId, enabled) => {
      probe(`${id}:enabled:${guestId}:${enabled}`)();
      return true;
    },
    uninstallGuest: async (guestId) => {
      probe(`${id}:uninstall:${guestId}`)();
      return { ok: true };
    },
  },
  guestUpdates: {
    checkGuestUpdates: (force) => (force ? Promise.resolve({ ok: true, updates: {} }) : never()),
    updateGuest: (guestId) => {
      probe(`${id}:update:${guestId}`)();
      return never();
    },
  },
  gitIdentities: { getGitIdentities: () => never(), getGlobalGitIdentity: () => never() },
  closeGuestTabsById: (guestId) => probe(`${id}:close-tabs:${guestId}`)(),
  openExternalUrl: async (url) => {
    probe(`${id}:open:${url}`)();
    return true;
  },
});

export function ExtensionsPageFixture() {
  useGuestsStore.setState({ status: "ready", guests: EXTENSIONS_GUESTS, unreadable: EXTENSIONS_UNREADABLE, opencodePlugins: null, failure: null, runtimeKey: getRuntimeKey() });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {extensionsPageStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ExtensionsPage testID={id} {...services(id)} />
        </View>
      ))}
    </View>
  );
}
