import { Image, signal, Text, View } from "nsh";
import { useQrDataUrl } from "@/hooks/useQrDataUrl";
import type { AccountKeys } from "@/lib/account/storage";

import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { Input } from "./input/input";
import { SETTINGS_HELPER_CLASS, SettingsGroupTitle } from "./settings-section";
import { locale, t } from "../lib/i18n";
import { dateToLocaleTimeString } from "../lib/i18n/intl";
import { useHook } from "../state/hooks/use-hook";

type Enrolment = NonNullable<AccountKeys["enrolment"]>;

export type EnrolmentCodePanelProps = {
  enrolment: Enrolment;
  busy: boolean;
  onCancel: () => void;
  onMatchSeen: () => void;
  qr?: string | null;
  testID?: string;
};

export type JoinStorageProps = {
  keys: AccountKeys;
  busy: boolean;
  canScan: boolean;
  onStartEnrolment: () => void;
  onScan: () => void;
  onRestore: (kit: string) => Promise<boolean>;
  testID?: string;
};

const endedMessage = (reason: AccountKeys["enrolmentEnded"]) => {
  switch (reason) {
    case "denied":
      return t("settings.account.storage.join.denied");
    case "expired":
      return t("settings.account.storage.join.expired");
    case "failed":
      return t("settings.account.storage.join.failed");
    case "gone":
      return t("settings.account.storage.join.gone");
    default:
      return null;
  }
};

const groupedMatch = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

function MatchBlock(props: { match: string; enrolment: Enrolment; busy: boolean; onMatchSeen: () => void; testID?: string }) {
  return (
    <View class="items-start gap-1">
      <SettingsGroupTitle testID={part(props.testID, "title")}>{t("settings.account.storage.code.matchTitle")}</SettingsGroupTitle>
      <Text testID={part(props.testID, "description")} class={META}>
        {t("settings.account.storage.code.matchDescription")}
      </Text>
      <Text
        testID={part(props.testID, "match")}
        accessibilityLiveRegion="polite"
        class="font-mono text-[30px] leading-[36px] tracking-widest text-foreground"
      >
        {groupedMatch(props.match)}
      </Text>
      <If when={!props.enrolment.matchConfirmed}>
        <Button
          testID={part(props.testID, "match-seen")}
          size="sm"
          disabled={props.busy}
          onPress={props.onMatchSeen}
          label={t("settings.account.storage.code.matchSeen")}
        />
      </If>
    </View>
  );
}

function CodeBlock(props: { enrolment: Enrolment; qr: string | null; testID?: string }) {
  const typed = signal(false);
  return (
    <View class="items-start gap-2">
      <View class="self-stretch gap-1">
        <SettingsGroupTitle testID={part(props.testID, "title")}>{t("settings.account.storage.code.title")}</SettingsGroupTitle>
        <Text testID={part(props.testID, "description")} class={META}>
          {t("settings.account.storage.code.description")}
        </Text>
      </View>
      {props.qr ? (
        <View
          testID={part(props.testID, "qr")}
          role="image"
          accessibilityLabel={t("settings.account.storage.code.qrAlt")}
          class="size-44 rounded-md bg-white p-1"
        >
          <Image src={props.qr} accessibilityElementsHidden class="size-full" />
        </View>
      ) : null}
      {props.enrolment.check ? (
        <Text testID={part(props.testID, "check")} class={META}>
          {t("settings.account.storage.code.check", { code: groupedMatch(props.enrolment.check) })}
        </Text>
      ) : null}
      {typed() ? (
        <View testID={part(props.testID, "code")} class="rounded-md border border-interactive-border bg-surface-elevated px-3 py-1.5">
          <Text class="font-mono text-[20px] leading-[28px] tracking-widest text-foreground">{props.enrolment.code}</Text>
        </View>
      ) : (
        <Button
          testID={part(props.testID, "show-typed")}
          size="xs"
          variant="ghost"
          class="mt-[0.09375rem] px-0 max-[1025px]:pointer-coarse:mt-0"
          onPress={() => typed.set(true)}
          label={t("settings.account.storage.code.showTyped")}
        />
      )}
    </View>
  );
}

