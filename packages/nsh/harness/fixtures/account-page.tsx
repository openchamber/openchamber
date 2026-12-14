import { cleanup, signal, Text, View } from "nsh";
import type { AccountStorageBackend } from "@/lib/account/storage";
import type { AccountStatus } from "@/lib/account/status";
import { useUIStore } from "@/stores/useUIStore";

import { probe } from "../probe";
import { applyLocale, locale, showLocale, t } from "../../src/lib/i18n";
import { AccountPage, type AccountPageProps } from "../../src/ui/account-page";
import { accountKeys, accountPageStates, flow, pixel, syncStatus, type AccountCase } from "../../src/ui/account-page.states";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";

const readKeys = async () => ({ accounts: accountKeys });
const unsupported = async () => { throw new Error("This storage operation is outside the Account page fixture"); };
const fixtureStorage: AccountStorageBackend = {
  kind: "server",
  keys: readKeys,
  refreshKeys: readKeys,
  syncStatus: async () => syncStatus,
  subscribe: () => () => {},
  beginSetup: unsupported,
  beginNewKit: unsupported,
  draft: unsupported,
  discardDraft: unsupported,
  confirmDraft: unsupported,
  startEnrolment: unsupported,
  confirmMatchSeen: unsupported,
  openInvitation: unsupported,
  closeInvitation: unsupported,
  startMatch: unsupported,
  confirmMatch: unsupported,
  cancelEnrolment: unsupported,
  approve: unsupported,
  checkCode: unsupported,
  deny: unsupported,
  restore: unsupported,
  rejoin: unsupported,
  setKind: unsupported,
  chooseFirstSync: unsupported,
  confirmDeletes: unsupported,
  exportArchive: unsupported,
  syncNow: unsupported,
  setRetired: unsupported,
  planConflict: unsupported,
  resolvePlan: unsupported,
};

function Fixture({ state }: { state: AccountCase }) {
  const status = signal<AccountStatus | null>(state.status);
  const ready = signal(state.variant !== "translated");
  if (state.variant === "translated") {
    const previous = locale();
    let active = true;
    void showLocale("ar").then((ok) => { if (active) ready.set(ok); });
    cleanup(() => {
      active = false;
      applyLocale(previous);
    });
  }
  const previous = useUIStore.getState().setSettingsPage;
  useUIStore.setState({ setSettingsPage: (page) => { probe(`settings:${page}`)(); } });
  cleanup(() => useUIStore.setState({ setSettingsPage: previous }));
  const actions: NonNullable<AccountPageProps["actions"]> = {
    refresh: async () => probe("refresh")(),
    startSignIn: async () => {
      probe("signin")();
      if (state.variant === "starting") return new Promise(() => {});
      const current = status();
      if (current?.available) status.set({ ...current, signIn: flow });
      return { ok: true, value: flow };
    },
    cancelSignIn: async () => {
      probe("cancel-flow")();
      if (state.variant === "cancelling") return new Promise(() => {});
      const current = status();
      if (current?.available) status.set({ ...current, signIn: null });
      return { ok: true, value: undefined };
    },
    signOut: async (id) => {
      probe(`signout:${id}`)();
      if (state.variant === "signing-out") return new Promise(() => {});
      const current = status();
      if (current?.available) status.set({ ...current, accounts: current.accounts.filter((account) => account.id !== id) });
      return { ok: true, value: { revoked: state.variant !== "offline" } };
    },
  };
  return (
    <View testID="fixture" class="min-h-0 flex-1 items-start bg-background p-4">
      <View testID={`${state.id}-frame`} class="min-h-0 flex-1" style={{ width: state.width, direction: state.variant === "translated" ? "rtl" : "ltr" }}>
        {() => ready() ? <AccountPage
          testID={state.id}
          status={status()}
          loadFailed={state.variant === "failure"}
          actions={actions}
          phone={state.variant === "phone"}
          avatarSource={(account) => account.hasAvatar ? `data:image/png;base64,${pixel}` : null}
          openExternal={(url) => probe(`open:${url}`)()}
          storage={{ keys: accountKeys, sync: syncStatus, backend: fixtureStorage, loadFailed: false, reload: async () => {}, apply: () => {} }}
          phoneNotifications={state.variant === "phone" ? (
            <View class="flex-row items-center justify-between gap-3">
              <Text class="min-w-0 shrink text-[12.5px] leading-[18px] text-muted-foreground">{t("settings.account.notifications.off")}</Text>
              <Button size="sm" variant="ghost" label={t("settings.account.notifications.turnOn")} onPress={probe("turn-on-notifications")} />
            </View>
          ) : undefined}
        /> : null}
      </View>
      <Toaster />
    </View>
  );
}

export function AccountPageFixture() {
  return <Fixture state={accountPageStates[0]} />;
}

export const accountPageFixtures = accountPageStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
