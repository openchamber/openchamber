import { host, platform, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { ContactChoice } from "../../src/ui/contact-choice";
import {
  contactChoiceCallId,
  contactChoiceError,
  contactChoiceLocale,
  contactChoiceRefusal,
  contactChoiceSessionId,
  contactChoiceStates,
  contactChoiceToastId,
  convertedContactChoiceGroup,
} from "../../src/ui/contact-choice.states";
import { Toaster } from "../../src/ui/sonner";
import { toasterOf } from "../../src/ui/toast";
import { probe } from "../probe";

export function ContactChoiceFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(contactChoiceLocale);
  const toaster = toasterOf();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {locale() === contactChoiceLocale ? contactChoiceStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ContactChoice
            testID={state.id}
            sessionId={contactChoiceSessionId}
            callId={contactChoiceCallId}
            recipient={state.recipient}
            busy={state.initialBusy}
            convertSharePageRecipientToLink={async (sessionId, callId, recipientId) => {
              probe(`${state.id}:convert:${sessionId}:${callId}:${recipientId}`)();
              if (state.outcome === "pending") return new Promise(() => {});
              if (state.outcome === "turned-off") return { turnedOff: new Error(contactChoiceRefusal) };
              if (state.outcome === "error") throw new Error(contactChoiceError);
              return { group: convertedContactChoiceGroup(state.recipient) };
            }}
            onGroup={(group) => probe(`${state.id}:onGroup:${JSON.stringify(group)}`)()}
            onTurnedOff={(error) => probe(`${state.id}:onTurnedOff:${error?.message}`)()}
          />
        </View>
      )) : null}
      <Toaster
        closeLabel={t("dialog.common.actions.close")}
        testIDs={Object.fromEntries(toaster.shown().map(({ id }, index) => [id, index === 0 ? contactChoiceToastId : `${contactChoiceToastId}-${index}`]))}
      />
    </View>
  );
}
