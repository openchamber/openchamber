import { createAnimatedValue, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";

import { Icon } from "../ui/icon";
import type { IconName } from "../ui/icon";
import { IconButton } from "../ui/icon-button";
import { project, sidebarPages } from "./fixture";

export type SidebarProps = {
  sessions: string[];
  selected?: string;
  selectedIndex?: number;
  width?: number;
  onSelectSession?: (title: string, index: number) => void;
  onSessionAction?: (title: string, action: string) => void;
  onNewSession?: () => void;
};

function SectionHeader(props: { label: string; collapse: string; wide?: boolean; children?: JSX.Element }) {
  return (
    <View class="mx-2.5 h-7 bg-sidebar">
      <View
        role="button"
        accessibilityLabel={props.collapse}
        accessibilityState={{ expanded: true }}
        class={`-ml-2.5 -mr-2 h-7 flex-row items-center py-1 pl-4 ${props.wide ? "pr-10" : "pr-3.5"}`}
      >
        <Text class="text-[13.5px] font-medium leading-[20px] text-muted-foreground">{props.label}</Text>
      </View>
      {props.children}
    </View>
  );
}

function PageRow(props: { label: string; icon: IconName }) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: false }}
      class="mx-2.5 my-px h-[30px] flex-row items-center gap-1.5 rounded-[7px] py-[5px] pl-1.5 pr-2.5 hover:bg-interactive-hover/60"
    >
      <Icon name={props.icon} class="size-3.5 text-muted-foreground" />
      <Text class="flex-1 truncate text-[13.5px] leading-[20px] text-oc-title-rest">{props.label}</Text>
    </View>
  );
}

const ROW_ACTION_SLOT = 48;
const ROW_ACTIONS: { icon: IconName; label: string; tone: string }[] = [
  { icon: "archive", label: "Archive", tone: "bg-muted" },
  { icon: "pushpin", label: "Pin", tone: "bg-muted" },
  { icon: "edit-box", label: "Rename", tone: "bg-muted" },
  { icon: "delete-bin", label: "Delete", tone: "bg-destructive" },
];
const ROW_ACTIONS_WIDTH = ROW_ACTION_SLOT * ROW_ACTIONS.length;

function SessionTitle(props: { title: string; selected: boolean; onPress?: () => void }) {
  return (
    <View
      class={`h-[30px] flex-row items-center rounded-[7px] py-[5px] pl-[26px] pr-2.5 ${
        props.selected ? "bg-oc-chat-background bg-linear-to-b from-interactive-selection to-interactive-selection" : ""
      }`}
    >
      <View role="button" accessibilityLabel={props.title} onPress={props.onPress} class="h-5 flex-1 justify-center">
        <Text class={`truncate text-[13.5px] leading-[20px] ${props.selected ? "text-interactive-selection-foreground" : "text-foreground"}`}>
          {props.title}
        </Text>
      </View>
    </View>
  );
}

function SwipeSessionRow(props: { title: string; selected: boolean; onPress?: () => void; onAction: (label: string) => void }) {
  const x = createAnimatedValue(0);
  const shown = x.interpolate({ inputRange: [-ROW_ACTIONS_WIDTH, 0], outputRange: [-ROW_ACTIONS_WIDTH, 0] });
  const snap = (open: boolean) => void x.timing(open ? -ROW_ACTIONS_WIDTH : 0, { duration: 180, easing: "easeOut" });
  return (
    <View class="mx-2.5 my-px h-[30px] overflow-hidden rounded-[7px]">
      <View class="absolute bottom-0 right-0 top-0 flex-row" style={{ width: ROW_ACTIONS_WIDTH }}>
        {ROW_ACTIONS.map((action) => (
          <View
            role="button"
            accessibilityLabel={`${action.label} ${props.title}`}
            onPress={() => {
              snap(false);
              props.onAction(action.label);
            }}
            class={`h-full items-center justify-center ${action.tone}`}
            style={{ width: ROW_ACTION_SLOT }}
          >
            <Icon name={action.icon} class="size-4 text-foreground" />
          </View>
        ))}
      </View>
      <View
        class="bg-sidebar"
        style={{ translate: [shown, 0] }}
        pan={{ x }}
        onPanEnd={(event) => snap((event.value?.x ?? 0) + event.velocity.x * 0.2 < -ROW_ACTIONS_WIDTH / 2)}
      >
        <SessionTitle title={props.title} selected={props.selected} onPress={props.onPress} />
      </View>
    </View>
  );
}

