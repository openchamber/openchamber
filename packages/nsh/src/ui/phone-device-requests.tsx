import { Text, View } from "nsh";

import type { AccountStorageView } from "@/hooks/useAccountStorage";

import { t } from "../lib/i18n";
import { EnrolmentRequest } from "./enrolment-request";
import type { EnrolmentRequestActions } from "./enrolment-request";

export type PhoneDeviceRequestsProps = {
  keys?: AccountStorageView["keys"];
  busy?: boolean;
  requestActions?: EnrolmentRequestActions;
  testID?: string;
};

const inactiveActions: EnrolmentRequestActions = {
  onApprove: async () => null,
  onDeny: () => undefined,
  onStartMatch: () => undefined,
  onConfirmMatch: () => undefined,
  onScan: null,
};

export function PhoneDeviceRequests(props: PhoneDeviceRequestsProps) {
  const selected = () => props.keys?.find((entry) => entry.keys === "ready" && entry.pendingEnrolments.length > 0);

  return (
    <If when={selected() !== undefined}>
      <View testID={props.testID} class="gap-2">
        <Text class="text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
          {t("settings.account.storage.requests.title")}
        </Text>
        <Each of={selected()?.pendingEnrolments} key={(request) => request.id}>
          {(request) => (
            <EnrolmentRequest
              testID={props.testID ? `${props.testID}-${request().id}` : undefined}
              request={request()}
              busy={props.busy ?? false}
              actions={props.requestActions ?? inactiveActions}
            />
          )}
        </Each>
      </View>
    </If>
  );
}
