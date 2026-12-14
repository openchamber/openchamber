import { useState } from "react";

import { KnowledgeComposer } from "@/components/session/project-context/KnowledgeComposer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createChatDraftIdentity, writeChatDraft } from "@/lib/chatDraftPersistence";
import { I18nProvider } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { knowledgeComposerStates } from "../../../src/ui/knowledge-composer.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const state of knowledgeComposerStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const composer = frame?.firstElementChild;
    if (!composer) continue;
    composer.setAttribute("data-testid", state.id);
    composer.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-field`);
    composer.querySelector("button[aria-label]:last-of-type")?.setAttribute("data-testid", `${state.id}-add`);
  }
}

export function KnowledgeComposerFixture() {
  useState(() => {
    for (const state of knowledgeComposerStates) {
      writeChatDraft(createChatDraftIdentity(getRuntimeKey(), state.projectPath, `knowledge:${state.multiline ? "plan" : "note"}`), state.text, []);
    }
    return true;
  });
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {knowledgeComposerStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <KnowledgeComposer
                placeholder="Add a note for this project"
                addLabel="Add note"
                maxLength={state.maxLength}
                projectPath={state.projectPath}
                draftKind={state.multiline ? "plan" : "note"}
                multiline={state.multiline}
                dictation={state.dictation}
                disabled={state.disabled}
                onSubmit={() => true}
              />
            </div>
          ))}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
