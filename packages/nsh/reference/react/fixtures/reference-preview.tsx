import { useState } from "react";

import { ChecksSummaryLine, ReferencePreview, StatePill } from "@/components/references/ReferencePreview";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useTrackerRegistry } from "@/lib/trackers/registry";

import { createWebAPIs } from "../../../../web/src/api";
import { checksStates, pillStates, referencePreviewStates, referenceProviders, referenceTrackers, revisionsFor } from "../../../src/ui/reference-preview.states";
import { Tag, Tagger } from "./tag";

const apis = createWebAPIs();

function PreviewState({ state }: { state: (typeof referencePreviewStates)[number] }) {
  const { id, width, height, direction, props, options } = state;
  const [includeDiff, setIncludeDiff] = useState(props.includeDiff);
  const [revision, setRevision] = useState<string | null>(null);
  const save = async () => {
    if (options.save === "reject") throw new Error("Host unavailable");
    if (options.save === "pending") await new Promise<void>(() => undefined);
  };
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width, height, display: "flex", flexDirection: "column" }}>
      <Tag id={id}>
        <ReferencePreview
          {...props}
          directory={null}
          now={1775045100000}
          pullStatus={{ status: "idle" }}
          includeDiff={includeDiff}
          onIncludeDiffChange={setIncludeDiff}
          onOpenChecks={options.checksAction ? () => undefined : undefined}
          onSaveText={options.editable ? save : undefined}
          onRefresh={options.slots ? async () => undefined : undefined}
          revisionChoice={options.revisions ? { revisions: revisionsFor(options.revisions), selected: revision, onSelect: setRevision } : undefined}
          footer={options.slots ? <Button data-testid={`${id}-custom-footer`}>Attach</Button> : undefined}
          labelsControl={options.slots ? <Button>Edit labels</Button> : undefined}
          reviewersControl={options.slots ? <Button>Edit reviewers</Button> : undefined}
          assigneesControl={options.slots ? <Button>Edit assignees</Button> : undefined}
          stateMenu={options.slots ? <DropdownMenuItem data-testid={`${id}-menu-item`}>Close</DropdownMenuItem> : undefined}
          reply={options.reply ? <Button data-testid={`${id}-reply`}>Reply</Button> : undefined}
        />
      </Tag>
    </div>
  );
}

function PreviewFrames() {
  const { t } = useI18n();
  return (
    <div className="bg-background p-4 text-foreground" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
      <Tagger apply={(root) => {
        for (const { id } of referencePreviewStates) {
          const preview = root.querySelector(`[data-testid="${id}"]`);
          if (!preview) continue;
          const tag = (selector: string, suffix: string) => preview.querySelector(selector)?.setAttribute("data-testid", `${id}-${suffix}`);
          const labelled = (label: string, suffix: string) => tag(`[aria-label="${CSS.escape(label)}"]`, suffix);
          tag("header", "header");
          tag("dl", "meta");
          tag("header h3", "title");
          tag("header a", "host-link");
          tag('[role="checkbox"], input[type="checkbox"]', "include-diff");
          if (referencePreviewStates.find((state) => state.id === id)?.options.slots) tag("header button[aria-haspopup]", "state-menu");
          labelled(t("sourceBoard.edit.action"), "edit");
          labelled(t("sourceBoard.edit.title"), "title-input");
          labelled(t("sourceBoard.edit.body"), "body-input");
          labelled(t("references.link.copy"), "copy-link");
          labelled(t("references.picker.preview.revision.label"), "revision");
          labelled(t("references.picker.preview.display.label"), "display");
          if (referencePreviewStates.find((state) => state.id === id)?.props.item?.source === "repository") {
            const sends = (["issue", "pull", "discussion"] as const).flatMap((kind) => [t(`references.picker.preview.sends.${kind}`), t(`references.picker.preview.worktree.${kind}`)]);
            [...preview.querySelectorAll("p, span, div")].find((node) => node.children.length === 0 && sends.includes(node.textContent ?? ""))
              ?.setAttribute("data-testid", `${id}-sends`);
          }
          for (const button of preview.querySelectorAll("button")) {
            const label = button.textContent?.trim();
            if (label === t("sourceBoard.edit.save")) button.dataset.testid = `${id}-save`;
            if (label === t("sourceBoard.edit.cancel")) button.dataset.testid = `${id}-cancel`;
            if (label === t("references.picker.preview.checksPassed")) button.dataset.testid = `${id}-checks`;
          }
        }
      }} />
      {pillStates.map(({ id, ...props }) => (
        <div key={id} data-testid={id} className="flex w-80 items-center"><StatePill {...props} /></div>
      ))}
      {checksStates.map(({ id, checks }) => (
        <div key={id} data-testid={id} className="flex w-80 items-center"><ChecksSummaryLine checks={checks} /></div>
      ))}
      {referencePreviewStates.map((state) => <PreviewState key={state.id} state={state} />)}
    </div>
  );
}

export function StatePillFixture() {
  useState(() => {
    useSourceControlProviderRegistry.setState({
      ordered: referenceProviders, byId: new Map(referenceProviders.map((entry) => [entry.id, entry])), status: "ready", holdsList: true,
    });
    useTrackerRegistry.setState({
      ordered: referenceTrackers, byId: new Map(referenceTrackers.map((entry) => [entry.id, entry])), status: "ready", holdsList: true,
    });
  });
  return <RuntimeAPIContext.Provider value={apis}><I18nProvider><PreviewFrames /></I18nProvider></RuntimeAPIContext.Provider>;
}
