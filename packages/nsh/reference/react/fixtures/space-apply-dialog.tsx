import { useLayoutEffect, useState } from "react";

import { SpaceApplyDialog } from "@/components/session/spaces/SpaceApplyDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { formatMessage, I18nProvider, useI18nStore } from "@/lib/i18n";
import type { SpaceEntry, SpaceFailureDetails } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import type { ApplyRefusal } from "../../../src/ui/space-apply-dialog";
import {
  applyPreview, READ_FAILURE, READ_FAILURE_CODE, SPACE_APPLY_ID, SPACE_APPLY_UNIT,
  spaceApplyDialogStates, spaceApplyState, START_FAILURE,
} from "../../../src/ui/space-apply-dialog.states";
import type { SpaceApplyDialogState } from "../../../src/ui/space-apply-dialog.states";

const ROUTE = "/api/openchamber/spaces";
const APPLY = `${ROUTE}/${SPACE_APPLY_ID}/apply`;
const START = `${ROUTE}/${SPACE_APPLY_ID}/start`;

function failure(code: string, message = code, details: SpaceFailureDetails = {}) {
  return Response.json({ code, message, details }, { status: 409 });
}

function refusalResponse(refusal: ApplyRefusal): Response {
  switch (refusal.kind) {
    case "changes_closed": return failure("changes_route_closed");
    case "part_thrown_away": return failure("changes_do_not_apply", undefined, { stillThere: refusal.stillThere });
    case "ignored_in_the_way": return failure("changes_do_not_apply", undefined, { ignoredInTheWay: { count: 1, paths: [refusal.path] } });
    case "filtered_in_the_way": return failure("changes_do_not_apply", undefined, { filteredInTheWay: { count: 1, paths: ["media/sample.dat"] } });
    case "undecided": return failure("changes_undecided");
    case "partly_applied": return failure("changes_partly_applied");
    case "nothing_to_apply": return Response.json({ applied: { status: "nothing_to_apply" }, removal: null });
    case "too_large": return failure("changes_too_large");
    case "name_not_allowed": return failure("name_not_allowed_here", undefined, { path: refusal.path });
    case "case_only_rename": return failure("case_only_rename", undefined, { path: refusal.path, other: refusal.other });
    case "branch_exists": return failure("branch_exists", undefined, { branch: refusal.branch });
    case "invalid_branch": return failure("invalid_branch_name");
    case "not_running": return failure("space_not_running");
    case "other": return failure(READ_FAILURE_CODE, READ_FAILURE);
  }
}

