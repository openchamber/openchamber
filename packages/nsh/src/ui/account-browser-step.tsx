import { computed, Image, Text, View } from "nsh";
import type { ViewRef } from "nsh";

import type { AccountBrowserStep as Step } from "@/hooks/useAccountBrowserStep";
import type { BrowserStepProblem, BrowserStepView } from "@/lib/account/browserLogin";

import { locale, t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { dateToLocaleTimeString } from "../lib/i18n/intl";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";

export type AccountBrowserStepProps = {
  step: Step;
  tunnel: boolean;
  qrDataUrl?: { link: string; url: string } | null;
  problemMessageKey?: AccountBrowserProblemKey;
  testID?: string;
};

type AccountBrowserProblemKey = Extract<I18nKey, `sessionAuth.account.browser.problem.${string}` | "sessionAuth.account.error.unavailable">;

const NEW_CODE: ReadonlySet<BrowserStepProblem> = new Set(["denied", "enrolment_expired", "enrolment_failed"]);
const TITLE = "text-[13.5px] leading-[20px] text-foreground";
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px] text-muted-foreground";

function CodePanel(props: {
  view: Extract<BrowserStepView, { kind: "code" }>;
  qrDataUrl?: AccountBrowserStepProps["qrDataUrl"];
  testID?: string;
}) {
  let codeBox: ViewRef | undefined;
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return () => {
    const { view } = props;
    if (view.match) {
      return (
        <View class="max-w-full items-center gap-1">
          <Text testID={partID("title")} class={`${TITLE} text-center`}>{t("sessionAuth.account.browser.matchTitle")}</Text>
          <Text testID={partID("description")} class={`${META} text-center text-muted-foreground`}>{t("sessionAuth.account.browser.matchDescription")}</Text>
          <Text
            testID={partID("match")}
            accessibilityLiveRegion="polite"
            class="text-center font-mono text-[30px] leading-[36px] text-foreground"
            style={{ letterSpacing: 3 }}
          >
            {`${view.match.slice(0, 3)} ${view.match.slice(3)}`}
          </Text>
        </View>
      );
    }

    const qr = view.link && props.qrDataUrl?.link === view.link ? props.qrDataUrl.url : null;
    const time = dateToLocaleTimeString(new Date(view.expiresAt), locale(), { hour: "2-digit", minute: "2-digit" });
    return (
      <View class="max-w-full items-center gap-2">
        <Text testID={partID("title")} class={`${TITLE} text-center`}>{t("sessionAuth.account.browser.title")}</Text>
        <Text testID={partID("description")} class={`${META} text-center text-muted-foreground`}>{t("sessionAuth.account.browser.description")}</Text>
        {qr ? (
          <View
            testID={partID("qr")}
            role="image"
            accessibilityLabel={t("sessionAuth.account.browser.qrAlt")}
            class="size-44 shrink-0 rounded-[7px] bg-white p-1"
          >
            <Image src={qr} accessibilityElementsHidden class="size-full" />
          </View>
        ) : null}
        <Text testID={partID("code-label")} class={`${MICRO} text-center`}>{t("sessionAuth.account.browser.codeLabel")}</Text>
        <View
          testID={partID("code")}
          class="max-w-full rounded-[7px] border border-interactive-border bg-surface-elevated px-3 py-1.5"
          ref={(ref) => { codeBox = ref; }}
          selectable
          onSelectionChange={({ text }) => {
            if (text && text !== view.code) codeBox?.selectAll();
          }}
        >
          <Text class="text-center font-mono text-[18px] leading-[28px] text-foreground" style={{ letterSpacing: 1.8 }}>
            {view.code}
          </Text>
        </View>
        <Text testID={partID("waiting")} class={`${MICRO} text-center`}>
          {`${t("sessionAuth.account.browser.waiting")} · ${t("sessionAuth.account.browser.expires", { time })}`}
        </Text>
      </View>
    );
  };
}

export function AccountBrowserStep(props: AccountBrowserStepProps) {
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const kind = computed(() => props.step.view?.kind);
  const visible = computed(() => kind() !== undefined && kind() !== "done");
  const codeView = () => {
    const current = props.step.view;
    return current?.kind === "code" ? <CodePanel view={current} qrDataUrl={props.qrDataUrl} testID={props.testID} /> : null;
  };
  const problemReason = () => {
    const current = props.step.view;
    return current?.kind === "problem" ? current.reason : "unknown";
  };

  return () => visible() ? (
    <View testID={props.testID} class="w-full items-center gap-3 antialiased">
      {kind() === "working" ? (
        <View testID={partID("working")} class={`max-w-full flex-row items-center gap-2 ${META} text-muted-foreground`}>
          <Image src={icons["loader-4"]} accessibilityElementsHidden class="size-4 shrink-0 animate-spin tint-current" />
          <Text class="min-w-0 shrink">{t("sessionAuth.account.browser.working")}</Text>
        </View>
      ) : null}
      {codeView()}
      {kind() === "problem" ? (
        <Text
          testID={partID(`problem-${problemReason()}`)}
          role="alert"
          accessibilityLiveRegion="assertive"
          class={`max-w-full text-center ${META} text-destructive`}
        >
          {t(props.problemMessageKey ?? "sessionAuth.account.error.unavailable")}
        </Text>
      ) : null}
      <View class="flex-row gap-2">
        {kind() === "problem" ? (
          <Button
            testID={partID("retry")}
            size="sm"
            class={FOCUS_FILL}
            onPress={props.step.retry}
            label={t(NEW_CODE.has(problemReason()) ? "sessionAuth.account.browser.newCode" : "sessionAuth.account.browser.retry")}
          />
        ) : null}
        <Button
          testID={partID("cancel")}
          size="sm"
          variant="ghost"
          class={FOCUS_FILL}
          onPress={props.step.cancel}
          label={t("sessionAuth.account.browser.cancel")}
        />
      </View>
    </View>
  ) : null;
}
