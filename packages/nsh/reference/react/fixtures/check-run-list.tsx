import { useState } from "react";

import { CheckRunList } from "@/components/views/git/CheckRunList";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import type { CIRun, CIStep } from "@/lib/source-control/types";

import { checkRunListColumns, checkRunTimestampOptions } from "../../../src/ui/check-run-list.states";
import { Tagger } from "./tag";

type State = (typeof checkRunListColumns)[number][number];
const timestamp = new Intl.DateTimeFormat("fr-FR", checkRunTimestampOptions);

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagStep(row: Element, id: string, step: CIStep) {
  const trigger = row.querySelector("button");
  const label = trigger ?? row;
  tag(label, id);
  tag(label.querySelector("span"), `${id}-name`);
  if (step.conclusion) tag(label.lastElementChild, `${id}-conclusion`);
  const panel = trigger?.nextElementSibling;
  const details = panel?.firstElementChild;
  if (details && panel?.getClientRects().length) {
    tag(details, `${id}-details`);
    const parts = [
      step.number === undefined ? null : "number",
      step.status && "status",
      step.conclusion && "result",
      step.startedAt && "started",
      step.completedAt && "completed",
    ].filter(Boolean);
    parts.forEach((part, index) => tag(details.children[index], `${id}-${part}`));
  } else if (details) {
    details.removeAttribute("data-testid");
    Array.from(details.children).forEach((part) => part.removeAttribute("data-testid"));
  }
}

function tagDetails(panel: Element, id: string, run: CIRun) {
  tag(panel, `${id}-details`);
  const body = panel.firstElementChild;
  if (!body) return;
  const link = body.querySelector("a");
  tag(link, `${id}-link`);
  if (link) link.onclick = (event) => event.preventDefault();
  let index = 1;
  if (run.output?.title) tag(body.children[index++], `${id}-title`);
  if (run.output?.summary) tag(body.children[index++], `${id}-summary`);
  if (run.output?.text) tag(body.children[index++], `${id}-output`);
  if (run.annotations?.length) {
    const annotations = body.children[index++];
    tag(annotations.firstElementChild, `${id}-annotations`);
    Array.from(annotations.lastElementChild?.children ?? []).forEach((row, at) => {
      const rowID = `${id}-annotation-${at}`;
      tag(row, rowID);
      tag(row.children[0], `${rowID}-heading`);
      tag(row.children[1], `${rowID}-message`);
      tag(row.children[2], `${rowID}-raw`);
    });
  }
  const steps = run.job?.steps;
  if (steps?.length) {
    const group = body.children[index];
    tag(group.firstElementChild, `${id}-steps`);
    Array.from(group.lastElementChild?.children ?? []).forEach((row, at) => tagStep(row, `${id}-step-${at}`, steps[at]));
  }
}

function tagState(root: HTMLElement, state: State) {
  const list = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
  tag(list, state.id);
  Array.from(list?.children ?? []).forEach((row, index) => {
    const id = `${state.id}-run-${index}`;
    const trigger = row.firstElementChild;
    tag(row, id);
    tag(trigger, `${id}-trigger`);
    tag(trigger?.querySelector("span"), `${id}-name`);
    tag(trigger?.querySelectorAll("span")[1], `${id}-duration`);
    if (trigger?.nextElementSibling) tagDetails(trigger.nextElementSibling, id, state.props.runs[index]);
  });
}

function CheckRunFrame({ state }: { state: State }) {
  const [runs, setRuns] = useState(() => new Set(state.openRuns));
  const [steps, setSteps] = useState(() => new Set(state.openSteps));
  const toggled = (previous: Set<string>, key: string) => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  };
  return (
    <div
      data-testid={`${state.id}-frame`}
      dir={state.direction}
      style={{ width: state.width }}
      ref={(frame) => frame?.style.setProperty("--oc-ui-start", state.direction === "rtl" ? "right" : "left")}
    >
      <CheckRunList
        {...state.props}
        expansion={{
          runs, steps,
          toggleRun: (key) => setRuns((previous) => toggled(previous, key)),
          toggleStep: (key) => setSteps((previous) => toggled(previous, key)),
        }}
        formatTimestamp={(value) => value ? timestamp.format(new Date(value)) : ""}
      />
    </div>
  );
}

export function CheckRunListFixture() {
  useState(() => {
    useI18nStore.setState({ locale: "fr", dictionary: french, loadingLocale: null });
  });
  return (
    <I18nProvider>
      <div style={{ display: "inline-flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {checkRunListColumns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <CheckRunFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      <Tagger apply={(root) => checkRunListColumns.flat().forEach((state) => tagState(root, state))} />
    </I18nProvider>
  );
}
