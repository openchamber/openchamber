import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import type { EnrolmentRequestActions, EnrolmentRequestData } from "@/components/sections/account/storage/EnrolmentRequest";
import { PhoneDeviceRequests } from "../../src/ui/phone-device-requests";
import { phoneDeviceRequestsLocale, phoneDeviceRequestsStates } from "../../src/ui/phone-device-requests.states";
import { probe } from "../probe";

type State = (typeof phoneDeviceRequestsStates)[number][number];

function Frame({ state }: { state: State }) {
  const keys = signal(state.keys);
  const remove = (id: string) => keys.set(keys()?.map((account) => ({
    ...account, pendingEnrolments: account.pendingEnrolments.filter((request) => request.id !== id),
  })));
  const actions: EnrolmentRequestActions = {
    onApprove: async ({ id }: EnrolmentRequestData, code: string) => {
      probe(`approve:${id}:${code}`)();
      return t("settings.account.storage.requests.wrongCode");
    },
    onDeny: ({ id }: EnrolmentRequestData) => {
      probe(`deny:${id}`)();
      remove(id);
    },
    onStartMatch: ({ id }: EnrolmentRequestData) => {
      probe(`match:${id}`)();
      keys.set(keys()?.map((account) => ({
        ...account,
        pendingEnrolments: account.pendingEnrolments.map((request) => request.id === id
          ? { ...request, match: { state: "waiting" } }
          : request),
      })));
    },
    onConfirmMatch: ({ id }: EnrolmentRequestData, choice: string) => {
      probe(`choice:${id}:${choice}`)();
      remove(id);
    },
    onScan: ({ id }: EnrolmentRequestData) => probe(`scan:${id}`)(),
  };

  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <PhoneDeviceRequests testID={state.id} keys={keys()} busy={state.busy} requestActions={actions} />
    </View>
  );
}

export function PhoneDeviceRequestsFixture() {
  const ready = signal(false);
  void showLocale(phoneDeviceRequestsLocale).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      <If when={ready()}>
        {phoneDeviceRequestsStates.map((column) => (
          <View class="items-start gap-3">
            {column.map((state) => <Frame state={state} />)}
          </View>
        ))}
      </If>
    </View>
  );
}
