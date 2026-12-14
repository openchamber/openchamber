import { batch, effect, host, platform, signal, untracked, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { showLocale } from "../../src/lib/i18n";
import { PasskeySettings } from "../../src/ui/passkey-settings";
import { createPasskeySettings } from "../../src/ui/passkey-settings-model";
import {
  loadError, passkeySettingsColumns, resetError, statusError,
  type PasskeySettingsState,
} from "../../src/ui/passkey-settings.states";
import { probe } from "../probe";

function pending<T>(): Promise<T> {
  return new Promise(() => {});
}

function Frame({ state }: { state: PasskeySettingsState }) {
  const { id, width, direction } = state;
  let saved = state.passkeys ?? [];
  let statusFailed = false;
  const record = (operation: string) => probe(`${id}:${operation}`)();
  const model = createPasskeySettings({
    supportState: { supported: state.status !== "insecure", reason: "Passkeys require HTTPS or localhost." },
    fetchPasskeyStatus: async () => {
      if (statusFailed) throw new Error(statusError);
      return state.status === "loading" ? pending() : { enabled: state.status === "enabled" };
    },
    fetchStoredPasskeys: async () => {
      if (state.list === "loading") return pending();
      if (state.list === "error") throw new Error(loadError);
      return saved;
    },
    registerCurrentDevicePasskey: (abort) => {
      record("register");
      return new Promise((resolve) => {
        abort.addEventListener("abort", () => {
          record("cancel");
          resolve("canceled");
        }, { once: true });
      });
    },
    renameStoredPasskey: async (key, label) => {
      record(`rename:${key}:${label}`);
      if (state.pending === "rename") return pending();
      const updated = saved.find((passkey) => passkey.id === key);
      if (!updated) throw new Error("Missing fixture passkey");
      const next = { ...updated, label: label.trim() || "Security key", customLabel: label.trim() || null };
      saved = saved.map((passkey) => passkey.id === key ? next : passkey);
      return next;
    },
    revokeStoredPasskey: async (key) => {
      record(`delete:${key}`);
      if (state.pending === "revoke") return pending();
      saved = saved.filter((passkey) => passkey.id !== key);
      statusFailed = key === "phone";
    },
    resetAllAuth: async () => {
      record("reset");
      if (state.pending === "reset") return pending();
      throw new Error(resetError);
    },
    reloadAfterAuthReset: () => record("reload"),
  });

  if (state.pending) {
    let started = false;
    effect(() => {
      if (started || model.loading()) return;
      started = true;
      untracked(() => {
        const first = saved[0];
        switch (state.pending) {
          case "register":
            void model.register();
            break;
          case "reset":
            void model.reset();
            break;
          case "revoke":
            if (first) void model.revoke(first.id);
            break;
          case "rename":
            if (first) batch(() => {
              model.edit(first);
              void model.rename(first);
            });
            break;
          case "edit":
            if (first) model.edit(first);
            break;
        }
      });
    });
  }

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <PasskeySettings testID={id} passkeySettings={model} />
    </View>
  );
}

export function PasskeySettingsFixture() {
  const ready = signal(false);
  useUIStore.setState({ timeFormatPreference: "24h" });
  void showLocale("uk").then(() => ready.set(true));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() && passkeySettingsColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <Frame state={state} />)}
        </View>
      ))}
    </View>
  );
}
