import { Text, View } from "nsh";
import type { JSX } from "nsh";
import { Input } from "nsh/base";

import { Icon } from "../ui/icon";
import type { IconName } from "../ui/icon";
import { IconButton } from "../ui/icon-button";
import { project, sidebarPages } from "./fixture";

export type SidebarProps = {
  sessions: string[];
  selected?: string;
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

function SessionRow(props: { title: string; selected: boolean }) {
  return (
    <View
      class={`mx-2.5 my-px h-[30px] flex-row items-center rounded-[7px] py-[5px] pl-[26px] pr-2.5 ${
        props.selected ? "bg-oc-chat-background bg-linear-to-b from-interactive-selection to-interactive-selection" : ""
      }`}
    >
      <View role="button" accessibilityLabel={props.title} class="h-5 flex-1 justify-center">
        <Text class={`truncate text-[13.5px] leading-[20px] ${props.selected ? "text-interactive-selection-foreground" : "text-foreground"}`}>
          {props.title}
        </Text>
      </View>
    </View>
  );
}

export function Sidebar(props: SidebarProps) {
  return (
    <View class="relative h-full w-[280px] bg-sidebar">
      <View class="h-12 flex-row items-center pl-3 pr-2.5">
        <IconButton icon="panel-left" label="Open sessions" class="text-foreground" />
        <IconButton icon="edit-box" label="New session" class="ml-1" />
        <View class="flex-1" />
        <IconButton icon="list-settings" label="Customize sections" />
        <IconButton icon="more" label="Display mode" class="ml-1.5" />
      </View>
      <View class="mt-2 h-6 flex-row items-center pl-5 pr-[15px]">
        <Icon name="search" class="text-muted-foreground" />
        <Input
          placeholder="Search"
          accessibilityLabel="Search sessions"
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
          {props.sessions.map((title) => (
            <SessionRow title={title} selected={title === props.selected} />
          ))}
        </View>
      ) : null}
      <View class="mt-4">
        <SectionHeader label="Projects" collapse="Projects" wide>
          <View class="absolute -right-1.5 top-0.5">
            <IconButton icon="add" label="Add project" />
          </View>
        </SectionHeader>
        <View class="h-7 w-[274px] justify-center bg-sidebar pl-4 pr-3.5">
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
