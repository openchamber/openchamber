import { platform, signal, Storage } from "nsh";

import type { MobileSavedConnection, MobileTransportCandidate, useMobileConnection } from "@/apps/mobileConnections";
import type { PairingConnectionPayload } from "@/lib/connectionPayload";

import { t } from "../../lib/i18n";
import { connectSaved, forgetSavedPhoneConnection, keepPhoneToken, readPhoneToken } from "../../testbuild/TestBuild";
import { readMobileSavedConnections, SAVED_CONNECTIONS_KEY } from "./saved-connections";
import { probeMobileServer, timedFetch } from "./server-probe";

type ConnectionModel = ReturnType<typeof useMobileConnection>;
type ConnectInput = Parameters<ConnectionModel["connect"]>[0];
type Pending = NonNullable<ConnectionModel["pendingConnection"]>;

const LIMIT = 12;

const device = () => ({
  clientLabel: "OpenChamber Mobile",
  clientKind: "mobile",
  deviceName: "OpenChamber Mobile",
  devicePlatform: platform.os === "android" ? "android" : "ios",
});

export function normalizeServerUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  return /^https?:\/\/[^/\s]+(\/[^\s]*)?$/i.test(withScheme) ? withScheme : null;
}

const hostLabel = (url: string) => url.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
const directUrl = (candidates: readonly MobileTransportCandidate[] | undefined) =>
  candidates?.find((candidate): candidate is Extract<MobileTransportCandidate, { kind: "direct" }> => candidate.kind === "direct")?.url ?? null;

/**
 * The phone's connect screen model (React's `useMobileConnection`) on the native
 * connection: an address or a pairing link becomes a client token, the token and the
 * address open `Data.connect`, and the list of servers is kept in the app's storage.
 * Relay candidates and account machines need the relay transport, which the native
 * connection does not have yet, so they report the server as unreachable.
 */
