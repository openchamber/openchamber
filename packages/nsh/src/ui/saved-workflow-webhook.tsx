import { Clipboard, Image, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { SavedWorkflowWebhook as WebhookView, WebhookTrigger } from "@/lib/workflows/api";

import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { useConfirmDialog } from "./confirm-dialog";
import { icons } from "./icons";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { toast } from "./toast";
import { Tooltip, TooltipContent } from "./tooltip";

export type WebhookCopyResult = { ok: true } | { ok: false; error: string };

export type WebhookActions = {
  copyText?: (value: string) => Promise<WebhookCopyResult>;
  rotateWebhook?: (input: { directory: string; name: string }) => Promise<{ githubError?: string | null }>;
  setWebhookSecret?: (input: { directory: string; name: string; secret: string }) => Promise<void>;
  registerWebhookOnGitHub?: (input: { directory: string; name: string }) => Promise<{ repository: string }>;
  reloadSavedWorkflows?: (directory: string) => Promise<void>;
};

export type WebhookTriggerLineProps = {
  trigger: WebhookTrigger;
  webhooksReadOnly?: boolean;
  testID?: string;
};

export type WebhookWarningProps = {
  trigger: WebhookTrigger;
  webhooksReadOnly?: boolean;
  testID?: string;
};

export type SavedWorkflowWebhookProps = WebhookActions & {
  directory: string;
  name: string;
  trigger: WebhookTrigger;
  webhook: WebhookView | null | undefined;
  testID?: string;
};

const SERVICE_NAMES = new Map([
  ["github", "GitHub"],
  ["gitlab", "GitLab"],
  ["linear", "Linear"],
  ["sentry", "Sentry"],
  ["stripe", "Stripe"],
  ["standard", "Standard Webhooks"],
]);
const serviceName = (provider: string) => SERVICE_NAMES.get(provider) ?? provider;

const formatAt = (at: number) =>
  new DateTimeFormat(currentIntlLocale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

const OUTCOME_KEYS = {
  started: "workflows.panel.webhook.outcome.started",
  queued: "workflows.panel.webhook.outcome.queued",
  ping: "workflows.panel.webhook.outcome.ping",
  duplicate: "workflows.panel.webhook.outcome.duplicate",
  filtered: "workflows.panel.webhook.outcome.filtered",
  refused: "workflows.panel.webhook.outcome.refused",
  "too-large": "workflows.panel.webhook.outcome.tooLarge",
  "rate-limited": "workflows.panel.webhook.outcome.rateLimited",
  full: "workflows.panel.webhook.outcome.full",
  outdated: "workflows.panel.webhook.outcome.outdated",
  off: "workflows.panel.webhook.outcome.off",
  failed: "workflows.panel.webhook.outcome.failed",
  expired: "workflows.panel.webhook.outcome.expired",
} as const;
const isKnownOutcome = (outcome: string): outcome is keyof typeof OUTCOME_KEYS => outcome in OUTCOME_KEYS;
const GOOD_OUTCOMES = new Set(["started", "queued", "ping", "duplicate", "filtered"]);

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const readOnlyOf = (props: { trigger: WebhookTrigger; webhooksReadOnly?: boolean }) =>
  props.webhooksReadOnly === true || props.trigger.readOnly === true;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

async function clipboardCopy(value: string): Promise<WebhookCopyResult> {
  const written = await Clipboard.writeText(value);
  return written === "failed" ? { ok: false, error: t("terminalView.toast.copyFailed") } : { ok: true };
}

export function WebhookTriggerLine(props: WebhookTriggerLineProps) {
  return () => {
    const { trigger } = props;
    const events = trigger.events?.join(", ");
    const text =
      trigger.webhook === "generic"
        ? t("workflows.panel.webhook.triggerAny")
        : events
          ? t("workflows.panel.webhook.triggerEvents", { service: serviceName(trigger.webhook), events })
          : t("workflows.panel.webhook.trigger", { service: serviceName(trigger.webhook) });
    return (
      <View testID={props.testID} class={`flex-row min-w-0 items-center gap-1.5 ${MICRO} text-muted-foreground`}>
        <Image src={icons["link"]} accessibilityElementsHidden class="tint-current size-3 shrink-0" />
        <Text testID={part(props.testID, "text")} class="min-w-0 shrink truncate" tooltip={<TooltipContent>{text}</TooltipContent>}>
          {text}
        </Text>
        {readOnlyOf(props) ? (
          <>
            <Text accessibilityElementsHidden class="opacity-60">
              ·
            </Text>
            <Text testID={part(props.testID, "read-only")} class="shrink-0 text-foreground">
              {t("workflows.panel.webhook.readOnly")}
            </Text>
          </>
        ) : null}
      </View>
    );
  };
}

export function WebhookWarning(props: WebhookWarningProps) {
  return () => {
    const readOnly = readOnlyOf(props);
    const service = serviceName(props.trigger.webhook);
    const text =
      props.trigger.webhook === "generic"
        ? readOnly
          ? t("workflows.panel.webhook.warningAnyReadOnly")
          : t("workflows.panel.webhook.warningAny")
        : readOnly
          ? t("workflows.panel.webhook.warningReadOnly", { service })
          : t("workflows.panel.webhook.warning", { service });
    return (
      <View testID={props.testID} class={`flex-row min-w-0 items-start gap-1.5 ${MICRO} text-status-warning`}>
        <Image src={icons["error-warning"]} accessibilityElementsHidden class="tint-current mt-0.5 size-3 shrink-0" />
        <Text testID={part(props.testID, "text")} class="min-w-0 flex-1">
          {text}
        </Text>
      </View>
    );
  };
}

function IconAction(props: { label: string; icon: keyof typeof icons; onPress: () => void; testID?: string }) {
  return (
    <Tooltip content={<Text>{props.label}</Text>} sideOffset={6} triggerClass="shrink-0">
      <Button testID={props.testID} size="xs" variant="ghost" onPress={props.onPress} accessibilityLabel={props.label}>
        <Icon name={props.icon} accessibilityElementsHidden class="size-3.5" />
      </Button>
    </Tooltip>
  );
}

function CopyButton(props: { value: string; label: string; copyText?: WebhookActions["copyText"]; testID?: string }) {
  const copy = async () => {
    const result = await (props.copyText ?? clipboardCopy)(props.value);
    if (result.ok) toast.success(t("workflows.panel.webhook.copied"));
    else toast.error(result.error);
  };
  return <IconAction testID={props.testID} label={props.label} icon="file-copy" onPress={() => void copy()} />;
}

function Field(props: { label: string; children: JSX.Element; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row min-w-0 items-center gap-2">
      <Text class={`w-16 shrink-0 ${MICRO} text-muted-foreground`}>{props.label}</Text>
      <View class="flex-row min-w-0 flex-1 items-center gap-1">{props.children}</View>
    </View>
  );
}

function SecretField(props: { directory: string; name: string; webhook: WebhookView; service: string; actions: WebhookActions; testID?: string }) {
  const shown = signal(false);
  const draft = signal("");
  const saving = signal(false);
  const editing = signal(false);

  const save = async () => {
    const { actions, directory, name } = props;
    saving.set(true);
    try {
      await actions.setWebhookSecret?.({ directory, name, secret: draft().trim() });
      draft.set("");
      editing.set(false);
      await actions.reloadSavedWorkflows?.(directory);
    } catch (error) {
      toast.error(t("workflows.panel.webhook.secretFailed"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      saving.set(false);
    }
  };

  return () => {
    const { webhook } = props;
    const id = props.testID;
    if (webhook.secretFromService && (!webhook.secret || editing())) {
      return (
        <View testID={id} class="min-w-0 flex-col gap-1">
          <Field label={t("workflows.panel.webhook.secret")}>
            <Input
              testID={part(id, "input")}
              masked
              value={draft()}
              onChange={(next) => draft.set(next)}
              placeholder={t("workflows.panel.webhook.secretPlaceholder")}
              label={t("workflows.panel.webhook.secret")}
              class="h-6 min-w-0 flex-1"
              inputClass={`font-mono ${MICRO}`}
            />
            <Button
              testID={part(id, "save")}
              size="xs"
              variant="outline"
              disabled={saving() || draft().trim().length < 8}
              onPress={() => void save()}
              label={t("workflows.panel.webhook.secretSave")}
            />
          </Field>
          <Text testID={part(id, "hint")} class={`ps-[4.5rem] ${MICRO} text-muted-foreground`}>
            {t("workflows.panel.webhook.secretFromService", { service: props.service })}
          </Text>
        </View>
      );
    }
    const secret = webhook.secret;
    if (!secret) return null;
    const toggleLabel = shown() ? t("workflows.panel.webhook.secretHide") : t("workflows.panel.webhook.secretShow");
    return (
      <Field testID={id} label={t("workflows.panel.webhook.secret")}>
        <Text testID={part(id, "value")} class={`min-w-0 flex-1 truncate font-mono ${MICRO} text-foreground`}>
          {shown() ? secret : "•".repeat(24)}
        </Text>
        <IconAction testID={part(id, "toggle")} label={toggleLabel} icon={shown() ? "eye-off" : "eye"} onPress={() => shown.set(!shown())} />
        <CopyButton testID={part(id, "copy")} value={secret} label={t("workflows.panel.webhook.secretCopy")} copyText={props.actions.copyText} />
        {webhook.secretFromService ? (
          <IconAction testID={part(id, "replace")} label={t("workflows.panel.webhook.secretReplace")} icon="key" onPress={() => editing.set(true)} />
        ) : null}
      </Field>
    );
  };
}

function DeliveryLog(props: { log: WebhookView["log"]; testID?: string }) {
  const open = signal(false);
  return () => {
    const id = props.testID;
    if (props.log.length === 0) {
      return (
        <Text testID={id} class={`${MICRO} text-muted-foreground`}>
          {t("workflows.panel.webhook.logEmpty")}
        </Text>
      );
    }
    return (
      <View testID={id} class="min-w-0 flex-col gap-0.5">
        <View
          testID={part(id, "toggle")}
          role="button"
          accessibilityState={{ expanded: open() }}
          onPress={() => open.set(!open())}
          class={`flex-row items-center gap-1 self-start max-[1025px]:pointer-coarse:min-h-9 ${MICRO} text-muted-foreground hover:text-foreground`}
        >
          <Image src={icons["history"]} accessibilityElementsHidden class="tint-current size-3 shrink-0" />
          <Text>{t("workflows.panel.webhook.log", { count: props.log.length })}</Text>
        </View>
        {open() ? (
          <View testID={part(id, "list")} role="list" class="min-w-0 flex-col gap-0.5 ps-4">
            {props.log.map((entry, index) => {
              const label = isKnownOutcome(entry.outcome) ? t(OUTCOME_KEYS[entry.outcome]) : entry.outcome;
              const detail = [entry.event, entry.reason].filter(Boolean).join(" · ");
              const tone = GOOD_OUTCOMES.has(entry.outcome)
                ? "text-foreground"
                : entry.outcome === "failed" || entry.outcome === "refused"
                  ? "text-status-error"
                  : "text-status-warning";
              return (
                <View
                  testID={part(id, `entry-${index}`)}
                  class={`flex-row min-w-0 items-center gap-1.5 ${MICRO} text-muted-foreground`}
                  tooltip={detail ? <TooltipContent>{detail}</TooltipContent> : undefined}
                >
                  <Text class="shrink-0 tabular-nums">{formatAt(entry.at)}</Text>
                  <Text testID={part(id, `entry-${index}-outcome`)} class={cx("shrink-0", tone)}>
                    {label}
                  </Text>
                  {detail ? <Text class="min-w-0 shrink truncate">{detail}</Text> : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    );
  };
}

export function SavedWorkflowWebhook(props: SavedWorkflowWebhookProps) {
  const { confirm, dialog } = useConfirmDialog({ cancel: t("dialog.common.actions.cancel") }, part(props.testID, "confirm"));
  const busy = signal(false);

  const rotate = async (webhook: WebhookView) => {
    const { directory, name, rotateWebhook, reloadSavedWorkflows } = props;
    const confirmed = await confirm({
      title: t("workflows.panel.webhook.rotateTitle", { name }),
      message: webhook.github
        ? t("workflows.panel.webhook.rotateMessageGitHub", { repository: webhook.github })
        : t("workflows.panel.webhook.rotateMessage"),
      action: t("workflows.panel.webhook.rotateAction"),
    });
    if (!confirmed) return;
    busy.set(true);
    try {
      const result = await rotateWebhook?.({ directory, name });
      if (result?.githubError) toast.error(t("workflows.panel.webhook.githubFailed"), { description: result.githubError });
      await reloadSavedWorkflows?.(directory);
    } catch (error) {
      toast.error(t("workflows.panel.webhook.rotateFailed"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      busy.set(false);
    }
  };

  const register = async () => {
    const { directory, name, registerWebhookOnGitHub, reloadSavedWorkflows } = props;
    busy.set(true);
    try {
      const registered = await registerWebhookOnGitHub?.({ directory, name });
      if (registered) toast.success(t("workflows.panel.webhook.githubDone", { repository: registered.repository }));
      await reloadSavedWorkflows?.(directory);
    } catch (error) {
      toast.error(t("workflows.panel.webhook.githubFailed"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      busy.set(false);
    }
  };

  return () => {
    const { webhook, trigger } = props;
    const id = props.testID;
    const service = serviceName(trigger.webhook);
    if (!webhook) {
      return (
        <Text testID={id} class={`${MICRO} text-muted-foreground`}>
          {t("workflows.panel.webhook.notYet")}
        </Text>
      );
    }
    if (webhook.blocked) {
      return (
        <Text testID={id} class={`${MICRO} text-status-warning`}>
          {t("workflows.panel.webhook.blocked")}
        </Text>
      );
    }
    const relayUrl = webhook.relayUrl;
    return (
      <View testID={id} class="min-w-0 flex-col gap-1.5 rounded-md bg-tile-inset px-2.5 py-2">
        {dialog}
        {relayUrl ? (
          <Field testID={part(id, "address")} label={t("workflows.panel.webhook.address")}>
            <Text class={`min-w-0 flex-1 truncate font-mono ${MICRO} text-foreground`} tooltip={<TooltipContent>{relayUrl}</TooltipContent>}>
              {relayUrl}
            </Text>
            <CopyButton testID={part(id, "address-copy")} value={relayUrl} label={t("workflows.panel.webhook.addressCopy")} copyText={props.copyText} />
          </Field>
        ) : null}
        <Field testID={part(id, "direct")} label={relayUrl ? t("workflows.panel.webhook.direct") : t("workflows.panel.webhook.address")}>
          <Text
            class={`min-w-0 flex-1 truncate font-mono ${MICRO} text-muted-foreground`}
            tooltip={<TooltipContent>{webhook.directPath}</TooltipContent>}
          >
            {webhook.directPath}
          </Text>
          <CopyButton
            testID={part(id, "direct-copy")}
            value={webhook.directPath}
            label={t("workflows.panel.webhook.addressCopy")}
            copyText={props.copyText}
          />
        </Field>
        <Text testID={part(id, "hint")} class={`${MICRO} text-muted-foreground`}>
          {relayUrl ? t("workflows.panel.webhook.addressHint", { service }) : t("workflows.panel.webhook.noRelay")}
        </Text>
        {trigger.webhook === "generic" ? null : (
          <SecretField
            testID={part(id, "secret")}
            directory={props.directory}
            name={props.name}
            webhook={webhook}
            service={service}
            actions={props}
          />
        )}
        {webhook.relayError ? (
          <Text testID={part(id, "relay-error")} class={`${MICRO} text-status-error`}>
            {t("workflows.panel.webhook.relayError", { error: webhook.relayError })}
          </Text>
        ) : null}
        <View class="flex-row flex-wrap items-center gap-1.5">
          {trigger.webhook === "github" ? (
            <Button testID={part(id, "github")} size="xs" variant="outline" disabled={busy() || !relayUrl} onPress={() => void register()}>
              <Icon name="github" class="size-3.5" accessibilityElementsHidden />
              <Text>
                {webhook.github
                  ? t("workflows.panel.webhook.githubUpdate", { repository: webhook.github })
                  : t("workflows.panel.webhook.github")}
              </Text>
            </Button>
          ) : null}
          <Button testID={part(id, "rotate")} size="xs" variant="ghost" disabled={busy()} onPress={() => void rotate(webhook)}>
            <Icon name="refresh" class="size-3.5" accessibilityElementsHidden />
            <Text>{t("workflows.panel.webhook.rotate")}</Text>
          </Button>
        </View>
        <DeliveryLog testID={part(id, "log")} log={webhook.log} />
      </View>
    );
  };
}
