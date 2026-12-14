import { Image, Text, View } from "nsh";

import type { ContextPartPayload } from "@/lib/messages/contextParts";
import { receivedStatusLook } from "@/components/chat/sharePages/received/status";
import type { ReceivedStatusLook } from "@/components/chat/sharePages/received/status";
import type { ReceivedPageState } from "@/components/chat/sharePages/received/useReceivedPage";
import type { ReceivedPageText } from "@/components/chat/sharePages/received/useReceivedPageText";

import { direction, getInlineStartSide, t } from "../lib/i18n";
import { Button } from "./button";
import { icons } from "./icons";
import type { IconName } from "./icons";

export type ReceivedPageCardProps = {
  payload: Extract<ContextPartPayload, { kind: "shared-page" }>;
  contentsOnly?: boolean;
  receivedPage?: ReceivedPageState;
  receivedPageText?: Pick<ReceivedPageText, "outline">;
  openReceivedPage?: (receivedId: string, title: string) => void;
  isVSCodeRuntime?: boolean;
  testID?: string;
};

export const RECEIVED_PAGE_CARD_CLASS = "my-1.5 min-w-0 max-w-full border-s-2 border-interactive-border ps-3";

const statusIcons: Partial<Record<ReceivedStatusLook["icon"], (typeof icons)[IconName]>> = icons;

function isStatusKey(key: ReceivedStatusLook["key"]): key is Extract<ReceivedStatusLook["key"], `chat.sharedPage.status.${string}`> {
  return key.startsWith("chat.sharedPage.status.");
}

function statusColor(color: string | undefined) {
  switch (color) {
    case "var(--status-error)": return "text-status-error";
    case "var(--status-success)": return "text-status-success";
    case "var(--status-warning)": return "text-status-warning";
    default: return "text-muted-foreground";
  }
}

export function ReceivedPageCard(props: ReceivedPageCardProps) {
  const page = () => props.receivedPage?.page;
  const title = () => page()?.title || props.payload.title || t("chat.sharedPage.chip.label", { host: props.payload.host });
  const look = () => {
    const currentPage = page();
    return currentPage ? receivedStatusLook(currentPage) : null;
  };
  const status = () => {
    if (props.receivedPage?.turnedOff) return { label: t("chat.sharedPage.turnedOff"), icon: undefined };
    if (props.receivedPage?.missing) return { label: t("chat.sharedPage.card.gone"), icon: undefined };
    if (!props.payload.receivedId) return { label: t("chat.sharedPage.status.notOpened"), icon: undefined };
    const currentLook = look();
    return currentLook && isStatusKey(currentLook.key) ? { label: t(currentLook.key), icon: statusIcons[currentLook.icon] } : null;
  };
  const outline = () => props.receivedPageText?.outline.slice(0, 4) ?? [];
  const canOpen = () => props.payload.receivedId && !props.receivedPage?.missing && !props.receivedPage?.turnedOff && !props.isVSCodeRuntime;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const contents = () => (
    <>
      <View class="min-w-0 flex-row items-center gap-1.5 text-muted-foreground">
        <Image src={icons.pages} accessibilityElementsHidden class="size-3.5 shrink-0 tint-current" />
        <Text
          testID={id("title")}
          class="min-w-0 shrink truncate text-[14px] leading-[20px] text-surface-foreground"
          style={{ writingDirection: "auto" }}
          tooltip={
            <Text
              testID={id("title-hint")}
              class="max-w-[360px] rounded bg-surface-elevated px-2 py-1 text-[12px] text-surface-elevated-foreground"
            >
              {title()}
            </Text>
          }
        >
          {title()}
        </Text>
        {canOpen() ? (
          <Button
            testID={id("open")}
            size="xs"
            variant="ghost"
            class="ms-auto shrink-0 pointer-coarse:h-9 focus-visible:bg-interactive-hover"
            label={t("chat.sharedPage.card.open")}
            onPress={() => {
              const receivedId = props.payload.receivedId;
              if (receivedId) props.openReceivedPage?.(receivedId, title());
            }}
          />
        ) : null}
      </View>
      {outline().length > 0 ? (
        <View role="list" class="mt-1 flex-col gap-0.5 text-surface-foreground">
          {outline().map((line, index) => (
            <View testID={id(`outline-${index + 1}`)} class="min-w-0 flex-row gap-2 text-[13px] leading-[19.5px]">
              <Text testID={id(`outline-${index + 1}-bullet`)} accessibilityElementsHidden class="shrink-0 text-muted-foreground">{"•"}</Text>
              <Text
                testID={id(`outline-${index + 1}-line`)}
                class="min-w-0 shrink truncate"
                style={{ writingDirection: "auto", textAlign: getInlineStartSide(direction()) }}
              >
                {line}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      {(() => {
        const currentStatus = status();
        if (!currentStatus) return <View testID={id("status")} class="mt-1" />;
        const color = statusColor(look()?.color);
        return (
          <View testID={id("status")} class={`mt-1 min-w-0 flex-row items-center gap-1 text-[12px] leading-[16px] ${color}`}>
            {currentStatus.icon ? <Image src={currentStatus.icon} accessibilityElementsHidden class="size-3.5 shrink-0 tint-current" /> : null}
            <Text class={currentStatus.icon ? "min-w-0 shrink truncate" : "min-w-0 shrink"}>{currentStatus.label}</Text>
          </View>
        );
      })()}
    </>
  );

  return () => props.contentsOnly ? contents() : (
    <View testID={props.testID} class={RECEIVED_PAGE_CARD_CLASS}>{contents()}</View>
  );
}
