import { useLayoutEffect, useState } from "react";

import { ReviewSubmitButton, ReviewSubmitForm } from "@/components/review/ReviewSubmitButton";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import { I18nProvider } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";

import { reviewSubmitDescriptors, reviewSubmitStates } from "../../../src/ui/review-submit-button.states";
import type { ReviewSubmitState } from "../../../src/ui/review-submit-button.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const done = () => Promise.resolve(true);

const PENDING_STATE = "review-form-one";

const reviewOf = ({ id, review }: ReviewSubmitState): ChangeRequestReview => ({
  ...review,
  fileComments: true,
  addComment: done,
  updateComment: done,
  deleteComment: done,
  attachThread: () => undefined,
  submit: () => (id === PENDING_STATE ? new Promise<boolean>(() => undefined) : Promise.resolve(true)),
  discard: done,
});

let confirmOwner = "";

const tagConfirm = () => {
  const popup = document.querySelector('[data-slot="dialog-content"]');
  if (!popup || !confirmOwner) return;
  const id = `${confirmOwner}-confirm`;
  tag(popup, `${id}-popup`);
  tag(popup.querySelector('[data-slot="dialog-title"]'), `${id}-title`);
  tag(popup.querySelector('[data-slot="dialog-description"]'), `${id}-message`);
  const buttons = popup.querySelectorAll('[data-slot="dialog-footer"] button');
  tag(buttons[0], `${id}-decline`);
  tag(buttons[1], `${id}-action`);
};

const rememberOwner = (event: Event) => {
  const target = event.target instanceof Element ? event.target : null;
  const id = target?.closest("button[data-testid]")?.getAttribute("data-testid") ?? "";
  if (id.endsWith("-discard")) confirmOwner = id.slice(0, -"-discard".length);
};

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const BUTTONS: ReadonlyArray<[string, string]> = [
  ["Discard review", "discard"],
  ["Request changes", "request-changes"],
  ["Approve", "approve"],
  ["Send", "send"],
];

const tagForm = (root: Element, id: string) => {
  tag(root, id);
  tag(root.querySelector("textarea"), `${id}-body`);
  root.querySelectorAll("p").forEach((paragraph) => {
    const text = paragraph.textContent ?? "";
    if (text.startsWith("Only you")) tag(paragraph, `${id}-hint`);
    else if (text.startsWith("This review")) tag(paragraph, `${id}-read-failed`);
    else if (text.startsWith("Some threads")) tag(paragraph, `${id}-truncated`);
  });
  root.querySelectorAll("button").forEach((button) => {
    const text = button.textContent ?? button.getAttribute("aria-label") ?? "";
    const match = BUTTONS.find(([label]) => text.startsWith(label));
    if (match) tag(button, `${id}-${match[1]}`);
  });
};

const tagAll = (fixture: HTMLElement) => {
  tagConfirm();
  for (const state of reviewSubmitStates) {
    const frame = fixture.querySelector(`[data-testid="${state.id}-frame"]`);
    const root = frame?.firstElementChild;
    if (!root) continue;
    if (state.kind === "form") {
      tagForm(root, state.id);
      continue;
    }
    const button = root.querySelector("button");
    tag(button, state.id);
    const popup = document.querySelector(`[aria-label="Review"][role="dialog"]`);
    if (popup && button?.getAttribute("aria-expanded") === "true") {
      tag(popup, `${state.id}-popup`);
      const form = popup.firstElementChild;
      if (form) tagForm(form, `${state.id}-form`);
    }
  }
};

export function ReviewSubmitFormFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useSourceControlProviderRegistry.getState();
    useSourceControlProviderRegistry.setState({
      byId: new Map(reviewSubmitDescriptors.map((descriptor) => [descriptor.id, descriptor])),
      ordered: [...reviewSubmitDescriptors],
      status: "ready",
      holdsList: true,
    });
    setReady(true);
    document.addEventListener("click", rememberOwner, true);
    return () => {
      document.removeEventListener("click", rememberOwner, true);
      useSourceControlProviderRegistry.setState(previous);
    };
  }, []);
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagAll} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {reviewSubmitStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            {!ready ? null : state.kind === "form" ? (
              <ReviewSubmitForm review={reviewOf(state)} provider={state.provider} voteLabels={state.voteLabels} onDone={() => undefined} />
            ) : (
              <ReviewSubmitButton review={reviewOf(state)} provider={state.provider} />
            )}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
