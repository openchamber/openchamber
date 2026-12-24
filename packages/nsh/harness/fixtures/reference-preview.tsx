import { cleanup, host, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { ChecksSummaryLine, ReferencePreview, StatePill } from "../../src/ui/reference-preview";
import type { ReferencePreviewDisplay } from "../../src/ui/reference-preview";
import { checksStates, pillStates, referencePreviewStates, referenceProviders, referenceTrackers, revisionsFor } from "../../src/ui/reference-preview.states";
import { probe } from "../probe";

function PreviewState(propsForState: {
  state: (typeof referencePreviewStates)[number];
  reads: number;
  display: ReferencePreviewDisplay;
  onDisplayChange: (display: ReferencePreviewDisplay) => void;
}) {
  const { state } = propsForState;
  const { id, width, height, direction, props, options } = state;
  const includeDiff = signal(props.includeDiff);
  const revision = signal<string | null>(null);
  const draft = signal<{ title: string; body: string } | null>(null);
  const save = async ({ title, body }: { title: string; body: string }) => {
    probe(`${id}:save:${title}:${body}`)();
    if (options.save === "reject") throw new Error("Host unavailable");
    if (options.save === "pending") await new Promise<void>(() => undefined);
  };

  return (
    <View testID={`${id}-frame`} style={{ width, height, direction }} class="flex-col">
      <ReferencePreview
        {...props}
        repositoryDetail={propsForState.reads ? { ...props.repositoryDetail } : props.repositoryDetail}
        testID={id}
        directory={null}
        now={1775045100000}
        pullStatus={{ status: "idle" }}
        includeDiff={includeDiff()}
        onIncludeDiffChange={(next) => {
          includeDiff.set(next);
          probe(`${id}:diff:${next}`)();
        }}
        onOpenChecks={options.checksAction ? probe(`${id}:checks`) : undefined}
        onSaveText={options.editable ? save : undefined}
        textDraft={draft() ?? undefined}
        onTextDraftChange={(_, next) => draft.set(next)}
        display={propsForState.display}
        onDisplayChange={propsForState.onDisplayChange}
        onRefresh={options.slots && propsForState.reads >= 0 ? async () => probe(`${id}:refresh`)() : undefined}
        revisionChoice={options.revisions ? {
          revisions: revisionsFor(options.revisions), selected: revision(),
          onSelect: (sha) => {
            revision.set(sha);
            probe(`${id}:revision:${sha}`)();
          },
        } : undefined}
        sourceControlProvider={(provider) => referenceProviders.find(({ id: key }) => key === provider)}
        trackerDescriptor={(provider) => referenceTrackers.find(({ id: key }) => key === provider)}
        footer={options.slots ? <Button testID={`${id}-custom-footer`} label="Attach" /> : undefined}
        labelsControl={options.slots ? <Button label="Edit labels" /> : undefined}
        reviewersControl={options.slots ? <Button label="Edit reviewers" /> : undefined}
        assigneesControl={options.slots ? <Button label="Edit assignees" /> : undefined}
        stateMenu={options.slots ? <DropdownMenuItem testID={`${id}-menu-item`} label="Close" onSelect={probe(`${id}:close`)} /> : undefined}
        reply={options.reply ? <Button testID={`${id}-reply`} label="Reply" /> : undefined}
      />
    </View>
  );
}

export function StatePillFixture() {
  const reads = signal(0);
  if (host.params.rereads) {
    const timer = setInterval(() => reads.update((count) => count + 1), 100);
    cleanup(() => clearInterval(timer));
  }
  const display = signal({ newestFirst: false, collapseDescription: false });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {pillStates.map(({ id, ...props }) => (
        <View testID={id} class="w-80 flex-row items-center"><StatePill {...props} /></View>
      ))}
      {checksStates.map(({ id, checks }) => (
        <View testID={id} class="w-80 flex-row items-center"><ChecksSummaryLine checks={checks} /></View>
      ))}
      {referencePreviewStates.map((state) => <PreviewState state={state} reads={reads()} display={display()} onDisplayChange={display.set} />)}
    </View>
  );
}
