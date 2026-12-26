import { cleanup, signal, Text, View } from "nsh";

import type { SharePageGroup, WaitingPage } from "@/lib/share-pages/api";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { RecipientRow } from "./recipient-row";
import { rowTooltip } from "./row-tooltip";

export type WaitingAnswersSectionProps = {
  onOpenSession: (sessionId: string) => void;
  pages?: WaitingPage[] | null;
  turnedOff?: boolean;
  reload?: () => void | Promise<void>;
  testID?: string;
};

const UI_LABEL = "text-[13.5px] leading-[20px]";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

const formatMoment = (at: number, now: number) => {
  const date = new Date(at);
  const today = sameDay(date, new Date(now));
  const time = new DateTimeFormat(currentIntlLocale(), today
    ? { hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date);
  return { time, sameDay: today };
};

function minuteClock() {
  const now = signal(Date.now());
  const timer = setInterval(() => now.set(Date.now()), 60_000);
  cleanup(() => clearInterval(timer));
  return now;
}

function WaitingPageItem(props: { page: WaitingPage; onOpenSession: (sessionId: string) => void; reload: () => void | Promise<void>; testID?: string }) {
  const now = minuteClock();
  const sessionTitle = select(useGlobalSessionsStore, (state) => state.entityById.get(props.page.sessionId)?.title ?? null);
  const title = () => props.page.title || t("chat.htmlRender.untitled");
  const sent = () => {
    const { time, sameDay: today } = formatMoment(Math.max(...props.page.recipients.map((recipient) => recipient.sentAt)), now());
    return today ? t("chat.sharePage.waiting.sentAt", { time }) : t("chat.sharePage.waiting.sentOn", { date: time });
  };
  const reload = () => void props.reload();
  return (
    <View testID={props.testID} class="min-w-0 rounded-xl bg-oc-tile px-3 py-2.5">
      <View class="min-w-0 flex-row items-center gap-2">
        <Icon name="send-plane" class="size-4 shrink-0 text-muted-foreground" />
        <View class="min-w-0 shrink" tooltip={rowTooltip(title())}>
          <Text class={`truncate text-foreground ${UI_LABEL}`}>{title()}</Text>
        </View>
        <Button
          testID={part(props.testID, "open")}
          size="sm"
          variant="ghost"
          class="ms-auto shrink-0"
          onPress={() => props.onOpenSession(props.page.sessionId)}
          label={t("chat.sharePage.waiting.openChat")}
        />
      </View>
      <View testID={part(props.testID, "meta")} class="min-w-0 flex-row items-center gap-1 text-[12px] leading-[16px] text-muted-foreground">
        {sessionTitle() ? (
          <>
            <View class="min-w-0 shrink" tooltip={rowTooltip(sessionTitle())}>
              <Text class="truncate">{sessionTitle()}</Text>
            </View>
            <Text accessibilityElementsHidden>·</Text>
          </>
        ) : null}
        <Text class="shrink-0">{sent()}</Text>
      </View>
      <View role="list" class="mt-2 gap-2">
        {props.page.recipients.map((recipient) => (
          <RecipientRow
            testID={part(props.testID, `recipient-${recipient.recipientId}`)}
            sessionId={props.page.sessionId}
            callId={props.page.callId}
            recipient={recipient}
            documentReady={props.page.documentReady}
            dismissable
            onGroup={(_group: SharePageGroup) => reload()}
            reload={props.reload}
            onTurnedOff={() => reload()}
          />
        ))}
      </View>
    </View>
  );
}

export function WaitingAnswersSection(props: WaitingAnswersSectionProps) {
  const reload = () => props.reload?.();
  return () => {
    const pages = props.pages ?? null;
    if (props.turnedOff || !pages?.length) return null;
    return (
      <View testID={props.testID} role="region" accessibilityLabel={t("chat.sharePage.waiting.caption")} class="gap-1.5 p-2">
        <Text role="header" class={`px-1 font-medium text-oc-group-label ${UI_LABEL}`}>{t("chat.sharePage.waiting.caption")}</Text>
        <View role="list" class="gap-2">
          {pages.map((page) => (
            <WaitingPageItem
              testID={part(props.testID, `page-${page.callId}`)}
              page={page}
              onOpenSession={props.onOpenSession}
              reload={reload}
            />
          ))}
        </View>
      </View>
    );
  };
}
