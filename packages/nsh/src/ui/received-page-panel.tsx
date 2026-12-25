import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { receivedStatusLook, takesAnswerNow } from "@/components/chat/sharePages/received/status";
import type { JsonValue } from "@/lib/opencode/model";
import type { ReceivedPage } from "@/lib/received-pages/api";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { PinPrompt } from "./pin-prompt";
import type { PinPromptProps } from "./pin-prompt";
import { ReceivedPageFrame } from "./received-page-frame";
import type { ReceivedPageFrameProps, ReceivedPageShell } from "./received-page-frame";
import { ReceivedPageSender } from "./received-page-sender";
import { rem } from "./root-size";
import { TooltipContent } from "./tooltip";

export type ReceivedPageState = {
  readonly page: ReceivedPage | null;
  readonly error: string | null;
  readonly missing: boolean;
  readonly turnedOff: boolean;
  reload: () => Promise<void>;
  accept: (page: ReceivedPage) => void;
  fail: (error: Error) => void;
};

export type ReceivedPagePanelProps = {
  receivedId: string;
  onAddedToChat?: () => void;
  canAddToChat?: boolean;
  receivedPage?: ReceivedPageState;
  refreshReceivedPage?: (receivedId: string) => Promise<ReceivedPage>;
  fetchReceivedPageDocument?: (receivedId: string) => Promise<string>;
  setReceivedPageTabTitle?: (receivedId: string, title: string | null) => void;
  addReceivedPageToChat?: (page: ReceivedPage) => void;
  frameShell?: (html: string, answer: JsonValue | null) => ReceivedPageShell;
  answerReceivedPage?: ReceivedPageFrameProps["answerReceivedPage"];
  pinPrompt?: Pick<PinPromptProps, "openReceivedPage" | "isSharingTurnedOff">;
  testID?: string;
};

const WIDE_REM = 26;

const toneOf = (color: string | undefined) => {
  if (color === "var(--status-success)") return "text-status-success";
  if (color === "var(--status-error)") return "text-status-error";
  if (color === "var(--status-warning)") return "text-status-warning";
  return "";
};

const isStatusKey = (key: string): key is Extract<I18nKey, `chat.sharedPage.status.${string}`> => key.startsWith("chat.sharedPage.status.");

const statusText = (key: string) => isStatusKey(key) ? t(key) : "";

const IDLE_PAGE: ReceivedPageState = {
  page: null,
  error: null,
  missing: false,
  turnedOff: false,
  reload: async () => undefined,
  accept: () => undefined,
  fail: () => undefined,
};

