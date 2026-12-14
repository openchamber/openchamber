import { RepositoryListEnd, RepositoryPickList, RepositoryRow } from "@/components/views/git/RepositoryRows";
import type { RepositoryListing } from "@/components/views/git/RepositoryRows";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { repositoryRowsStates } from "../../../src/ui/repository-rows.states";
import type { RepositoryRowsState } from "../../../src/ui/repository-rows.states";
import { Tagger } from "./tag";

const noop = () => undefined;

const listingOf = (state: RepositoryRowsState): RepositoryListing => ({
  shown: state.shown ?? [],
  clean: state.clean ?? [],
  unread: state.unread ?? [],
  incomplete: state.incomplete ?? false,
  discoveryFailed: state.discoveryFailed ?? false,
  directories: [],
  active: null,
  onActivate: noop,
  onAction: noop,
  onRetry: noop,
  onRetryDiscovery: noop,
});

function tagRow(row: Element | null | undefined, id: string) {
  if (!row) return;
  row.setAttribute("data-testid", id);
  const buttons = Array.from(row.querySelectorAll(":scope > button"));
  const hasToggle = buttons[0]?.hasAttribute("aria-expanded");
  if (hasToggle) buttons[0]?.setAttribute("data-testid", `${id}-toggle`);
  buttons[hasToggle ? 1 : 0]?.setAttribute("data-testid", `${id}-pick`);
  buttons[hasToggle ? 2 : 1]?.setAttribute("data-testid", `${id}-stage-all`);
  row.querySelector("[aria-label][title]")?.setAttribute("data-testid", `${id}-count`);
}

function tagRows(root: HTMLElement) {
  for (const state of repositoryRowsStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) continue;
    if (state.kind === "row") {
      tagRow(frame.firstElementChild, state.id);
      continue;
    }
    const list = state.kind === "end" ? frame : frame.firstElementChild;
    if (state.kind === "list") list?.setAttribute("data-testid", state.id);
    (state.shown ?? []).forEach((repository, index) => tagRow(list?.querySelector(`[data-repository-row="${repository.directory}"]`), `${state.id}-row-${index}`));
    (state.unread ?? []).forEach((repository, index) => {
      const row = list?.querySelector(`[data-repository-row="${repository.directory}"]`);
      row?.setAttribute("data-testid", `${state.id}-unread-${index}`);
      row?.querySelector("button")?.setAttribute("data-testid", `${state.id}-unread-${index}-retry`);
    });
    const clean = list?.querySelector("[data-clean-repositories]");
    clean?.setAttribute("data-testid", `${state.id}-clean`);
    clean?.firstElementChild?.setAttribute("data-testid", `${state.id}-clean-toggle`);
    Array.from(clean?.children ?? []).slice(1).forEach((row, index) => row.setAttribute("data-testid", `${state.id}-clean-row-${index}`));
    list?.querySelector("[data-repository-search-incomplete]")?.setAttribute("data-testid", `${state.id}-incomplete`);
    const failed = list?.querySelector("[data-repository-search-failed]");
    failed?.setAttribute("data-testid", `${state.id}-failed`);
    failed?.querySelector("button")?.setAttribute("data-testid", `${state.id}-retry-discovery`);
  }
}

function Case({ state: s }: { state: RepositoryRowsState }) {
  if (s.kind === "list") return <RepositoryPickList listing={listingOf(s)} />;
  if (s.kind === "end") return <RepositoryListEnd listing={listingOf(s)} />;
  return s.repository ? (
    <RepositoryRow
      repository={s.repository}
      shownCount={s.shownCount}
      expanded={s.expanded ?? false}
      follows={s.follows ?? false}
      onToggle={noop}
      onActivate={noop}
      onStageAll={s.stageAll ? noop : undefined}
    />
  ) : null;
}

export function RepositoryRowsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagRows} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {repositoryRowsStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, display: "flex", flexDirection: "column" }}>
              <Case state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
