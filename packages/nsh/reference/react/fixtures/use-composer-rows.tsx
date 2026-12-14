import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { useComposerRows } from "@/components/chat/composer/input/useComposerRows";
import { Button } from "@/components/ui/button";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { markWorktreeBootstrapPending } from "@/lib/worktrees/worktreeBootstrap";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import { composerRowsDependencyFixture, composerRowsStates } from "../../../src/ui/use-composer-rows.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const apis = createWebAPIs();
const childStores = new ChildStoreManager();
const runtimeKey = "composer-rows-fixture";
const runtime = {
  childStores, runtimeKey,
  sdk: OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json([], { status: 200 }) }),
  messageLoader: new SessionMessageLoader(childStores, {
    sdk: { getSessionMessages: async () => [] },
    runtimeKey,
  }),
  currentDirectory: { get: () => "", subscribe: () => () => undefined },
};

function Frame({ frame }: { frame: (typeof composerRowsStates)[number] }) {
  const { id, options } = frame;
  const i18n = useI18n();
  const deps = composerRowsDependencyFixture(frame);
  const [pending, setPending] = useState(deps.sendAvailability.pendingFirstSend);
  const rows = useComposerRows({ ...deps, i18n, sendAvailability: { ...deps.sendAvailability, pendingFirstSend: pending } });
  return (
    <div data-testid={`${id}-frame`} dir={frame.direction} style={{ width: frame.width }}>
      {options.creating ? <Button size="xs" data-testid={`${id}-complete`} onClick={() => setPending({ draftId: 1, sessionCreated: true })}>Finish fixture send</Button> : null}
      <div data-testid={id} style={{ display: "flex", flexDirection: "column" }}>
        {rows.composerTopRows}{rows.contextRows}{rows.mobileModelAgentRow}
      </div>
    </div>
  );
}

function Frames() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useUIStore.setState({ sessionSuggestionEnabled: true });
    for (const { directory, sessionId, options } of composerRowsStates) {
      if (options.setup) markWorktreeBootstrapPending(directory);
      if (options.suggestion) {
        const session = {
          id: sessionId, projectID: "fixture", directory, title: "Review", time: { created: 1, updated: 1 },
          metadata: { openchamber: { assist: { suggestion: "Continue the review", recap: "", forMessageID: "msg_fixture", generatedAt: 2 } } },
        };
        childStores.ensureChild(directory, { bootstrap: false }).setState({ session: [session] });
      }
      if (options.context) useInlineCommentDraftStore.getState().addDraft({ directory, sessionKey: sessionId }, {
        source: "file", fileLabel: "example.ts", startLine: 1, endLine: 1, code: "const example = true", language: "typescript", text: "Check this change",
      }, { written: false });
    }
    setReady(true);
  }, []);
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Tagger apply={(root) => {
        for (const { id, options } of composerRowsStates) {
          const entry = root.querySelector(`[data-testid="${id}"]`);
          if (!entry) continue;
          const tag = (node: Element | null | undefined, part: string) => node?.setAttribute("data-testid", `${id}-${part}`);
          for (const node of entry.querySelectorAll("span")) {
            if (node.textContent === t("chat.worktreeSetup.running")) tag(node.parentElement, "setup");
            if (node.textContent === t("chat.draft.creatingSession")) tag(node.parentElement, "creating");
            if (node.textContent === t("spaces.draft.queued")) tag(node.parentElement, "space-wait");
          }
          tag(entry.querySelector(`[aria-label="${CSS.escape(t("chat.suggestion.applyAria"))}"]`), "suggestion");
          if (options.mobile) {
            tag(entry.lastElementChild, "mobile");
            tag(entry.lastElementChild?.querySelector("button"), "model");
          }
        }
      }} />
      {ready ? composerRowsStates.map((frame) => <Frame key={frame.id} frame={frame} />) : null}
    </div>
  );
}

export function UseComposerRowsFixture() {
  return <LogoProviders><RuntimeAPIContext.Provider value={apis}><SyncRuntimeContext.Provider value={runtime}><Frames /></SyncRuntimeContext.Provider></RuntimeAPIContext.Provider></LogoProviders>;
}