export function ReceivedPagePanel(props: ReceivedPagePanelProps) {
  const state = () => props.receivedPage ?? IDLE_PAGE;
  const document = signal<{ id: string; html: string } | null>(null);
  const documentError = signal<string | null>(null);
  const width = signal(0);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const opened = computed(() => state().page?.opened === true);

  effect(() => {
    const receivedId = props.receivedId;
    const refresh = props.refreshReceivedPage;
    if (!refresh) return;
    let live = true;
    untracked(() => {
      refresh(receivedId).then((next) => { if (live) state().accept(next); }, () => undefined);
    });
    return () => { live = false; };
  });

  effect(() => {
    const title = opened() ? state().page?.title ?? null : null;
    const receivedId = props.receivedId;
    untracked(() => props.setReceivedPageTabTitle?.(receivedId, title));
  });

  effect(() => {
    if (!opened()) return;
    const receivedId = props.receivedId;
    const fetchDocument = props.fetchReceivedPageDocument;
    let live = true;
    untracked(() => {
      documentError.set(null);
      if (!fetchDocument) {
        documentError.set(t("chat.sharedPage.panel.loadFailed"));
        return;
      }
      fetchDocument(receivedId).then(
        (html) => { if (live) document.set({ id: receivedId, html }); },
        (error) => { if (live) documentError.set(error instanceof Error ? error.message : String(error)); },
      );
    });
    return () => { live = false; };
  });

  const message = (text: JSX.Element | (() => JSX.Element)) => (
    <View class="h-full items-center justify-center p-6 text-center text-[14px] leading-[20px] text-muted-foreground">
      {text}
    </View>
  );

  const loading = () => (
    <View class="flex-row items-center">
      <Text>{t("chat.sharedPage.panel.loading")}</Text>
      <BusyDots />
    </View>
  );

  const view = computed(() => {
    const { page, turnedOff, missing } = state();
    if (turnedOff) return "off";
    if (missing) return "missing";
    if (!page) return "unread";
    return page.opened ? "open" : "closed";
  });

  const unread = () => (state().error ? (
    <View class="flex-row items-center gap-2">
      <Text>{t("chat.sharedPage.panel.loadFailed")}</Text>
      <Button testID={id("retry")} size="xs" variant="ghost" label={t("chat.sharedPage.retry")} onPress={() => { void state().reload(); }} />
    </View>
  ) : loading());

  const canOpen = computed(() => state().page?.status === "open");
  const lockedStatus = () => {
    const page = state().page;
    if (!page) return null;
    const look = receivedStatusLook(page);
    return <Text testID={id("status")} class={`text-muted-foreground ${toneOf(look.color)}`}>{statusText(look.key)}</Text>;
  };

  const closed = () => (
    <View class="max-w-sm items-center gap-3 text-center text-[14px] leading-[20px]">
      <Icon name="pages" class="size-5 text-muted-foreground" />
      {() => (canOpen()
        ? <PinPrompt {...props.pinPrompt} receivedId={props.receivedId} onPage={(next: ReceivedPage) => state().accept(next)} onFailure={(error: Error) => state().fail(error)} centered />
        : lockedStatus)}
    </View>
  );

  return () => {
    const shown = view();
    if (shown === "off") return <View testID={props.testID} class="h-full">{message(<Text>{t("chat.sharedPage.turnedOff")}</Text>)}</View>;
    if (shown === "missing") return <View testID={props.testID} class="h-full">{message(<Text>{t("chat.sharedPage.card.gone")}</Text>)}</View>;
    if (shown === "unread") return <View testID={props.testID} class="h-full">{message(unread)}</View>;
    if (shown === "closed") return <View testID={props.testID} class="h-full items-center justify-center p-6">{closed()}</View>;
    const first = untracked(() => state().page);
    if (!first) return null;
    const page = () => state().page ?? first;

    const addToChat = () => {
      props.addReceivedPageToChat?.(page());
      props.onAddedToChat?.();
    };
    return (
      <View testID={props.testID} class="h-full min-h-0" onLayout={(event) => width.set(event.bounds.size.width)}>
        {() => {
          const { via, sender } = page();
          return via === "account" && sender ? <ReceivedPageSender sender={sender} /> : null;
        }}
        <View testID={id("bar")} class="min-w-0 shrink-0 flex-row items-center gap-1.5 px-3 py-1.5 text-[13px] leading-[19.5px]">
          {() => {
            const { answer } = page();
            const look = receivedStatusLook(page());
            const status = answer ? t("chat.sharedPage.panel.answered", { summary: answer.summary }) : statusText(look.key);
            return (
              <View class={`min-w-0 flex-1 flex-row items-center gap-1.5 ${toneOf(look.color)}`}>
                <Icon name={look.icon} class="size-3.5 shrink-0" />
                <Text testID={id("status")} class="min-w-0 shrink truncate" tooltip={<TooltipContent><Text>{status}</Text></TooltipContent>}>{status}</Text>
              </View>
            );
          }}
          {() => (props.canAddToChat !== false ? (
            width() >= rem(WIDE_REM) ? (
              <Button testID={id("add")} size="xs" variant="ghost" class="shrink-0 pointer-coarse:h-9 text-muted-foreground" accessibilityLabel={t("chat.sharedPage.panel.addToChat")} onPress={addToChat}>
                <Icon name="attachment-2" class="size-3.5" />
                <Text>{t("chat.sharedPage.panel.addToChat")}</Text>
              </Button>
            ) : (
              <DropdownMenu
                align="end"
                trigger={(
                  <Button testID={id("more")} size="xs" variant="ghost" class="shrink-0 pointer-coarse:size-9 text-muted-foreground" accessibilityLabel={t("chat.sharedPage.panel.moreActions")}>
                    <Icon name="more" class="size-3.5" />
                  </Button>
                )}
              >
                <DropdownMenuItem icon="attachment-2" label={t("chat.sharedPage.panel.addToChat")} onSelect={addToChat} />
              </DropdownMenu>
            )
          ) : null)}
        </View>
        <View class="min-h-0 flex-1">
          {() => {
            const loaded = document();
            return loaded?.id === props.receivedId ? (
              <ReceivedPageFrame
                receivedId={props.receivedId}
                html={loaded.html}
                title={page().title || t("chat.sharedPage.untitled")}
                takesAnswer={takesAnswerNow(page())}
                answer={page().answer?.data ?? null}
                reviewBeforeSending={page().via === "account"}
                source={page().source}
                onAnswered={(next: ReceivedPage) => state().accept(next)}
                shell={props.frameShell?.(loaded.html, page().answer?.data ?? null)}
                answerReceivedPage={props.answerReceivedPage}
              />
            ) : message(documentError() !== null ? <Text>{documentError() ?? ""}</Text> : loading());
          }}
        </View>
      </View>
    );
  };
}
