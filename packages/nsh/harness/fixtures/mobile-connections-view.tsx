import { cleanup, signal, View } from "nsh";

import type { useMobileConnection } from "@/apps/mobileConnections";

import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { MobileConnectionsView } from "../../src/ui/mobile-connections-view";
import { directUrl, mobileConnectionsViewStates, primary, type MobileConnectionsViewState } from "../../src/ui/mobile-connections-view.states";
import { probe } from "../probe";

type Model = ReturnType<typeof useMobileConnection>;

function Fixture({ state }: { state: MobileConnectionsViewState }) {
  const connections = signal(state.connections);
  const pending = signal<Model["pendingConnection"]>(null);
  const busy = signal(false);
  const passwordBusy = signal(false);
  const error = signal<string | null>(null);
  const ready = signal(!state.rtl);
  if (state.rtl) {
    const previous = locale();
    let active = true;
    void showLocale("ar").then((loaded) => { if (active) ready.set(loaded); });
    cleanup(() => { active = false; applyLocale(previous); });
  }
  const connected = probe("connected");
  const model: Model = {
    get connections() { return connections(); },
    get isBusy() { return busy(); },
    get isPasswordBusy() { return passwordBusy(); },
    get pendingConnection() { return pending(); },
    get error() { return error(); },
    connect: async (input) => {
      probe(`connect:${input.id ?? input.url}`)();
      error.set(null);
      if (state.probe === "busy") {
        busy.set(true);
        return new Promise(() => {});
      }
      if (state.probe === "password") {
        pending.set(primary);
      } else {
        error.set(t("mobile.connect.error.unreachable"));
      }
    },
    redeemPairingConnection: async () => probe("pairing")(),
    connectAccountMachine: async () => "unreachable",
    submitPassword: async (password) => {
      if (password === "fixture-input") probe("submitted-password")();
      passwordBusy.set(true);
      await Promise.resolve();
      passwordBusy.set(false);
      error.set(t("mobile.connect.error.passwordFailed"));
    },
    cancelPassword: () => { pending.set(null); error.set(null); },
    saveConnection: async (input) => {
      probe(`save:${input.id ?? "new"}:${input.label}:${input.url ?? ""}`)();
      return primary;
    },
    removeConnection: async (id) => {
      const removed = connections().find((item) => item.id === id) ?? null;
      connections.set(connections().filter((item) => item.id !== id));
      probe(`remove:${id}`)();
      return removed;
    },
    setError: (value) => error.set(value),
  };
  const scan = state.scan;
  const mode = state.mode === "instances"
    ? { mode: "instances" as const, onActiveConnectionDeleted: probe("active-deleted") }
    : { mode: "welcome" as const, notice: state.notice };
  return (
    <View testID="fixture" class="min-h-0 flex-1 items-start">
      <View class="min-h-0 flex-1" style={{ width: state.width, direction: state.rtl ? "rtl" : "ltr" }}>
        {() => ready() ? (
          <MobileConnectionsView {...mode} testID={state.id} connection={model} onConnected={connected}
            activeConnectionId={state.active ? primary.id : null}
            pendingAddress={directUrl}
            displayAddresses={{ desk: directUrl, spare: "https://spare.example.test" }}
            scanConnectionQr={scan ? async (options) => {
              if (scan === "waiting") {
                return new Promise((resolve) => {
                  const finish = () => resolve({ status: "cancelled" });
                  if (options?.signal?.aborted) finish();
                  else options?.signal?.addEventListener("abort", finish, { once: true });
                });
              }
              if (scan === "ok" || scan === "completing") return { status: "ok", url: directUrl };
              return { status: scan };
            } : undefined}
            forgetPushToken={async ({ id }) => probe(`forget:${id}`)()}
          />
        ) : null}
      </View>
    </View>
  );
}

export function MobileConnectionsViewFixture() {
  return <Fixture state={mobileConnectionsViewStates[0]} />;
}

export const mobileConnectionsViewFixtures = mobileConnectionsViewStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
