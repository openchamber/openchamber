import { signal, View } from "nsh";

import { KnowledgeComposer } from "../../src/ui/knowledge-composer";
import type { KnowledgeDraft } from "../../src/ui/knowledge-composer";
import { knowledgeComposerStates } from "../../src/ui/knowledge-composer.states";
import type { KnowledgeComposerState } from "../../src/ui/knowledge-composer.states";
import { probe } from "../probe";

function draftOf(state: KnowledgeComposerState): KnowledgeDraft {
  const text = signal(state.text);
  return {
    get text() {
      return text();
    },
    setText: (next) => text.set(next),
    takeForAdd: (taken) => {
      text.set("");
      return () => text.set(taken);
    },
    fieldKey: `knowledge:${state.id}`,
    panelKey: `knowledge:${state.projectPath}`,
    append: (change) => text.set(change(text())),
  };
}

export function KnowledgeComposerFixture() {
  const states = knowledgeComposerStates.map((state) => ({ state, draft: draftOf(state) }));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map(({ state, draft }) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <KnowledgeComposer
            testID={state.id}
            placeholder="Add a note for this project"
            addLabel="Add note"
            maxLength={state.maxLength}
            projectPath={state.projectPath}
            draftKind={state.multiline ? "plan" : "note"}
            multiline={state.multiline}
            dictation={state.dictation}
            disabled={state.disabled}
            draft={draft}
            onSubmit={(text) => {
              probe(`${state.id}:submit:${text}`)();
              return state.id !== "knowledge-plan";
            }}
          />
        </View>
      ))}
    </View>
  );
}
