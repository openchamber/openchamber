import { useLayoutEffect, useState } from "react";
import { WorkflowQuestionBlock } from "@/components/chat/workflows/WorkflowQuestionBlock";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider } from "@/lib/i18n";
import { workflowQuestionPageId } from "@/lib/workflows/model";
import type { WorkflowQuestion } from "@/lib/workflows/model";

import { workflowQuestionBlockColumns, workflowQuestionBlockFailure, workflowQuestionBlockStates, workflowQuestionBlockToastID } from "../../../src/ui/workflow-question-block.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, props: { run } } of workflowQuestionBlockStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    for (const question of run.questions) {
      const card = frame?.querySelector(`[data-waiting-page="${workflowQuestionPageId(run, question.key)}"]`);
      if (!card) continue;
      const key = `${id}-${question.key}`;
      card.setAttribute("data-testid", key);
      const group = card.querySelector('[role="radiogroup"]');
      group?.setAttribute("data-testid", `${key}-choices`);
      group?.querySelectorAll(':scope > [role="radio"]').forEach((row, index) => {
        row.setAttribute("data-testid", `${key}-choice-${index}`);
        row.querySelector('[role="radio"]')?.setAttribute("data-testid", `${key}-radio-${index}`);
      });
      card.querySelector("input")?.setAttribute("data-testid", `${key}-input`);
      card.querySelector('button[data-slot="button"]')?.setAttribute("data-testid", `${key}-send`);
    }
  }
  root.querySelector("[data-sonner-toast]")?.setAttribute("data-testid", workflowQuestionBlockToastID);
}

export function WorkflowQuestionBlockFixture() {
  const [runs, setRuns] = useState(() => Object.fromEntries(workflowQuestionBlockStates.map(({ id, props }) => [id, props.run])));

  useLayoutEffect(() => {
    const fetch = window.fetch;
    window.fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(new URL(input, window.location.href), init);
      const match = /\/api\/openchamber\/workflows\/([^/]+)\/answer$/.exec(new URL(request.url).pathname);
      const state = match && workflowQuestionBlockStates.find(({ id }) => id === match[1]);
      if (!state || request.method !== "POST") return fetch(input, init);
      if (state.response === "hold") return new Promise<Response>(() => {});
      if (state.response === "reject") return Response.json({ error: workflowQuestionBlockFailure }, { status: 400 });
      const { key, choice, note }: { key: string } & NonNullable<WorkflowQuestion["answer"]> = await request.json();
      setRuns((previous) => {
        const run = previous[state.id];
        return {
          ...previous,
          [state.id]: { ...run, questions: run.questions.map((question) => question.key === key ? { ...question, answer: { choice, note } } : question) },
        };
      });
      return new Response(null, { status: 204 });
    };
    return () => { window.fetch = fetch; };
  }, []);

  return (
    <I18nProvider>
      <div className="flex items-start gap-3 bg-background p-4 text-foreground">
        {workflowQuestionBlockColumns.map((states) => (
          <div key={states[0].id} className="flex flex-col gap-3">
            {states.map(({ id, width, direction, props }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                <div data-testid={runs[id] === props.run ? id : `${id}-answered`} className="flex flex-col">
                  <WorkflowQuestionBlock run={runs[id]} />
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
      <Toaster />
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
