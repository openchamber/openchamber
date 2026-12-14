import { host, platform, signal, View } from "nsh";

import { ComposerEditor } from "../../src/ui/composer-editor";
import type { ComposerEditorHandle } from "../../src/ui/composer-editor";
import { Button } from "../../src/ui/button";
import {
  COMPOSER_EDITOR_AGENTS,
  COMPOSER_EDITOR_COMMANDS,
  COMPOSER_EDITOR_SKILLS,
  COMPOSER_EDITOR_SNIPPETS,
  composerEditorStates,
  type ComposerEditorState,
} from "../../src/ui/composer-editor.states";
import { probe } from "../probe";

const languageContext = (shell: boolean) => ({
  inputMode: shell ? ("shell" as const) : ("normal" as const),
  knownAgentNames: new Set(COMPOSER_EDITOR_AGENTS),
  confirmedMentions: new Set<string>(),
  knownSlashNames: new Set(COMPOSER_EDITOR_COMMANDS),
  knownSnippetTriggers: new Set(COMPOSER_EDITOR_SNIPPETS),
  knownSkillNames: new Set(COMPOSER_EDITOR_SKILLS),
  attachmentFilenames: [],
});

function Editor(props: { state: ComposerEditorState; onHandle?: (handle: ComposerEditorHandle) => void }) {
  const { id, props: initial } = props.state;
  const value = signal(initial.value);
  return (
    <ComposerEditor
      testID={id}
      value={value()}
      onChange={(change) => {
        probe(`${id}:change:${JSON.stringify(change.insertedText)}:${change.fromPaste}`)();
        value.set(change.value);
      }}
      onKeyDown={(event) => {
        probe(`${id}:key:${event.key}${event.metaKey ? "+mod" : ""}${event.shiftKey ? "+shift" : ""}`)();
        return event.key === "Enter" && (event.metaKey || (initial.returnKeySends === true && !event.shiftKey));
      }}
      onFocus={probe(`${id}:focus`)}
      onBlur={probe(`${id}:blur`)}
      languageContext={languageContext(initial.shell === true)}
      placeholder={initial.placeholder}
      editable={initial.editable}
      fillContainer={initial.fillContainer}
      maxLines={initial.maxLines}
      returnKeySends={initial.returnKeySends}
      class="text-[14px] leading-[21px]"
      aria-label={initial.placeholder ?? "Message"}
      ref={props.onHandle}
    />
  );
}

function Interactive() {
  const [state] = composerEditorStates.filter(({ id }) => id === "composer-editor-text");
  let handle: ComposerEditorHandle | undefined;
  return (
    <View testID="fixture" class="self-start gap-3 bg-background p-4 text-foreground">
      <View style={{ width: state.width }}>
        <Editor state={state} onHandle={(next) => (handle = next)} />
      </View>
      <Button testID="insert" label="Insert" onPress={() => handle?.insertText(" now")} />
      <Button testID="read" label="Read" onPress={() => probe(`value:${handle?.getValue() ?? ""}`)()} />
    </View>
  );
}

export function ComposerEditorFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (host.params.interactive) return <Interactive />;
  const only = host.params.state;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {composerEditorStates
        .filter((state) => !only || state.id === only)
        .map((state) => (
          <View testID={`${state.id}-frame`} class="flex-col bg-surface-elevated" style={{ width: state.width, height: state.height, direction: state.direction }}>
            <Editor state={state} />
          </View>
        ))}
    </View>
  );
}
