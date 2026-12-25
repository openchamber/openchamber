import { context, Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { ChatExternalLink } from "./chat-external-link";
import { Icon } from "./icon";
import type { IconName } from "./icons";
import { TOOL_SURFACE_META_TEXT } from "./tool-row-text";
import { TooltipContent } from "./tooltip";

export type WarningProps = {
  text: string | undefined;
  testID?: string;
};

export function Warning(props: WarningProps) {
  return () =>
    props.text ? (
      <Text testID={props.testID} class={`break-words ${TOOL_SURFACE_META_TEXT} text-status-warning`}>
        {props.text}
      </Text>
    ) : null;
}

export type FieldProps = {
  label: string;
  children: JSX.Element;
  testID?: string;
};

export function Field(props: FieldProps) {
  return () => (
    <View testID={props.testID} class={`min-w-0 flex-row items-baseline gap-3 ${TOOL_SURFACE_META_TEXT}`}>
      <Text class="w-24 shrink-0 text-muted-foreground">{props.label}</Text>
      <Text class="min-w-0 shrink break-words text-foreground">{props.children}</Text>
    </View>
  );
}

export type QuietActionProps = {
  label: string;
  icon?: IconName;
  onClick: () => void;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onPointerDown?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  testID?: string;
};

export function QuietAction(props: QuietActionProps) {
  return () => (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      class={`h-6 shrink-0 flex-row items-center self-start gap-1.5 whitespace-nowrap ${TOOL_SURFACE_META_TEXT} text-muted-foreground transition-colors hover:text-foreground focus-visible:text-foreground`}
      onMouseEnter={() => props.onPointerEnter?.()}
      onMouseLeave={() => props.onPointerLeave?.()}
      onPressDown={() => props.onPointerDown?.()}
      onFocus={() => props.onFocus?.()}
      onBlur={() => props.onBlur?.()}
      onPress={() => props.onClick()}
    >
      {props.icon ? <Icon name={props.icon} class="size-3.5 shrink-0" /> : null}
      <Text>{props.label}</Text>
    </View>
  );
}

export type OpenActionInput = { label: string; icon: IconName; onOpen: () => void };

export const RawToggleContext = context<JSX.Element>(null);

export type ActionsProps = {
  open?: OpenActionInput | null;
  rawToggle?: JSX.Element;
  testID?: string;
};

export function Actions(props: ActionsProps) {
  const contextToggle = RawToggleContext();
  return () => {
    const open = props.open;
    return (
      <View testID={props.testID} class="flex-row flex-wrap items-center gap-x-4">
        {open ? <QuietAction icon={open.icon} label={open.label} onClick={open.onOpen} /> : null}
        {props.rawToggle ?? contextToggle}
      </View>
    );
  };
}

const LINK_ROW_CLASS =
  `w-full min-w-0 flex-row items-center gap-1.5 text-start ${TOOL_SURFACE_META_TEXT} text-foreground/80 hover:text-foreground`;

type LinkRowContentProps = {
  icon: IconName;
  primary: JSX.Element;
  secondary?: JSX.Element;
};

function LinkRowContent(props: LinkRowContentProps) {
  return [
    <Icon name={props.icon} class="size-3.5 shrink-0 text-muted-foreground" />,
    <Text class="min-w-0 shrink truncate">{props.primary}</Text>,
    props.secondary ? <Text class="min-w-0 shrink-[2] truncate text-muted-foreground">{props.secondary}</Text> : null,
  ];
}

export type WebLinkRowProps = {
  url: string;
  icon: IconName;
  primary: JSX.Element;
  secondary?: JSX.Element;
  testID?: string;
};

export function WebLinkRow(props: WebLinkRowProps) {
  return () => (
    <ChatExternalLink testID={props.testID} href={props.url} title={props.url} class={LINK_ROW_CLASS}>
      <LinkRowContent icon={props.icon} primary={props.primary} secondary={props.secondary} />
    </ChatExternalLink>
  );
}

export type SessionLinkRowProps = {
  sessionId: string;
  directory: string | undefined;
  title: string | undefined;
  secondary?: JSX.Element;
  child?: boolean;
  openSession?: (sessionId: string, directory: string | null) => void;
  testID?: string;
};

export const OpenSession = context<((sessionId: string, directory: string | null) => void) | null>(null);

export function SessionLinkRow(props: SessionLinkRowProps) {
  const openSession = OpenSession();
  return () => {
    const primary = props.title ?? t("chat.toolPart.openchamber.session.untitled");
    const disabled = !props.directory;
    return (
      <View
        testID={props.testID}
        role="button"
        accessibilityLabel={primary}
        accessibilityState={{ disabled }}
        disabled={disabled}
        class={LINK_ROW_CLASS}
        onPress={() => {
          const directory = props.directory;
          if (directory) (props.openSession ?? openSession)?.(props.sessionId, directory);
        }}
      >
        <LinkRowContent icon={props.child ? "robot-2" : "chat-3"} primary={primary} secondary={props.secondary} />
      </View>
    );
  };
}

export type ListRowProps = {
  primary: JSX.Element;
  secondary?: JSX.Element;
  title?: string;
  icon?: JSX.Element;
  testID?: string;
};

export function ListRow(props: ListRowProps) {
  return () => (
    <View
      testID={props.testID}
      class={`min-w-0 flex-row items-center gap-2 ${TOOL_SURFACE_META_TEXT}`}
      tooltip={props.title ? <TooltipContent><Text>{props.title}</Text></TooltipContent> : undefined}
    >
      {props.icon ?? null}
      <Text class="min-w-0 shrink truncate text-foreground">{props.primary}</Text>
      {props.secondary ? <Text class="min-w-0 shrink-[2] truncate text-muted-foreground">{props.secondary}</Text> : null}
    </View>
  );
}

export type ListProps = {
  children: JSX.Element;
  count: number;
  more?: number;
  testID?: string;
};

export function List(props: ListProps) {
  return () => {
    if (props.count === 0) {
      return (
        <Text testID={props.testID} class={`${TOOL_SURFACE_META_TEXT} text-muted-foreground`}>
          {t("chat.toolPart.openchamber.list.empty")}
        </Text>
      );
    }
    const more = props.more;
    return (
      <View testID={props.testID} class="min-w-0 gap-1">
        <View role="list" class="min-w-0 gap-0.5">{props.children}</View>
        {more && more > 0 ? (
          <Text class={`${TOOL_SURFACE_META_TEXT} text-muted-foreground`}>
            {t("chat.toolPart.openchamber.list.more", { count: more })}
          </Text>
        ) : null}
      </View>
    );
  };
}

export type SectionProps = {
  label: string;
  children: JSX.Element;
  testID?: string;
};

export function Section(props: SectionProps) {
  return () => (
    <View testID={props.testID} class="min-w-0 gap-0.5">
      <Text class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px] font-medium text-muted-foreground">{props.label}</Text>
      {props.children}
    </View>
  );
}
