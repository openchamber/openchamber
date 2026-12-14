import type { AccountRenewState } from "@/components/sections/providers/providerAuth";
import type { IntegrationConnection } from "@/lib/opencode/model";

export type ProviderAccountsFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  connections: IntegrationConnection[];
  activeId: string | null;
  unusedIds: string[];
  busyId: string | null;
  renewingId?: string | null;
  replacingId?: string | null;
  renewStates?: Record<string, AccountRenewState>;
  canSwitch: boolean;
  showActive: boolean;
  renew: boolean;
  reauthenticate: boolean;
};

const work = { type: "credential", id: "crd_018f2a3b4c5d6e7f8091a2b3", label: "Work", method: "oauth" } as const;
const personal = { type: "credential", id: "crd_018f2a3b4c6e7f8091a2b3c4", label: "Personal", method: "key" } as const;
const env = { type: "env", name: "ANTHROPIC_API_KEY" } as const;

export const providerAccountsStates: readonly ProviderAccountsFixtureState[] = [
  { id: "provider-accounts-base", width: 560, direction: "ltr", connections: [work, personal, env], activeId: work.id, unusedIds: [], busyId: null, canSwitch: true, showActive: true, renew: true, reauthenticate: true },
  { id: "provider-accounts-unused", width: 560, direction: "ltr", connections: [work, personal], activeId: work.id, unusedIds: [personal.id], busyId: null, canSwitch: true, showActive: true, renew: false, reauthenticate: false },
  {
    id: "provider-accounts-repeated",
    width: 560,
    direction: "ltr",
    connections: [work, { ...personal, label: "Work", method: "external" }],
    activeId: null,
    unusedIds: [],
    busyId: null,
    canSwitch: false,
    showActive: false,
    renew: false,
    reauthenticate: false,
  },
  {
    id: "provider-accounts-needs-auth",
    width: 560,
    direction: "ltr",
    connections: [
      { ...work, status: { status: "needs_auth", message: "The session expired. Sign in again to keep using this account.", url: "https://example.com/sign-in" } },
      { ...env, status: { status: "needs_auth", message: "The key in ANTHROPIC_API_KEY was refused.", url: "https://example.com/keys" } },
    ],
    activeId: work.id,
    unusedIds: [],
    busyId: null,
    canSwitch: true,
    showActive: true,
    renew: true,
    reauthenticate: true,
  },
  {
    id: "provider-accounts-renew",
    width: 560,
    direction: "ltr",
    connections: [
      work,
      { ...work, id: "crd_018f2a3b4c7e7f8091a2b3c5", label: "Team" },
      { ...work, id: "crd_018f2a3b4c8e7f8091a2b3c6", label: "Lab" },
      { ...work, id: "crd_018f2a3b4c9e7f8091a2b3c7", label: "Spare" },
    ],
    activeId: work.id,
    unusedIds: [],
    busyId: null,
    renewStates: {
      [work.id]: { status: "renewed" },
      crd_018f2a3b4c7e7f8091a2b3c5: { status: "needs_signin", methodID: "oauth-browser" },
      crd_018f2a3b4c8e7f8091a2b3c6: { status: "unsupported" },
      crd_018f2a3b4c9e7f8091a2b3c7: { status: "failed" },
    },
    canSwitch: true,
    showActive: true,
    renew: true,
    reauthenticate: true,
  },
  { id: "provider-accounts-busy", width: 560, direction: "ltr", connections: [work, personal], activeId: work.id, unusedIds: [], busyId: personal.id, canSwitch: true, showActive: true, renew: true, reauthenticate: true },
  { id: "provider-accounts-renewing", width: 560, direction: "ltr", connections: [work, personal], activeId: personal.id, unusedIds: [], busyId: null, renewingId: work.id, canSwitch: true, showActive: true, renew: true, reauthenticate: true },
  {
    id: "provider-accounts-long",
    width: 560,
    direction: "ltr",
    connections: [{ ...work, label: "An account label long enough to run past the row and truncate before the buttons" }, personal],
    activeId: work.id,
    unusedIds: [],
    busyId: null,
    canSwitch: true,
    showActive: true,
    renew: true,
    reauthenticate: true,
  },
  { id: "provider-accounts-narrow", width: 280, direction: "ltr", connections: [work, personal, env], activeId: work.id, unusedIds: [], busyId: null, canSwitch: true, showActive: true, renew: true, reauthenticate: true },
  { id: "provider-accounts-rtl", width: 560, direction: "rtl", connections: [work, personal, env], activeId: work.id, unusedIds: [], busyId: null, canSwitch: true, showActive: true, renew: true, reauthenticate: true },
];
