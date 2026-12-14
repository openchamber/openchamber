import { ReviewScopeDrillPane } from "@/components/views/git/ReviewScopeDrillPane";
import { I18nProvider } from "@/lib/i18n";

import { REVIEW_SCOPE_TEXT, reviewScopeDrillPaneStates } from "../../../src/ui/review-scope-drill-pane.states";

const block = (id: string, text: string) => (
  <div data-testid={id} className="flex-1 p-2 typography-ui-label">{text}</div>
);

export function ReviewScopeDrillPaneFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {reviewScopeDrillPaneStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="flex flex-col" style={{ width: state.width, height: state.height }}>
            <div data-testid={state.id} className="flex min-h-0 flex-1 flex-col">
              <ReviewScopeDrillPane
                isWide={state.isWide}
                drilled={state.drilled}
                list={block(`${state.id}-list`, REVIEW_SCOPE_TEXT.list)}
                header={state.header ? <div data-testid={`${state.id}-header`} className="h-8 px-2 typography-ui-label">{REVIEW_SCOPE_TEXT.header}</div> : null}
                emptyOrError={state.emptyOrError ? block(`${state.id}-error`, REVIEW_SCOPE_TEXT.error) : null}
                selectPrompt={block(`${state.id}-prompt`, REVIEW_SCOPE_TEXT.prompt)}
                renderFileTree={() => block(`${state.id}-tree`, REVIEW_SCOPE_TEXT.tree)}
                renderSelectedFile={() => block(`${state.id}-file`, REVIEW_SCOPE_TEXT.file)}
                renderAccordion={() => block(`${state.id}-accordion`, REVIEW_SCOPE_TEXT.accordion)}
              />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
