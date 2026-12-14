import { host, signal, View } from "nsh";

import { label, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { createTextDiffDataFromPatch } from "../../src/ui/diff-data";
import { WorkingChangeRow } from "../../src/ui/working-change-row";
import { NEARBY_ROW, rowStates } from "../../src/ui/working-change-row.states";
import { probe } from "../probe";

const noop = () => {};
const listeners = new Map<string, (near: boolean) => void>();

function Row(props: { state: (typeof rowStates)[number] }) {
  const state = props.state;
  const expanded = signal(state.expanded ?? false);
  const reviewed = signal(false);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <WorkingChangeRow
        testID={state.id} groupId={state.staged ? "staged" : "working"} staged={state.staged} file={state.file}
        directory="/workspace" visible layout="inline" wrapLines={false} hideWhitespace={false}
        isExpanded={expanded()} awaitsLineCounts={!host.params.diff} isOpeningInEditor={state.busy === true} contentRevision={0}
        isReviewed={reviewed()} actionSymbol={state.staged ? "-" : "+"}
        actionLabel={t(state.staged ? "gitView.changes.unstageFileAria" : "gitView.changes.stageFileAria", { path: state.file.path })}
        showRevert={!state.staged} isReverting={state.busy === true} initiallyNear={state.initiallyNear}
        readLocalDiff={async ({ file, contextMode }) => ({
          data: createTextDiffDataFromPatch(file.path, "@@ -1 +1 @@\n-before\n+after\n", contextMode),
        })}
        observeRow={(_, onNear) => {
          probe(`observe:${state.id}`)();
          listeners.set(state.id, onNear);
          onNear(state.initiallyNear);
          return () => {
            if (listeners.get(state.id) === onNear) listeners.delete(state.id);
            probe(`unobserve:${state.id}`)();
          };
        }}
        actions={{
          setExpanded: (group, path, next) => { probe(`expand:${group}:${path}:${next}`)(); expanded.set(next); },
          openInEditor: (group, path, data) => probe(`editor:${group}:${path}:${JSON.stringify(data)}`)(),
          toggleReviewed: (group, path, data) => {
            probe(`review:${group}:${path}:${JSON.stringify(data)}`)();
            reviewed.set(!reviewed());
          },
          applyFileAction: (group, path) => probe(`stage:${group}:${path}`)(),
          revertFile: (group, path) => probe(`revert:${group}:${path}`)(),
          hunkAction: (group, action) => probe(`hunk:${group}:${action}`)(),
        }}
        registerViewerRef={noop} onFindWordRequest={noop} onFullContextChange={noop} findReveal={null}
      />
    </View>
  );
}

export function WorkingChangeRowFixture() {
  const near = signal(false);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row gap-2">
        <Button testID="working-nearby" label="Toggle nearby" onPress={() => {
          near.set(!near());
          listeners.get(NEARBY_ROW)?.(near());
        }} />
        <Button testID="working-locale" label={label("ar")} onPress={() => void showLocale("ar")} />
      </View>
      {rowStates.map((state) => <Row state={state} />)}
    </View>
  );
}