function configureSpace(state: SpaceApplyDialogState) {
  const { props } = state;
  let entry: SpaceEntry = {
    id: SPACE_APPLY_ID,
    name: props.name ?? "",
    placeId: "local",
    machine: null,
    projectDirectory: null,
    directory: `/spaces/${SPACE_APPLY_ID}/project`,
    projectFolder: { path: null, found: null },
    state: props.previewRead?.kind === "refused" ? "exited" : "running",
    step: "ready",
    stoppedIdle: false,
    failure: null,
    network: null,
    grants: [],
    access: null,
    needsAccess: [],
    accessFailures: [],
    damage: props.gatekeeperGone ? "gatekeeper_gone" : null,
    setup: null,
  };
  useSpacesStore.setState({ applyDialog: props.spaceId ?? null, journey: new Map([[SPACE_APPLY_ID, entry]]), actions: new Map() });
  useUIStore.setState({ isMobile: props.isMobile === true });
  useGlobalSessionStatusStore.setState({
    statusById: props.agentWorking ? new Map([["ses_fixture", { status: { type: "busy" }, directory: entry.directory ?? "" }]]) : new Map(),
    activeSessionIds: new Set(props.agentWorking ? ["ses_fixture"] : []),
  });

  let read = props.previewRead;
  let applyCount = 0;
  const originalFetch = window.fetch;
  window.fetch = async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (path === APPLY && method === "GET") {
      if (!read || read.kind === "reading") return new Promise<Response>(() => {});
      return read.kind === "read" ? Response.json(read.preview) : refusalResponse(read.refusal);
    }
    if (path === APPLY && method === "POST") {
      applyCount += 1;
      const initial = props.initialAction;
      if (applyCount === 1 && initial?.kind === "applying") return new Promise<Response>(() => {});
      if (applyCount === 1 && initial?.kind === "refused") return refusalResponse(initial.refusal);
      const reply = !state.replyOnce || applyCount === 1 ? state.reply : undefined;
      if (reply === "pending") return new Promise<Response>(() => {});
      if (reply?.kind === "refused") return refusalResponse(reply.refusal);
      if (reply?.kind === "applied") return Response.json({ ...reply.outcome, removal: null });
      if (reply?.kind === "overtaken") return new Promise<Response>(() => {});
      const request = JSON.parse(String(init?.body));
      return Response.json({
        applied: request.as === "branch" ? { status: "applied", branch: request.branch } : { status: "applied", appliedPaths: 1 },
        removal: null,
      });
    }
    if (path === START && method === "POST") {
      if (state.start === "pending") return new Promise<Response>(() => {});
      if (state.start === "failed") return failure(START_FAILURE.code, START_FAILURE.message);
      entry = { ...entry, state: "running" };
      read = applyPreview();
      return Response.json(entry);
    }
    if (path === ROUTE && method === "GET") return Response.json({ spaces: [entry] });
    if (path.startsWith("/api/")) return Response.json([], { status: 404 });
    return originalFetch(input, init);
  };

  return () => {
    window.fetch = originalFetch;
    useSpacesStore.getState().closeApplyDialog();
    useGlobalSessionStatusStore.setState({ statusById: new Map(), activeSessionIds: new Set() });
    useUIStore.setState({ isMobile: false });
  };
}

