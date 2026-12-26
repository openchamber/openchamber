import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import type { ClientAuthAPI, RemoteClientRecord } from "@/lib/api/types";
import type { Machine } from "@/lib/locations/nodes-api";

import { machine } from "../../src/ui/machines-section.states";
import { RemoteInstancesPage } from "../../src/ui/remote-instances-page";

const policy = { known: true, remoteMachines: true };
const client = (id: string, label: string, more?: Partial<RemoteClientRecord>): RemoteClientRecord =>
  ({ id, label, createdAt: "2026-01-02T00:00:00.000Z", lastUsedAt: null, revokedAt: null, ...more });
const unused = () => Promise.reject(new Error("unused"));
const auth: ClientAuthAPI = {
  listClients: unused,
  createClient: unused,
  revokeClient: unused,
  cancelPairing: unused,
  listPendingPairings: unused,
  setAgentsOff: unused,
  createPairingSession: async () => ({
    pairing: { id: "p1", secret: "secret", expiresAt: "2030-01-01T00:00:00.000Z", fingerprint: null },
    server: { label: "Here", candidates: [{ type: "lan", url: "http://192.168.1.20:3000" }] },
  }),
};

function App() {
  const calls = signal<string[]>([]);
  const call = (text: string) => calls.set([...calls(), text]);
  const pairing = signal(false);
  const listed = signal<Machine[]>([{
    ...machine, name: "Studio", slots: { total: 2, busy: 0, free: 2 },
    satellite: [{ identity: "github.com/acme/app", files: [], state: "ready", directory: "/srv/app", fetchedAt: "2026-01-02T00:00:00.000Z", error: null }],
  }]);
  return (
    <View class="flex-1 p-4">
      <Text>{`${calls().length} calls`}</Text>
      <Each of={calls()} key={(_text, index) => index}>{(text) => <Text>{text()}</Text>}</Each>
      <RemoteInstancesPage
        testID="page"
        remoteMachines
        machines={{
          testID: "machines",
          policy,
          machineList: {
            machines: listed(),
            hubOff: false,
            failureText: null,
            applyChange: (id, change) => listed.set(listed().flatMap((entry) => (entry.id === id ? change(entry) ?? [] : [entry]))),
          },
          addMachine: (request) => {
            call(JSON.stringify(request));
            return Promise.reject(new Error("refused"));
          },
          rowProps: () => ({
            testID: "card",
            updateMachine: async (_id, input) => {
              call(JSON.stringify(input));
              return { ok: true };
            },
            readChatPermissions: async () => ({ notes: { allowed: true } }),
            resetChatPermission: async (_id, extensionId) => {
              call(`reset ${extensionId}`);
              return true;
            },
            unbindSatelliteProject: async (_id, identity) => {
              call(`unbind ${identity}`);
              return { satellite: [] };
            },
          }),
        }}
        devices={{
          auth,
          clients: [client("hub", "Laptop", { agentsOff: false }), client("phone", "Phone")],
          pending: [],
          loading: false,
          onRevoke: () => undefined,
          onAllowAgents: (hubs, allowed) => call(`agents ${hubs.map((hub) => hub.id).join()} ${allowed}`),
          onCancelPending: () => undefined,
          access: { onChange: () => undefined, policy },
          openPairing: () => pairing.set(true),
          qrDataUrl: async () => "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E",
          pairing: pairing()
            ? { options: { localUrl: null, lanUrl: null, relayAvailable: true }, startWithPhone: true, onClose: () => pairing.set(false), onCreated: (id) => call(`created ${id}`) }
            : undefined,
        }}
      />
    </View>
  );
}

mount(App);
