import type { ReactNode } from "react";

import {
  WorkStatusCallout,
  WorkStatusCollapsibleSection,
  WorkStatusNote,
  WorkStatusPill,
  WorkStatusRow,
  WorkStatusRowAction,
  WorkStatusSection,
} from "@/components/chat/work-status/WorkStatusPrimitives";
import { WorkStatusTouchContext } from "@/components/chat/work-status/touchContext";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import {
  WORK_STATUS_STORED_SECTIONS,
  workStatusCalloutStates,
  workStatusCollapsibleStates,
  workStatusNoteStates,
  workStatusPillStates,
  workStatusRowActionStates,
  workStatusRowStates,
  workStatusSectionStates,
} from "../../../src/ui/work-status-primitives.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

useUIStore.setState({ workStatusExpandedSections: { ...WORK_STATUS_STORED_SECTIONS } });

const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const root = (fixture: HTMLElement, id: string) => fixture.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;

function tagSection(fixture: HTMLElement, id: string) {
  const section = root(fixture, id);
  if (!section) return;
  set(section, id);
  const heading = section.querySelector("[data-work-status-heading]");
  set(heading, `${id}-heading`);
  set(heading?.querySelector(":scope > svg"), `${id}-icon`);
  set(heading?.querySelector("h3"), `${id}-title`);
  set(heading?.querySelector(':scope > span[dir="auto"]'), `${id}-summary`);
  if (section.children[1]?.classList.contains("rounded-xl")) set(section.children[1], `${id}-card`);
}

function tagCollapsible(fixture: HTMLElement, id: string, touch: boolean) {
  const section = root(fixture, id);
  if (!section) return;
  set(section, id);
  const heading = section.querySelector("[data-work-status-heading]");
  set(heading, `${id}-heading`);
  set(heading?.querySelector("button[aria-expanded]"), `${id}-toggle`);
  const content = heading?.querySelector("button[aria-expanded] + div");
  if (content) {
    const title = content.querySelector(":scope > span[id]");
    set(title, `${id}-title`);
    set(content.querySelector(':scope > span[dir="auto"]'), `${id}-summary`);
    set(content.querySelector(":scope > span.pointer-events-auto"), `${id}-title-action`);
    if (touch) {
      const icons = content.querySelectorAll(":scope > svg");
      if (icons.length > 1) set(icons[0], `${id}-icon`);
      set(icons[icons.length - 1], `${id}-chevron`);
    } else {
      const slot = content.firstElementChild;
      set(slot?.querySelector(":scope > span svg"), `${id}-icon`);
      set(slot?.querySelector(":scope > svg"), `${id}-chevron`);
    }
  }
  const last = section.lastElementChild;
  if (touch && last?.classList.contains("rounded-xl")) set(last, `${id}-card`);
}

function tagRow(fixture: HTMLElement, id: string, touch: boolean) {
  const row = root(fixture, id);
  if (!row) return;
  set(row, id);
  const label = row.querySelector("span[id]");
  set(label, `${id}-label`);
  const value = label?.nextElementSibling;
  if (value) set(value, `${id}-value`);
  const detail = label?.parentElement?.nextElementSibling;
  if (detail?.classList.contains("truncate")) set(detail, `${id}-detail`);
  const leading = touch ? row.querySelector("span.size-5") : row.querySelector("svg");
  if (leading && !leading.closest("button")) set(leading, `${id}-leading`);
}

function tag(fixture: HTMLElement) {
  for (const { id } of workStatusSectionStates) tagSection(fixture, id);
  for (const { id, touch } of workStatusCollapsibleStates) tagCollapsible(fixture, id, touch);
  for (const { id, touch } of workStatusRowStates) tagRow(fixture, id, touch);
  for (const { id } of [...workStatusRowActionStates, ...workStatusPillStates]) set(root(fixture, id)?.firstElementChild, id);
  for (const { id } of workStatusCalloutStates) {
    const callout = root(fixture, id);
    set(callout, id);
    set(callout?.querySelector("span.truncate"), `${id}-text`);
  }
  for (const { id } of workStatusNoteStates) set(root(fixture, id), id);
}

