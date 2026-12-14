import { Scroll, Text, View } from "nsh";
import { Dialog } from "nsh/base";

import { DIALOG_BACKDROP } from "../ui/dialog/dialog";
import { Edge, TopLight } from "../ui/edge";
import { Icon } from "../ui/icon";
import type { IconName } from "../ui/icon";
import { SearchField } from "../ui/search-field";
import { SelectTrigger } from "../ui/select-trigger";
import { Switch } from "../ui/switch";
import { WINDOW_CORNERS, WINDOW_RADIUS } from "../ui/window-corners";
import { HomeScreen } from "./app-shell";
import { settingsNav, toolGroups } from "./fixture";
import type { ToolSetting } from "./fixture";

function NavItem(props: { label: string; icon: IconName; badge?: string; selected: boolean }) {
  return (
    <View
      role="button"
      accessibilityLabel={props.badge ? `${props.label} ${props.badge}` : props.label}
      accessibilityState={{ selected: props.selected }}
      class={`h-8 flex-row items-center gap-2 rounded-[7px] px-2 text-foreground ${
        props.selected ? "bg-oc-chat-background bg-linear-to-b from-interactive-selection to-interactive-selection" : "hover:bg-interactive-hover"
      }`}
    >
      <Icon name={props.icon} />
      <Text class="text-[13.5px] leading-[20px]">{props.label}</Text>
      {props.badge ? (
        <Text class="-ml-0.5 rounded-[4px] bg-status-warning-10 px-1 pb-px text-[12px] leading-[12px] text-status-warning">{props.badge}</Text>
      ) : null}
    </View>
  );
}

function Nav() {
  return (
    <View class="w-64 border-r border-border bg-sidebar">
      <View class="px-4 pt-3">
        <SearchField label="Search settings" placeholder="Search settings" />
      </View>
      <Scroll class="mr-[7px] flex-1">
        <View class="px-4 pb-4 pt-5">
          {settingsNav.map((group, index) => (
            <View class={index === 0 ? "" : "mt-3.5"}>
              <Text class="px-2 text-[13.5px] font-medium leading-[20px] text-muted-foreground">{group.group}</Text>
              <View class="mt-1 gap-0.5">
                {group.items.map((item) => (
                  <NavItem label={item.label} icon={item.icon} badge={item.badge} selected={item.label === "General"} />
                ))}
              </View>
            </View>
          ))}
        </View>
      </Scroll>
    </View>
  );
}

function ToolRow(props: { tool: ToolSetting }) {
  const tool = props.tool;
  return (
    <View>
      <View class="flex-row items-start">
        <Icon name={tool.icon} class="mt-0.5 text-muted-foreground" />
        <View class="ml-3 flex-1">
          <Text class="text-[13.5px] leading-[20px] text-foreground">{tool.title}</Text>
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{tool.description}</Text>
        </View>
        <View class="ml-3 mt-0.5">
          <Switch checked={tool.on} label={tool.label} />
        </View>
      </View>
      {tool.option ? (
        <View class="ml-7 mt-2 h-7 flex-row items-center">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{tool.option.label}</Text>
          <View role="button" accessibilityLabel="More information" class="ml-2 size-5 items-center justify-center rounded-[4px] text-muted-foreground">
            <Icon name="information" class="size-3.5" />
          </View>
          <View class="flex-1" />
          <SelectTrigger value={tool.option.value} label={tool.option.select} disabled />
        </View>
      ) : null}
    </View>
  );
}

function ToolsPage() {
  return (
    <Scroll class="mr-3 flex-1">
      <View class="w-[840px] self-center px-12 pb-8 pr-[88px] pt-8">
        <Text role="header" class="self-start text-[14px] font-semibold leading-[17px] text-foreground">
          OpenChamber Tools
        </Text>
        {toolGroups.map((group, index) => (
          <View class={index === 0 ? "mt-5" : "mt-8"}>
            <Text role="header" class="self-start text-[13.5px] font-medium leading-[16px] text-foreground">
              {group.title}
            </Text>
            <View class="mt-4 gap-5">
              {group.tools.map((tool) => (
                <ToolRow tool={tool} />
              ))}
            </View>
          </View>
        ))}
      </View>
    </Scroll>
  );
}

export function SettingsScreen() {
  return (
    <View class="h-[900px] w-[1440px]">
      <View accessibilityElementsHidden>
        <HomeScreen />
      </View>
      <Dialog
        open
        animation="none"
        accessibilityDescription="OpenChamber settings window."
        backdropClass={DIALOG_BACKDROP}
        class={`absolute left-[120px] top-[67.5px] h-[765px] w-[1200px] ${WINDOW_CORNERS} bg-surface-background antialiased shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.08),0_4px_10px_-2px_rgba(0,0,0,0.11),0_14px_28px_-6px_rgba(0,0,0,0.12)] dark:shadow-[0_8px_16px_0_rgba(0,0,0,0.25),0_4px_8px_0_rgba(0,0,0,0.25)]`}
      >
        <View class={`flex-1 flex-row overflow-hidden ${WINDOW_CORNERS}`}>
          <Nav />
          <View class="flex-1 bg-surface-background">
            <ToolsPage />
          </View>
        </View>
        <TopLight radius={WINDOW_RADIUS} class="bg-white/70 dark:bg-white/4" />
        <Edge radius={WINDOW_RADIUS} outside class="border-black/14 dark:border-black/55 corner-squircle" />
        <Edge radius={WINDOW_RADIUS} class="border-transparent dark:border-white/8 corner-squircle" />
        <View role="button" accessibilityLabel="Close settings" class="absolute right-0.5 top-0.5 size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-interactive-hover">
          <Icon name="close" />
        </View>
      </Dialog>
    </View>
  );
}
