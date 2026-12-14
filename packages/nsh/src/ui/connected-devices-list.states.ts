import type { PendingPairingRecord, RemoteClientRecord } from "@/lib/api/types";

export type ConnectedDevicesListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    clients: RemoteClientRecord[];
    pending: PendingPairingRecord[];
    loading: boolean;
  };
};

const ROOT = "connected-devices-list";

function client(id: string, overrides: Partial<RemoteClientRecord> = {}): RemoteClientRecord {
  return { id, label: "laptop", clientKind: "hub", createdAt: "", revokedAt: null, lastUsedAt: null, ...overrides };
}

const paired = client("paired", { authMethod: "pairing" });
const account = client("account", { authMethod: "account-grant" });
const today = new Date();
const localTime = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 13, 7).toISOString();
const oldDate = new Date(2024, 1, 16, 12).toISOString();

export const connectedDevicesListStates: readonly ConnectedDevicesListState[] = [
  {
    id: `${ROOT}-base`, width: 580, direction: "ltr",
    props: {
      clients: [
        paired,
        account,
        client("exchanged", { label: "Exchanged access", authMethod: "passkey", issuedBy: paired.id }),
        client("expired", { label: "Expired access", expiresAt: "2000-01-02T00:00:00Z" }),
        client("revoked", { label: "Revoked access", revokedAt: oldDate }),
        client("unusable", { label: "Unusable access", usable: false }),
      ],
      pending: [{ id: "phone", label: "New phone" }],
      loading: false,
    },
  },
  {
    id: `${ROOT}-empty`, width: 580, direction: "ltr",
    props: { clients: [], pending: [], loading: false },
  },
  {
    id: `${ROOT}-loading`, width: 580, direction: "ltr",
    props: { clients: [], pending: [], loading: true },
  },
  {
    id: `${ROOT}-methods`, width: 580, direction: "ltr",
    props: {
      clients: [
        client("desktop", { label: "This desktop", clientKind: "desktop-local", authMethod: "password", createdAt: localTime }),
        client("password", { label: "Office browser", authMethod: "password", createdAt: oldDate }),
        client("passkey", { label: "Tablet", authMethod: "passkey", issuedBy: "missing" }),
        client("open", { label: "Guest browser", authMethod: "open", createdAt: "1970-01-01T00:00:00Z" }),
        client("unknown", { label: "Old browser", authMethod: "legacy", createdAt: "invalid" }),
      ],
      pending: [],
      loading: false,
    },
  },
  {
    id: `${ROOT}-pending`, width: 580, direction: "ltr",
    props: { clients: [], pending: [{ id: "unnamed" }], loading: true },
  },
  {
    id: `${ROOT}-narrow`, width: 220, direction: "ltr",
    props: {
      clients: [client("long", {
        label: "Browser",
        authMethod: "account-grant",
        deviceName: "Ordinateur portable de la salle de réunion principale",
        createdAt: oldDate,
      })],
      pending: [],
      loading: false,
    },
  },
  {
    id: `${ROOT}-rtl`, width: 420, direction: "rtl",
    props: {
      clients: [client("desktop-auth", { label: "حاسوب المكتب", authMethod: "desktop" })],
      pending: [{ id: "tablet", label: "Conference room tablet with a very long device name" }],
      loading: false,
    },
  },
];
