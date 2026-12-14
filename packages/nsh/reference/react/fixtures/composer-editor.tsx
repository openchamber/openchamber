import { useState } from "react";

import { ComposerEditor } from "@/components/chat/composer/editor/ComposerEditor";
import { I18nProvider } from "@/lib/i18n";

import {
  COMPOSER_EDITOR_AGENTS,
  COMPOSER_EDITOR_COMMANDS,
  COMPOSER_EDITOR_SKILLS,
  COMPOSER_EDITOR_SNIPPETS,
  composerEditorStates,
  type ComposerEditorState,
} from "../../../src/ui/composer-editor.states";
import { Tagger } from "./tag";

const languageContext = (shell: boolean) => ({
  inputMode: shell ? ("shell" as const) : ("normal" as const),
  knownAgentNames: new Set(COMPOSER_EDITOR_AGENTS),
  confirmedMentions: new Set<string>(),
  knownSlashNames: new Set(COMPOSER_EDITOR_COMMANDS),
  knownSnippetTriggers: new Set(COMPOSER_EDITOR_SNIPPETS),
  knownSkillNames: new Set(COMPOSER_EDITOR_SKILLS),
  attachmentFilenames: [],
});

function tag(root: HTMLElement) {
  for (const { id } of composerEditorStates) {
    const host = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    host?.setAttribute("data-testid", id);
    host?.querySelector(".cm-content")?.setAttribute("data-testid", `${id}-input`);
  }
}

function Editor({ state }: { state: ComposerEditorState }) {
  const [value, setValue] = useState(state.props.value);
  const [context] = useState(() => languageContext(state.props.shell === true));
  return (
    <ComposerEditor
      value={value}
      onChange={(change) => setValue(change.value)}
      onKeyDown={(event) => event.key === "Enter" && (event.metaKey || (state.props.returnKeySends === true && !event.shiftKey))}
      languageContext={context}
      placeholder={state.props.placeholder}
      editable={state.props.editable}
      fillContainer={state.props.fillContainer}
      maxLines={state.props.maxLines}
      returnKeySends={state.props.returnKeySends}
      className="text-[14px] leading-[21px]"
      aria-label={state.props.placeholder ?? "Message"}
    />
  );
}

export function ComposerEditorFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {composerEditorStates.map((state) => (
          <div
            key={state.id}
            data-testid={`${state.id}-frame`}
            dir={state.direction}
            className="bg-[var(--surface-elevated)]"
            style={{ width: state.width, height: state.height, display: "flex", flexDirection: "column" }}
          >
            <Editor state={state} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
