import { cleanup, host, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import {
  SourceBoardAssignees,
  SourceBoardBase,
  SourceBoardLabels,
  SourceBoardReviewerPicker,
} from "../../src/ui/source-board-meta-editors";
import {
  metaContext,
  metaDescriptor,
  metaSourceControl,
  sourceBoardMetaEditorsStates,
} from "../../src/ui/source-board-meta-editors.states";
import type { SourceBoardMetaEditorsState } from "../../src/ui/source-board-meta-editors.states";
import { probe } from "../probe";

let mutation = 0;
const newMutationKey = () => `fixture-mutation-${(mutation += 1)}`;

function Editor(props: { state: SourceBoardMetaEditorsState; reads: number }) {
  const state = props.state;
  const id = state.id;
  const shared = {
    testID: id,
    context: metaContext,
    descriptor: metaDescriptor,
    newMutationKey,
    sourceControl: metaSourceControl((name) => probe(`${id}:${name}`)()),
  };
  const onChanged = probe(`${id}:changed`);
  switch (state.kind) {
    case "labels":
      return <SourceBoardLabels {...shared} reference={state.reference} onWritten={probe(`${id}:written`)} onChanged={onChanged} />;
    case "reviewers":
      return <SourceBoardReviewerPicker {...shared} pull={state.pull} detail={props.reads ? { ...state.detail } : state.detail} onChanged={onChanged} />;
    case "base":
      return <SourceBoardBase {...shared} pull={state.pull} write={state.write} sheet={state.sheet} onChanged={onChanged} />;
    case "assignees": {
      const exercisesPermission = id === "source-board-meta-editors-assignees";
      const writeAccess = signal(state.writeAccess);
      const refuseRead = signal<(() => void) | null>(null);
      let revalidating = false;
      const sourceControl: typeof shared.sourceControl = {
        ...shared.sourceControl,
        referenceReviewers(...args) {
          if (!revalidating) return shared.sourceControl.referenceReviewers(...args);
          return new Promise((_resolve, reject) => {
            refuseRead.set(() => reject(Object.assign(new Error("Unsupported"), { code: "SOURCE_CONTROL_CAPABILITY_UNSUPPORTED" })));
          });
        },
      };
      return (
        <>
          <SourceBoardAssignees
            {...shared}
            sourceControl={sourceControl}
            issue={state.issue}
            detail={props.reads ? { ...state.detail } : state.detail}
            writeAccess={writeAccess()}
            sheet={state.sheet}
            onChanged={onChanged}
          />
          {exercisesPermission ? (
            <View class="flex-row gap-2">
              <Button testID={`${id}-revoke`} label="Revoke write access" onPress={() => writeAccess.set(false)} />
              <Button testID={`${id}-restore`} label="Restore write access" onPress={() => {
                revalidating = true;
                writeAccess.set(true);
              }} />
              {refuseRead() ? <Button testID={`${id}-refuse`} label="Refuse assignee read" onPress={() => {
                refuseRead()?.();
                refuseRead.set(null);
              }} /> : null}
            </View>
          ) : null}
        </>
      );
    }
  }
}

export function SourceBoardMetaEditorsFixture() {
  const reads = signal(0);
  if (host.params.rereads) {
    const timer = setInterval(() => reads.update((count) => count + 1), 100);
    cleanup(() => clearInterval(timer));
  }
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sourceBoardMetaEditorsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Editor state={state} reads={reads()} />
        </View>
      ))}
    </View>
  );
}
