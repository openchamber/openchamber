import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { TranscriptForms } from "@/components/chat/TranscriptForms";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { DEFERRED_QUESTION_NOTE, useRecoverableQuestionsStore } from "@/sync/recoverable-questions";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";

import { transcriptFormsDirectory as directory, transcriptFormsStates } from "../../../src/ui/transcript-forms.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({
  baseUrl: "https://sync.test",
  fetch: async (request) => {
    const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
    if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
    const body = path.endsWith("/location") ? { directory, project: { id: "project", directory, canonical: directory } } : path.endsWith("/session/active") ? {} : { data: [] };
    return Response.json(body);
  },
});

function tag(root: HTMLElement) {
  for (const state of transcriptFormsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}"]`);
    for (const block of frame?.querySelectorAll<HTMLElement>("[data-waiting-page]") ?? []) {
      const id = `${state.id}-${block.dataset.waitingPage}`;
      block.setAttribute("data-testid", id);
      block.style.display = "flow-root";
      block.querySelector(".chat-column")?.firstElementChild?.setAttribute("data-testid", `${id}-card`);
      const actions = [...block.querySelectorAll("button")];
      actions.at(-1)?.setAttribute("data-testid", `${id}-card-cancel`);
    }
  }
}

function SeededForms() {
  const store = useDirectoryStore(directory);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const questions = transcriptFormsStates.flatMap((state) => state.recovered);
    const seed = () => store.setState({
      form: Object.fromEntries(transcriptFormsStates.map((state) => [state.sessionId, state.forms])),
      part: Object.fromEntries(questions.map(({ sessionID, toolMessageID, evidence }) => [
        toolMessageID,
        [{
          id: `${toolMessageID}-tool`,
          sessionID,
          messageID: toolMessageID,
          callID: toolMessageID,
          tool: "question",
          type: "tool" as const,
          state: { status: "error" as const, input: {}, error: evidence === "deferred-on-send" ? DEFERRED_QUESTION_NOTE : "Tool execution interrupted", time: { start: 1, end: 2 } },
        }],
      ])),
    });
    const recovery = useRecoverableQuestionsStore.getState();
    useRecoverableQuestionsStore.setState({
      seen: new Map(questions.map(({ form, sessionID, toolMessageID }) => [
        `${sessionID}\u0000${form.id}`,
        { form, directory, sessionID, tool: { messageID: toolMessageID, toolID: `${toolMessageID}-tool` } },
      ])),
      outcomes: new Map(),
    });
    seed();
    const timer = window.setTimeout(seed, 300);
    const locale = new URLSearchParams(location.search).get("locale");
    if (locale === "ar") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => {
      window.clearTimeout(timer);
      useRecoverableQuestionsStore.setState({ seen: recovery.seen, outcomes: recovery.outcomes });
    };
  }, [store]);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <Tagger apply={tag} />
      {ready && transcriptFormsStates.map(({ id, width, direction, sessionId }) => (
        <div key={id} dir={direction} data-testid={id} style={{ width }}>
          <TranscriptForms sessionId={sessionId} directory={directory} />
        </div>
      ))}
    </div>
  );
}

export function TranscriptFormsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <SyncProvider sdk={sdk} directory={directory}>
          <SeededForms />
        </SyncProvider>
      </TooltipProvider>
    </I18nProvider>
  );
}
