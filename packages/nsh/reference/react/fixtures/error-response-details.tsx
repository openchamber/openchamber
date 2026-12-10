import { useEffect, useRef, useState } from "react";

import { ErrorResponseDetails } from "@/components/chat/ErrorResponseDetails";
import { I18nProvider } from "@/lib/i18n";

import {
  errorResponseDetailsLayout,
  errorResponseDetailsStates,
  type ErrorResponseDetailsState,
} from "../../../src/ui/error-response-details.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, scrollTop } of errorResponseDetailsStates) {
    const details = root.querySelector(`[data-error-response-case="${id}"] > div`);
    const body = details?.querySelector("pre");
    const frame = body?.parentElement;
    details?.setAttribute("data-testid", id);
    details?.querySelector("button")?.setAttribute("data-testid", `${id}-trigger`);
    frame?.setAttribute("data-testid", `${id}-frame`);
    body?.setAttribute("data-testid", `${id}-body`);
    if (scrollTop !== undefined) {
      frame?.querySelector('[data-overlay-scrollbar-thumb="vertical"]')?.setAttribute("data-testid", `${id}-thumb`);
    }
  }
}

function ResponseCase({ state }: { state: ErrorResponseDetailsState }) {
  const box = useRef<HTMLDivElement>(null);
  const [body, setBody] = useState(state.body);

  useEffect(() => {
    const container = box.current;
    const button = container?.querySelector("button");
    if (!container || !button || state.clicks === 0) return;

    // Wait for React to commit the opening before closing or changing the body.
    const afterOpen = new MutationObserver(() => {
      if (button.getAttribute("aria-expanded") !== "true") return;
      afterOpen.disconnect();
      if (state.clicks === 2) button.click();
      if (state.updatedBody !== undefined) setBody(state.updatedBody);
      if (state.scrollTop !== undefined) {
        const viewport = container.querySelector("pre");
        if (viewport) viewport.scrollTop = state.scrollTop;
      }
    });
    afterOpen.observe(button, { attributes: true, attributeFilter: ["aria-expanded"] });
    button.click();
    return () => afterOpen.disconnect();
  }, [state]);

  return (
    <div ref={box} data-error-response-case={state.id}>
      <ErrorResponseDetails body={body} />
    </div>
  );
}

export function ErrorResponseDetailsFixture() {
  const { caseWidth, columns, gap, padding } = errorResponseDetailsLayout;
  return (
    <I18nProvider>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, ${caseWidth}px)`, alignItems: "start", gap, padding }}>
        {errorResponseDetailsStates.map((state) => <ResponseCase key={state.id} state={state} />)}
      </div>
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
