import { useLayoutEffect, useState } from "react";

import { MachineAccountDialog } from "@/components/sections/machines/MachineAccountDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import { dict as en } from "@/lib/i18n/messages/en";
import { dict as uk } from "@/lib/i18n/messages/uk";
import type { MachineProvisionJob } from "@/lib/locations/machine-work-api";

import {
  accountFixtureFrames,
  accountFixtureLocale,
  consentState,
  machineAccountDialogStates,
  requestFailure,
  syncingState,
} from "../../../src/ui/machine-account-dialog.states";
import type { MachineAccountDialogState } from "../../../src/ui/machine-account-dialog.states";

type ServerState = {
  fixture: MachineAccountDialogState;
  job: MachineProvisionJob | null;
  requestError: boolean;
  starts: number;
};

function interceptAccountRequests(server: Map<string, ServerState>) {
  const originalFetch = window.fetch;
  const originalOpen = window.open;
  window.open = () => null;
  window.fetch = (request, init) => {
    const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
    const match = /^\/api\/openchamber\/nodes\/([^/]+)\/account(\/match-seen)?$/.exec(path);
    const entry = match && server.get(decodeURIComponent(match[1]));
    if (!match || !entry) return originalFetch(request, init);

    const { fixture } = entry;
    const method = init?.method ?? (request instanceof Request ? request.method : "GET");
    if (method === "POST" && match[2]) {
      if (fixture.matchFailure) {
        entry.requestError = true;
        return Promise.resolve(Response.json(requestFailure, { status: 409 }));
      }
      entry.job = syncingState.job && { ...syncingState.job, nodeId: fixture.machine.id };
    } else if (method === "POST") {
      entry.starts++;
      if (fixture.starting) return new Promise(() => {});
      if (fixture.requestError && entry.starts === 1) {
        entry.requestError = true;
        return Promise.resolve(fixture.requestError === "known"
          ? Response.json(requestFailure, { status: 409 })
          : new Response(null, { status: 503 }));
      }
      entry.requestError = false;
      entry.job = consentState.job && { ...consentState.job, nodeId: fixture.machine.id };
    } else if (method === "DELETE") {
      if (fixture.cancelFailure) return Promise.resolve(Response.json(requestFailure, { status: 409 }));
      entry.job = null;
    }
    return Promise.resolve(Response.json({ job: entry.job }));
  };
  return () => {
    window.fetch = originalFetch;
    window.open = originalOpen;
  };
}

function tagDialog(frame: HTMLElement, entry: ServerState) {
  const { id } = entry.fixture;
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  const tag = (node: Element | null | undefined, part?: string) => node?.setAttribute("data-testid", part ? `${id}-${part}` : id);
  tag(popup);
  tag(frame.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  for (const part of ["header", "title", "description", "footer", "close"]) {
    tag(popup.querySelector(`[data-slot="dialog-${part}"]`), part);
  }

  const steps = popup.querySelector("ol");
  tag(steps, "steps");
  const [signIn, keys, sync, logins] = Array.from(steps?.children ?? []);
  for (const [part, step] of [["sign-in", signIn], ["keys", keys], ["sync", sync], ["logins", logins]] as const) {
    tag(step, part);
    tag(step?.firstElementChild, `${part}-heading`);
  }

  const job = entry.job;
  const consent = job?.state === "running" && job.awaitingConsent;
  const signInHints = signIn?.querySelectorAll("p");
  if (consent) tag(signInHints?.[0], "consent");
  if (job?.signIn && !job.account) tag(signInHints?.[consent ? 1 : 0], "sign-in-hint");
  tag(signIn?.querySelector("code"), "sign-in-code");
  tag(signIn?.querySelector("button"), "approval");

  const keyHints = Array.from(keys?.querySelectorAll("p") ?? []);
  if (job?.storageNotSetUp) tag(keyHints.shift(), "storage-hint");
  if (job?.enrolment?.match && job.awaitingMatch) tag(keyHints.shift(), "match-hint");
  if (job?.enrolment && !job.enrolment.match && !job.invited) tag(keyHints.shift(), "keys-hint");
  if (job?.enrolment && job.invited) tag(keyHints.shift(), "invited-hint");
  tag(keys?.querySelector("button"), "match");
  tag(keys?.querySelector("code"), "enrolment-code");
  tag(sync?.querySelector("p[title]"), "syncing-label");
  tag(sync?.querySelector("p:not([title])"), "held");
  tag(logins?.querySelector("p"), "logins-hint");
  logins?.querySelectorAll("ul > li").forEach((row, index) => {
    const login = job?.logins[index];
    if (login) tag(row, `login-${login.provider}:${login.account}`);
  });

  const status = popup.querySelector('[role="status"]');
  tag(status, "status");
  const errors = status?.querySelectorAll("p");
  if (job?.state === "failed" && job.error) tag(errors?.[0], "job-error");
  if (entry.requestError) tag(errors?.[job?.state === "failed" && job.error ? 1 : 0], "request-error");

  const footer = popup.querySelectorAll('[data-slot="dialog-footer"] button');
  if (job?.state === "done") tag(footer[0], "done");
  else {
    tag(footer[0], "cancel");
    tag(footer[1], "start");
  }
}

function AccountDialogCase({ entry, left, top }: { entry: ServerState; left: number; top: number }) {
  const { fixture } = entry;
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [closed, setClosed] = useState(false);
  useLayoutEffect(() => {
    if (!frame) return;
    const tag = () => tagDialog(frame, entry);
    const observer = new MutationObserver(tag);
    observer.observe(frame, { subtree: true, childList: true });
    tag();
    return () => observer.disconnect();
  }, [frame, entry]);
  return (
    <div
      ref={setFrame}
      data-testid={`${fixture.id}-frame`}
      dir={fixture.direction}
      style={{ position: "absolute", transform: "translateZ(0)", width: fixture.width, height: fixture.height, left, top }}
    >
      {closed ? <div data-testid={`${fixture.id}-closed`} style={{ width: 1, height: 1 }} /> : frame && (
        <OverlayContainerContext.Provider value={frame}>
          <MachineAccountDialog machine={fixture.machine} autoStart={fixture.autoStart} onClose={() => setClosed(true)} />
        </OverlayContainerContext.Provider>
      )}
    </div>
  );
}

export function MachineAccountDialogFixture() {
  const params = new URLSearchParams(location.search);
  const selected = machineAccountDialogStates.find(({ id }) => id === (params.get("case") ?? params.get("unit")));
  const { width, height, cells } = accountFixtureFrames(selected);
  const [server] = useState(() => new Map(cells.map(({ state }) => [state.machine.id, {
    fixture: state, job: state.job, requestError: false, starts: 0,
  }])));
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const locale = accountFixtureLocale(selected);
    useI18nStore.setState({ locale, dictionary: { en, uk, ar }[locale], loadingLocale: null });
    const restore = interceptAccountRequests(server);
    setReady(true);
    return restore;
  }, [selected, server]);

  return (
    <div style={{ position: "relative", width, height }} dir="ltr">
      <I18nProvider>
        {ready && cells.map(({ state, left, top }) => {
          const entry = server.get(state.machine.id);
          return entry && <AccountDialogCase key={state.id} entry={entry} left={left} top={top} />;
        })}
      </I18nProvider>
    </div>
  );
}
