import { batch, platform, signal, Text, View } from "nsh";

import type { QuotaProviderId, UsageLimitReset } from "@/types";
import type { QuotaMachine } from "@/stores/useQuotaStore";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { WorkStatusPopupRegion } from "./work-status-popup-region";

const CONFIRM_MESSAGE_KEY = {
  session: "chat.workStatus.usage.limitReset.confirm.session",
  weekly: "chat.workStatus.usage.limitReset.confirm.weekly",
  general: "chat.workStatus.usage.limitReset.confirm.general",
} as const;

const AVAILABLE_LABEL_KEY = {
  session: "chat.workStatus.usage.limitReset.session",
  weekly: "chat.workStatus.usage.limitReset.weekly",
  general: "chat.workStatus.usage.limitReset.general",
} as const;

export type LimitResetSpendResult =
  | { status: "used" }
  | { status: "failed" | "unconfirmed"; description?: string };

export type UsageLimitResetButtonProps = {
  provider: { providerId: QuotaProviderId; providerName: string };
  reset: UsageLimitReset;
  account: string;
  machine: QuotaMachine;
  onSettled: () => Promise<void>;
  isVSCode?: boolean;
  until?: string;
  spendLimitReset?: (
    providerId: QuotaProviderId,
    reset: UsageLimitReset,
    account: string,
    machine: QuotaMachine,
  ) => Promise<LimitResetSpendResult>;
  fetchProviderQuota?: (providerId: QuotaProviderId, invalidate: boolean, machine: QuotaMachine) => Promise<boolean>;
  testID?: string;
};

export function UsageLimitResetButton(props: UsageLimitResetButtonProps) {
  const confirming = signal(false);
  const pending = signal(false);
  const spendable = () => Boolean(props.reset.spendable && props.account) && !props.isVSCode;
  const available = () => props.reset.kind === "model"
    ? t("chat.workStatus.usage.limitReset.model", { model: props.reset.model ?? "" })
    : t(AVAILABLE_LABEL_KEY[props.reset.kind]);
  const count = () => `${available()}: ${props.reset.count}`;
  const useLabel = () => t("chat.workStatus.usage.limitReset.use");
  const title = () => t("chat.workStatus.usage.limitReset.confirm.title");
  const message = () => props.reset.kind === "model"
    ? t("chat.workStatus.usage.limitReset.confirm.model", { provider: props.provider.providerName, model: props.reset.model ?? "" })
    : t(CONFIRM_MESSAGE_KEY[props.reset.kind], { provider: props.provider.providerName });
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const spend = async () => {
    if (!confirming() || pending() || !spendable()) return;
    const { provider, reset, account, machine, onSettled, spendLimitReset, fetchProviderQuota } = props;
    batch(() => {
      confirming.set(false);
      pending.set(true);
    });
    let result: LimitResetSpendResult = { status: "failed" };
    try {
      if (spendLimitReset) result = await spendLimitReset(provider.providerId, reset, account, machine);
    } catch (error) {
      result = { status: "unconfirmed", description: error instanceof Error ? error.message : "" };
    }
    if (result.status === "used") toast.success(t("chat.workStatus.usage.limitReset.used"));
    else if (result.status === "unconfirmed") {
      toast.warning(t("chat.workStatus.usage.limitReset.unconfirmed"), { description: result.description });
    } else {
      toast.error(t("chat.workStatus.usage.limitReset.useFailed"), { description: result.description });
    }
    try {
      await Promise.all([fetchProviderQuota?.(provider.providerId, result.status !== "failed", machine), onSettled()]);
    } finally {
      pending.set(false);
    }
  };

  return (
    <>
      <Tooltip
        testID={id("tooltip")}
        triggerClass="self-start shrink-0"
        side="top"
        sideOffset={6}
        content={
          <View class="gap-0.5">
            {spendable() ? <Text testID={id("tooltip-use")}>{useLabel()}</Text> : null}
            <Text testID={id("tooltip-count")}>{count()}</Text>
            {props.until ? <Text testID={id("tooltip-until")}>{t("chat.workStatus.usage.limitReset.until", { date: props.until })}</Text> : null}
          </View>
        }
      >
        <Button
          testID={props.testID}
          size="icon"
          variant="ghost"
          class={`size-6 shrink-0 text-muted-foreground hover:text-foreground ${FOCUS_FILL}`}
          onPress={() => { if (spendable() && !pending()) confirming.set(true); }}
          disabled={pending() || !spendable()}
          accessibilityLabel={spendable() ? `${useLabel()}. ${count()}` : count()}
        >
          <Icon name={pending() ? "loader-4" : "restart"} class={pending() ? "size-[13px] animate-spin" : "size-[13px]"} />
        </Button>
      </Tooltip>
      {spendable() ? (
        <Dialog open={confirming()} onOpenChange={(open) => { if (!open) confirming.set(false); }}>
          <DialogContent testID={id("dialog")} class="max-w-md" boxOverlay={<WorkStatusPopupRegion class="pointer-events-none absolute inset-0" />} sheet={platform.idiom === "phone"} layerStyle={{ direction: direction() }}>
            <DialogHeader>
              <DialogTitle testID={id("title")}>{title()}</DialogTitle>
              <DialogDescription testID={id("description")}>{message()}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button testID={id("cancel")} class={FOCUS_FILL} size="sm" variant="outline" autoFocus onPress={() => confirming.set(false)} label={t("dialog.common.actions.cancel")} />
              <Button testID={id("confirm")} class={FOCUS_FILL} size="sm" onPress={() => void spend().catch(() => {})} label={t("chat.workStatus.usage.limitReset.confirm.action")} />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
