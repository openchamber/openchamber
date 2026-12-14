import { useLayoutEffect, useState } from "react";

import { ExtensionRemovals } from "@/components/sections/account/storage/ExtensionRemovals";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useGuestsStore } from "@/lib/guests/store";

import { extensionRemovalsLocale, extensionRemovalsStates } from "../../../src/ui/extension-removals.states";
import { Tagger } from "./tag";

function installFixtureResponses() {
  const rows = extensionRemovalsStates.map((state) => ({
    state,
    pending: state.props.removals?.map(({ id }) => id) ?? [],
  }));
  const initialReads = rows.filter(({ state }) => state.props.enabled);
  const reloads: typeof rows = [];
  const originalFetch = window.fetch;
  const originalGuests = useGuestsStore.getState();
  const originalLocale = useI18nStore.getState();
  useGuestsStore.setState({
    guests: rows.flatMap(({ state }) => state.props.removals?.map((row) => ({
      ...row,
      icon: "",
      capabilities: { requested: [], granted: [] },
    })) ?? []),
  });
  useI18nStore.setState({ locale: extensionRemovalsLocale, dictionary: french });

  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), window.location.origin);
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (method === "GET" && url.pathname === "/api/guests/sync-removals") {
      const read = initialReads.shift() ?? reloads.shift();
      if (read?.state.response === "loading") return new Promise(() => {});
      return Response.json({ pending: read?.pending ?? [] });
    }

    const keep = method === "POST" && url.pathname.endsWith("/sync-removal/keep");
    const action = url.pathname.match(/^\/api\/guests\/([^/]+)(?:\/sync-removal\/keep)?$/);
    if (action && (keep || method === "DELETE")) {
      const guestID = decodeURIComponent(action[1]);
      const row = rows.find(({ pending }) => pending.includes(guestID));
      if (!row) return new Response(null, { status: 404 });
      if (row.state.response === "pending") return new Promise(() => {});
      reloads.push(row);
      if (row.state.response === "failed") return new Response(null, { status: 503 });
      row.pending = row.pending.filter((id) => id !== guestID);
      return new Response(null, { status: 204 });
    }

    return originalFetch(input, init);
  };

  return () => {
    window.fetch = originalFetch;
    useGuestsStore.setState(originalGuests);
    useI18nStore.setState(originalLocale);
  };
}

export function ExtensionRemovalsFixture() {
  const [configured, setConfigured] = useState(false);
  const [tag] = useState(() => {
    let startedBusy = false;
    return (root: HTMLElement) => {
      for (const { id, props } of extensionRemovalsStates) {
        const panel = root.querySelector(`[data-testid="${id}-frame"] > div`);
        if (!panel) continue;
        panel.setAttribute("data-testid", id);
        panel.querySelector(":scope > p")?.setAttribute("data-testid", `${id}-description`);
        for (const row of panel.querySelectorAll("li")) {
          const removal = props.removals?.find(({ name }) => name === row.firstElementChild?.textContent);
          if (!removal) continue;
          const rowID = `${id}-${removal.id}`;
          row.setAttribute("data-testid", rowID);
          const [keep, remove] = row.querySelectorAll("button");
          keep?.setAttribute("data-testid", `${rowID}-keep`);
          remove?.setAttribute("data-testid", `${rowID}-remove`);
          if (props.busy && !startedBusy && keep) {
            startedBusy = true;
            keep.click();
          }
        }
      }

      const error = root.querySelector('[data-sonner-toast][data-type="error"]');
      if (!error) return;
      error.setAttribute("data-testid", "extension-removals-error");
      error.querySelector("[data-icon]")?.setAttribute("data-testid", "extension-removals-error-icon");
      error.querySelector("[data-title]")?.parentElement?.setAttribute("data-testid", "extension-removals-error-title");
      error.querySelector("[data-button]")?.setAttribute("data-testid", "extension-removals-error-action");
      error.querySelector("[data-close-button]")?.setAttribute("data-testid", "extension-removals-error-close");
    };
  });

  useLayoutEffect(() => {
    const restore = installFixtureResponses();
    setConfigured(true);
    return restore;
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {configured && extensionRemovalsStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <ExtensionRemovals enabled={props.enabled} />
          </div>
        ))}
        <Toaster />
      </div>
    </I18nProvider>
  );
}