function SessionRow(props: { title: string; selected: boolean; onPress?: () => void; onAction?: (label: string) => void }) {
  if (props.onAction) return <SwipeSessionRow title={props.title} selected={props.selected} onPress={props.onPress} onAction={props.onAction} />;
  return (
    <View class="mx-2.5 my-px">
      <SessionTitle title={props.title} selected={props.selected} onPress={props.onPress} />
    </View>
  );
}

export function Sidebar(props: SidebarProps) {
  return (
    <View class="relative h-full bg-sidebar" style={{ width: props.width ?? 280 }}>
      <View class="h-12 flex-row items-center pl-3 pr-2.5">
        <IconButton icon="panel-left" label="Open sessions" class="text-foreground" />
        <IconButton icon="edit-box" label="New session" class="ml-1" onPress={props.onNewSession} />
        <View class="flex-1" />
        <IconButton icon="list-settings" label="Customize sections" />
        <IconButton icon="more" label="Display mode" class="ml-1.5" />
      </View>
      <View class="mt-2 h-6 flex-row items-center pl-5 pr-[15px]">
        <Icon name="search" class="text-muted-foreground" />
        <Input
          placeholder="Search"
          accessibilityLabel="Search sessions"
          submitBehavior="submit"
          class="ml-1.5 h-6 flex-1 text-[13.5px] text-foreground placeholder:text-muted-foreground"
        />
      </View>
      <View class="pr-1">
      <View class="mt-2">
        <SectionHeader label="Pages" collapse="Collapse Pages" />
        {sidebarPages.map((page) => (
          <PageRow label={page.label} icon={page.icon} />
        ))}
      </View>
      <View class="mt-4">
        <SectionHeader label="Chats" collapse="Chats" wide />
      </View>
      {props.sessions.length > 0 ? (
        <View class="mt-4">
          <SectionHeader label="In work" collapse="In work" />
          {props.sessions.map((title, index) => (
            <SessionRow
              title={title}
              selected={props.selectedIndex === undefined ? title === props.selected : index === props.selectedIndex}
              onPress={props.onSelectSession ? () => props.onSelectSession?.(title, index) : undefined}
              onAction={props.onSessionAction ? (action) => props.onSessionAction?.(title, action) : undefined}
            />
          ))}
        </View>
      ) : null}
      <View class="mt-4">
        <SectionHeader label="Projects" collapse="Projects" wide>
          <View class="absolute -right-1.5 top-0.5">
            <IconButton icon="add" label="Add project" />
          </View>
        </SectionHeader>
        <View class="h-7 justify-center bg-sidebar pl-4 pr-3.5" style={{ width: (props.width ?? 280) - 6 }}>
          <View role="button" accessibilityLabel={project.name} class="h-5 flex-row items-center gap-1.5 rounded-[7px]">
            <Icon name="folder" class="size-3.5 text-muted-foreground" />
            <Text class="text-[13.5px] font-medium leading-[20px] text-foreground">{project.name}</Text>
          </View>
        </View>
      </View>
      </View>
      <View class="absolute bottom-2 left-2.5">
        <IconButton icon="settings-3" label="Settings" />
      </View>
      <View class="absolute bottom-0 right-0 top-0 w-[0.5px] bg-oc-edge-strong" />
    </View>
  );
}
