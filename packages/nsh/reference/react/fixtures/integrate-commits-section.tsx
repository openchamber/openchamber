import { useLayoutEffect, useRef, useState } from "react";

import { IntegrateCommitsSection } from "@/components/views/git/IntegrateCommitsSection";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useSessionUIStore } from "@/sync/session-ui-store";

import {
  fixtureCommits,
  fixtureSummaries,
  integrateCommitsSectionRows,
  integrateCommitsSectionStates,
  integrateFixtureLocale,
} from "../../../src/ui/integrate-commits-section.states";
import type { IntegrateCommitsSectionState } from "../../../src/ui/integrate-commits-section.states";
import { PortalsInFixture } from "./portals";

const repositories = new Map(integrateCommitsSectionStates.map((state) => [state.props.repoRoot, state]));
const commitByShort = new Map(fixtureCommits.map(({ sha, short }) => [short, sha]));

function installFixtureGit() {
  const originalFetch = window.fetch;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    const state = repositories.get(url.searchParams.get("directory") ?? "");
    if (!state || !url.pathname.startsWith("/api/git/")) return originalFetch(input, init);

    switch (url.pathname) {
      case "/api/git/integrate/plan": {
        if (state.planStatus === "pending") return new Promise(() => {});
        if (state.planStatus === "failed") return Response.json({ error: "Plan unavailable" }, { status: 500 });
        const request = JSON.parse(String(init?.body));
        return Response.json({ ...request, commits: fixtureCommits.slice(0, state.count).map(({ sha }) => sha) });
      }
      case "/api/git/commit-summaries": {
        const { shas } = JSON.parse(String(init?.body));
        return Response.json({ commits: state.previewMissing ? [] : fixtureSummaries(shas) });
      }
      case "/api/git/integrate/run":
        if (state.moving) return new Promise(() => {});
        return Response.json({ kind: "success", moved: state.count });
      default:
        return originalFetch(input, init);
    }
  };
  return () => { window.fetch = originalFetch; };
}

function Frame({ state }: { state: IntegrateCommitsSectionState }) {
  const frame = useRef<HTMLDivElement>(null);
  const { id, width, direction, props } = state;
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    let opened = false;
    let moved = false;
    let expanded = false;

    const tag = () => {
      const setId = (node: Element | null | undefined, part: string) => {
        node?.setAttribute("data-testid", `${id}-${part}`);
      };
      const section = element.querySelector("section");
      if (!section) return;
      section.dataset.testid = id;
      const title = section.querySelector("h3");
      setId(title, "title");
      setId(title?.nextElementSibling, "header-count");
      const body = section.querySelector(".py-3.flex-col");
      const actionLabel = body?.firstElementChild?.firstElementChild;
      setId(actionLabel?.firstElementChild, "label");
      setId(actionLabel?.lastElementChild, "route");
      const preview = body?.querySelector(".space-y-2");
      if (preview) {
        setId(preview.firstElementChild?.firstElementChild, "preview-title");
        setId(preview.lastElementChild?.querySelector(":scope > .typography-meta"), "preview-unavailable");
        setId(preview.lastElementChild?.querySelector(":scope > .typography-micro"), "preview-limit");
      } else {
        setId(body?.children[1], "no-commits");
      }
      const target = section.querySelector<HTMLButtonElement>('[data-slot="dropdown-menu-trigger"]');
      setId(target, "target");
      setId(target?.querySelector("span"), "target-name");
      const buttons = [...section.querySelectorAll("button")];
      const move = buttons.find((button) => [
        french["gitView.integrate.move"], french["gitView.integrate.moving"], french["gitView.integrate.checking"],
      ].includes(button.textContent ?? ""));
      setId(move, "move");
      const toggle = buttons.find((button) => [
        french["gitView.integrate.showAll"], french["gitView.integrate.showLess"],
      ].includes(button.textContent ?? ""));
      setId(toggle, "toggle");

      for (const row of section.querySelectorAll<HTMLElement>(".space-y-1 > .items-baseline")) {
        const commit = commitByShort.get(row.firstElementChild?.textContent ?? "");
        if (!commit) continue;
        setId(row, `commit-${commit}`);
        setId(row.firstElementChild, `commit-${commit}-short`);
        setId(row.lastElementChild, `commit-${commit}-subject`);
      }

      const controls = target?.getAttribute("aria-controls");
      const menu = controls ? document.getElementById(controls) : null;
      const command = menu?.querySelector<HTMLElement>('[data-slot="command"]');
      if (command) {
        setId(command, "branches-root");
        setId(command.querySelector("[cmdk-empty]"), "branches-empty");
        const group = command.querySelector<HTMLElement>("[cmdk-group-heading]");
        if (group) setId(group, `branches-group-${group.textContent}`);
        for (const row of command.querySelectorAll<HTMLElement>("[cmdk-item]")) {
          setId(row, `branches-${row.dataset.value}`);
        }
      }

      if (state.moving && move && !move.disabled && !moved) {
        moved = true;
        move.click();
      }
      if (state.expanded && toggle && !expanded) {
        expanded = true;
        toggle.click();
      }
      if (state.menuOpen && target && !opened) {
        opened = true;
        target.click();
      }
    };

    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ["aria-controls"],
    });
    tag();
    return () => observer.disconnect();
  }, [id, props, state]);

  return (
    <div ref={frame} data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <IntegrateCommitsSection {...props} onConflict={async () => {}} />
    </div>
  );
}

export function IntegrateCommitsSectionFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const restoreFetch = installFixtureGit();
    const keepBothPickersOpen = (event: FocusEvent) => {
      const source = event.target;
      const destination = event.relatedTarget;
      const popup = '[data-slot="dropdown-menu-content"]';
      if (source instanceof Element && destination instanceof Element
        && source.closest(popup) && destination.closest(popup) && source.closest(popup) !== destination.closest(popup)) {
        event.stopPropagation();
      }
    };
    document.addEventListener("focusout", keepBothPickersOpen, true);
    const { locale, dictionary } = useI18nStore.getState();
    const { currentSessionId } = useSessionUIStore.getState();
    useI18nStore.setState({ locale: integrateFixtureLocale, dictionary: french });
    useSessionUIStore.setState({ currentSessionId: null });
    setReady(true);
    return () => {
      restoreFetch();
      document.removeEventListener("focusout", keepBothPickersOpen, true);
      useI18nStore.setState({ locale, dictionary });
      useSessionUIStore.setState({ currentSessionId });
    };
  }, []);

  return (
    <I18nProvider>
      <PortalsInFixture />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "16px 16px 188px" }}>
        {ready && integrateCommitsSectionRows.map((row) => (
          <div key={row[0].id} style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            {row.map((state) => <Frame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
