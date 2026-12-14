import { useLayoutEffect, useRef, useState } from "react";

import { SnippetsSidebar } from "@/components/sections/snippets/SnippetsSidebar";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18n } from "@/lib/i18n";
import { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";

import { SNIPPETS_ID, snippetsFor, snippetsStates } from "../../../src/ui/snippets-sidebar.states";
import type { SnippetsFixture } from "../../../src/ui/snippets-sidebar.states";
import { LogoProviders } from "./openchamber-logo";

function Frame({ state }: { state: SnippetsFixture }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const menu = useRef({ id: "", kind: "context" });
  useLayoutEffect(() => {
    const store = getSettingsSnippetsStore();
    const previous = store.getState();
    store.setState({
      snippets: snippetsFor(state), selectedSnippetName: state.dirty ? "cleanup" : null,
      hasUnsavedChanges: state.dirty === true, editorDraft: null, snippetDraft: null,
      loadSnippets: async () => true,
      deleteSnippet: async (name) => {
        if (state.failDelete) return false;
        store.setState({ snippets: store.getState().snippets.filter((snippet) => snippet.name !== name) });
        return true;
      },
    });
    setReady(true);
    return () => store.setState(previous);
  }, [state]);

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const tag = () => {
      const sidebar = element.firstElementChild;
      if (!sidebar) return;
      sidebar.setAttribute("data-testid", SNIPPETS_ID);
      sidebar.querySelector('[data-settings-item="snippets.create"]')?.setAttribute("data-testid", `${SNIPPETS_ID}-create`);
      for (const snippet of snippetsFor(state)) {
        const id = `${SNIPPETS_ID}-${snippet.source}-${snippet.name}`;
        const row = [...sidebar.querySelectorAll("button")].find((button) => button.firstElementChild?.textContent === `#${snippet.name}`);
        row?.setAttribute("data-testid", id);
        row?.parentElement?.setAttribute("data-testid", `${id}-context`);
        const label = t("settings.snippets.sidebar.actions.more", { name: snippet.name });
        [...sidebar.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === label)?.setAttribute("data-testid", `${id}-more`);
      }
      const entry = document.querySelector('[role="menuitem"]');
      if (entry && menu.current.id) entry.setAttribute("data-testid", `${menu.current.id}-${menu.current.kind}-delete`);
      const dialog = document.querySelector('[role="dialog"]');
      const title = dialog?.querySelector("h2")?.textContent;
      const isDelete = title === t("settings.snippets.sidebar.dialog.deleteTitle");
      if (dialog && (isDelete || title === t("settings.snippets.sidebar.dialog.discardTitle"))) {
        const kind = isDelete ? "delete" : "discard";
        dialog.setAttribute("data-testid", `${SNIPPETS_ID}-${kind}-dialog`);
        for (const button of dialog.querySelectorAll("button")) {
          const label = button.textContent;
          if (label === t("settings.common.actions.cancel")) button.setAttribute("data-testid", `${SNIPPETS_ID}-${kind}-cancel`);
          if (label === t(isDelete ? "settings.common.actions.delete" : "settings.snippets.sidebar.dialog.discard")) button.setAttribute("data-testid", `${SNIPPETS_ID}-${kind}-confirm`);
        }
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [t, state, ready]);

  return <div ref={root} data-testid={`${SNIPPETS_ID}-frame`} dir={state.rtl ? "rtl" : "ltr"} className={state.fine ? undefined : "snippets-coarse-fixture"}
    style={{ width: state.width ?? 280, height: 440 }}
    onClickCapture={(event) => {
      if (!(event.target instanceof Element)) return;
      const id = event.target.closest("button")?.getAttribute("data-testid");
      if (id?.endsWith("-more")) menu.current = { id: id.slice(0, -5), kind: "more" };
    }}
    onContextMenuCapture={(event) => {
      if (!(event.target instanceof Element)) return;
      const id = event.target.closest('[data-testid$="-context"]')?.getAttribute("data-testid");
      if (id) menu.current = { id: id.slice(0, -8), kind: "context" };
    }}>
    {ready ? <SnippetsSidebar /> : null}
  </div>;
}

function Fixture() {
  const [state, setState] = useState(snippetsStates[0]);
  const { setLocale } = useI18n();
  return <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
    <style>{'.snippets-coarse-fixture button[data-testid$="-more"] { display: inline-flex; opacity: 1; }'}</style>
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {snippetsStates.map((entry) => <Button key={entry.name} data-testid={`${SNIPPETS_ID}-state-${entry.name}`} size="xs" onClick={() => setState(entry)}>{entry.name}</Button>)}
      <Button data-testid={`${SNIPPETS_ID}-arabic`} size="xs" onClick={() => void setLocale("ar")}>العربية</Button>
    </div>
    <Frame state={state} key={state.name} />
  </div>;
}

export function SnippetsSidebarFixture() {
  return <LogoProviders><TooltipProvider><Fixture /></TooltipProvider></LogoProviders>;
}
