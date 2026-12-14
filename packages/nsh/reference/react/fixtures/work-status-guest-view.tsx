import { useLayoutEffect, useState } from "react";
import type { GuestStatusRow } from "@openchamber/sdk";

import { GuestStatusViewBody } from "@/components/chat/work-status/WorkStatusGuestView";
import { WorkStatusTouchContext } from "@/components/chat/work-status/touchContext";
import { isGuestIconName } from "@/lib/guests/icon";
import { I18nProvider } from "@/lib/i18n";

import { workStatusGuestViewStates } from "../../../src/ui/work-status-guest-view.states";
import type { GuestStatusViewBodyState } from "../../../src/ui/work-status-guest-view.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const REQUEST = /\/api\/guests\/([^/]+)\/service\/request/;

const answer = (state: GuestStatusViewBodyState, reads: number): Promise<Response> | null => {
  if (!state.view && !state.failure) return null;
  const failing = state.failure && (!state.view || reads > 1);
  if (failing && state.failure === "unreachable") return Promise.resolve(Response.json({ error: "SERVICE_FAILED", message: "down" }, { status: 502 }));
  if (failing) return Promise.resolve(Response.json({ status: 200, body: "{}" }));
  return Promise.resolve(Response.json({ status: 200, body: JSON.stringify(state.view) }));
};

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagLine = (element: Element, row: Extract<GuestStatusRow, { kind: "line" }>, id: string) => {
  const parts = [...element.children];
  let index = 0;
  if (row.dot) tag(parts[index++], `${id}-dot`);
  if (row.icon && isGuestIconName(row.icon)) tag(parts[index++], `${id}-icon`);
  tag(parts[index++], `${id}-label`);
  if (row.content) {
    const content = parts[index++];
    tag(content, `${id}-content`);
    if (row.content.kind === "chips") row.content.chips.forEach((chip, at) => tag(content?.children[at], `${id}-chip-${chip.id}`));
    if (row.content.kind === "segmented") row.content.options.forEach((option, at) => tag(content?.children[at], `${id}-content-option-${option.value}`));
  }
  if (row.badge) tag(parts[index++], `${id}-badge`);
  if (row.value) tag(parts[index++], `${id}-value`);
  for (const action of row.actions ?? []) tag(parts[index++]?.firstElementChild, `${id}-action-${action.id}`);
};

const selectOptions = new Map(
  workStatusGuestViewStates.flatMap((state) =>
    (state.view?.rows ?? []).flatMap((row) =>
      row.kind === "line"
        ? (row.actions ?? []).flatMap((action) =>
            action.kind === "select" ? [[`${state.id}-${row.id}-action-${action.id}`, action.options.map((option) => option.value)] as const] : [],
          )
        : [],
    ),
  ),
);

const tagOpenMenu = () => {
  const trigger = document.querySelector('[data-testid][aria-expanded="true"]');
  const id = trigger?.getAttribute("data-testid");
  const options = id ? selectOptions.get(id) : undefined;
  const menu = document.querySelector('[data-slot="dropdown-menu-content"]');
  if (!id || !options || !menu) return;
  tag(menu, `${id}-menu`);
  menu.querySelectorAll('[data-slot="dropdown-menu-radio-item"]').forEach((item, at) => {
    const value = options[at];
    if (value !== undefined) tag(item, `${id}-option-${value}`);
  });
};

const tagStates = (root: HTMLElement) => {
  for (const state of workStatusGuestViewStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    const children = [...frame.children];
    if (!state.view || children.length === 0) {
      tag(children[0], state.id);
      continue;
    }
    const list = children.length > 1 ? children[1] : children[0];
    if (children.length > 1) tag(children[0], `${state.id}-failure`);
    tag(list, state.id);
    if (state.view.rows.length === 0) {
      tag(list?.firstElementChild, `${state.id}-empty`);
      continue;
    }
    state.view.rows.forEach((row, at) => {
      const element = list?.children[at];
      if (!element) return;
      const id = `${state.id}-${row.id}`;
      tag(element, id);
      if (row.kind === "line") tagLine(element, row, id);
    });
  }
};

export function GuestStatusViewBodyFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = window.fetch;
    const reads = new Map<string, number>();
    window.fetch = (request, init) => {
      const url = request instanceof Request ? request.url : String(request);
      const guest = REQUEST.exec(url)?.[1];
      const state = workStatusGuestViewStates.find((candidate) => candidate.props.guestId === guest);
      if (!state) return original(request, init);
      if (String(init?.body ?? "").startsWith('{"method":"POST"')) return Promise.resolve(Response.json({ status: 204, body: "" }));
      const count = (reads.get(state.id) ?? 0) + 1;
      reads.set(state.id, count);
      return answer(state, count) ?? new Promise<Response>(() => undefined);
    };
    setReady(true);
    const menus = new MutationObserver(() => {
      menus.disconnect();
      tagOpenMenu();
      menus.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    });
    menus.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded"] });
    return () => {
      menus.disconnect();
      window.fetch = original;
    };
  }, []);
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagStates} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {workStatusGuestViewStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            {ready ? (
              <WorkStatusTouchContext.Provider value={state.touch}>
                <GuestStatusViewBody {...state.props} onStatusControls={() => undefined} />
              </WorkStatusTouchContext.Provider>
            ) : null}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
