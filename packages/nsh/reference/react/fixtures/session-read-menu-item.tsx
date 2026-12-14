import { forwardRef, useLayoutEffect, useState } from "react";
import type { ComponentPropsWithoutRef } from "react";
import { SessionReadMenuItem, SessionReadShortcut } from "@/components/session/SessionReadMenuItem";
import { dropdownMenuItemClass } from "@/components/ui/dropdown-menu.styles";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as ar } from "@/lib/i18n/messages/ar";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { sessionReadMenuItemStates, sessionReadShortcutStates } from "../../../src/ui/session-read-menu-item.states";
import { Tag } from "./tag";

type State = (typeof sessionReadMenuItemStates)[number];

function fixtureSession({ id, session }: State): Session {
  const entity: Session = {
    id, title: id, directory: "/fixture", projectID: "fixture",
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  if (session === "archived") entity.time.archived = 1;
  if (session === "child") entity.parentID = "parent";
  if (session === "unread") entity.metadata = { openchamber: { markedUnread: { at: 1 } } };
  return entity;
}

function seedFixture() {
  const previousI18n = useI18nStore.getState();
  useI18nStore.setState({ locale: "ar", dictionary: ar, loadingLocale: null });
  const previousSessions = useGlobalSessionsStore.getState();
  const entities = new Map(sessionReadMenuItemStates
    .filter(({ session }) => session !== "missing")
    .map((state) => [state.id, fixtureSession(state)]));
  const sessions = [...entities.values()];
  previousSessions.applySnapshot(
    sessions.filter((session) => session.time.archived === undefined),
    sessions.filter((session) => session.time.archived !== undefined),
  );

  const previousDirection = document.body.dir;
  document.body.dir = "ltr";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), location.href);
    const id = url.pathname.split("/").at(-2);
    if (id && entities.has(id)) {
      if (url.pathname === `/api/openchamber/sessions/${id}/metadata`) {
        return Promise.resolve(Response.json({ metadata: {} }));
      }
      if (url.pathname === `/api/sessions/${id}/view`) {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
    }
    return originalFetch(input, init);
  };

  return () => {
    globalThis.fetch = originalFetch;
    document.body.dir = previousDirection;
    useGlobalSessionsStore.setState(previousSessions);
    useI18nStore.setState(previousI18n);
  };
}

function SessionReadRow(state: State) {
  const [Item] = useState(() => forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<"button">>(
    function FixtureItem({ className, ...props }, ref) {
      return (
        <button
          {...props}
          ref={ref}
          type="button"
          role="menuitem"
          data-testid={state.id}
          data-disabled={state.disabled ? "" : undefined}
          disabled={state.disabled}
          className={`${dropdownMenuItemClass} w-full text-start focus-visible:bg-interactive-hover ${className ?? ""}`}
        />
      );
    },
  ));
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <SessionReadMenuItem sessionId={state.id} Item={Item} showShortcut={state.showShortcut} iconClassName={state.iconClassName} className={state.className} />
    </div>
  );
}

export function SessionReadMenuItemFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const cleanup = seedFixture();
    setReady(true);
    return cleanup;
  }, []);
  return (
    <I18nProvider>
      <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready && sessionReadMenuItemStates.map((state) => <SessionReadRow key={state.id} {...state} />)}
        {ready && sessionReadShortcutStates.map(({ id, width, direction }) => (
          <Tag key={id} id={id}>
            <div dir={direction} style={{ display: "flex", width }}>
              <SessionReadShortcut />
            </div>
          </Tag>
        ))}
      </div>
    </I18nProvider>
  );
}
