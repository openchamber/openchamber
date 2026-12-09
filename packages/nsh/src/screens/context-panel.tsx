import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { Edge } from "../ui/edge";
import { Icon } from "../ui/icon";
import type { IconName } from "../ui/icon";
import { project, railGroups, workStatus } from "./fixture";

const ROW_TEXT = "text-[13px] leading-[19.5px]";

function SectionHeader(props: { icon: IconName; title: string; value?: string; children?: JSX.Element }) {
  return (
    <View class="h-6 flex-row items-center px-1">
      <Icon name={props.icon} class="size-[13px] text-muted-foreground" />
      <Text role="header" class={`ml-2 flex-1 font-medium text-foreground ${ROW_TEXT} ${props.children ? "mr-[7px]" : ""}`}>
        {props.title}
      </Text>
      {props.value ? <Text class={`ml-2 text-foreground tabular-nums ${ROW_TEXT}`}>{props.value}</Text> : null}
      {props.children}
    </View>
  );
}

function Row(props: { icon: IconName; label: string; action?: string; children?: JSX.Element }) {
  return (
    <View
      role={props.action ? "button" : undefined}
      accessibilityLabel={props.action}
      class="h-[26px] flex-row items-center rounded-[7px] px-1 hover:bg-interactive-hover"
    >
      <Icon name={props.icon} class="size-[13px] text-muted-foreground" />
      <Text class={`ml-2 flex-1 truncate text-muted-foreground ${ROW_TEXT}`}>{props.label}</Text>
      {props.children}
    </View>
  );
}

function CollapsedSection(props: { icon: IconName; title: string; value: string }) {
  return (
    <View class="h-6 justify-center">
      <View role="button" accessibilityLabel={props.title} class="h-[19.5px] flex-row items-center rounded-[7px] px-1">
        <Icon name={props.icon} class="size-[13px] text-muted-foreground" />
        <Text class={`ml-2 flex-1 font-medium text-foreground ${ROW_TEXT}`}>{props.title}</Text>
        <Text class={`text-foreground tabular-nums ${ROW_TEXT}`}>{props.value}</Text>
      </View>
    </View>
  );
}

function WorkStatusCard(props: { session: boolean }) {
  return (
    <View
      role="region"
      accessibilityLabel="Work status"
      class="relative ml-1 w-[300px] rounded-[10px] bg-oc-panel-card px-2 pb-2.5 pt-2 shadow-[0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:shadow-[0_2px_4px_0_rgba(0,0,0,0.25),0_1px_2px_0_rgba(0,0,0,0.25)]"
    >
      <Edge radius={10} class="border-black/14 dark:border-white/8" />
      <SectionHeader icon="chat-4" title="Session">
        <View role="button" accessibilityLabel="Choose sections" class="-mr-1 h-6 w-[21px] items-center justify-center rounded-[4px] px-1 text-muted-foreground">
          <Icon name="list-settings" class="size-[13px]" />
        </View>
      </SectionHeader>
      {props.session ? (
        <>
          <View class="mt-0.5">
            <Row icon="donut-chart" label="Context" action="Open context panel">
              <Text class={`text-foreground tabular-nums ${ROW_TEXT}`}>{workStatus.context}</Text>
            </Row>
            <View class="mx-1 mb-[5px] mt-[3px] h-1 overflow-hidden rounded-full bg-work-status-meter-track">
              <View class="h-full w-1 rounded-full bg-muted-foreground" />
            </View>
            <Row icon="database-2" label="Prompt cache">
              <Text class={`text-foreground tabular-nums ${ROW_TEXT}`}>{workStatus.promptCache}</Text>
            </Row>
          </View>
          <View class="mt-5">
            <SectionHeader icon="folder" title="Project" value={project.name} />
            <View class="mt-0.5">
              <Row icon="git-branch" label={project.branch} action="Open Git panel" />
              <Row icon="file-edit" label={workStatus.changed} action="Open changes">
                <Text class={`text-status-success tabular-nums ${ROW_TEXT}`}>{workStatus.added}</Text>
                <Text class={`ml-1 text-destructive tabular-nums ${ROW_TEXT}`}>{workStatus.removed}</Text>
              </Row>
            </View>
          </View>
          <View class="mt-5">
            <CollapsedSection icon="stack" title="Context sources" value={workStatus.skills} />
          </View>
          <View class="mt-[22px]">
            <CollapsedSection icon="bar-chart-2" title="Turn stats" value={workStatus.turn} />
          </View>
        </>
      ) : (
        <View class="mt-[22px]">
          <CollapsedSection icon="stack" title="Context sources" value={workStatus.skills} />
        </View>
      )}
    </View>
  );
}

function RailButton(props: { icon: IconName; label: string }) {
  return (
    <View role="button" accessibilityLabel={props.label} class="size-7 items-center justify-center rounded-[7px] text-oc-quiet-icon hover:bg-interactive-hover hover:text-foreground">
      <Icon name={props.icon} class="size-[17px]" />
    </View>
  );
}

function Rail() {
  return (
    <View role="navigation" accessibilityLabel="Panel surfaces" class="w-11 items-center pb-2 pt-2">
      {railGroups.map((group, index) => (
        <View class={`gap-2 ${index === 0 ? "" : "mt-[22px]"}`}>
          {group.map((item) => (
            <RailButton icon={item.icon} label={item.label} />
          ))}
        </View>
      ))}
      <View class="flex-1" />
      <View class="gap-2">
        <RailButton icon="external-link" label="Open the panel in its own window" />
        <RailButton icon="list-settings" label="Configure panels" />
      </View>
    </View>
  );
}

export function ContextPanel(props: { session: boolean }) {
  return (
    <View class="flex-row">
      <View class="w-[310px]">
        <WorkStatusCard session={props.session} />
      </View>
      <Rail />
    </View>
  );
}
