import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import { Data, DesktopHosts, DesktopSsh } from "openchamber-native";

import { encodePairingConnectionPayload, buildPairingConnectionPayload } from "@/lib/connectionPayload";

import { activateHost, openHostInNewWindow, pairAndActivate } from "../../src/app/connection/host-actions";
import { HostSwitcher } from "../../src/app/connection/host-switcher";
import { followServerConnection } from "../../src/app/connection/server-connection";
import { status } from "../../src/sources/desktop-data";
import { installDesktopShell } from "../../src/host/window";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { toasterOf } from "../../src/ui/toast";

const FIRST = "http://first.test";
const saved = signal("");
const opened = signal(false);
const sshReadable = signal(true);
const windowsOn = signal<string[]>([]);

const save = <T,>(host: T) => DesktopHosts.saveHost(JSON.stringify(host));
const saveA = (token: string) => save({ id: "a", label: "A", url: "http://a.test", clientToken: token });
DesktopHosts.setDefault("local");
DesktopSsh.setInstances(JSON.stringify({ instances: [{ id: "box", sshCommand: "ssh box" }] }));
save({ id: "box", label: "Box", url: "http://127.0.0.1:4100", clientToken: "token-box" });
save({ id: "b", label: "B", url: "http://b.test", clientToken: "token-b" });
saveA("token-a");

installDesktopShell({
  invoke: async (command: string, args: { url?: string; clientToken?: string; hostId?: string } = {}) => {
    if (command === "desktop_new_window_for_host") windowsOn.set([...windowsOn(), args.hostId ?? ""]);
    if (command === "desktop_host_probe") return JSON.parse(await DesktopHosts.probe(args.url ?? "", args.clientToken ?? "", "{}", "", 5000));
    if (command === "desktop_hosts_get") return JSON.parse(DesktopHosts.get());
    if (command === "desktop_ssh_instances_get") {
      if (!sshReadable()) throw new Error("The SSH machines could not be read");
      return JSON.parse(DesktopSsh.instances());
    }
    return null;
  },
}, { electron: { runtime: "electron", arch: "arm64", trayEnabled: false, nativeFrame: false, transparentWindow: false }, platform: "darwin" });
Data.connect(FIRST, null, "token-first");
switchRuntimeEndpoint({ apiBaseUrl: FIRST, runtimeKey: "local" });

const relay = {
  relayUrl: "wss://relay.test/ws",
  serverId: "door-server",
  hostEncPubJwk: { kty: "EC", crv: "P-256", x: "axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY", y: "T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU" },
};
const linkTo = (...relays: (typeof relay)[]) => encodePairingConnectionPayload(buildPairingConnectionPayload({
  pairingId: "pair",
  secret: "secret",
  label: "Paired",
  candidates: [{ type: "lan", url: "http://paired.test", priority: 1 }, ...relays.map((way) => ({ type: "relay" as const, ...way }))],
}));
const link = linkTo();
const pairDoor = (url: string, savedRelay = relay) => {
  save({ id: "door", label: "Door", url, apiUrl: url, clientToken: "token-door", requestHeaders: { "X-Door": "secret-door" }, relay: savedRelay });
  void pairAndActivate(linkTo(relay));
};

const steps = {
  open: () => opened.set(true),
  "ssh-unreadable": () => sshReadable.set(false),
  renew: () => saveA("token-renewed"),
  pair: () => void pairAndActivate(link),
  "pair-same": () => pairDoor("http://paired.test"),
  "pair-elsewhere": () => pairDoor("http://door.test"),
  "pair-other-relay": () => pairDoor("http://paired.test", { ...relay, relayUrl: "wss://other-relay.test/ws" }),
  "pair-other-key": () => pairDoor("http://paired.test", { ...relay, hostEncPubJwk: { ...relay.hostEncPubJwk, x: relay.hostEncPubJwk.y } }),
  dead: () => {
    save({ id: "dead", url: "http://me:hunter2@dead.test" });
    void activateHost("dead");
  },
  "window-b": () => void openHostInNewWindow("b"),
  "window-dead": () => {
    save({ id: "dead", label: "Dead", url: "http://dead.test", clientToken: "token-dead" });
    void openHostInNewWindow("dead");
  },
  read: () => saved.set(DesktopHosts.get()),
};

function App() {
  followServerConnection();
  return (
    <View class="flex-1">
      {Object.entries(steps).map(([id, onPress]) => (
        <View testID={id} role="button" onPress={onPress} class="h-6 w-32"><Text>{id}</Text></View>
      ))}
      <Text testID="saved">{() => `saved=${saved()}`}</Text>
      <Text testID="windows">{() => `windows=${windowsOn().join()} on ${status().server}`}</Text>
      <Text testID="toasts">{() => `toasts=${JSON.stringify(toasterOf().contents())}`}</Text>
      <HostSwitcher testID="hosts" embedded open={opened()} onOpenChange={(open) => opened.set(open)} />
    </View>
  );
}

mount(App);
