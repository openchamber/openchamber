import { cleanup, host, keymap, signal, View } from "nsh";
import { Input } from "nsh/base";
import type { ProjectFileSearchHit } from "@/lib/opencode/client";

import { FileMentionAutocomplete } from "../../src/ui/file-mention-autocomplete";
import type { FileMentionHandle, FileMentionSearchOptions } from "../../src/ui/file-mention-autocomplete";
import {
  FILE_MENTION_DIRECTORY,
  FILE_MENTION_FRAME_HEIGHT,
  FILE_MENTION_QUERY_HEIGHT,
  fileMentionAgents,
  fileMentionAnswer,
  fileMentionAutocompleteStates,
  fileMentionProjectTabs,
  fileMentionSessions,
  type FileMentionAutocompleteState,
} from "../../src/ui/file-mention-autocomplete.states";
import { probe } from "../probe";

export const fileMentionHandles = new Map<string, FileMentionHandle>();

const searchFiles = (_directory: string, query: string, _limit: number, options: FileMentionSearchOptions): Promise<ProjectFileSearchHit[]> => {
  const answer = fileMentionAnswer(query);
  if (answer === null) return new Promise(() => undefined);
  if (!answer) return Promise.resolve([]);
  return Promise.resolve([...(options.type === "directory" ? answer.directories : answer.files)]);
};

const subagents = fileMentionAgents.filter((agent) => agent.mode !== "primary");

export const FILE_MENTION_KEYED_STATE = "file-mention-start";

const KEYS = { down: "ArrowDown", up: "ArrowUp", return: "Enter", tab: "Tab", escape: "Escape" } as const;

function StateMention(props: { state: FileMentionAutocompleteState }) {
  const { id, listsSessions, typed } = props.state;
  const query = signal(props.state.searchQuery);
  const hold = typed && host.params.holdSearch === "true";
  let release: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  return (
    <View class="relative h-10 w-full">
      {typed ? (
        <Input
          testID={`${id}-query`}
          accessibilityLabel={`${id} query`}
          value={query()}
          onChange={({ value }) => query.set(value)}
          class="w-full"
          style={{ height: FILE_MENTION_QUERY_HEIGHT }}
        />
      ) : null}
      <FileMentionAutocomplete
        testID={id}
        ref={(handle) => fileMentionHandles.set(id, handle)}
        searchQuery={query()}
        directory={FILE_MENTION_DIRECTORY}
        subagents={subagents}
        projectTabs={fileMentionProjectTabs}
        searchFiles={hold ? async (...args) => {
          if (args[1] !== props.state.searchQuery) {
            probe(`${id}:pending`)();
            await pending;
          }
          return searchFiles(...args);
        } : searchFiles}
        sessions={listsSessions ? fileMentionSessions : undefined}
        onFileSelect={(file) => probe(`${id}:file:${file.relativePath}`)()}
        onAgentSelect={(name) => probe(`${id}:agent:${name}`)()}
        onSessionSelect={listsSessions ? (session) => probe(`${id}:session:${session.id}`)() : undefined}
        onClose={probe(`${id}:close`)}
      />
      {hold ? <View testID={`${id}-release`} role="button" class="absolute end-0 top-0 h-5 w-5" onPress={() => release()} /> : null}
    </View>
  );
}

export function FileMentionAutocompleteFixture() {
  const unbind = keymap.bind(
    Object.fromEntries(Object.entries(KEYS).map(([keystroke, key]) => [keystroke, () => fileMentionHandles.get(FILE_MENTION_KEYED_STATE)?.handleKeyDown(key)])),
    { when: "always" },
  );
  cleanup(unbind);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {fileMentionAutocompleteStates.map((state) => (
        <View testID={`${state.id}-frame`} class="justify-end" style={{ width: state.width, height: FILE_MENTION_FRAME_HEIGHT, direction: state.direction }}>
          <StateMention state={state} />
        </View>
      ))}
    </View>
  );
}
