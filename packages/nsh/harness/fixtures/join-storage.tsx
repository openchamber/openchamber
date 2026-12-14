import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { EnrolmentCodePanel, JoinStorage } from "../../src/ui/join-storage";
import { joinStorageJoinStorageStates, joinStorageStates } from "../../src/ui/join-storage.states";
import { probe } from "../probe";

export const JOIN_STORAGE_KIT = "OCRK1-ABCD-EFGH-JKLM-NPQR";

const restore = (id: string) => (kit: string) => {
  probe(`${id}:onRestore:${kit}`)();
  return Promise.resolve(kit === JOIN_STORAGE_KIT);
};

export function EnrolmentCodePanelFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {joinStorageStates.map(({ id, width, direction, qr, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <EnrolmentCodePanel
            testID={id}
            {...props}
            qr={qr}
            waitingText={
              props.enrolment.match
                ? props.enrolment.matchConfirmed
                  ? t("settings.account.storage.code.matchConfirmedWaiting")
                  : t("settings.account.storage.code.matchWaitingHere")
                : undefined
            }
            onCancel={probe(`${id}:onCancel`)}
            onMatchSeen={probe(`${id}:onMatchSeen`)}
          />
        </View>
      ))}
      {joinStorageJoinStorageStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <JoinStorage
            testID={id}
            {...props}
            onStartEnrolment={probe(`${id}:onStartEnrolment`)}
            onScan={probe(`${id}:onScan`)}
            onRestore={restore(id)}
          />
        </View>
      ))}
    </View>
  );
}
