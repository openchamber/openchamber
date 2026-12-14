import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { EnrolmentRequest } from "../../src/ui/enrolment-request";
import {
  enrolmentAcceptedCode, enrolmentFixtureLocale, enrolmentMatchChoices, enrolmentRequestColumns, enrolmentWrongCodeKey,
} from "../../src/ui/enrolment-request.states";
import type { EnrolmentRequestState } from "../../src/ui/enrolment-request.states";
import type { EnrolmentRequestActions } from "../../src/ui/enrolment-request";
import { probe } from "../probe";

function RequestFrame({ state }: { state: EnrolmentRequestState }) {
  const { id, width, direction, scan, props, deferred } = state;
  const request = signal(props.request);
  const dismissed = signal(false);
  const busy = signal(props.busy);
  let resolveApproval: (() => void) | undefined;
  const actions: EnrolmentRequestActions = {
    onApprove: async (entry, code) => {
      probe(`approve:${entry.id}`)();
      probe(`submitted:${entry.id}:${code}`)();
      if (deferred) {
        busy.set(true);
        await new Promise<void>((resolve) => { resolveApproval = resolve; });
        busy.set(false);
      }
      return code === enrolmentAcceptedCode ? null : t(enrolmentWrongCodeKey);
    },
    onDeny: (entry) => {
      probe(`deny:${entry.id}`)();
      dismissed.set(true);
    },
    onStartMatch: (entry) => {
      probe(`match:${entry.id}`)();
      request.set({ ...entry, match: enrolmentMatchChoices });
    },
    onConfirmMatch: (entry, code) => {
      probe(`choice:${entry.id}:${code}`)();
      dismissed.set(true);
    },
    onScan: scan ? (entry) => probe(`scan:${entry.id}`)() : null,
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }} onFocusIn={probe(`focus:${id}`)}>
      {dismissed() ? null : <EnrolmentRequest testID={id} request={request()} busy={busy()} actions={actions} />}
      {deferred ? <Button testID={`${id}-resolve`} size="xs" label="Finish approval" onPress={() => resolveApproval?.()} /> : null}
    </View>
  );
}

export function EnrolmentRequestFixture() {
  const ready = signal(false);
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(enrolmentFixtureLocale).then((shown) => ready.set(shown));
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? enrolmentRequestColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <RequestFrame state={state} />)}
        </View>
      )) : null}
    </View>
  );
}
