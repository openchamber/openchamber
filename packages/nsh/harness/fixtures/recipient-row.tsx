import { View } from "nsh";

import { currentIntlLocale } from "../../src/lib/i18n";
import { DateTimeFormat, RelativeTimeFormat } from "../../src/lib/i18n/intl";
import { RecipientRow } from "../../src/ui/recipient-row";
import { RECIPIENT_NOW, recipientRowStates } from "../../src/ui/recipient-row.states";
import { probe } from "../probe";

const formatMoment = (at: number, now: number) => {
  const date = new Date(at);
  const sameDay = date.toDateString() === new Date(now).toDateString();
  const time = new DateTimeFormat(currentIntlLocale(), sameDay
    ? { hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
  return { time, sameDay };
};

const formatTimeLeft = (expiresAt: number, now: number) => {
  const left = expiresAt - now;
  if (left <= 0) return null;
  const format = new RelativeTimeFormat(currentIntlLocale(), { numeric: "always" });
  const hours = Math.floor(left / 3_600_000);
  if (hours >= 24) return format.format(Math.round(left / 86_400_000), "day");
  if (hours >= 1) return format.format(hours, "hour");
  return format.format(Math.max(1, Math.floor(left / 60_000)), "minute");
};

export function RecipientRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {recipientRowStates.map(({ id, width, direction, recipient, documentReady, dismissable }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <RecipientRow
            testID={id}
            sessionId="ses_share"
            callId="call_share"
            recipient={recipient}
            documentReady={documentReady}
            dismissable={dismissable}
            onGroup={probe(`${id}:onGroup`)}
            reload={probe(`${id}:reload`)}
            onTurnedOff={probe(`${id}:onTurnedOff`)}
            now={RECIPIENT_NOW}
            formatMoment={formatMoment}
            formatTimeLeft={formatTimeLeft}
            cancelSharePageRecipient={async () => {
              probe(`${id}:cancel`)();
              return null;
            }}
            dismissSharePageRecipient={async () => {
              probe(`${id}:dismiss`)();
              return null;
            }}
            resendSharePageRecipient={async () => {
              probe(`${id}:resend`)();
              return null;
            }}
          />
        </View>
      ))}
    </View>
  );
}
