import { cleanup, computed, effect, Image, signal, Text, View, windowSize } from "nsh";

import { scheduleUnansweredRechecks, type LastMessageState } from "@/components/chat/sessionErrorNoticeState";
import type { SessionStatus, StructuredError } from "@/lib/opencode/model";
import type { ChatWidth } from "@/stores/ui/types";
import type { ErrorNotification } from "@/sync/notification-store";
import { responseBodyOf, summarizeOpenCodeError } from "@/sync/session-error-log";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { ErrorResponseDetails } from "./error-response-details";
import { icons } from "./icons";
import { LongErrorText } from "./long-error-text";
import { chatColumnWidth, columnMaxWidth } from "./chat-column-width";
import { composerColumnPadding } from "./composer-floating-panel";

export type SessionStoredFailure = {
  outcome: "failed" | "interrupted";
  recordedError: StructuredError | null;
  parentToolError: string | null;
};

export type SessionErrorNoticeProps = {
  sessionId: string;
  directory?: string;
  latestError?: ErrorNotification | null;
  status?: SessionStatus;
  statusSnapshotReady?: boolean;
  chatWidth?: ChatWidth;
  lastMessage?: LastMessageState;
  storedFailure?: SessionStoredFailure | null;
  diagnosticDialogAvailable?: boolean;
  onShowOpenCodeStatus?: () => void | Promise<void>;
  refetchSessionMessages?: (sessionId: string, directory?: string) => Promise<void>;
  testID?: string;
};

const UNANSWERED_AFTER_MS = 5_000;
const scheduler = {
  setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => clearTimeout(handle),
};
const meta = "text-[12.5px] leading-[18px]";

export function SessionErrorNotice(props: SessionErrorNoticeProps) {
  const lastMessage = () => props.sessionId ? props.lastMessage ?? null : null;
  const isIdle = () => props.status?.type === "idle" || (props.status === undefined && props.statusSnapshotReady === true);
  const reportedError = computed(() => {
    const error = props.sessionId ? props.latestError : null;
    const last = lastMessage();
    return error && isIdle() && (!last || error.time >= last.timestamp)
      && !(last?.role === "assistant" && last.hasError)
      ? error
      : null;
  });
  const storedFailure = computed(() => {
    const failure = props.storedFailure;
    const last = lastMessage();
    if (!failure || reportedError() || !isIdle() || !last || last.hasError) return null;
    return last.role === "user" || (last.role === "assistant" && failure.recordedError) ? failure : null;
  });
  const unansweredSince = computed(() => {
    const last = lastMessage();
    return isIdle() && !reportedError() && !storedFailure() && last?.role === "user" && last.timestamp > 0
      ? last.timestamp
      : null;
  });
  const unanswered = computed(() => {
    const since = unansweredSince();
    return since === null || !props.sessionId ? null : { since, sessionId: props.sessionId, directory: props.directory };
  });
  const verified = signal<ReturnType<typeof unanswered>>(null);

  effect(() => {
    const pending = unanswered();
    const refetch = props.refetchSessionMessages;
    if (!pending || !refetch) return;
    const { since, sessionId, directory } = pending;

    let cancelRechecks: (() => void) | undefined;
    const recheck = () => {
      cancelRechecks = scheduleUnansweredRechecks(
        async () => { await refetch(sessionId, directory); },
        scheduler,
        () => verified.set(pending),
      );
    };
    const remaining = UNANSWERED_AFTER_MS - (Date.now() - since);
    const timer = remaining > 0 ? setTimeout(recheck, remaining + 50) : undefined;
    if (timer === undefined) recheck();
    cleanup(() => {
      if (timer !== undefined) clearTimeout(timer);
      cancelRechecks?.();
    });
  });

  const notice = computed(() => {
    const live = reportedError();
    const stored = storedFailure();
    const pending = unanswered();
    if (!live && !stored && (pending === null || verified() !== pending)) return null;

    const recorded = stored?.recordedError;
    const error = live?.error ?? (recorded ? summarizeOpenCodeError(recorded) : null);
    const message = error?.message ?? stored?.parentToolError ?? null;
    const fallback = message ?? t("chat.sessionError.noDetails");
    const title = live || recorded || stored?.outcome === "failed"
      ? t("chat.sessionError.title")
      : stored ? t("chat.sessionError.interrupted") : t("chat.sessionError.noReply");
    return {
      title,
      detail: error?.name ? `${error.name}: ${fallback}` : fallback,
      hasDetails: Boolean(message),
      responseBody: live?.error?.responseBody ?? responseBodyOf(recorded),
    };
  });

  const width = signal(0);
  const padding = () => composerColumnPadding(windowSize().width, width());
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <If when={notice() !== null}>
      <View class="w-full" onLayout={({ bounds }) => width.set(bounds.size.width)}>
        <View
          class="w-full self-center pt-2"
          style={{ maxWidth: columnMaxWidth(chatColumnWidth(props.chatWidth)), paddingHorizontal: padding() }}
        >
          <View
            testID={props.testID}
            role="group"
            accessibilityLiveRegion="polite"
            class="rounded-lg border border-status-error-border bg-status-error-background px-3 py-2"
          >
            <View class="flex-row items-center gap-2">
              <Image
                testID={partID("icon")}
                src={icons["error-warning"]}
                class="size-3.5 shrink-0 tint-current text-status-error"
                accessibilityElementsHidden
              />
              <Text testID={partID("title")} class={`${meta} shrink font-medium text-foreground`}>{notice()?.title}</Text>
            </View>
            <LongErrorText
              testID={partID("error")}
              text={notice()?.detail ?? ""}
              buttonMarginClass="ms-[0.875rem]"
              renderText={(text) => (
                <View testID={partID("detail")} class="mt-1 w-full ps-[1.375rem]">
                  <Text class={`${meta} break-words text-muted-foreground`}>{text.replace(/[ \t\r\n\f]+/g, " ").trim()}</Text>
                </View>
              )}
            />
            <If when={!notice()?.hasDetails && props.diagnosticDialogAvailable === true && props.onShowOpenCodeStatus !== undefined}>
              <View class="items-start ps-[1.375rem] pt-[0.09375rem]">
                <Button
                  testID={partID("status")}
                  variant="link"
                  size="xs"
                  onPress={() => { void props.onShowOpenCodeStatus?.(); }}
                  class="-ms-2 normal-case"
                  label={t("chat.sessionError.showStatus")}
                />
              </View>
            </If>
            <If when={Boolean(notice()?.responseBody)}>
              <ErrorResponseDetails body={notice()?.responseBody ?? ""} class="ps-[1.375rem]" testID={partID("response")} />
            </If>
          </View>
        </View>
      </View>
    </If>
  );
}
