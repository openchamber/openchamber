import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { MessageSharePage, PlanSharePage } from "@/share-document/AuthoredSharePage";

import { authoredSharePageStates, SHARE_SEND_FAILURE } from "../../../src/ui/authored-share-page.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const state of authoredSharePageStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const page = frame?.querySelector("article");
    if (!page) continue;
    const mark = (element: Element | null | undefined, name?: string) => element?.setAttribute("data-testid", name ? `${state.id}-${name}` : state.id);
    mark(page);
    mark(page.querySelector(":scope > h1"), "title");
    mark(page.querySelector(":scope > [data-markdown-content]"), "text");
    if (state.page === "message") {
      const section = page.querySelector(":scope > section");
      mark(section, section?.querySelector("label") ? "form" : "reply");
      mark(section?.querySelector("textarea")?.closest(".oc-field"), "field");
    } else {
      if (state.sent === null && state.canSend) mark(page.querySelector(":scope > p:first-of-type"), "hint");
      const list = page.querySelector(":scope > ol");
      mark(list, "steps");
      list?.querySelectorAll(":scope > li").forEach((item, index) => {
        const step = state.steps?.[index];
        if (!step) return;
        mark(item, `step-${step.id}`);
        mark(item.querySelector("[data-markdown-content]"), `step-${step.id}-detail`);
        mark(item.querySelector("button"), `step-${step.id}-add`);
        mark(item.querySelector("textarea"), `step-${step.id}-comment`);
      });
    }
    const send = [...page.querySelectorAll("button")].find((button) => !button.closest("li"));
    mark(send, "send");
    mark(page.querySelector('[role="status"]'), "send-status");
  }
}

export function AuthoredSharePageFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {authoredSharePageStates.map((state) => {
            const send = state.canSend
              ? async () => {
                if (state.sendResult === "fail") throw new Error(SHARE_SEND_FAILURE);
                if (state.sendResult === "pending") await new Promise<void>(() => undefined);
              }
              : null;
            return (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                {state.page === "message" ? (
                  <MessageSharePage title={state.title} text={state.text ?? ""} sent={state.sent} send={send} />
                ) : (
                  <PlanSharePage title={state.title} steps={state.steps ?? []} sent={state.sent} send={send} />
                )}
              </div>
            );
          })}
        </div>
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
