import { createRef, useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ComposerAutocompletePopups } from "@/components/chat/composer/ui/ComposerAutocompletePopups";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { COMPOSER_POPUPS_FRAME_HEIGHT, composerAutocompletePopupsStates } from "../../../src/ui/composer-autocomplete-popups.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://popups.test", fetch: () => new Promise<Response>(() => undefined) });

const tagAll = (fixture: HTMLElement) => {
  for (const { id, props } of composerAutocompletePopupsStates) {
    const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
    const motion = frame?.querySelector(".h-0.absolute");
    motion?.setAttribute("data-testid", id);
    if (props.open === "mention") motion?.firstElementChild?.setAttribute("data-testid", `${id}-mention`);
  }
};

export function ComposerAutocompletePopupsFixture() {
  const [api] = useState(() => createWebAPIs());
  useEffect(() => {
    useDirectoryStore.setState({ currentDirectory: "/workspace/openchamber" });
  }, []);
  return (
    <SyncProvider sdk={sdk} directory="">
      <I18nProvider>
        <TooltipProvider>
          <RuntimeAPIContext.Provider value={api}>
            <Tagger apply={tagAll} />
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              {composerAutocompletePopupsStates.map(({ id, width, direction, props }) => (
                <div
                  key={id}
                  dir={direction}
                  data-testid={`${id}-frame`}
                  style={{ width, height: COMPOSER_POPUPS_FRAME_HEIGHT, position: "relative", display: "flex", flexDirection: "column", justifyContent: "flex-end" }}
                >
                  <div style={{ position: "relative", height: 40, width: "100%" }}>
                    <ComposerAutocompletePopups
                      {...props}
                      commandRef={createRef()}
                      skillRef={createRef()}
                      snippetRef={createRef()}
                      mentionRef={createRef()}
                      emojiRef={createRef()}
                      onCommandSelect={() => undefined}
                      onSkillSelect={() => undefined}
                      onSnippetSelect={() => undefined}
                      onFileSelect={() => undefined}
                      onAgentSelect={() => undefined}
                      currentSessionId={null}
                      onEmojiSelect={() => undefined}
                      onClose={() => undefined}
                    />
                  </div>
                </div>
              ))}
            </div>
          </RuntimeAPIContext.Provider>
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