function observeDialog(frame: HTMLElement, state: SpaceApplyDialogState) {
  const { id, props } = state;
  const msg = (key: Parameters<typeof formatMessage>[1]) => formatMessage(useI18nStore.getState().dictionary, key);
  const set = (el: Element | null | undefined, name: string) => {
    if (el && el.getAttribute("data-testid") !== name) el.setAttribute("data-testid", name);
  };
  let seeded = false;
  const mark = () => {
    const popup = props.isMobile
      ? frame.querySelector('[role="dialog"]')?.firstElementChild
      : frame.querySelector('[data-slot="dialog-content"]');
    if (!popup) return;
    set(popup, props.isMobile ? "panel-sheet" : id);
    if (props.isMobile) {
      set(popup.querySelector("h2 + button"), "panel-close");
      set(popup.querySelector("h2"), "panel-title");
      set(popup.firstElementChild, "panel-header");
      set(popup.firstElementChild?.nextElementSibling, "panel-content");
      set(popup.lastElementChild, "panel-footer");
      set(popup.parentElement, "panel-overlay");
    } else {
      set(frame.querySelector('[data-slot="dialog-overlay"]'), `${id}-backdrop`);
      set(popup.querySelector('[data-slot="dialog-title"]'), `${id}-title`);
    }
    const buttons = [...popup.querySelectorAll<HTMLButtonElement>("button")];
    const byLabel = (text: string) => buttons.find((button) => button.textContent === text);
    const cancel = byLabel(msg("spaces.apply.cancel"));
    const applying = byLabel(msg("spaces.apply.applying"));
    const apply = byLabel(msg("spaces.apply.confirm")) ?? applying;
    const start = byLabel(msg("spaces.actions.start"));
    const [branch, changes] = popup.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
    const input = popup.querySelector<HTMLInputElement>('input:not([type="checkbox"]):not([type="hidden"])');
    const remove = popup.querySelector('[role="checkbox"]');
    set(cancel, `${id}-cancel`);
    set(apply, `${id}-apply`);
    set(start, `${id}-start`);
    set(start?.querySelector("svg"), `${id}-starting`);
    set(applying?.querySelector("svg"), `${id}-applying`);
    set(branch, `${id}-branch`);
    set(branch?.nextElementSibling, `${id}-branch-label`);
    set(changes, `${id}-changes`);
    set(changes?.nextElementSibling, `${id}-changes-label`);
    set(input, `${id}-branch-name`);
    set(remove, `${id}-remove`);
    set(remove?.querySelector('[data-checked] svg'), `${id}-remove-mark`);
    set(remove?.closest("label")?.lastElementChild, `${id}-remove-label`);
    set(input?.parentElement?.querySelector("p"), `${id}-branch-error`);
    set(changes?.parentElement?.nextElementSibling, `${id}-changes-hint`);

    const paragraphs = [...popup.querySelectorAll("p")];
    const topError = paragraphs.filter((p) => p.classList.contains("text-status-error") && p !== input?.parentElement?.querySelector("p"));
    set(topError[0], `${id}-refusal`);
    set(topError[1], `${id}-start-failure`);
    set(paragraphs.find((p) => p.textContent === msg("spaces.apply.loading")), `${id}-loading`);
    set(paragraphs.find((p) => p.classList.contains("typography-ui-label")), `${id}-summary`);
    set(paragraphs.find((p) => p.textContent === msg("spaces.apply.summary.diffHint")), `${id}-diff-hint`);
    set(paragraphs.find((p) => p.textContent === msg("spaces.apply.agentWorking")), `${id}-agent-working`);
    for (const [key, name] of [
      ["spaces.apply.warning.nestedRepositories", "nested"], ["spaces.apply.warning.unmerged", "unmerged"],
      ["spaces.apply.refused.partThrownAwayFiles", "still-there"],
    ] as const) {
      const heading = paragraphs.find((p) => p.textContent === msg(key));
      set(heading, `${id}-${name}-heading`);
      heading?.parentElement?.querySelectorAll("li").forEach((row, index) => set(row, `${id}-${name}-${index}`));
      set(heading?.parentElement?.querySelector("p.typography-meta.text-muted-foreground"), `${id}-${name}-more`);
    }

    const startingState = props.initialAction?.kind === "starting" || props.initialAction?.kind === "start-failed";
    if (seeded || (startingState ? !start : !input)) return;
    seeded = true;
    if (startingState) {
      start?.click();
    } else {
      if (props.defaultAs === "changes") changes?.click();
      if (props.branchNameOfSpace === "" && input) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, "");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (props.initialAction?.kind === "refused" || props.initialAction?.kind === "applying") {
        queueMicrotask(() => apply?.click());
      }
    }
  };
  const observer = new MutationObserver(mark);
  observer.observe(frame, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked", "data-checked", "disabled"] });
  mark();
  return () => observer.disconnect();
}

export function SpaceApplyDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = spaceApplyState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || undefined));
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const cleanup = configureSpace(state);
    let live = true;
    if (state.locale === "en") setReady(true);
    else void useI18nStore.getState().setLocale(state.locale).then((ok) => { if (live && ok) setReady(true); });
    return () => { live = false; cleanup(); };
  }, [state]);
  useLayoutEffect(() => frame && ready ? observeDialog(frame, state) : undefined, [frame, ready, state]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ minHeight: state.height, width: state.width, maxWidth: "100vw", transform: "translateZ(0)", overflow: "hidden" }}>
      {state.props.isMobile ? <div id="mobile-overlay-root" /> : null}
      {frame && ready ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <SpaceApplyDialog />
            <Toaster />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export const spaceApplyDialogFixtures = [
  [SPACE_APPLY_UNIT, SpaceApplyDialogFixture],
  ...spaceApplyDialogStates.map(({ id }) => [id, SpaceApplyDialogFixture] as const),
] as const;
