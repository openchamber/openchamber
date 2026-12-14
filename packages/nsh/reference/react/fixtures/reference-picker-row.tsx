import * as React from "react";

import { ReferencePickerRow } from "@/components/references/ReferencePickerRow";
import { I18nProvider } from "@/lib/i18n";
import { useTrackerRegistry } from "@/lib/trackers/registry";

import { REFERENCE_NOW, referencePickerRowStates, TRACKER_DESCRIPTOR } from "../../../src/ui/reference-picker-row.states";
import type { ReferencePickerRowState } from "../../../src/ui/reference-picker-row.states";
import { Tagger } from "./tag";

const seed = () => {
  useTrackerRegistry.setState({ byId: new Map([[TRACKER_DESCRIPTOR.id, TRACKER_DESCRIPTOR]]), ordered: [TRACKER_DESCRIPTOR] });
};

const META_PARTS = ["id", "author", "assignee", "updated", "comments", "upvotes", "category", "diff", "progress", "priority", "repository", "labels"] as const;

const tag = (fixture: HTMLElement) => {
  for (const state of referencePickerRowStates) {
    const row = fixture.querySelector(`[data-testid="${state.id}-frame"] > [role="option"]`);
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    row.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${state.id}-checkbox`);
    const [stateIcon] = [...row.children].filter((child) => child.tagName.toLowerCase() === "svg");
    stateIcon?.setAttribute("data-testid", `${state.id}-state`);
    const body = row.querySelector(":scope > div.min-w-0.flex-1");
    if (!body) continue;
    const [first, second, third] = [...body.children];
    const hasParent = body.children.length === 3;
    if (hasParent) first?.setAttribute("data-testid", `${state.id}-parent`);
    (hasParent ? second : first)?.setAttribute("data-testid", `${state.id}-title`);
    const meta = hasParent ? third : second;
    meta?.setAttribute("data-testid", `${state.id}-meta`);
    const present = META_PARTS.filter((name) => {
      const reference = state.item.source === "repository" ? state.item.reference : null;
      const tracker = state.item.source === "tracker" ? state.item.item : null;
      switch (name) {
        case "id": return true;
        case "author": return Boolean(reference?.author);
        case "assignee": return Boolean(tracker?.assignee);
        case "updated": return Boolean(reference ? reference.updatedAt : tracker?.updatedAt);
        case "comments": return (reference?.commentCount ?? 0) > 0;
        case "upvotes": return reference?.kind === "discussion" && reference.upvotes > 0;
        case "category": return reference?.kind === "discussion";
        case "diff": return reference?.kind === "pull" && state.diffIncluded;
        case "progress": return Boolean(tracker?.progress);
        case "priority": return Boolean(tracker?.priority && tracker.priority !== "none");
        case "repository": return Boolean(reference && (state.showRepository || reference.sourceRepo.source === "upstream"));
        case "labels": return reference ? reference.labels.length > 0 : (tracker?.labels?.length ?? 0) > 0;
      }
    });
    [...(meta?.children ?? [])].forEach((child, index) => {
      const name = present[index];
      if (name) child.setAttribute("data-testid", `${state.id}-${name}`);
    });
  }
};

function StateRow({ state }: { state: ReferencePickerRowState }) {
  const [checked, setChecked] = React.useState(state.checked);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <ReferencePickerRow
        item={state.item}
        pullStatus={state.pullStatus}
        highlighted={state.highlighted}
        checked={checked}
        diffIncluded={state.diffIncluded}
        showRepository={state.showRepository}
        now={REFERENCE_NOW}
        onHighlight={() => {}}
        onActivate={() => {}}
        onToggle={() => setChecked((current) => (current === null ? null : !current))}
      />
    </div>
  );
}

export function ReferencePickerRowFixture() {
  React.useState(seed);
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {referencePickerRowStates.map((state) => <StateRow key={state.id} state={state} />)}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