export function EnrolmentCodePanel(props: EnrolmentCodePanelProps) {
  const time = () => dateToLocaleTimeString(props.enrolment.expiresAt, locale(), { hour: "2-digit", minute: "2-digit" });
  const waiting = () => {
    if (!props.enrolment.match) return t("settings.account.storage.code.waiting");
    return props.enrolment.matchConfirmed ? t("settings.account.storage.code.matchConfirmedWaiting") : t("settings.account.storage.code.matchWaitingHere");
  };
  const qr = useHook(() => useQrDataUrl(props.enrolment.link ?? null));
  return (
    <View testID={props.testID} class="gap-3 rounded-md bg-tile-inset p-3">
      <If when={props.enrolment.match} else={<CodeBlock testID={props.testID} enrolment={props.enrolment} qr={props.qr ?? qr()} />}>
        {(match) => (
          <MatchBlock
            testID={props.testID}
            match={match()}
            enrolment={props.enrolment}
            busy={props.busy}
            onMatchSeen={props.onMatchSeen}
          />
        )}
      </If>
      <View class="flex-row flex-wrap items-center justify-between gap-2">
        <Text testID={part(props.testID, "waiting")} class="max-w-full text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          {waiting()}
          <BusyDots />
          {` ${t("settings.account.storage.code.expires", { time: time() })}`}
        </Text>
        <Button
          testID={part(props.testID, "cancel")}
          size="sm"
          variant="ghost"
          disabled={props.busy}
          onPress={props.onCancel}
          label={t("settings.common.actions.cancel")}
        />
      </View>
    </View>
  );
}

const KIT_MIN_LENGTH = 20;

export function JoinStorage(props: JoinStorageProps) {
  const withKit = signal(false);
  const kit = signal("");
  const cannotRestore = () => props.busy || kit().trim().length < KIT_MIN_LENGTH;
  const restore = () => {
    if (cannotRestore()) return;
    void props.onRestore(kit().trim()).then((done) => {
      if (done) kit.set("");
    });
  };
  return (
    <View testID={props.testID} class="gap-3">
      <Text testID={part(props.testID, "description")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">
        {t("settings.account.storage.join.description")}
      </Text>
      <View class="flex-row flex-wrap gap-2">
        <Button
          testID={part(props.testID, "with-code")}
          size="sm"
          disabled={props.busy}
          onPress={props.onStartEnrolment}
          label={t("settings.account.storage.join.withCode")}
        />
        {props.canScan ? (
          <Button
            testID={part(props.testID, "scan")}
            size="sm"
            variant="outline"
            disabled={props.busy}
            onPress={props.onScan}
            label={t("settings.account.storage.join.scan")}
          />
        ) : null}
        <Button
          testID={part(props.testID, "with-kit")}
          size="sm"
          variant="outline"
          pressed={withKit()}
          disabled={props.busy}
          onPress={() => withKit.set(!withKit())}
          label={t("settings.account.storage.join.withKit")}
        />
      </View>
      {withKit() ? (
        <View>
          <Text testID={part(props.testID, "kit-label")} class={`pt-[0.28125rem] pb-[0.09375rem] ${META}`}>
            {t("settings.account.storage.join.kitLabel")}
          </Text>
          <View class="flex-row flex-wrap items-center gap-2">
            <Input
              testID={part(props.testID, "kit")}
              value={kit()}
              onChange={(next) => kit.set(next)}
              onSubmit={restore}
              label={t("settings.account.storage.join.kitLabel")}
              placeholder={t("settings.account.storage.join.kitPlaceholder")}
              class="w-[26rem] max-w-full"
              inputClass="font-mono uppercase"
            />
            <Button
              testID={part(props.testID, "restore")}
              size="sm"
              disabled={cannotRestore()}
              onPress={restore}
              label={t("settings.account.storage.join.restore")}
            />
          </View>
        </View>
      ) : null}
      {endedMessage(props.keys.enrolmentEnded) ? (
        <Text testID={part(props.testID, "ended")} class={SETTINGS_HELPER_CLASS}>
          {endedMessage(props.keys.enrolmentEnded)}
        </Text>
      ) : (
        <View testID={part(props.testID, "ended")} class="h-4" />
      )}
    </View>
  );
}
