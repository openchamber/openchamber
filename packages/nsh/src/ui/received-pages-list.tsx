import { computed, Scroll, Text, View } from "nsh";
import type { JSX } from "nsh";

import { receivedStatusLook } from "@/components/chat/sharePages/received/status";
import type { ReceivedPageItem } from "@/lib/received-pages/api";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { OpenChamberBadge } from "./account-badges";
import { BusyDots } from "./busy-dots";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { rowTooltip } from "./row-tooltip";

type OpenPage = (page: ReceivedPageItem, title: string) => void;

export type ReceivedPagesListProps = {
  onOpen: OpenPage;
  captioned?: boolean;
  pages?: ReceivedPageItem[] | null;
  error?: string | null;
  turnedOff?: boolean;
  reloadReceivedPages?: () => void;
  testID?: string;
};

export type ReceivedPageRowProps = {
  page: ReceivedPageItem;
  onOpen: OpenPage;
  testID?: string;
};

const MESSAGE_TEXT = "max-w-full text-[14px] leading-5 text-muted-foreground";
const ROW_META = "w-full min-w-0 flex-row gap-1 text-[12px] leading-4";
const ROW_ICON = "size-3.5 shrink-0";

function isIconName(name: string): name is IconName {
  return Object.hasOwn(icons, name);
}

function isStatusKey(key: I18nKey): key is Extract<I18nKey, `chat.sharedPage.status.${string}`> {
  return key.startsWith("chat.sharedPage.status.");
}

export function ReceivedPagesList(props: ReceivedPagesListProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const state = computed(() => {
    const pages = props.pages ?? null;
    if (props.captioned && (props.turnedOff || !pages?.length)) return "hidden";
    if (props.turnedOff) return "off";
    if (pages === null) return props.error ? "error" : "loading";
    return pages.length ? "list" : "empty";
  });
  const message = (content: JSX.Element) => (
    <View testID={props.testID} class="h-full items-center justify-center p-6">
      {content}
    </View>
  );
  const messageText = (text: string) => <Text class={`${MESSAGE_TEXT} text-center`}>{text}</Text>;

  return () => {
    const current = state();
    if (current === "hidden") return null;
    if (current === "off") return message(messageText(t("chat.sharedPage.turnedOff")));
    if (current === "error") {
      return message(
        <View class="min-w-0 max-w-full flex-row items-center gap-2">
          <Text class={`${MESSAGE_TEXT} shrink text-center`}>{t("chat.sharedPage.list.loadFailed")}</Text>
          <Button
            testID={id("retry")}
            variant="ghost"
            size="xs"
            class={FOCUS_FILL}
            label={t("chat.sharedPage.retry")}
            onPress={() => props.reloadReceivedPages?.()}
          />
        </View>,
      );
    }
    if (current === "loading") {
      return message(
        <Text class={`${MESSAGE_TEXT} text-center`} accessibilityLabel={t("chat.sharedPage.list.loading")}>
          {t("chat.sharedPage.list.loading")}<BusyDots />
        </Text>,
      );
    }
    if (current === "empty") return message(messageText(t("chat.sharedPage.list.empty")));

    const list = (
      <Scroll
        testID={props.captioned ? id("list") : props.testID}
        role="list"
        accessibilityLabel={props.captioned ? t("chat.sharedPage.list.receivedCaption") : t("contextPanel.mode.pages")}
        focusable={false}
        class="shrink"
        contentClass="gap-0.5 p-2"
      >
        <Each of={props.pages ?? []} key={(page) => page.receivedId}>
          {(page) => <ReceivedPageRow testID={id(page().receivedId)} page={page()} onOpen={props.onOpen} />}
        </Each>
      </Scroll>
    );
    return props.captioned ? (
      <View testID={props.testID} class="shrink pt-2">
        <Text
          testID={id("caption")}
          role="header"
          accessibilityLevel={3}
          class="px-3 text-start text-[13.5px] leading-5 font-medium text-oc-group-label"
        >
          {t("chat.sharedPage.list.receivedCaption")}
        </Text>
        {list}
      </View>
    ) : list;
  };
}

export function ReceivedPageRow(props: ReceivedPageRowProps) {
  const title = () => props.page.title || t("chat.sharedPage.untitled");
  const sender = () => props.page.via === "account" ? props.page.sender : null;
  const keysChanged = () => props.page.sender?.contact === "keys-changed";
  const look = () => receivedStatusLook(props.page);
  const status = () => {
    const { key } = look();
    return isStatusKey(key) ? t(key) : "";
  };
  const accessibleName = () => {
    const account = sender();
    return [
      title(),
      account ? account.label : props.page.host,
      account ? "OpenChamber" : undefined,
      status(),
      keysChanged() ? t("chat.sharedPage.account.keysChanged") : undefined,
    ].filter(Boolean).join(" ");
  };

  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={accessibleName()}
      onPress={() => props.onOpen(props.page, title())}
      class={`w-full min-w-0 gap-0.5 rounded-[9px] px-2.5 py-2 text-start transition-colors hover:bg-interactive-hover pointer-coarse:min-h-11 ${FOCUS_FILL}`}
    >
      <View class="w-full min-w-0 flex-row items-center gap-1.5">
        <Icon name="pages" class={`${ROW_ICON} text-muted-foreground`} />
        <Text
          tooltip={rowTooltip(title())}
          style={{ writingDirection: "auto" }}
          class="min-w-0 shrink truncate text-start text-[14px] leading-5 text-foreground"
        >
          {title()}
        </Text>
      </View>
      <View class={`${ROW_META} items-center text-muted-foreground`}>
        {sender() ? (
          <>
            <Text class="min-w-0 shrink truncate" style={{ writingDirection: "auto" }}>{sender()?.label}</Text>
            <OpenChamberBadge />
          </>
        ) : <Text class="min-w-0 shrink truncate" style={{ writingDirection: "ltr" }}>{props.page.host}</Text>}
      </View>
      <View class={`${ROW_META} items-start ${look().color ? `text-[${look().color}]` : "text-muted-foreground"}`}>
        {(() => {
          const icon = look().icon;
          return isIconName(icon) ? <Icon name={icon} class={ROW_ICON} /> : null;
        })()}
        <Text class="min-w-0 shrink wrap-anywhere">{status()}</Text>
      </View>
      {keysChanged() ? (
        <View class={`${ROW_META} items-center text-status-warning`}>
          <Icon name="alert" class={ROW_ICON} />
          <Text class="min-w-0 shrink truncate">{t("chat.sharedPage.account.keysChanged")}</Text>
        </View>
      ) : null}
    </View>
  );
}
