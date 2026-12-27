import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useGuestsStore } from "@/lib/guests/store";
import { dispatchToolViewEvent } from "@/lib/openchamberEvents";
import { useOpenChamberAccountStore } from "@/stores/useOpenChamberAccountStore";

import { AccountPageHost } from "../../src/app/settings-pages/account-host";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";

bridgeI18n();

const synced = { state: "idle", lastSyncedAt: null, namespaces: {} };
const sent = signal<readonly string[]>([]);
let pending = ["calendar", "gone"];

const answer = (path: string) => {
  if (path.endsWith("/api/guests/sync-removals")) return { pending };
  if (path.endsWith("/openchamber-account/sign-ins")) return { logins: [] };
  if (path.includes("/openchamber-account/keys")) {
    return { accounts: [{
      accountId: "a1", keys: "ready", syncs: true, draft: null, enrolment: null, enrolmentEnded: null, pendingEnrolments: [],
      devices: [{ id: "d1", name: "Studio", kind: "server", current: false }], generation: 1, waitingRevocations: 0, error: null,
    }] };
  }
  if (path.endsWith("/sync/status")) return { configured: true, policy: { accountSync: true, accountSyncSecrets: true }, kinds: {}, status: synced };
  return { data: [] };
};

globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const id = path.match(/\/api\/guests\/([^/]+)(\/sync-removal\/keep)?$/)?.[1];
  if (id && method !== "GET") {
    sent.set([...sent(), `${method} ${path}`]);
    pending = pending.filter((other) => other !== id);
    return method === "DELETE" ? new Response(null, { status: 204 }) : new Response("{}", { status: 200 });
  }
  return new Response(JSON.stringify(answer(path)), { status: 200, headers: { "Content-Type": "application/json" } });
};

// SAFETY: the removals list reads only the ID and the name.
useGuestsStore.setState({ guests: [{ id: "calendar", name: "Team calendar" }, { id: "notes", name: "Shared notes" }] as never });
useOpenChamberAccountStore.setState({
  status: {
    available: true, apiHost: "api.example.test", production: true, signIn: null, reachable: true, machine: null,
    accounts: [{ id: "a1", email: "me@example.test", firstName: null, lastName: null, hasAvatar: false, managedBy: null, siteUrl: "https://example.test", signedInAt: 1, checkedAt: 1, owner: true }],
  },
});

const removeElsewhere = () => {
  pending = [...pending, "notes"];
  dispatchToolViewEvent({ type: "openchamber:account-sync-changed", properties: { status: synced } });
};

mount(() => (
  <View class="h-full w-[700px]">
    <Text testID="sent">{sent().join(", ")}</Text>
    <Button testID="remove-elsewhere" label="Remove elsewhere" onPress={removeElsewhere} />
    <AccountPageHost testID="account" />
  </View>
));