export function createNativeMobileConnection(onConnected: () => void): ConnectionModel {
  const connections = signal<MobileSavedConnection[]>([]);
  const busy = signal<"connect" | "password" | "pairing" | "save" | null>(null);
  const error = signal<string | null>(null);
  const pending = signal<Pending | null>(null);
  let passwordToken = 0;

  void readMobileSavedConnections().then(connections.set);
  const persist = async (next: MobileSavedConnection[]) => {
    await Storage.setItem(SAVED_CONNECTIONS_KEY, JSON.stringify(next.map(({ clientToken: _token, ...rest }) => ({ ...rest, hasToken: Boolean(_token) || rest.hasToken }))));
    connections.set(next);
  };
  const tokenFor = async (url: string, given?: string) => given || (await readPhoneToken(url)) || undefined;

  const adopt = async (url: string, token: string | undefined, label?: string) => {
    if (!(await connectSaved(url, token ?? ""))) {
      error.set(t("mobile.connect.error.unreachable"));
      return;
    }
    const id = url;
    const rest = connections().filter((entry) => entry.id !== id);
    const saved: MobileSavedConnection = { id, label: label || hostLabel(url), candidates: [{ kind: "direct", url }], lastUsedAt: Date.now(), hasToken: Boolean(token) };
    await persist([saved, ...rest].slice(0, LIMIT));
    onConnected();
  };

  const connect = async (input: ConnectInput) => {
    if (busy()) return;
    error.set(null);
    const raw = input.url ?? directUrl(input.candidates);
    if (!raw) {
      error.set(t(input.candidates?.length ? "mobile.connect.error.unreachable" : "mobile.connect.error.urlRequired"));
      return;
    }
    const url = normalizeServerUrl(raw);
    if (!url) {
      error.set(t("mobile.connect.error.invalidUrl"));
      return;
    }
    busy.set("connect");
    try {
      const token = await tokenFor(url, input.clientToken);
      const outcome = await probeMobileServer(url, token);
      if (outcome === "unreachable") error.set(t("mobile.connect.error.unreachable"));
      else if (outcome === "needs-login") pending.set({ id: url, label: input.label || hostLabel(url), candidates: [{ kind: "direct", url }] });
      else await adopt(url, token, input.label);
    } finally {
      busy.set(null);
    }
  };

  const submitPassword = async (password: string) => {
    const target = pending();
    const url = directUrl(target?.candidates);
    if (!target || !url || busy()) return;
    const operation = ++passwordToken;
    error.set(null);
    busy.set("password");
    try {
      const response = await timedFetch(`${url}/auth/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password, trustDevice: true, issueClientToken: true, ...device() }),
      });
      if (operation !== passwordToken) return;
      const body = response?.ok ? ((await response.json().catch(() => null)) as { clientToken?: unknown } | null) : null;
      const token = typeof body?.clientToken === "string" && body.clientToken ? body.clientToken : null;
      if (!token) {
        error.set(t(response ? "mobile.connect.error.passwordFailed" : "mobile.connect.error.unreachable"));
        return;
      }
      pending.set(null);
      await adopt(url, token, target.label);
    } finally {
      if (operation === passwordToken) busy.set(null);
    }
  };

  const redeemPairingConnection = async (payload: PairingConnectionPayload) => {
    if (busy()) return;
    error.set(null);
    busy.set("pairing");
    try {
      const urls = payload.candidates
        .filter((candidate): candidate is Extract<typeof candidate, { url: string }> => candidate.type !== "relay")
        .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
        .map((candidate) => normalizeServerUrl(candidate.url))
        .filter((url): url is string => url !== null);
      for (const url of urls) {
        if (!(await timedFetch(`${url}/health`))) continue;
        const response = await timedFetch(`${url}/api/client-auth/pairing/redeem`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ pairingId: payload.pairingId, secret: payload.secret, ...device() }),
        });
        const body = response?.ok ? ((await response.json().catch(() => null)) as { clientToken?: unknown; server?: { label?: string } } | null) : null;
        if (typeof body?.clientToken !== "string" || !body.clientToken) {
          error.set(t("mobile.connect.error.authRequired"));
          return;
        }
        await adopt(url, body.clientToken, payload.label || body.server?.label);
        return;
      }
      error.set(t("mobile.connect.error.unreachable"));
    } finally {
      busy.set(null);
    }
  };

  const removeConnection = async (id: string) => {
    if (busy()) return null;
    const target = connections().find((entry) => entry.id === id) ?? null;
    if (!target) return null;
    busy.set("save");
    try {
      await forgetSavedPhoneConnection(id);
      await persist(connections().filter((entry) => entry.id !== id));
      await keepPhoneToken(id, "");
      return target;
    } finally {
      busy.set(null);
    }
  };

  const saveConnection = async (input: ConnectInput) => {
    if (busy()) return null;
    const raw = input.url ?? directUrl(input.candidates);
    const url = raw ? normalizeServerUrl(raw) : null;
    if (!url) {
      error.set(t("mobile.connect.error.invalidUrl"));
      return null;
    }
    busy.set("save");
    try {
      const existing = connections().find((entry) => entry.id === (input.id ?? url));
      const changedAddress = existing && existing.id !== url;
      if (changedAddress) {
        await forgetSavedPhoneConnection(existing.id);
        await keepPhoneToken(existing.id, "");
      }
      if (input.clientToken) await keepPhoneToken(url, input.clientToken);
      const saved: MobileSavedConnection = { ...(existing ?? { lastUsedAt: Date.now() }), id: url, label: input.label || existing?.label || hostLabel(url), candidates: [{ kind: "direct", url }], hasToken: Boolean(input.clientToken) || (!changedAddress && existing?.hasToken) };
      await persist([saved, ...connections().filter((entry) => entry.id !== saved.id && entry.id !== input.id)].slice(0, LIMIT));
      return saved;
    } finally {
      busy.set(null);
    }
  };

  return {
    get connections() {
      return connections();
    },
    get isBusy() {
      return busy() !== null;
    },
    get isPasswordBusy() {
      return busy() === "password";
    },
    get error() {
      return error();
    },
    get pendingConnection() {
      return pending();
    },
    connect,
    redeemPairingConnection,
    connectAccountMachine: async () => "unreachable",
    submitPassword,
    cancelPassword: () => {
      passwordToken += 1;
      pending.set(null);
      if (busy() === "password") busy.set(null);
    },
    saveConnection,
    removeConnection,
    setError: (message) => error.set(message),
  };
}
