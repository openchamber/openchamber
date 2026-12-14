import { computed, resource, Text, View } from "nsh";
import type { LinkPrompt as ReactLinkPrompt } from "@/components/sections/account/storage/LinkPrompt";
import type { AccountKeys } from "@/lib/account/storage";

import { t } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";

type AccountLink = Parameters<typeof ReactLinkPrompt>[0]["link"];

type EnrolmentLinkCheck =
  | { state: "loading" | "wrong" | "failed" }
  | { state: "shown"; code: string };

type CheckedLink = {
  link: Extract<AccountLink, { type: "add-device" }>;
  result: EnrolmentLinkCheck | null;
};

export type LinkPromptProps = {
  link: AccountLink;
  keys: AccountKeys;
  busy: boolean;
  checkCode: (enrolmentId: string, code: string) => Promise<string | null>;
  onConfirm: (link: AccountLink) => void;
  onDismiss: () => void;
  check?: CheckedLink | null;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";

export function LinkPrompt(props: LinkPromptProps) {
  const otherAccount = () => props.link.accountId !== props.keys.accountId;
  const request = computed(() => {
    const link = props.link;
    return link.type === "add-device" ? props.keys.pendingEnrolments.find((entry) => entry.id === link.enrolmentId) : undefined;
  });
  const missing = () => props.link.type === "add-device" && !request();
  const device = () => request()?.deviceName ?? t("settings.account.storage.requests.unnamed");
  const enrolmentId = computed(() => {
    const link = props.link;
    return link.type === "add-device" && !otherAccount() && request() ? link.enrolmentId : null;
  });
  const linkCode = computed(() => props.link.code);
  const source = computed(() => {
    const id = enrolmentId();
    return id && props.check === undefined ? { id, code: linkCode(), checkCode: props.checkCode } : null;
  });
  const result = resource(source, ({ id, code, checkCode }) => checkCode(id, code));
  const check = computed<EnrolmentLinkCheck | null>(() => {
    const id = enrolmentId();
    if (!id) return null;
    const supplied = props.check;
    if (supplied !== undefined) {
      return supplied?.link.enrolmentId === id &&
        supplied.link.accountId === props.link.accountId &&
        supplied.link.code === linkCode() ? supplied.result : null;
    }
    if (result.state() === "errored") return { state: "failed" };
    if (result.state() !== "ready") return { state: "loading" };
    const code = result();
    return code ? { state: "shown", code } : { state: "wrong" };
  });
  const question = () => {
    if (otherAccount()) return t("settings.account.storage.scan.otherAccount");
    if (missing()) return t("settings.account.storage.scan.noRequest");
    if (props.link.type === "join-account") return t("settings.account.storage.link.join");
    return t("settings.account.storage.requests.ask", { device: device() });
  };
  const blocked = () => otherAccount() || missing() || (props.link.type === "add-device" && check()?.state !== "shown");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class="gap-2 rounded-[7px] bg-status-info-background p-3">
      <Text testID={id("question")} class="text-[13.5px] leading-[20px] text-foreground">{question()}</Text>
      {() => {
        const status = check();
        if (status?.state === "loading") {
          return <Text testID={id("status")} class={`${META} text-muted-foreground`} accessibilityElementsHidden><BusyDots /></Text>;
        }
        if (status?.state === "shown") {
          return (
            <Text testID={id("status")} class={`${META} text-foreground`}>
              {t("settings.account.storage.link.check", { device: device(), code: `${status.code.slice(0, 3)} ${status.code.slice(3)}` })}
            </Text>
          );
        }
        if (status?.state === "wrong") return <Text testID={id("status")} class={`${META} text-status-error`}>{t("settings.account.storage.link.wrongCode")}</Text>;
        if (status?.state === "failed") return <Text testID={id("status")} class={`${META} text-status-error`}>{t("settings.account.storage.toast.unreachable")}</Text>;
        return null;
      }}
      <View class="flex-row flex-wrap gap-2">
        {!blocked() ? (
          <Button
            testID={id("confirm")}
            size="sm"
            class={FOCUS_FILL}
            disabled={props.busy}
            onPress={() => {
              if (!props.busy && !blocked()) props.onConfirm(props.link);
            }}
            label={props.link.type === "join-account" ? t("settings.account.storage.join.withCode") : t("settings.account.storage.requests.approve")}
          />
        ) : null}
        <Button
          testID={id("cancel")}
          size="sm"
          variant="ghost"
          class={FOCUS_FILL}
          disabled={props.busy}
          onPress={() => {
            if (!props.busy) props.onDismiss();
          }}
          label={t("settings.common.actions.cancel")}
        />
      </View>
    </View>
  );
}
