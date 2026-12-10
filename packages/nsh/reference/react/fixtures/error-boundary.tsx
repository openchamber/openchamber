import { useEffect, useRef } from "react";

import { ErrorBoundary } from "@/components/ui/ErrorBoundary";
import { I18nProvider } from "@/lib/i18n";

import { ERROR_FRAME_WIDTH, ERROR_MESSAGE, errorTestIds as ids } from "../../../src/ui/error-boundary/error-boundary.states";
import type { ErrorBoundaryUnit } from "../../../src/ui/error-boundary/error-boundary.states";

function Thrower(): null {
  throw new Error(ERROR_MESSAGE);
}

function label(root: HTMLElement, open: boolean) {
  const card = root.querySelector('[data-slot="card"]');
  card?.setAttribute("data-testid", ids.card);
  root.querySelector('[data-slot="card-header"]')?.setAttribute("data-testid", ids.header);
  root.querySelector('[data-slot="card-title"]')?.setAttribute("data-testid", ids.title);
  const content = root.querySelector('[data-slot="card-content"]');
  content?.setAttribute("data-testid", ids.content);
  content?.querySelector("p")?.setAttribute("data-testid", ids.description);
  const details = content?.querySelector("details");
  details?.setAttribute("data-testid", ids.details);
  details?.querySelector("summary")?.setAttribute("data-testid", ids.summary);
  if (open) details?.querySelector("pre")?.setAttribute("data-testid", ids.trace);
  if (details && open) details.open = true;
  const buttons = content?.querySelectorAll("button") ?? [];
  buttons[0]?.parentElement?.setAttribute("data-testid", ids.actions);
  buttons[0]?.setAttribute("data-testid", ids.retry);
  buttons[1]?.setAttribute("data-testid", ids.copy);
}

function ErrorFrame({ unit }: { unit: ErrorBoundaryUnit }) {
  const root = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (root.current) label(root.current, unit === "error-boundary-details");
  }, [unit]);
  return (
    <div ref={root} style={{ width: ERROR_FRAME_WIDTH }}>
      <I18nProvider>
        <ErrorBoundary>
          <Thrower />
        </ErrorBoundary>
      </I18nProvider>
    </div>
  );
}

export function ErrorBoundaryFixture() {
  return <ErrorFrame unit="error-boundary" />;
}

export function ErrorBoundaryDetailsFixture() {
  return <ErrorFrame unit="error-boundary-details" />;
}
