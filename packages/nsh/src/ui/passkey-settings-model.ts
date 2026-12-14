import { batch, cleanup, effect, signal } from "nsh";

import type { PasskeyStatus, StoredPasskey } from "@/lib/passkeys";
import { locale, t } from "../lib/i18n";
import { toast } from "./toast";

export type PasskeyRuntime = {
  supportState: { supported: boolean; reason: string };
  fetchPasskeyStatus: () => Promise<Pick<PasskeyStatus, "enabled">>;
  fetchStoredPasskeys: () => Promise<StoredPasskey[]>;
  registerCurrentDevicePasskey: (signal: AbortSignal) => Promise<"registered" | "canceled">;
  renameStoredPasskey: (id: string, label: string) => Promise<StoredPasskey | null>;
  revokeStoredPasskey: (id: string) => Promise<void>;
  resetAllAuth: () => Promise<void>;
  reloadAfterAuthReset: () => void;
};

export function createPasskeySettings(runtime?: PasskeyRuntime) {
  const supportState = runtime?.supportState;
  const enabled = signal(false);
  const loading = signal(!!supportState?.supported);
  const passkeys = signal<StoredPasskey[]>([]);
  const error = signal("");
  const registering = signal(false);
  const resetting = signal(false);
  const revokingId = signal<string | null>(null);
  const editingId = signal<string | null>(null);
  const draft = signal("");
  const renaming = signal(false);
  let ceremony: AbortController | undefined;
  let disposed = false;
  let loadVersion = 0;

  cleanup(() => {
    disposed = true;
    ceremony?.abort();
  });

  const reportError = (cause: unknown, fallback: string, notify = true) => {
    if (disposed) return;
    const message = cause instanceof Error ? cause.message : fallback;
    error.set(message);
    if (notify) toast.error(message);
  };

  async function load(mode: "initial" | "refresh" | "list") {
    if (!runtime || disposed) return;
    const version = ++loadVersion;
    const current = () => !disposed && version === loadVersion;
    let readingStatus = mode !== "list";
    try {
      if (readingStatus) {
        const status = await runtime.fetchPasskeyStatus();
        readingStatus = false;
        if (!current()) return;
        enabled.set(status.enabled);
        if (mode === "initial" && !status.enabled) {
          passkeys.set([]);
          return;
        }
      }
      batch(() => {
        loading.set(true);
        error.set("");
      });
      const saved = await runtime.fetchStoredPasskeys();
      if (current()) passkeys.set(saved);
    } catch (cause) {
      if (mode === "refresh" && readingStatus) throw cause;
      if (current()) reportError(cause, t("settings.openchamber.passkeys.toast.loadFailed"), false);
    } finally {
      if (current()) loading.set(false);
    }
  }

  if (supportState?.supported) {
    effect(() => {
      locale();
      void load("initial");
      return () => {
        ceremony?.abort();
      };
    });
  }

  async function register() {
    if (loading() || resetting()) return;
    if (!enabled()) {
      const message = t("settings.openchamber.passkeys.toast.enableUiPasswordFirst");
      error.set(message);
      toast.message(message);
      return;
    }
    if (!runtime || !supportState?.supported) {
      if (supportState?.reason) {
        error.set(supportState.reason);
        toast.message(supportState.reason);
      }
      return;
    }
    if (registering()) {
      ceremony?.abort();
      registering.set(false);
      return;
    }

    const attempt = new AbortController();
    ceremony = attempt;
    batch(() => {
      error.set("");
      registering.set(true);
    });
    try {
      const result = await runtime.registerCurrentDevicePasskey(attempt.signal);
      if (disposed) return;
      if (result === "canceled" || attempt.signal.aborted) {
        toast.message(t("settings.openchamber.passkeys.toast.setupCanceled"));
        return;
      }
      await load("refresh");
      if (!disposed) toast.success(t("settings.openchamber.passkeys.toast.added"));
    } catch (cause) {
      if (!attempt.signal.aborted) reportError(cause, t("settings.openchamber.passkeys.toast.addFailed"));
    } finally {
      if (!disposed && ceremony === attempt) {
        ceremony = undefined;
        registering.set(false);
      }
    }
  }

  async function revoke(id: string) {
    if (!runtime || revokingId() === id) return;
    batch(() => {
      revokingId.set(id);
      error.set("");
    });
    try {
      await runtime.revokeStoredPasskey(id);
      await load("refresh");
      if (!disposed) toast.success(t("settings.openchamber.passkeys.toast.removed"));
    } catch (cause) {
      reportError(cause, t("settings.openchamber.passkeys.toast.removeFailed"));
    } finally {
      if (!disposed && revokingId() === id) revokingId.set(null);
    }
  }

  function edit(passkey: StoredPasskey) {
    if (renaming()) return;
    batch(() => {
      draft.set(passkey.customLabel ?? "");
      editingId.set(passkey.id);
    });
  }

  function cancelEdit() {
    batch(() => {
      editingId.set(null);
      draft.set("");
    });
  }

  async function rename(passkey: StoredPasskey) {
    if (!runtime || editingId() !== passkey.id || renaming()) return;
    const label = draft();
    if (label.trim() === (passkey.customLabel ?? "")) {
      editingId.set(null);
      return;
    }

    batch(() => {
      renaming.set(true);
      error.set("");
    });
    try {
      const updated = await runtime.renameStoredPasskey(passkey.id, label);
      if (disposed) return;
      if (updated) passkeys.set(passkeys().map((item) => item.id === passkey.id ? updated : item));
      else await load("list");
      if (disposed) return;
      if (editingId() === passkey.id) editingId.set(null);
      toast.success(t("settings.openchamber.passkeys.toast.renamed"));
    } catch (cause) {
      reportError(cause, t("settings.openchamber.passkeys.toast.renameFailed"));
    } finally {
      if (!disposed) renaming.set(false);
    }
  }

  async function reset() {
    if (loading() || registering() || resetting()) return;
    batch(() => {
      resetting.set(true);
      error.set("");
    });
    try {
      if (!runtime) throw new Error(t("settings.openchamber.passkeys.toast.clearAuthFailed"));
      await runtime.resetAllAuth();
      runtime.reloadAfterAuthReset();
    } catch (cause) {
      reportError(cause, t("settings.openchamber.passkeys.toast.clearAuthFailed"));
      if (!disposed) resetting.set(false);
    }
  }

  return {
    supportState, enabled, loading, passkeys, error, registering, resetting, revokingId, editingId, draft, renaming,
    register, revoke, edit, cancelEdit, rename, reset,
    changeDraft: (value: string) => draft.set(value.slice(0, 120).replace(/[\uD800-\uDBFF]$/u, "")),
  };
}

export type PasskeySettingsModel = ReturnType<typeof createPasskeySettings>;
