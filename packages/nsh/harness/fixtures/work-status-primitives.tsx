import { effect, host, keymap, platform, Text, View } from "nsh";
import type { JSX } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "../../src/ui/button";
import {
  WorkStatusCallout,
  WorkStatusCollapsibleSection,
  WorkStatusNote,
  WorkStatusPill,
  WorkStatusRow,
  WorkStatusRowAction,
  WorkStatusSection,
} from "../../src/ui/work-status-primitives";
import {
  WORK_STATUS_STORED_SECTIONS,
  workStatusCalloutStates,
  workStatusCollapsibleStates,
  workStatusNoteStates,
  workStatusPillStates,
  workStatusRowActionStates,
  workStatusRowStates,
  workStatusSectionStates,
} from "../../src/ui/work-status-primitives.states";
import { probe } from "../probe";

function Frame(props: { id: string; width: number; direction: "ltr" | "rtl"; children: JSX.Element }) {
  return (
    <View testID={`${props.id}-frame`} class="flex-col" style={{ width: props.width, direction: props.direction }}>
      {props.children}
    </View>
  );
}

export function WorkStatusPrimitivesFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.escape === "true") effect(() => keymap.bind("escape", probe("app:escape"), { when: "always", overFocused: true }));
  useUIStore.setState({ workStatusExpandedSections: { ...WORK_STATUS_STORED_SECTIONS } });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {workStatusSectionStates.map(({ id, width, direction, touch, props }) => (
        <Frame id={id} width={width} direction={direction}>
          <WorkStatusSection testID={id} touch={touch} title={props.title} icon={props.icon} subject={props.subject} summary={props.summary}>
            <Text testID={`${id}-body`}>{props.body}</Text>
          </WorkStatusSection>
        </Frame>
      ))}
      {workStatusCollapsibleStates.map(({ id, width, direction, touch, props }) => (
        <Frame id={id} width={width} direction={direction}>
          <WorkStatusCollapsibleSection
            testID={id}
            touch={touch}
            id={props.sectionId}
            title={props.title}
            icon={props.icon}
            iconColor={props.iconColor}
            summary={props.summary}
            titleAction={props.titleAction ? <Button testID={`${id}-title-action-button`} variant="ghost" size="xs" label={props.titleAction} onPress={probe(`${id}:title-action`)} /> : undefined}
            action={props.action ? <Button testID={`${id}-action-button`} variant="ghost" size="xs" label={props.action} onPress={probe(`${id}:action`)} /> : undefined}
            actionLayout={props.actionLayout}
            defaultExpanded={props.defaultExpanded}
            collapsedContent={props.collapsedContent ? <Text testID={`${id}-collapsed`}>{props.collapsedContent}</Text> : undefined}
          >
            <Text testID={`${id}-body`}>{props.body}</Text>
          </WorkStatusCollapsibleSection>
        </Frame>
      ))}
      {workStatusRowStates.map(({ id, width, direction, touch, props }) => (
        <Frame id={id} width={width} direction={direction}>
          <WorkStatusRow
            testID={id}
            touch={touch}
            icon={props.icon}
            iconColor={props.iconColor}
            label={props.label}
            value={props.value}
            detail={props.detail}
            muted={props.muted}
            onClick={props.clickable ? probe(`${id}:click`) : undefined}
            ariaLabel={props.ariaLabel}
            expanded={props.expanded}
            tooltip={props.tooltip ? <Text testID={`${id}-tooltip`}>{props.tooltip}</Text> : undefined}
            labelDir={props.labelDir}
          />
        </Frame>
      ))}
      {workStatusRowActionStates.map(({ id, width, direction, touch, props }) => (
        <Frame id={id} width={width} direction={direction}>
          <View class="flex-row">
            <WorkStatusRowAction testID={id} touch={touch} tone={props.tone} disabled={props.disabled} ariaLabel={props.ariaLabel} onClick={probe(`${id}:click`)}>
              {props.label}
            </WorkStatusRowAction>
          </View>
        </Frame>
      ))}
      {workStatusPillStates.map(({ id, width, direction, touch, props }) => (
        <Frame id={id} width={width} direction={direction}>
          <View class="flex-row">
            <WorkStatusPill testID={id} touch={touch} color={props.color} background={props.background}>
              {props.label}
            </WorkStatusPill>
          </View>
        </Frame>
      ))}
      {workStatusCalloutStates.map(({ id, width, direction, touch, props }) => (
        <Frame id={id} width={width} direction={direction}>
          <WorkStatusCallout testID={id} touch={touch}>
            {props.text}
          </WorkStatusCallout>
        </Frame>
      ))}
      {workStatusNoteStates.map(({ id, width, direction, touch, props }) => (
        <Frame id={id} width={width} direction={direction}>
          <WorkStatusNote testID={id} touch={touch} truncate={props.truncate} tooltip={props.tooltip}>
            {props.text}
          </WorkStatusNote>
        </Frame>
      ))}
    </View>
  );
}
