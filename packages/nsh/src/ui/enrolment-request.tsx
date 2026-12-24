import { batch, signal, Text, View } from "nsh";
import type { AccountKeys } from "@/lib/account/storage";

import { t } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Input } from "./input/input";

export type EnrolmentRequestData = AccountKeys["pendingEnrolments"][number];

export type EnrolmentRequestActions = {
  onApprove: (request: EnrolmentRequestData, code: string) => Promise<string | null>;
  onDeny: (request: EnrolmentRequestData) => void;
  onStartMatch: (request: EnrolmentRequestData) => void;
  onConfirmMatch: (request: EnrolmentRequestData, code: string) => void;
  onScan: ((request: EnrolmentRequestData) => void) | null;
};

export type EnrolmentRequestProps = {
  request: EnrolmentRequestData;
  busy: boolean;
  actions: EnrolmentRequestActions;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
const CODE_LIMIT = 16;

const grouped = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

export function EnrolmentRequest(props: EnrolmentRequestProps) {
  const code = signal("");
  const error = signal<string | null>(null);
  const name = () => props.request.deviceName ?? t("settings.account.storage.requests.unnamed");
  const match = () => props.request.match ?? null;
  const choices = () => {
    const current = match();
    return current?.state === "choose" ? current.choices : null;
  };
  const codeLabel = () => t("settings.account.storage.requests.codeLabel", { device: name() });
  const waiting = () => t("settings.account.storage.requests.matchWaiting", { device: name() });
  const approveDisabled = () => props.busy || code().replace(/[\s-]/g, "").length !== 12;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const changeCode = (next: string) => {
    if (next.length <= CODE_LIMIT || next.startsWith(code())) code.set(next.slice(0, CODE_LIMIT));
  };

  const approve = () => {
    if (approveDisabled()) return;
    void props.actions.onApprove(props.request, code()).then((problem) => {
      batch(() => {
        error.set(problem);
        if (!problem) code.set("");
      });
    });
  };

  return (
    <View testID={props.testID} class="gap-2 rounded-[7px] bg-surface-elevated p-3 antialiased">
      <Text testID={id("title")} class="text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-surface-elevated-foreground">
        {t("settings.account.storage.requests.ask", { device: name() })}
      </Text>
      <If when={choices() !== null}>
        <View class="gap-1.5">
          <Text testID={id("status")} class={META}>
            {t("settings.account.storage.requests.matchPick", { device: name() })}
          </Text>
          <View class="flex-row flex-wrap gap-2">
            <Each of={choices() ?? []} key={(choice: string) => choice}>
              {(choice, index) => (
                <Button
                  testID={id(`choice-${index()}`)}
                  size="sm"
                  variant="outline"
                  class={`font-mono tracking-widest ${FOCUS_FILL}`}
                  disabled={props.busy}
                  onPress={() => props.actions.onConfirmMatch(props.request, choice())}
                  label={grouped(choice())}
                />
              )}
            </Each>
            <Button
              testID={id("none")}
              size="sm"
              variant="ghost"
              class={FOCUS_FILL}
              disabled={props.busy}
              onPress={() => props.actions.onDeny(props.request)}
              label={t("settings.account.storage.requests.matchNone")}
            />
          </View>
        </View>
      </If>
      <If when={choices() === null}>
        <If when={match()?.state === "waiting"}>
          <Text testID={id("status")} class={META} accessibilityLabel={waiting()}>
            {waiting()}<BusyDots />
          </Text>
        </If>
        <If when={match() !== null && match()?.state !== "waiting"}>
          <Text testID={id("status")} class={META}>
            {t(match()?.state === "lost"
              ? "settings.account.storage.requests.matchLost"
              : "settings.account.storage.requests.matchElsewhere")}
          </Text>
        </If>
        <View>
          <Text class="text-[16px] leading-[24px]">
            <Text class={META}>{codeLabel()}</Text>
          </Text>
          <View class="flex-row flex-wrap items-center gap-2">
            <Input
              testID={id("code")}
              label={codeLabel()}
              value={code()}
              onChange={changeCode}
              onSubmit={approve}
              placeholder="XXXX-XXXX-XXXX"
              class="w-44"
              inputClass="font-mono uppercase tracking-wider"
            />
            <Button
              testID={id("approve")}
              size="sm"
              class={FOCUS_FILL}
              disabled={approveDisabled()}
              onPress={approve}
              label={t("settings.account.storage.requests.approve")}
            />
            <If when={props.actions.onScan !== null}>
              <Button
                testID={id("scan")}
                size="sm"
                variant="outline"
                class={FOCUS_FILL}
                disabled={props.busy}
                onPress={() => props.actions.onScan?.(props.request)}
                label={t("settings.account.storage.requests.scan")}
              />
            </If>
            <If when={match() === null}>
              <Button
                testID={id("match")}
                size="sm"
                variant="ghost"
                class={FOCUS_FILL}
                disabled={props.busy}
                onPress={() => props.actions.onStartMatch(props.request)}
                label={t("settings.account.storage.requests.match")}
              />
            </If>
            <Button
              testID={id("deny")}
              size="sm"
              variant="ghost"
              class={FOCUS_FILL}
              disabled={props.busy}
              onPress={() => props.actions.onDeny(props.request)}
              label={t("settings.account.storage.requests.deny")}
            />
          </View>
          <View class="mt-1 min-h-4">
            {error() ? (
              <Text testID={id("error")} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
                {error()}
              </Text>
            ) : null}
          </View>
        </View>
      </If>
    </View>
  );
}