function Frame({ id, width, direction, touch, children }: { id: string; width: number; direction: "ltr" | "rtl"; touch: boolean; children: ReactNode }) {
  return (
    <WorkStatusTouchContext.Provider value={touch}>
      <div data-testid={`${id}-frame`} dir={direction} style={{ width, display: "flex", flexDirection: "column" }}>
        {children}
      </div>
    </WorkStatusTouchContext.Provider>
  );
}

export function WorkStatusPrimitivesFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {workStatusSectionStates.map(({ id, width, direction, touch, props }) => (
            <Frame key={id} id={id} width={width} direction={direction} touch={touch}>
              <WorkStatusSection title={props.title} icon={props.icon} subject={props.subject} summary={props.summary}>
                <div data-testid={`${id}-body`}>{props.body}</div>
              </WorkStatusSection>
            </Frame>
          ))}
          {workStatusCollapsibleStates.map(({ id, width, direction, touch, props }) => (
            <Frame key={id} id={id} width={width} direction={direction} touch={touch}>
              <WorkStatusCollapsibleSection
                id={props.sectionId}
                title={props.title}
                icon={props.icon}
                iconColor={props.iconColor}
                summary={props.summary}
                titleAction={props.titleAction ? <Button data-testid={`${id}-title-action-button`} variant="ghost" size="xs">{props.titleAction}</Button> : undefined}
                action={props.action ? <Button data-testid={`${id}-action-button`} variant="ghost" size="xs">{props.action}</Button> : undefined}
                actionLayout={props.actionLayout}
                defaultExpanded={props.defaultExpanded}
                collapsedContent={props.collapsedContent ? <div data-testid={`${id}-collapsed`}>{props.collapsedContent}</div> : undefined}
              >
                <div data-testid={`${id}-body`}>{props.body}</div>
              </WorkStatusCollapsibleSection>
            </Frame>
          ))}
          {workStatusRowStates.map(({ id, width, direction, touch, props }) => (
            <Frame key={id} id={id} width={width} direction={direction} touch={touch}>
              <WorkStatusRow
                icon={props.icon}
                iconColor={props.iconColor}
                label={props.label}
                value={props.value}
                detail={props.detail}
                muted={props.muted}
                onClick={props.clickable ? () => {} : undefined}
                ariaLabel={props.ariaLabel}
                expanded={props.expanded}
                tooltip={props.tooltip ? <span data-testid={`${id}-tooltip`}>{props.tooltip}</span> : undefined}
                labelDir={props.labelDir}
              />
            </Frame>
          ))}
          {workStatusRowActionStates.map(({ id, width, direction, touch, props }) => (
            <Frame key={id} id={id} width={width} direction={direction} touch={touch}>
              <div style={{ display: "flex" }}>
                <WorkStatusRowAction tone={props.tone} disabled={props.disabled} ariaLabel={props.ariaLabel} onClick={() => {}}>
                  {props.label}
                </WorkStatusRowAction>
              </div>
            </Frame>
          ))}
          {workStatusPillStates.map(({ id, width, direction, touch, props }) => (
            <Frame key={id} id={id} width={width} direction={direction} touch={touch}>
              <div style={{ display: "flex", alignItems: "center" }}>
                <WorkStatusPill color={props.color} background={props.background}>
                  {props.label}
                </WorkStatusPill>
              </div>
            </Frame>
          ))}
          {workStatusCalloutStates.map(({ id, width, direction, touch, props }) => (
            <Frame key={id} id={id} width={width} direction={direction} touch={touch}>
              <WorkStatusCallout>{props.text}</WorkStatusCallout>
            </Frame>
          ))}
          {workStatusNoteStates.map(({ id, width, direction, touch, props }) => (
            <Frame key={id} id={id} width={width} direction={direction} touch={touch}>
              <WorkStatusNote truncate={props.truncate} tooltip={props.tooltip}>
                {props.text}
              </WorkStatusNote>
            </Frame>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
