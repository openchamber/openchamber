import "../../src/host/install";

import { host, mount, signal, Storage, View } from "nsh";
import { DesktopHosts, DesktopSsh } from "openchamber-native";
import { z } from "zod";

import type { DesktopSshInstance } from "@/lib/desktopSsh";

import { useDesktopSshStore } from "@/stores/useDesktopSshStore";

import { activateHost } from "../../src/app/connection/host-actions";
import { HostSwitcher, resolveCurrentHost } from "../../src/app/connection/host-switcher";
import { followServerConnection } from "../../src/app/connection/server-connection";
import { desktopServers } from "../../src/app/settings-pages/desktop-servers";
import { sshServers } from "../../src/app/settings-pages/ssh-servers";
import type { DesktopArgs } from "../../src/desktop";
import { DesktopInstanceMenu } from "../../src/ui/desktop-instance-menu";
import { RemoteInstancesPage } from "../../src/ui/remote-instances-page";

const policy = { known: true, remoteMachines: host.params.policy !== "off" };
const box = { id: "box", label: "Box", url: "http://box.test:3000", apiUrl: "http://box.test:3000", clientToken: "secret-token", requestHeaders: { "X-Door": "secret-door" } };
const relayed = { ...box, relay: { relayUrl: "wss://relay.test/ws", serverId: "box-server", hostEncPubJwk: { kty: "EC", crv: "P-256", x: "axfR8uEsQkf4vOblY6RA8ncDfYEt6zOg9KE5RdiYwpY", y: "T-NC4v4af5uO5-tKfA-eFivOM1drMV7Oy7ZAaDe_UfU" } } };
const configSchema = z.object({ config: z.object({ instances: z.array(z.custom<DesktopSshInstance>()) }) });
const hostSchema = z.object({ host: z.looseObject({ label: z.string() }) });
const idSchema = z.object({ id: z.string() });

const keep = () => void Storage.setItem("saved", DesktopHosts.get());
const wrote = () => {
  keep();
  return null;
};
DesktopHosts.setDefault("local");
DesktopHosts.saveHost(JSON.stringify({ ...(host.params.box === "relayed" ? relayed : box), serverId: host.params.serverId }));
keep();

const listOpen = signal(false);
host.on("list", () => listOpen.set(true));
host.on("renew", () => {
  DesktopHosts.saveHost(JSON.stringify({ ...box, clientToken: "renewed-token" }));
  keep();
});
host.on("enter", () => void activateHost("box"));
host.on("rename-ssh", () => void useDesktopSshStore.getState().createFromCommand("box", "ssh me@box.test", "Renamed over SSH"));
host.on("forget", () => {
  DesktopHosts.removeHost("box");
  keep();
});

const answers = new Map<string, (args: DesktopArgs) => object | null>([
  ["desktop_hosts_get", () => JSON.parse(DesktopHosts.get())],
  ["desktop_host_save", (args) => {
    const { host: saved } = hostSchema.parse(args);
    if (saved.label === "refused") throw new Error("Saving failed: disk full");
    DesktopHosts.saveHost(JSON.stringify(saved));
    return wrote();
  }],
  ["desktop_host_remove", (args) => {
    DesktopHosts.removeHost(idSchema.parse(args).id);
    return wrote();
  }],
  ["desktop_host_default_set", (args) => {
    DesktopHosts.setDefault(idSchema.parse(args).id);
    return wrote();
  }],
  ["desktop_host_probe", () => ({ status: "ok", latencyMs: 1 })],
  ["desktop_ssh_instances_get", () => JSON.parse(DesktopSsh.instances())],
  ["desktop_ssh_instances_set", (args) => {
    const { config } = configSchema.parse(args);
    DesktopSsh.setInstances(JSON.stringify(config));
    void Storage.setItem("ssh", JSON.stringify(config.instances));
    return wrote();
  }],
  ["desktop_ssh_status", () => []],
  ["desktop_ssh_import_hosts", () => [{ host: "forge", pattern: false, source: "config", sshCommand: "ssh forge" }]],
]);

Object.assign(window, {
  __OPENCHAMBER_DESKTOP__: {
    invoke: async (command: string, args: DesktopArgs) => answers.get(command)?.(args) ?? null,
    listen: async () => () => undefined,
  },
});

function App() {
  followServerConnection();
  const servers = desktopServers({ machines: () => [], onMachine: () => undefined });
  const ssh = sshServers({ reloadServers: servers.reload, removeServer: servers.remove, openServer: servers.activate });
  return (
    <View class="flex-1 p-4">
      <HostSwitcher testID="footer" embedded open={listOpen()} onOpenChange={(open) => listOpen.set(open)} />
      <DesktopInstanceMenu testID="current" isDesktopShell resolveCurrentInstance={resolveCurrentHost} />
      <RemoteInstancesPage
        testID="page"
        runtimeKey="local"
        isDesktopShell
        remoteMachines={policy.remoteMachines}
        hosts={servers.actions}
        ssh={ssh()}
        machines={{ testID: "machines", policy, rowProps: () => ({ testID: "card" }), machineList: { machines: [], hubOff: false, failureText: null, applyChange: () => undefined } }}
        confirmHeaders={servers.confirmHeaders()}
      />
    </View>
  );
}

mount(App);
