import { cleanup, computed, effect, signal, Text } from "nsh";

import type { MessageSearchServerStatus } from "@/lib/messageSearch";

import { currentIntlLocale, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import {
  SETTINGS_HELPER_CLASS,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsInset,
  SettingsSection,
} from "./settings-section";

export type MessageSearchSettingsProps = {
  messageSearchEnabled?: boolean;
  setMessageSearchEnabled?: (enabled: boolean) => void;
  readMessageSearchStatus?: (signal: AbortSignal) => Promise<MessageSearchServerStatus>;
  deleteMessageSearchIndex?: () => Promise<MessageSearchServerStatus>;
  working?: boolean;
  testID?: string;
};

const STATUS_POLL_MS = 2_000;

type StatusView =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; status: MessageSearchServerStatus };

function isSettled(status: MessageSearchServerStatus, enabled: boolean): boolean {
  if (status.state === "unsupported" || status.state === "failed") return true;
  if (!enabled) return status.state === "off";
  return status.state === "on" && status.index?.backfill.state !== "running";
}

function formatSize(bytes: number): string {
  const megabytes = bytes / 1_000_000;
  return new NumberFormat(currentIntlLocale(), {
    style: "unit",
    unit: "megabyte",
    maximumFractionDigits: megabytes < 10 ? 1 : 0,
  }).format(megabytes);
}

function formatStatus(view: StatusView, enabled: boolean): string {
  if (view.kind === "error") return t("settings.openchamber.messageSearch.status.error");
  if (view.kind === "ready") {
    const { state, sizeBytes, index } = view.status;
    if (state === "unsupported") return t("settings.openchamber.messageSearch.status.unsupported");
    if (!enabled) {
      return sizeBytes > 0
        ? t("settings.openchamber.messageSearch.status.offWithFile", { size: formatSize(sizeBytes) })
        : t("settings.openchamber.messageSearch.status.off");
    }
    if (state === "failed") return t("settings.openchamber.messageSearch.status.failed");
    if (state === "on" && index) {
      const size = formatSize(sizeBytes);
      if (index.backfill.state === "running") {
        return t("settings.openchamber.messageSearch.status.indexing", {
          done: index.backfill.done,
          total: index.backfill.total,
          size,
        });
      }
      return t("settings.openchamber.messageSearch.status.ready", {
        sessions: index.sessions,
        messages: index.messages,
        size,
      });
    }
  }
  return t("settings.openchamber.messageSearch.status.loading");
}

export function MessageSearchSettings(props: MessageSearchSettingsProps = {}) {
  const view = signal<StatusView>({ kind: "loading" });
  const deleting = signal(false);
  const enabled = () => props.messageSearchEnabled ?? false;
  const working = () => deleting() || props.working === true;
  const status = computed(() => {
    const current = view();
    return current.kind === "ready" ? current.status : null;
  });
  const statusText = computed(() => formatStatus(view(), enabled()));
  const actionDisabled = () => {
    if (working()) return true;
    const current = status();
    return enabled()
      ? current?.state !== "on" && current?.state !== "failed"
      : !current || current.state === "on" || current.sizeBytes === 0;
  };
  const actionLabel = () => working()
    ? t("settings.openchamber.messageSearch.actions.working")
    : enabled()
      ? t("settings.openchamber.messageSearch.actions.rebuild")
      : t("settings.openchamber.messageSearch.actions.delete");
  const enabledLabel = () => t("settings.openchamber.messageSearch.field.enabled");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  effect(() => {
    const read = props.readMessageSearchStatus;
    const searchEnabled = enabled();
    if (!read) {
      view.set({ kind: "loading" });
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const next = await read(controller.signal);
        if (controller.signal.aborted) return;
        view.set({ kind: "ready", status: next });
        if (!isSettled(next, searchEnabled)) timer = setTimeout(poll, STATUS_POLL_MS);
      } catch {
        if (!controller.signal.aborted) view.set({ kind: "error" });
      }
    };
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  });

  let mounted = true;
  cleanup(() => { mounted = false; });

  const handleDelete = async () => {
    const remove = props.deleteMessageSearchIndex;
    if (!remove || actionDisabled()) return;
    deleting.set(true);
    try {
      const next = await remove();
      if (mounted) view.set({ kind: "ready", status: next });
    } catch {
      if (mounted) view.set({ kind: "error" });
    } finally {
      if (mounted) deleting.set(false);
    }
  };

  return (
    <SettingsSection title={t("settings.openchamber.messageSearch.title")} settingsItem="chat.message-search">
      <SettingsCheckboxRow
        testID={id("row")}
        controlTestID={id("checkbox")}
        infoTestID={id("info")}
        infoPopupTestID={id("hint")}
        settingsItem="chat.message-search-enabled"
        checked={enabled()}
        onChange={(checked: boolean) => {
          if (status()?.state !== "unsupported") props.setMessageSearchEnabled?.(checked);
        }}
        disabled={status()?.state === "unsupported"}
        label={enabledLabel()}
        ariaLabel={enabledLabel()}
        info={t("settings.openchamber.messageSearch.field.enabledInfo")}
      />
      <SettingsInset>
        <SettingsFieldRow label={t("settings.openchamber.messageSearch.field.index")}>
          <Button
            testID={id("action")}
            variant="outline"
            size="xs"
            accessibilityLabel={actionLabel()}
            onPress={handleDelete}
            disabled={actionDisabled()}
          >
            <Text class="font-normal">{actionLabel()}</Text>
          </Button>
        </SettingsFieldRow>
        <Text testID={id("status")} class={SETTINGS_HELPER_CLASS} accessibilityLiveRegion="polite">
          {statusText()}
        </Text>
      </SettingsInset>
    </SettingsSection>
  );
}
