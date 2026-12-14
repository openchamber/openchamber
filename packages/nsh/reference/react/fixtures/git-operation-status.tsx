import { useLayoutEffect, useRef, useState } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { GitOperationStatus } from "@/components/views/git/GitOperationStatus";
import { I18nProvider } from "@/lib/i18n";

import { gitOperationStatusColumns } from "../../../src/ui/git-operation-status.states";

type State = (typeof gitOperationStatusColumns)[number][number];

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagStatus(frame: HTMLElement, id: string) {
  const section = frame.querySelector("section");
  if (!section) return;

  tag(section, id);
  const content = section.querySelector(".overlay-scrollbar-container");
  tag(content, `${id}-scroll`);
  const inspect = content?.querySelector(":scope > p.text-muted-foreground");
  const warnings = content?.querySelectorAll(":scope > p:not(.text-foreground, .text-muted-foreground)");
  if (warnings && warnings.length > Number(Boolean(inspect))) tag(warnings[0], `${id}-problem`);
  tag(inspect?.previousElementSibling, `${id}-unknown`);
  tag(inspect, `${id}-inspect`);
  content?.querySelectorAll(":scope > p.text-foreground").forEach((row, index) => tag(row, `${id}-running-${index}`));
  content?.querySelectorAll(":scope > div.text-muted-foreground").forEach((row, index) => {
    const rowId = `${id}-restored-${index}`;
    tag(row, rowId);
    tag(row.querySelector("p"), `${rowId}-status`);
    tag(row.querySelector("code"), `${rowId}-reference`);
  });
  content?.querySelectorAll(":scope > div:not(.text-muted-foreground)").forEach((row, index) => {
    const rowId = `${id}-settled-${index}`;
    tag(row, rowId);
    tag(row.firstElementChild, `${rowId}-status`);
    tag(row.querySelector(":scope > code"), `${rowId}-reference`);
    tag(row.querySelector(":scope > p.break-words"), `${rowId}-error`);
    row.querySelectorAll(":scope > p.flex").forEach((step, stepIndex) => {
      const stepId = `${rowId}-step-${stepIndex}`;
      tag(step, stepId);
      tag(step.firstElementChild, `${stepId}-label`);
      tag(step.lastElementChild, `${stepId}-status`);
    });
    const error = row.querySelector(`[data-testid="${rowId}-error"]`);
    [...row.querySelectorAll(":scope > p.break-words")].filter((line) => line !== error).forEach((line, itemIndex) => {
      tag(line, `${rowId}-hydration-${itemIndex}`);
    });
  });

  const trigger = section.querySelector('[data-slot="tooltip-trigger"]');
  if (!trigger) return;
  tag(trigger.parentElement, `${id}-actions`);
  tag(trigger, `${id}-refresh-trigger`);
  tag(trigger.querySelector("button"), `${id}-refresh`);
  tag(trigger.nextElementSibling, `${id}-cancel`);
}

function tagTooltip() {
  const root = document.getElementById("fixture");
  if (!root) return;
  for (const trigger of root.querySelectorAll('[data-slot="tooltip-trigger"][data-popup-open]')) {
    const triggerId = trigger.getAttribute("data-testid");
    const popupId = trigger.getAttribute("aria-describedby");
    if (!triggerId) continue;

    const popup = (popupId ? document.getElementById(popupId) : null)
      ?? document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]');
    if (!popup) continue;

    tag(popup, triggerId.replace(/-trigger$/, "-tooltip"));
    let portal = popup;
    while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== root) {
      portal = portal.parentElement;
    }
    if (portal.parentElement === document.body) root.append(portal);
  }
}

function StatusFrame({ state }: { state: State }) {
  const { id, width, direction, props } = state;
  const frame = useRef<HTMLDivElement>(null);
  const [checking, setChecking] = useState(props.entry?.checking ?? false);
  useLayoutEffect(() => {
    if (frame.current) tagStatus(frame.current, id);
  }, [checking, id]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <GitOperationStatus
        className={props.className}
        entry={props.entry && { ...props.entry, checking }}
        onRefresh={() => setChecking(true)}
        onCancel={() => setChecking(true)}
      />
    </div>
  );
}

export function GitOperationStatusFixture() {
  useLayoutEffect(() => {
    const observer = new MutationObserver(tagTooltip);
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ["aria-describedby", "data-popup-open", "data-open"] });
    return () => observer.disconnect();
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", gap: 12, padding: 16, alignItems: "flex-start" }}>
          {gitOperationStatusColumns.map((column) => (
            <div key={column[0].id} style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "flex-start" }}>
              {column.map((state) => <StatusFrame key={state.id} state={state} />)}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
