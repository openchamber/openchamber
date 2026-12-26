import { Data } from "openchamber-native";

import { fetchSessionStatus, submitPassword } from "@/components/auth/sessionAuthRequests";
import { warmChatsRootDirectory } from "@/lib/chatDirectories";
import { applyPersistedDirectoryPreferences } from "@/lib/directoryPersistence";
import { opencodeClient } from "@/lib/opencode/client";
import { authenticateWithPasskey, cancelPasskeyCeremony, fetchPasskeyStatus, getPasskeySupportState, isPasskeyCeremonyAbort, registerCurrentDevicePasskey } from "@/lib/passkeys";
import { initializeAppearancePreferences, syncDesktopSettings } from "@/lib/persistence";
import { installAuthSessionFocusWatch, useAuthSessionStore } from "@/lib/runtime-auth-expiry";
import { ensureGlobalSessionsLoaded } from "@/stores/useGlobalSessionsStore";
import { ensureHomeDirectoryResolved, useDirectoryStore } from "@/stores/useDirectoryStore";
import { z } from "zod";

import { status } from "../../sources/desktop-data";
import { filesystemHome, readFilesystemHome } from "../../sources/filesystem-home";
import { select } from "../../state/bind";
import { WebAccountSignIn } from "./web-account-sign-in";
import type { GateStatus, SessionAuthHost } from "../../ui/session-auth-gate";

const refusalSchema = z.object({
  tunnelLocked: z.boolean().optional().catch(undefined),
  accountLogin: z.object({ available: z.boolean().optional(), ended: z.string().optional() }).optional().catch(undefined),
  retryAfter: z.number().optional().catch(undefined),
});

async function gateStatusOf(response: Response): Promise<GateStatus> {
  if (response.ok) return { kind: "authenticated" };
  if (response.status !== 401 && response.status !== 429) return { kind: "error" };
  const { tunnelLocked, accountLogin, retryAfter } = refusalSchema.catch({}).parse(await response.json().catch(() => null));
  return response.status === 429 ? { kind: "rate-limited", retryAfter } : { kind: "locked", tunnelLocked, accountLogin };
}

async function ceremony<Result>(signal: AbortSignal, run: () => Promise<Result>): Promise<void> {
  signal.addEventListener("abort", cancelPasskeyCeremony, { once: true });
  try {
    await run();
  } catch (error) {
    if (isPasskeyCeremonyAbort(error)) throw new DOMException("The passkey prompt was closed.", "AbortError");
    throw error;
  } finally {
    signal.removeEventListener("abort", cancelPasskeyCeremony);
  }
}

export function webSessionAuth(): SessionAuthHost {
  installAuthSessionFocusWatch();
  const storeHomeReady = select(useDirectoryStore, (state) => state.isHomeReady);
  let homeBesideCheck = Promise.resolve();
  const resolveNativeHome = async () => {
    await homeBesideCheck;
    if (!filesystemHome()) await readFilesystemHome(status().server);
  };
  return {
    checkStatus: async (signal) => {
      void warmChatsRootDirectory();
      homeBesideCheck = readFilesystemHome(status().server, () => !signal.aborted).catch(() => undefined);
      void opencodeClient.supportsSessionWindow().catch(() => false);
      const gate = await gateStatusOf(await fetchSessionStatus());
      if (gate.kind === "authenticated") void ensureGlobalSessionsLoaded().catch(() => undefined);
      return gate;
    },
    submitPassword: async (password, trustDevice) => gateStatusOf(await submitPassword(password, trustDevice)),
    homeReady: () => storeHomeReady() && filesystemHome() !== null,
    resolveHome: async () => {
      await Promise.all([ensureHomeDirectoryResolved(), resolveNativeHome()]);
    },
    syncPreferences: async (bootstrap) => {
      Data.reconnect();
      await initializeAppearancePreferences();
      await syncDesktopSettings({ bootstrap });
      if (bootstrap) await applyPersistedDirectoryPreferences();
    },
    sessionState: select(useAuthSessionStore, (state) => state.state),
    markAuthenticated: () => {
      useAuthSessionStore.getState().markAuthenticated();
      Data.reconnect();
    },
    supportsPasskeys: getPasskeySupportState().supported && "PublicKeyCredential" in globalThis,
    passkeyStatus: fetchPasskeyStatus,
    authenticatePasskey: (trustDevice, signal) => ceremony(signal, () => authenticateWithPasskey(trustDevice)),
    AccountSignIn: WebAccountSignIn,
    registerPasskey: (signal) => ceremony(signal, registerCurrentDevicePasskey),
  };
}
