import { PageAskStatus } from "@/components/chat/message/parts/PageAskStatus";
import { I18nProvider } from "@/lib/i18n";
import { pageAskStatusStates } from "../../../src/ui/page-ask-status.states";
import { Tagger } from "./tag";

function tagStatuses(root: HTMLElement) {
  for (const { id } of pageAskStatusStates) {
    const prefix = `page-ask-${id}`;
    const status = root.querySelector(`[data-testid="${prefix}-case"] > [data-html-render-status]`);
    status?.setAttribute("data-testid", prefix);
    status?.querySelector("[title]")?.setAttribute("data-testid", `${prefix}-label`);
    status?.querySelector("[aria-hidden]")?.setAttribute("data-testid", `${prefix}-dot`);
    status?.querySelector("[data-html-render-undelivered]")?.setAttribute("data-testid", `${prefix}-suffix`);
  }
}

export function PageAskStatusFixture() {
  return (
    <I18nProvider>
      <div style={{ width: 360, padding: 16 }}>
        <Tagger apply={tagStatuses} />
        {pageAskStatusStates.map(({ id, ask }) => (
          <div key={id} data-testid={`page-ask-${id}-case`}>
            <PageAskStatus ask={ask} answeredSummary={ask.kind === "answered" ? ask.summary : undefined} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
